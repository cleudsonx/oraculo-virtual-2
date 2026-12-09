from __future__ import annotations

import hmac

from fastapi import APIRouter, Depends, Header, HTTPException, Response, status

from app.config import Settings, get_settings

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
