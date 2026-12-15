from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import AuthContext, get_current_auth
from app.db.models import Document, DriveFolder, DriveFolderMember
from app.db.session import get_db

router = APIRouter(prefix="/v1", tags=["sources"])


@router.get("/sources")
async def list_authorized_sources(
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Lista apenas documentos autorizados pela ACL do usuário para o painel Fontes."""
    rows = (
        await db.execute(
            select(Document, DriveFolder)
            .join(DriveFolder, DriveFolder.id == Document.folder_id)
            .where(
                Document.ingestion_status == "indexed",
                DriveFolder.sync_enabled.is_(True),
            )
            .order_by(Document.authority_weight.desc(), Document.title.asc())
        )
    ).all()

    user_email_lower = auth.user.email.casefold()
    members_rows = (
        await db.execute(
            select(DriveFolderMember).where(func.lower(DriveFolderMember.email) == user_email_lower)
        )
    ).scalars().all()
    allowed_mirror_folders = {m.folder_id for m in members_rows}

    items = []
    for doc, folder in rows:
        if folder.mirror_drive_acl:
            allowed = auth.effective_is_admin or folder.id in allowed_mirror_folders
        else:
            allowed = folder.min_access_level <= auth.effective_level

        if not allowed:
            continue

        guide = (doc.metadata_ or {}).get("source_guide") or {}
        items.append(
            {
                "id": str(doc.id),
                "title": doc.title,
                "folder_name": folder.name,
                "doc_year": doc.doc_year,
                "authority_weight": doc.authority_weight,
                "mime_type": doc.mime_type,
                "has_r2_media": doc.r2_object_key is not None,
                "summary_excerpt": guide.get("summary_excerpt"),
                "key_topics": guide.get("key_topics") or [],
            }
        )

    return {"items": items}
