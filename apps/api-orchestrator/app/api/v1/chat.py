from __future__ import annotations

from datetime import date, datetime, timezone
from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings, get_settings
from app.core.security import AuthContext, get_current_auth
from app.db.models import Conversation, Message, QuotaUsageDaily
from app.db.session import get_db
from app.rag.pipeline import run_chat_stream

router = APIRouter(prefix="/v1", tags=["chat"])


class ChatStreamRequest(BaseModel):
    conversation_id: UUID | None = None
    message: str = Field(..., min_length=1, max_length=4000)
    rigor_mode: Literal["canonical", "synthesis"] = "canonical"
    gem_slug: Literal[
        "oraculo_literal",
        "tutor_estudo",
        "comparador_versoes",
        "estruturador_roteiros",
    ] = "oraculo_literal"
    client_webgpu_ready: bool = False
    document_ids: list[UUID] | None = None


class SaveLocalMessageRequest(BaseModel):
    content: str = Field(..., min_length=1, max_length=32000)
    citations: list[dict[str, Any]] = Field(default_factory=list)
    canvas_payload: dict[str, Any] | None = None


async def _preflight_quota_check(
    db: AsyncSession,
    auth: AuthContext,
    rigor_mode: str,
    client_webgpu_ready: bool,
) -> None:
    today = date.today()
    row = (
        await db.execute(
            select(QuotaUsageDaily).where(
                QuotaUsageDaily.user_id == auth.user.id,
                QuotaUsageDaily.usage_date == today,
            )
        )
    ).scalar_one_or_none()

    if row is None:
        return

    if rigor_mode == "canonical" and row.extractive_count >= auth.user.role.daily_extractive_cap:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Cota diária de consultas no Modo Canônico atingida.",
        )

    if rigor_mode == "synthesis" and not client_webgpu_ready:
        cap = (
            auth.user.custom_daily_workers_ai_cap
            if auth.user.custom_daily_workers_ai_cap is not None
            else auth.user.role.daily_workers_ai_cap
        )
        if row.workers_ai_count >= cap:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Cota diária do fallback Cloudflare Workers AI atingida.",
            )


@router.post("/chat/stream")
async def chat_stream(
    body: ChatStreamRequest,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> StreamingResponse:
    await _preflight_quota_check(
        db=db,
        auth=auth,
        rigor_mode=body.rigor_mode,
        client_webgpu_ready=body.client_webgpu_ready,
    )

    return StreamingResponse(
        run_chat_stream(
            db=db,
            auth=auth,
            settings=settings,
            message=body.message,
            rigor_mode=body.rigor_mode,
            gem_slug=body.gem_slug,
            client_webgpu_ready=body.client_webgpu_ready,
            conversation_id=body.conversation_id,
            document_ids=body.document_ids,
        ),
        media_type="text/event-stream",
    )


@router.post("/conversations/{conversation_id}/messages/save-local", status_code=status.HTTP_201_CREATED)
async def save_local_webgpu_message(
    conversation_id: UUID,
    body: SaveLocalMessageRequest,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> dict:
    conv = (
        await db.execute(
            select(Conversation).where(
                Conversation.id == conversation_id,
                Conversation.user_id == auth.user.id,
            )
        )
    ).scalar_one_or_none()
    if conv is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversa não encontrada.")

    msg = Message(
        conversation_id=conv.id,
        role="assistant",
        content=body.content,
        rigor_mode="synthesis",
        engine_used="webgpu_local",
        citations=body.citations,
        canvas_payload=body.canvas_payload,
    )
    conv.updated_at = datetime.now(timezone.utc)
    db.add(msg)
    await db.commit()
    await db.refresh(msg)

    return {
        "id": str(msg.id),
        "conversation_id": str(conv.id),
        "engine_used": msg.engine_used,
        "created_at": msg.created_at.isoformat(),
    }


@router.get("/conversations")
async def list_conversations(
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> dict:
    convs = (
        await db.execute(
            select(Conversation)
            .where(Conversation.user_id == auth.user.id)
            .order_by(Conversation.updated_at.desc())
            .limit(50)
        )
    ).scalars().all()

    return {
        "items": [
            {
                "id": str(c.id),
                "gem_slug": c.gem_slug,
                "title": c.title,
                "created_at": c.created_at.isoformat(),
                "updated_at": c.updated_at.isoformat(),
            }
            for c in convs
        ]
    }


@router.get("/conversations/{conversation_id}/messages")
async def list_conversation_messages(
    conversation_id: UUID,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> dict:
    conv = (
        await db.execute(
            select(Conversation).where(
                Conversation.id == conversation_id,
                Conversation.user_id == auth.user.id,
            )
        )
    ).scalar_one_or_none()
    if conv is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversa não encontrada.")

    msgs = (
        await db.execute(
            select(Message)
            .where(Message.conversation_id == conv.id)
            .order_by(Message.created_at.asc())
        )
    ).scalars().all()

    return {
        "conversation_id": str(conv.id),
        "items": [
            {
                "id": str(m.id),
                "role": m.role,
                "content": m.content,
                "rigor_mode": m.rigor_mode,
                "engine_used": m.engine_used,
                "citations": m.citations,
                "canvas_payload": m.canvas_payload,
                "created_at": m.created_at.isoformat(),
            }
            for m in msgs
        ],
    }
