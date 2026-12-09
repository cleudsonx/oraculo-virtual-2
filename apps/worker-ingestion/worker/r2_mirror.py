from __future__ import annotations

import mimetypes
from pathlib import Path
from typing import Any

from worker.config import WorkerSettings

R2_MEDIA_SUFFIXES = {".pdf", ".mp3", ".m4a", ".wav", ".ogg"}


def build_r2_client(settings: WorkerSettings | Any) -> Any:
    if not settings.r2_account_id or not settings.r2_access_key_id or not settings.r2_secret_access_key:
        raise RuntimeError("Credenciais R2 incompletas: configure R2_ACCOUNT_ID e as chaves de acesso.")
    try:
        import boto3
    except ImportError as exc:
        raise RuntimeError("Instale boto3 para espelhar mídia no Cloudflare R2.") from exc

    return boto3.client(
        "s3",
        endpoint_url=f"https://{settings.r2_account_id}.r2.cloudflarestorage.com",
        aws_access_key_id=settings.r2_access_key_id,
        aws_secret_access_key=settings.r2_secret_access_key,
        region_name="auto",
    )


def upload_media(
    path: str | Path,
    object_key: str,
    settings: WorkerSettings | Any,
    client: Any | None = None,
) -> str:
    file_path = Path(path)
    if file_path.suffix.lower() not in R2_MEDIA_SUFFIXES:
        raise ValueError(f"Tipo de mídia não espelhado no R2: {file_path.suffix}")
    s3 = client or build_r2_client(settings)
    content_type = mimetypes.guess_type(file_path.name)[0] or "application/octet-stream"
    s3.upload_file(
        str(file_path),
        settings.r2_bucket_name,
        object_key,
        ExtraArgs={"ContentType": content_type},
    )
    return object_key
