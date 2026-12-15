from __future__ import annotations

import json
import uuid
from collections.abc import AsyncIterator
from datetime import datetime, timezone
from typing import Any

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings
from app.core.quotas import check_and_increment_quota
from app.core.security import AuthContext
from app.db.models import Conversation, Message, SystemSetting
from app.rag.embedder import get_query_embedder
from app.rag.expander import expand_query_with_glossary
from app.rag.extractive_composer import NOT_FOUND_MESSAGE, compose_extractive_answer
from app.rag.reranker import get_reranker
from app.rag.retriever import RetrievedChunk, retrieve_hybrid
from app.rag.semantic_cache import lookup_semantic_cache, store_semantic_cache
from app.rag.synthesizer import CloudflareWorkersAISynthesizer, TextSynthesizer, build_locked_system_prompt


def _sse_event(event: str, data: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


def _build_followup_suggestions(
    message: str,
    chunks: list[RetrievedChunk],
    glossary_matches: list[Any],
) -> list[str]:
    """Sugere até 3 perguntas de acompanhamento ancoradas estritamente nas fontes recuperadas."""
    if not chunks:
        return []

    suggestions: list[str] = []
    seen: set[str] = {message.strip().casefold()}

    def _add(q: str) -> None:
        cleaned = q.strip()
        key = cleaned.casefold()
        if cleaned and key not in seen and len(suggestions) < 3:
            seen.add(key)
            suggestions.append(cleaned)

    years = sorted({c.doc_year for c in chunks if c.doc_year is not None})
    if len(years) >= 2:
        _add(f"Compare as orientações entre {years[0]} e {years[-1]} sobre este tema.")

    for term in glossary_matches[:2]:
        canonical = getattr(term, "canonical_term", None)
        if canonical:
            _add(f"Quais são os fundamentos e orientações sobre {canonical} nas fontes?")

    for c in chunks[:3]:
        short_title = c.title.rsplit(".", 1)[0][:45].strip()
        if short_title:
            _add(f"Quais pontos principais aparecem em \"{short_title}\"?")

    return suggestions


def _serialize_citations(chunks: list[RetrievedChunk]) -> list[dict[str, Any]]:
    return [
        {
            "index": idx,
            "chunk_id": str(c.chunk_id),
            "document_id": str(c.document_id),
            "title": c.title,
            "folder_name": c.folder_name,
            "doc_year": c.doc_year,
            "citation_label": c.citation_label,
            "start_second": c.start_second,
            "has_r2_media": c.has_r2_media,
            "drive_web_url": c.drive_web_url,
            "snippet": c.snippet,
        }
        for idx, c in enumerate(chunks, start=1)
    ]


async def _get_or_create_conversation(
    db: AsyncSession,
    user_id: uuid.UUID,
    conversation_id: uuid.UUID | None,
    gem_slug: str,
    first_message: str,
) -> Conversation:
    if conversation_id is not None:
        conv = (
            await db.execute(
                select(Conversation).where(
                    Conversation.id == conversation_id,
                    Conversation.user_id == user_id,
                )
            )
        ).scalar_one_or_none()
        if conv is not None:
            return conv

    conv = Conversation(
        user_id=user_id,
        gem_slug=gem_slug,
        title=first_message.strip()[:80] or "Nova conversa",
    )
    db.add(conv)
    await db.commit()
    await db.refresh(conv)
    return conv


async def _build_retrieval_query(
    db: AsyncSession,
    conv: Conversation,
    message: str,
    is_existing_conv: bool,
) -> str:
    """Condensa brevemente perguntas curtas de acompanhamento usando o histórico recente da conversa."""
    if not is_existing_conv or len(message.split()) > 12:
        return message

    recent_msgs = (
        await db.execute(
            select(Message)
            .where(Message.conversation_id == conv.id, Message.role == "user")
            .order_by(Message.created_at.desc())
            .limit(2)
        )
    ).scalars().all()
    if len(recent_msgs) >= 2:
        prev_user = recent_msgs[1].content.strip()
        if prev_user and prev_user.casefold() != message.strip().casefold():
            return f"{prev_user[:180]} — {message}"
    return message


async def run_chat_stream(
    db: AsyncSession,
    auth: AuthContext,
    settings: Settings,
    message: str,
    rigor_mode: str,
    gem_slug: str,
    client_webgpu_ready: bool,
    conversation_id: uuid.UUID | None = None,
    document_ids: list[uuid.UUID] | None = None,
    synthesizer: TextSynthesizer | None = None,
) -> AsyncIterator[str]:
    conv = await _get_or_create_conversation(
        db=db,
        user_id=auth.user.id,
        conversation_id=conversation_id,
        gem_slug=gem_slug,
        first_message=message,
    )
    is_existing_conv = conversation_id is not None and conv.id == conversation_id

    user_msg = Message(
        conversation_id=conv.id,
        role="user",
        content=message,
        rigor_mode=rigor_mode,
    )
    conv.updated_at = datetime.now(timezone.utc)
    db.add(user_msg)
    await db.commit()

    retrieval_query = await _build_retrieval_query(db, conv, message, is_existing_conv)
    embedder = get_query_embedder()
    query_embedding = embedder.embed_query(retrieval_query)

    policy_row = (
        await db.execute(select(SystemSetting).where(SystemSetting.key == "synthesis_policy"))
    ).scalar_one_or_none()
    synthesis_policy = policy_row.value if policy_row else {"semantic_cache_enabled": True}

    # Nível 0 — Cache Semântico isolado por effective_level, rigor_mode e gem_slug
    if synthesis_policy.get("semantic_cache_enabled", True) and not document_ids:
        cache_hit = await lookup_semantic_cache(
            db=db,
            query_embedding=query_embedding,
            effective_level=auth.effective_level,
            rigor_mode=rigor_mode,
            gem_slug=gem_slug,
            threshold=settings.SEMANTIC_CACHE_THRESHOLD,
        )
        if cache_hit is not None:
            assistant_msg = Message(
                conversation_id=conv.id,
                role="assistant",
                content=cache_hit.answer_markdown,
                rigor_mode=rigor_mode,
                engine_used="semantic_cache",
                citations=cache_hit.citations,
            )
            conv.updated_at = datetime.now(timezone.utc)
            db.add(assistant_msg)
            await db.commit()
            await db.refresh(assistant_msg)

            yield _sse_event("citations", {"conversation_id": str(conv.id), "citations": cache_hit.citations})
            yield _sse_event("token", {"token": cache_hit.answer_markdown})
            yield _sse_event(
                "done",
                {
                    "conversation_id": str(conv.id),
                    "message_id": str(assistant_msg.id),
                    "engine_used": "semantic_cache",
                },
            )
            return

    # Busca Híbrida RRF + Glossário + Cross-Encoder Rerank
    expanded_query, glossary_matches = await expand_query_with_glossary(db, retrieval_query)
    candidates = await retrieve_hybrid(
        db=db,
        raw_query=retrieval_query,
        expanded_query=expanded_query,
        query_embedding=query_embedding,
        effective_level=auth.effective_level,
        effective_is_admin=auth.effective_is_admin,
        user_email=auth.user.email,
        top_k=25,
        document_ids=document_ids,
    )
    reranker = get_reranker()
    top_chunks = reranker.rerank(retrieval_query, candidates, top_n=6)
    has_restricted_acl = any(c.mirror_drive_acl for c in top_chunks)
    citations = _serialize_citations(top_chunks)
    suggestions = _build_followup_suggestions(message, top_chunks, glossary_matches)

    # Modo Canônico (0% LLM)
    if rigor_mode == "canonical":
        try:
            await check_and_increment_quota(db, auth.user, "extractive")
        except HTTPException as exc:
            yield _sse_event("error", {"detail": exc.detail})
            return

        answer_md, found = compose_extractive_answer(message, top_chunks, glossary_matches)
        final_citations = citations if found else []

        assistant_msg = Message(
            conversation_id=conv.id,
            role="assistant",
            content=answer_md,
            rigor_mode="canonical",
            engine_used="extractive",
            citations=final_citations,
        )
        conv.updated_at = datetime.now(timezone.utc)
        db.add(assistant_msg)
        await db.commit()
        await db.refresh(assistant_msg)

        if found and not document_ids:
            await store_semantic_cache(
                db=db,
                effective_level=auth.effective_level,
                rigor_mode="canonical",
                gem_slug=gem_slug,
                question_text=retrieval_query,
                query_embedding=query_embedding,
                answer_markdown=answer_md,
                citations=final_citations,
                has_restricted_folder_acl=has_restricted_acl,
            )

        yield _sse_event("citations", {"conversation_id": str(conv.id), "citations": final_citations})
        yield _sse_event("token", {"token": answer_md})
        if found and suggestions:
            yield _sse_event("suggestions", {"suggestions": suggestions})
        yield _sse_event(
            "done",
            {
                "conversation_id": str(conv.id),
                "message_id": str(assistant_msg.id),
                "engine_used": "extractive",
            },
        )
        return

    # Se não há fontes autorizadas para síntese, retorna imediatamente sem acionar LLM
    if not top_chunks:
        assistant_msg = Message(
            conversation_id=conv.id,
            role="assistant",
            content=NOT_FOUND_MESSAGE,
            rigor_mode="synthesis",
            engine_used="extractive",
            citations=[],
        )
        conv.updated_at = datetime.now(timezone.utc)
        db.add(assistant_msg)
        await db.commit()
        await db.refresh(assistant_msg)

        yield _sse_event("citations", {"conversation_id": str(conv.id), "citations": []})
        yield _sse_event("token", {"token": NOT_FOUND_MESSAGE})
        yield _sse_event(
            "done",
            {
                "conversation_id": str(conv.id),
                "message_id": str(assistant_msg.id),
                "engine_used": "extractive",
            },
        )
        return

    system_prompt, context_text = build_locked_system_prompt(gem_slug, top_chunks)

    # Nível 1 — WebGPU no Navegador
    if client_webgpu_ready:
        try:
            await check_and_increment_quota(db, auth.user, "webgpu")
        except HTTPException as exc:
            yield _sse_event("error", {"detail": exc.detail})
            return

        yield _sse_event("citations", {"conversation_id": str(conv.id), "citations": citations})
        yield _sse_event(
            "webgpu_context",
            {
                "conversation_id": str(conv.id),
                "system_prompt": system_prompt,
                "context_text": context_text,
                "sources": [
                    {
                        "index": idx,
                        "title": c.title,
                        "citation_label": c.citation_label,
                        "parent_content": c.parent_content,
                    }
                    for idx, c in enumerate(top_chunks[:5], start=1)
                ],
            },
        )
        yield _sse_event(
            "done",
            {
                "conversation_id": str(conv.id),
                "engine_used": "webgpu_local",
            },
        )
        return

    # Nível 2 — Fallback Cloudflare Workers AI
    try:
        await check_and_increment_quota(db, auth.user, "workers_ai")
    except HTTPException as exc:
        yield _sse_event("error", {"detail": exc.detail})
        return

    yield _sse_event("citations", {"conversation_id": str(conv.id), "citations": citations})

    synth = synthesizer or CloudflareWorkersAISynthesizer(settings)
    tokens: list[str] = []
    try:
        async for tok in synth.stream_synthesis(message, system_prompt, context_text):
            tokens.append(tok)
            yield _sse_event("token", {"token": tok})
    except Exception as exc:
        yield _sse_event(
            "error",
            {"detail": f"Falha temporária ao sintetizar com Workers AI ({type(exc).__name__})."},
        )
        return

    full_answer = "".join(tokens).strip() or NOT_FOUND_MESSAGE
    assistant_msg = Message(
        conversation_id=conv.id,
        role="assistant",
        content=full_answer,
        rigor_mode="synthesis",
        engine_used="workers_ai",
        citations=citations,
    )
    conv.updated_at = datetime.now(timezone.utc)
    db.add(assistant_msg)
    await db.commit()
    await db.refresh(assistant_msg)

    if tokens and not document_ids:
        await store_semantic_cache(
            db=db,
            effective_level=auth.effective_level,
            rigor_mode="synthesis",
            gem_slug=gem_slug,
            question_text=retrieval_query,
            query_embedding=query_embedding,
            answer_markdown=full_answer,
            citations=citations,
            has_restricted_folder_acl=has_restricted_acl,
        )

    if suggestions:
        yield _sse_event("suggestions", {"suggestions": suggestions})
    yield _sse_event(
        "done",
        {
            "conversation_id": str(conv.id),
            "message_id": str(assistant_msg.id),
            "engine_used": "workers_ai",
        },
    )
