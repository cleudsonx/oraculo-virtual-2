from __future__ import annotations

import math
import re
from dataclasses import dataclass
from typing import Any
from uuid import UUID

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Document, DocumentChunk, DriveFolder, DriveFolderMember


@dataclass
class RetrievedChunk:
    chunk_id: UUID
    document_id: UUID
    title: str
    folder_name: str
    doc_year: int | None
    authority_weight: int
    mime_type: str
    drive_web_url: str | None
    has_r2_media: bool
    snippet: str
    parent_content: str
    citation_label: str
    start_second: int | None
    rrf_score: float
    cosine_sim: float
    mirror_drive_acl: bool = False


def _cosine_similarity(a: list[float], b: list[float]) -> float:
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


_HYBRID_SQL = text(
    """
    WITH authorized_docs AS (
        SELECT d.id, d.title, d.doc_year, d.authority_weight, d.mime_type,
               d.r2_object_key, d.drive_web_url, f.name AS folder_name,
               f.mirror_drive_acl
        FROM documents d
        JOIN drive_folders f ON f.id = d.folder_id
        WHERE d.ingestion_status = 'indexed'
          AND f.sync_enabled = TRUE
          AND (:filter_docs = FALSE OR d.id = ANY(CAST(:document_ids AS uuid[])))
          AND (
              (f.mirror_drive_acl = FALSE AND f.min_access_level <= :effective_level)
              OR (f.mirror_drive_acl = TRUE AND (
                  :is_admin = TRUE OR EXISTS (
                      SELECT 1 FROM drive_folder_members m
                      WHERE m.folder_id = f.id AND LOWER(m.email) = LOWER(:user_email)
                  )
              ))
          )
    ),
    vector_rank AS (
        SELECT c.id,
               ROW_NUMBER() OVER (ORDER BY c.embedding <=> CAST(:query_embedding AS vector)) AS r_vec,
               (1 - (c.embedding <=> CAST(:query_embedding AS vector))) AS cosine_sim
        FROM document_chunks c
        JOIN authorized_docs ad ON ad.id = c.document_id
        ORDER BY c.embedding <=> CAST(:query_embedding AS vector)
        LIMIT 25
    ),
    lexical_rank AS (
        SELECT c.id,
               ROW_NUMBER() OVER (
                   ORDER BY ts_rank_cd(c.fts_vector, websearch_to_tsquery('portuguese', :expanded_query))
                          + word_similarity(:raw_query, c.content) DESC
               ) AS r_lex
        FROM document_chunks c
        JOIN authorized_docs ad ON ad.id = c.document_id
        WHERE c.fts_vector @@ websearch_to_tsquery('portuguese', :expanded_query)
           OR :raw_query <% c.content
        LIMIT 25
    ),
    rrf AS (
        SELECT COALESCE(v.id, l.id) AS chunk_id,
               COALESCE(1.0 / (60 + v.r_vec), 0.0) + COALESCE(1.0 / (60 + l.r_lex), 0.0) AS rrf_score,
               COALESCE(v.cosine_sim, 0.0) AS cosine_sim
        FROM vector_rank v
        FULL OUTER JOIN lexical_rank l ON l.id = v.id
    )
    SELECT c.id AS chunk_id,
           c.document_id,
           ad.title,
           ad.folder_name,
           ad.doc_year,
           ad.authority_weight,
           ad.mime_type,
           ad.drive_web_url,
           (ad.r2_object_key IS NOT NULL) AS has_r2_media,
           c.content AS snippet,
           c.parent_content,
           c.citation_label,
           c.start_second,
           r.rrf_score,
           r.cosine_sim,
           ad.mirror_drive_acl
    FROM rrf r
    JOIN document_chunks c ON c.id = r.chunk_id
    JOIN authorized_docs ad ON ad.id = c.document_id
    ORDER BY (r.rrf_score * (1.0 + (ad.authority_weight - 1) * 0.12)) DESC
    LIMIT :top_k;
    """
)


