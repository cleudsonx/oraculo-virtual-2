from __future__ import annotations

import re
from collections import Counter
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from itertools import combinations
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncSession


@dataclass(frozen=True)
class GraphConcept:
    name: str
    category: str = "conceito"
    summary: str | None = None


def _load_spacy_model() -> Any:
    import spacy

    try:
        return spacy.load("pt_core_news_md")
    except OSError as exc:
        raise RuntimeError(
            "O modelo spaCy pt_core_news_md não está instalado. "
            "Execute: python -m spacy download pt_core_news_md"
        ) from exc


def extract_concepts(
    document_text: str,
    glossary_terms: Iterable[Mapping[str, Any]],
    nlp: Any | None = None,
    max_concepts: int = 40,
) -> list[GraphConcept]:
    if max_concepts < 1:
        raise ValueError("max_concepts deve ser positivo.")
    if not document_text.strip():
        return []

    glossary: dict[str, GraphConcept] = {}
    folded_text = document_text.casefold()
    for term in glossary_terms:
        canonical = str(term["canonical_term"]).strip()
        if not canonical:
            continue
        candidates = [canonical, *(term.get("variants") or [])]
        if any(
            re.search(rf"(?<!\w){re.escape(str(variant).strip())}(?!\w)", folded_text, re.IGNORECASE)
            for variant in candidates
            if str(variant).strip()
        ):
            glossary[canonical.casefold()] = GraphConcept(
                name=canonical,
                category="glossario",
                summary=str(term.get("definition") or "") or None,
            )

    nlp = nlp or _load_spacy_model()
    doc = nlp(document_text)
    candidate_counts: Counter[str] = Counter()
    for chunk in getattr(doc, "noun_chunks", []):
        name = " ".join(chunk.lemma_.casefold().split()).strip()
        if len(name) > 2:
            candidate_counts[name] += 1
    for token in doc:
        if token.is_stop or token.is_punct or token.is_space or not token.is_alpha:
            continue
        if token.pos_ not in {"NOUN", "PROPN"}:
            continue
        name = token.lemma_.casefold().strip()
        if len(name) > 2:
            candidate_counts[name] += 1

    try:
        from sklearn.feature_extraction.text import TfidfVectorizer
    except ImportError as exc:
        raise RuntimeError("Instale scikit-learn para extrair conceitos por TF-IDF.") from exc

    vectorizer = TfidfVectorizer(
        lowercase=True,
        ngram_range=(1, 2),
        max_features=max_concepts * 4,
        token_pattern=r"(?u)\b[^\W\d_][\w-]{2,}\b",
    )
    try:
        vector = vectorizer.fit_transform([document_text])
    except ValueError:
        vector = None
    if vector is not None:
        scores = vector.toarray()[0]
        for index in scores.argsort()[::-1]:
            if scores[index] <= 0:
                continue
            candidate_counts[vectorizer.get_feature_names_out()[index]] += float(scores[index])

    selected: dict[str, GraphConcept] = dict(glossary)
    for name, _ in sorted(candidate_counts.items(), key=lambda item: (-item[1], item[0])):
        selected.setdefault(name, GraphConcept(name=name))
        if len(selected) >= max_concepts:
            break
    return sorted(selected.values(), key=lambda concept: (concept.category != "glossario", concept.name))[
        :max_concepts
    ]


def build_cooccurrence_edges(
    documents: Mapping[str | UUID, Iterable[str]],
) -> dict[tuple[str, str], int]:
    weights: Counter[tuple[str, str]] = Counter()
    for names in documents.values():
        unique_names = sorted(set(names), key=str.casefold)
        for left, right in combinations(unique_names, 2):
            edge = tuple(sorted((left, right), key=str.casefold))
            weights[edge] += 1
    return dict(sorted(weights.items()))


async def persist_document_concepts(
    session: AsyncSession | AsyncConnection,
    document_id: UUID,
    concepts: Iterable[GraphConcept],
) -> None:
    concept_rows: list[tuple[UUID, str]] = []
    for concept in concepts:
        result = await session.execute(
            text(
                """
                INSERT INTO graph_concepts (name, category, summary)
                VALUES (:name, :category, :summary)
                ON CONFLICT (name) DO UPDATE
                    SET category = EXCLUDED.category,
                        summary = COALESCE(EXCLUDED.summary, graph_concepts.summary)
                RETURNING id
                """
            ),
            {
                "name": concept.name,
                "category": concept.category,
                "summary": concept.summary,
            },
        )
        concept_rows.append((result.scalar_one(), concept.name))

    await session.execute(
        text("DELETE FROM graph_document_concepts WHERE document_id = :document_id"),
        {"document_id": document_id},
    )
    for concept_id, _ in concept_rows:
        await session.execute(
            text(
                """
                INSERT INTO graph_document_concepts (concept_id, document_id)
                VALUES (:concept_id, :document_id)
                ON CONFLICT (concept_id, document_id) DO NOTHING
                """
            ),
            {"concept_id": concept_id, "document_id": document_id},
        )

    await session.execute(text("DELETE FROM graph_edges"))
    await session.execute(
        text(
            """
            INSERT INTO graph_edges (source_concept_id, target_concept_id, cooccurrence_weight)
            SELECT left_link.concept_id, right_link.concept_id, COUNT(*)::integer
            FROM graph_document_concepts AS left_link
            JOIN graph_document_concepts AS right_link
              ON left_link.document_id = right_link.document_id
             AND left_link.concept_id < right_link.concept_id
            GROUP BY left_link.concept_id, right_link.concept_id
            """
        )
    )
