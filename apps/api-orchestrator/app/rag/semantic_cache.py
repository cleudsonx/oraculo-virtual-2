from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any

from sqlalchemy import delete, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import SemanticCache


@dataclass
class SemanticCacheHit:
    cache_id: str
    answer_markdown: str
    citations: list[dict[str, Any]]
    similarity: float


def _cosine(a: list[float], b: list[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    if na == 0.0 or nb == 0.0:
        return 0.0
    return dot / (na * nb)


def _format_pgvector(vec: list[float]) -> str:
    return "[" + ",".join(f"{v:.8f}" for v in vec) + "]"


async def lookup_semantic_cache(
    db: AsyncSession,
    query_embedding: list[float],
    effective_level: int,
    rigor_mode: str,
    gem_slug: str = "oraculo_literal",
    threshold: float = 0.94,
) -> SemanticCacheHit | None:
    dialect_name = db.bind.dialect.name if db.bind is not None else "sqlite"

    if dialect_name == "postgresql":
        row = (
            await db.execute(
                text(
                    """
                    SELECT id, answer_markdown, citations,
                           (1 - (question_embedding <=> CAST(:q_emb AS vector))) AS sim
                    FROM semantic_cache
                    WHERE effective_level = :effective_level
                      AND rigor_mode = :rigor_mode
                      AND gem_slug = :gem_slug
                      AND (1 - (question_embedding <=> CAST(:q_emb AS vector))) >= :threshold
                    ORDER BY is_curated_pin DESC, sim DESC
                    LIMIT 1;
                    """
                ),
                {
                    "q_emb": _format_pgvector(query_embedding),
                    "effective_level": effective_level,
                    "rigor_mode": rigor_mode,
                    "gem_slug": gem_slug,
                    "threshold": threshold,
                },
            )
        ).mappings().first()

        if row is None:
            return None

        await db.execute(
            text("UPDATE semantic_cache SET hit_count = hit_count + 1 WHERE id = :cid"),
            {"cid": row["id"]},
        )
        await db.commit()
        return SemanticCacheHit(
            cache_id=str(row["id"]),
            answer_markdown=row["answer_markdown"],
            citations=list(row["citations"] or []),
            similarity=float(row["sim"]),
        )

    # Fallback SQLite para testes unitários mantendo isolamento estrito por effective_level, rigor_mode e gem_slug
    rows = (
        await db.execute(
            select(SemanticCache).where(
                SemanticCache.effective_level == effective_level,
                SemanticCache.rigor_mode == rigor_mode,
                SemanticCache.gem_slug == gem_slug,
            )
        )
    ).scalars().all()

    best_row: SemanticCache | None = None
    best_sim = -1.0
    for r in rows:
        emb = list(r.question_embedding) if r.question_embedding is not None else []
        sim = _cosine(query_embedding, emb)
        if sim >= threshold and (
            best_row is None
            or (r.is_curated_pin and not best_row.is_curated_pin)
            or (r.is_curated_pin == best_row.is_curated_pin and sim > best_sim)
        ):
            best_row = r
            best_sim = sim

    if best_row is None:
        return None

    best_row.hit_count += 1
    await db.commit()
    return SemanticCacheHit(
        cache_id=str(best_row.id),
        answer_markdown=best_row.answer_markdown,
        citations=list(best_row.citations or []),
        similarity=best_sim,
    )


async def store_semantic_cache(
    db: AsyncSession,
    effective_level: int,
    rigor_mode: str,
    question_text: str,
    query_embedding: list[float],
    answer_markdown: str,
    citations: list[dict[str, Any]],
    has_restricted_folder_acl: bool,
    gem_slug: str = "oraculo_literal",
) -> SemanticCache | None:
    """Grava no cache apenas se não houver pasta mirror_drive_acl=TRUE e houver citações."""
    if has_restricted_folder_acl or not citations:
        return None

    entry = SemanticCache(
        effective_level=effective_level,
        rigor_mode=rigor_mode,
        gem_slug=gem_slug,
        question_text=question_text,
        question_embedding=query_embedding,
        answer_markdown=answer_markdown,
        citations=citations,
        is_curated_pin=False,
    )
    db.add(entry)
    await db.commit()
    await db.refresh(entry)
    return entry


async def invalidate_semantic_cache(db: AsyncSession) -> int:
    """Invalida entradas do Cache Semântico após alterações de ACL, pastas, reindexação ou glossário."""
    res = await db.execute(delete(SemanticCache))
    return int(res.rowcount or 0)