async def retrieve_hybrid(
    db: AsyncSession,
    raw_query: str,
    expanded_query: str,
    query_embedding: list[float],
    effective_level: int,
    effective_is_admin: bool,
    user_email: str,
    top_k: int = 25,
    document_ids: list[UUID] | None = None,
) -> list[RetrievedChunk]:
    allowed_id_set = set(document_ids) if document_ids else None
    dialect_name = db.bind.dialect.name if db.bind is not None else "sqlite"

    if dialect_name == "postgresql":
        await db.execute(text("SET LOCAL hnsw.iterative_scan = 'strict_order'"))
        rows = (
            await db.execute(
                _HYBRID_SQL,
                {
                    "effective_level": effective_level,
                    "is_admin": effective_is_admin,
                    "user_email": user_email,
                    "filter_docs": allowed_id_set is not None,
                    "document_ids": [str(uid) for uid in allowed_id_set] if allowed_id_set else [],
                    "query_embedding": _format_pgvector(query_embedding),
                    "expanded_query": expanded_query,
                    "raw_query": raw_query,
                    "top_k": top_k,
                },
            )
        ).mappings().all()

        results_pg = [
            RetrievedChunk(
                chunk_id=row["chunk_id"],
                document_id=row["document_id"],
                title=row["title"],
                folder_name=row["folder_name"],
                doc_year=row["doc_year"],
                authority_weight=row["authority_weight"],
                mime_type=row["mime_type"],
                drive_web_url=row["drive_web_url"],
                has_r2_media=bool(row["has_r2_media"]),
                snippet=row["snippet"],
                parent_content=row["parent_content"],
                citation_label=row["citation_label"],
                start_second=row["start_second"],
                rrf_score=float(row["rrf_score"]),
                cosine_sim=float(row["cosine_sim"]),
                mirror_drive_acl=bool(row["mirror_drive_acl"]),
            )
            for row in rows
            if allowed_id_set is None or row["document_id"] in allowed_id_set
        ]
        return results_pg[:top_k]

    # Fallback equivalente para SQLite em testes unitários (aplica a mesma trava ACL)
    stmt = (
        select(DocumentChunk, Document, DriveFolder)
        .join(Document, Document.id == DocumentChunk.document_id)
        .join(DriveFolder, DriveFolder.id == Document.folder_id)
        .where(
            Document.ingestion_status == "indexed",
            DriveFolder.sync_enabled.is_(True),
        )
    )
    all_rows = (await db.execute(stmt)).all()
    if not all_rows:
        return []

    members_rows = (await db.execute(select(DriveFolderMember))).scalars().all()
    folder_members: dict[UUID, set[str]] = {}
    for m in members_rows:
        folder_members.setdefault(m.folder_id, set()).add(m.email.casefold())

    authorized: list[tuple[DocumentChunk, Document, DriveFolder]] = []
    for chunk, doc, folder in all_rows:
        if folder.mirror_drive_acl:
            allowed = effective_is_admin or user_email.casefold() in folder_members.get(folder.id, set())
        else:
            allowed = folder.min_access_level <= effective_level
        if allowed and (allowed_id_set is None or doc.id in allowed_id_set):
            authorized.append((chunk, doc, folder))

    if not authorized:
        return []

    query_tokens = set(re.findall(r"\w+", expanded_query.lower())) - {"or", "and"}
    scored_vec: list[tuple[UUID, float]] = []
    scored_lex: list[tuple[UUID, float]] = []
    by_id: dict[UUID, tuple[DocumentChunk, Document, DriveFolder, float]] = {}

    for chunk, doc, folder in authorized:
        emb = list(chunk.embedding) if chunk.embedding is not None else []
        cos = _cosine_similarity(query_embedding, emb)
        scored_vec.append((chunk.id, cos))

        chunk_tokens = set(re.findall(r"\w+", chunk.content.lower()))
        overlap = len(query_tokens & chunk_tokens)
        if overlap > 0:
            scored_lex.append((chunk.id, float(overlap)))
        by_id[chunk.id] = (chunk, doc, folder, cos)

    scored_vec.sort(key=lambda x: x[1], reverse=True)
    scored_lex.sort(key=lambda x: x[1], reverse=True)

    vec_ranks = {cid: idx + 1 for idx, (cid, _) in enumerate(scored_vec[:25])}
    lex_ranks = {cid: idx + 1 for idx, (cid, _) in enumerate(scored_lex[:25])}

    results: list[RetrievedChunk] = []
    for cid in set(vec_ranks) | set(lex_ranks):
        chunk, doc, folder, cos = by_id[cid]
        rrf = (1.0 / (60 + vec_ranks[cid]) if cid in vec_ranks else 0.0) + (
            1.0 / (60 + lex_ranks[cid]) if cid in lex_ranks else 0.0
        )
        results.append(
            RetrievedChunk(
                chunk_id=chunk.id,
                document_id=doc.id,
                title=doc.title,
                folder_name=folder.name,
                doc_year=doc.doc_year,
                authority_weight=doc.authority_weight,
                mime_type=doc.mime_type,
                drive_web_url=doc.drive_web_url,
                has_r2_media=doc.r2_object_key is not None,
                snippet=chunk.content,
                parent_content=chunk.parent_content,
                citation_label=chunk.citation_label,
                start_second=chunk.start_second,
                rrf_score=rrf,
                cosine_sim=cos,
                mirror_drive_acl=folder.mirror_drive_acl,
            )
        )

    results.sort(
        key=lambda r: r.rrf_score * (1.0 + (r.authority_weight - 1) * 0.12),
        reverse=True,
    )
    return results[:top_k]
