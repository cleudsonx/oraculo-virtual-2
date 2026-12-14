from __future__ import annotations

import hmac

from fastapi import APIRouter, Depends, Header, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings, get_settings
from app.db.models import DriveFolder
from app.db.session import get_db
from app.services.ingestion import sync_drive_folder

router = APIRouter(prefix="/v1", tags=["webhooks"])


@router.post("/webhooks/drive", status_code=status.HTTP_202_ACCEPTED)
async def receive_drive_webhook(
    response: Response,
    channel_token: str | None = Header(default=None, alias="X-Goog-Channel-Token"),
    settings: Settings = Depends(get_settings),  # noqa: B008
) -> dict[str, bool]:
    expected_token = settings.GOOGLE_DRIVE_WEBHOOK_SECRET
    if not expected_token:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="O webhook do Google Drive não está configurado.",
        )
    if channel_token is None or not hmac.compare_digest(
        channel_token.encode("utf-8"),
        expected_token.encode("utf-8"),
    ):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Token do webhook inválido.")
    response.headers["X-Goog-Accept"] = "received"
    return {"accepted": True}


@router.post("/internal/sync-all")
async def internal_cron_sync_all(
    worker_secret: str | None = Header(default=None, alias="X-Worker-Secret"),
    settings: Settings = Depends(get_settings),  # noqa: B008
    db: AsyncSession = Depends(get_db),
) -> dict:
    expected = settings.WORKER_AUTH_SECRET
    if not expected:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="WORKER_AUTH_SECRET não configurado.",
        )
    if worker_secret is None or not hmac.compare_digest(
        worker_secret.encode("utf-8"),
        expected.encode("utf-8"),
    ):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Segredo inválido.")

    folders = (
        await db.execute(
            select(DriveFolder).where(DriveFolder.sync_enabled.is_(True)).order_by(DriveFolder.name.asc())
        )
    ).scalars().all()

    results = []
    for folder in folders:
        if folder.drive_folder_id.startswith("local:"):
            continue
        try:
            res = await sync_drive_folder(db=db, folder=folder, settings=settings)
            results.append(res)
        except Exception as exc:
            results.append({"folder_id": str(folder.id), "folder_name": folder.name, "error": str(exc)})

    return {"synced_folders": len(results), "results": results}
