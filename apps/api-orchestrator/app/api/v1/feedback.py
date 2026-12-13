from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import AuthContext, get_current_auth
from app.db.models import AuditFlag, Conversation, Message
from app.db.session import get_db

router = APIRouter(prefix="/v1/feedback", tags=["feedback"])


class FlagCreateRequest(BaseModel):
    message_id: UUID
    reason: str = Field(..., min_length=3, max_length=2000)


@router.post("/flag", status_code=status.HTTP_201_CREATED)
async def flag_message(
    body: FlagCreateRequest,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> dict:
    row = (
        await db.execute(
            select(Message, Conversation)
            .join(Conversation, Conversation.id == Message.conversation_id)
            .where(Message.id == body.message_id, Conversation.user_id == auth.user.id)
        )
    ).first()
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Mensagem não encontrada.")

    msg, _ = row
    flag = AuditFlag(
        message_id=msg.id,
        user_id=auth.user.id,
        reason=body.reason,
        retrieved_snapshot={
            "rigor_mode": msg.rigor_mode,
            "engine_used": msg.engine_used,
            "citations": msg.citations,
        },
        status="open",
    )
    db.add(flag)
    await db.commit()
    await db.refresh(flag)

    return {
        "id": str(flag.id),
        "status": flag.status,
        "created_at": flag.created_at.isoformat(),
    }
