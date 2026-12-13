from __future__ import annotations

import re
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import GlossaryTerm


@dataclass
class GlossaryMatch:
    canonical_term: str
    definition: str


def _normalize(text: str) -> str:
    return re.sub(r"\s+", " ", text.casefold()).strip()


async def expand_query_with_glossary(
    db: AsyncSession,
    raw_query: str,
) -> tuple[str, list[GlossaryMatch]]:
    """Expande a query lexical usando OR entre sinônimos do glossário (0% LLM)."""
    terms = (
        await db.execute(select(GlossaryTerm).where(GlossaryTerm.active.is_(True)))
    ).scalars().all()

    norm_query = _normalize(raw_query)
    matched_defs: list[GlossaryMatch] = []
    or_clauses: list[str] = []

    for term in terms:
        candidates = [term.canonical_term, *(term.variants or [])]
        hit = any(_normalize(c) in norm_query for c in candidates if c)
        if hit:
            matched_defs.append(
                GlossaryMatch(canonical_term=term.canonical_term, definition=term.definition)
            )
            quoted = [f'"{c.strip()}"' if " " in c.strip() else c.strip() for c in candidates if c.strip()]
            if quoted:
                or_clauses.append(f"({' OR '.join(quoted)})")

    if not or_clauses:
        return raw_query.strip(), []

    expanded = f"{raw_query.strip()} OR {' OR '.join(or_clauses)}"
    return expanded, matched_defs
