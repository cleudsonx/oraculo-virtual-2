from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import AuthContext, get_current_auth
from app.db.models import (
    Document,
    DriveFolder,
    DriveFolderMember,
    GraphConcept,
    GraphDocumentConcept,
    GraphEdge,
)
from app.db.session import get_db

router = APIRouter(prefix="/v1", tags=["graph"])


@router.get("/graph")
async def get_knowledge_graph(
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> dict:
    docs_rows = (
        await db.execute(
            select(Document, DriveFolder)
            .join(DriveFolder, DriveFolder.id == Document.folder_id)
            .where(Document.ingestion_status == "indexed", DriveFolder.sync_enabled.is_(True))
        )
    ).all()

    user_email_lower = auth.user.email.casefold()
    members_rows = (
        await db.execute(
            select(DriveFolderMember).where(func.lower(DriveFolderMember.email) == user_email_lower)
        )
    ).scalars().all()
    allowed_mirror_folders = {m.folder_id for m in members_rows}

    authorized_doc_ids: set[UUID] = set()
    for doc, folder in docs_rows:
        if folder.mirror_drive_acl:
            allowed = auth.effective_is_admin or folder.id in allowed_mirror_folders
        else:
            allowed = folder.min_access_level <= auth.effective_level
        if allowed:
            authorized_doc_ids.add(doc.id)

    if not authorized_doc_ids:
        return {"nodes": [], "edges": []}

    gdc_rows = (
        await db.execute(
            select(GraphDocumentConcept).where(GraphDocumentConcept.document_id.in_(authorized_doc_ids))
        )
    ).scalars().all()

    authorized_concept_ids = {r.concept_id for r in gdc_rows}
    if not authorized_concept_ids:
        return {"nodes": [], "edges": []}

    concept_docs: dict[UUID, list[str]] = {}
    for r in gdc_rows:
        concept_docs.setdefault(r.concept_id, []).append(str(r.document_id))

    concepts = (
        await db.execute(select(GraphConcept).where(GraphConcept.id.in_(authorized_concept_ids)))
    ).scalars().all()

    edges = (
        await db.execute(
            select(GraphEdge).where(
                GraphEdge.source_concept_id.in_(authorized_concept_ids),
                GraphEdge.target_concept_id.in_(authorized_concept_ids),
            )
        )
    ).scalars().all()

    return {
        "nodes": [
            {
                "id": str(c.id),
                "name": c.name,
                "category": c.category,
                "summary": c.summary,
                "document_ids": concept_docs.get(c.id, []),
            }
            for c in concepts
        ],
        "edges": [
            {
                "source": str(e.source_concept_id),
                "target": str(e.target_concept_id),
                "weight": e.cooccurrence_weight,
            }
            for e in edges
        ],
    }
