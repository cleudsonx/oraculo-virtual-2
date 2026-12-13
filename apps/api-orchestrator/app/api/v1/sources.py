from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends
from sqlalchemy import select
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

    members_rows = (await db.execute(select(DriveFolderMember))).scalars().all()
    folder_members: dict[UUID, set[str]] = {}
    for m in members_rows:
        folder_members.setdefault(m.folder_id, set()).add(m.email.casefold())

    items = []
    for doc, folder in rows:
        if folder.mirror_drive_acl:
            allowed = auth.effective_is_admin or auth.user.email.casefold() in folder_members.get(folder.id, set())
        else:
            allowed = folder.min_access_level <= auth.effective_level

        if not allowed:
            continue

        items.append(
            {
                "id": str(doc.id),
                "title": doc.title,
                "folder_name": folder.name,
                "doc_year": doc.doc_year,
                "authority_weight": doc.authority_weight,
                "mime_type": doc.mime_type,
                "has_r2_media": doc.r2_object_key is not None,
            }
        )

    return {"items": items}
