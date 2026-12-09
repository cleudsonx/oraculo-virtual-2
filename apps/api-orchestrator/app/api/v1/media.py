from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings, get_settings
from app.core.security import AuthContext, get_current_auth
from app.db.models import Document, DriveFolder, DriveFolderMember
from app.db.session import get_db

router = APIRouter(prefix="/v1", tags=["media"])
SIGNED_URL_TTL_SECONDS = 900


def create_r2_client(settings: Settings) -> Any:
    if not settings.R2_ACCOUNT_ID or not settings.R2_ACCESS_KEY_ID or not settings.R2_SECRET_ACCESS_KEY:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="O armazenamento de mídia não está configurado.",
        )
    try:
        import boto3
    except ImportError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="O cliente Cloudflare R2 não está instalado.",
        ) from exc

    from botocore.exceptions import BotoCoreError

    try:
        return boto3.client(
            "s3",
            endpoint_url=f"https://{settings.R2_ACCOUNT_ID}.r2.cloudflarestorage.com",
            aws_access_key_id=settings.R2_ACCESS_KEY_ID,
            aws_secret_access_key=settings.R2_SECRET_ACCESS_KEY,
            region_name="auto",
        )
    except BotoCoreError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Não foi possível inicializar o armazenamento de mídia.",
        ) from exc


def _has_folder_access(
    folder: DriveFolder,
    auth: AuthContext,
    member_emails: set[str],
) -> bool:
    if folder.mirror_drive_acl:
        return auth.effective_is_admin or auth.user.email.casefold() in member_emails
    return folder.min_access_level <= auth.effective_level


@router.get("/media/{document_id}/signed-url")
async def get_media_signed_url(
    document_id: UUID,
    auth: AuthContext = Depends(get_current_auth),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
) -> dict[str, Any]:
    result = await db.execute(
        select(Document, DriveFolder)
        .join(DriveFolder, DriveFolder.id == Document.folder_id)
        .where(Document.id == document_id)
    )
    row = result.one_or_none()
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Mídia não encontrada.")
    document, folder = row
    if not folder.sync_enabled or document.ingestion_status != "indexed" or not document.r2_object_key:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Mídia não encontrada.")

    member_emails: set[str] = set()
    if folder.mirror_drive_acl and not auth.effective_is_admin:
        members = await db.execute(
            select(DriveFolderMember.email).where(
                DriveFolderMember.folder_id == folder.id,
                func.lower(DriveFolderMember.email) == auth.user.email.casefold(),
            )
        )
        member_emails = {email.casefold() for email in members.scalars()}
    if not _has_folder_access(folder, auth, member_emails):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Acesso à mídia não autorizado.")

    client = create_r2_client(settings)
    from botocore.exceptions import BotoCoreError, ClientError

    try:
        url = client.generate_presigned_url(
            "get_object",
            Params={"Bucket": settings.R2_BUCKET_NAME, "Key": document.r2_object_key},
            ExpiresIn=SIGNED_URL_TTL_SECONDS,
        )
    except (BotoCoreError, ClientError) as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Não foi possível gerar a URL temporária da mídia.",
        ) from exc
    return {
        "document_id": str(document.id),
        "url": url,
        "expires_in": SIGNED_URL_TTL_SECONDS,
    }
