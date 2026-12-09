from __future__ import annotations

import asyncio
import base64
import io
from collections.abc import Awaitable, Callable, Iterable, Mapping
from dataclasses import dataclass
from typing import Any

from worker.config import WorkerSettings

DriveFileHandler = Callable[[Mapping[str, Any], bytes], Awaitable[None]]
DriveDeleteHandler = Callable[[str], Awaitable[None]]


@dataclass(frozen=True)
class DriveSyncResult:
    next_page_token: str
    processed_file_ids: tuple[str, ...]
    removed_file_ids: tuple[str, ...]
    duplicate_file_ids: tuple[str, ...]
    member_emails: tuple[str, ...]


def build_drive_service(settings: WorkerSettings) -> Any:
    encoded = settings.google_drive_credentials_json_b64
    if not encoded:
        raise RuntimeError("GOOGLE_DRIVE_CREDENTIALS_JSON_B64 não está configurada.")
    try:
        from google.oauth2 import service_account
        from googleapiclient.discovery import build
    except ImportError as exc:
        raise RuntimeError("Instale os extras [drive] do worker de ingestão.") from exc

    import json

    try:
        service_account_info = json.loads(base64.b64decode(encoded, validate=True))
    except (ValueError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ValueError("GOOGLE_DRIVE_CREDENTIALS_JSON_B64 não contém JSON válido.") from exc
    credentials = service_account.Credentials.from_service_account_info(
        service_account_info,
        scopes=["https://www.googleapis.com/auth/drive.readonly"],
    )
    return build("drive", "v3", credentials=credentials, cache_discovery=False)


def get_start_page_token(service: Any) -> str:
    result = service.changes().getStartPageToken().execute()
    token = result.get("startPageToken")
    if not token:
        raise RuntimeError("A API do Drive não retornou startPageToken.")
    return str(token)


def list_folder_files(service: Any, folder_drive_id: str) -> list[dict[str, Any]]:
    files: list[dict[str, Any]] = []
    page_token: str | None = None
    while True:
        response = (
            service.files()
            .list(
                q=f"'{folder_drive_id}' in parents and trashed = false",
                pageToken=page_token,
                pageSize=1000,
                spaces="drive",
                includeItemsFromAllDrives=True,
                supportsAllDrives=True,
                fields=(
                    "nextPageToken,files(id,name,mimeType,md5Checksum,modifiedTime,"
                    "webViewLink,parents,trashed)"
                ),
            )
            .execute()
        )
        files.extend(response.get("files", []))
        page_token = response.get("nextPageToken")
        if not page_token:
            break
    return files


def list_changes(service: Any, page_token: str) -> tuple[list[dict[str, Any]], str]:
    changes: list[dict[str, Any]] = []
    token = page_token
    new_start_token: str | None = None
    while True:
        response = (
            service.changes()
            .list(
                pageToken=token,
                pageSize=1000,
                spaces="drive",
                includeItemsFromAllDrives=True,
                supportsAllDrives=True,
                fields=(
                    "nextPageToken,newStartPageToken,"
                    "changes(fileId,removed,file(id,name,mimeType,md5Checksum,modifiedTime,"
                    "webViewLink,parents,trashed))"
                ),
            )
            .execute()
        )
        changes.extend(response.get("changes", []))
        token = response.get("nextPageToken", "")
        new_start_token = response.get("newStartPageToken") or new_start_token
        if not token:
            break
    next_token = token or new_start_token
    if not next_token:
        raise RuntimeError("A resposta do Drive não continha token de continuação.")
    return changes, str(next_token)


def deduplicate_by_md5(
    changes: Iterable[Mapping[str, Any]],
    existing_hashes: Iterable[str] = (),
) -> tuple[list[Mapping[str, Any]], list[str]]:
    known_hashes = set(existing_hashes)
    accepted: list[Mapping[str, Any]] = []
    duplicates: list[str] = []
    for change in changes:
        file_data = change.get("file") or {}
        file_id = str(change.get("fileId") or file_data.get("id") or "")
        if change.get("removed") or file_data.get("trashed") or not file_id:
            accepted.append(change)
            continue
        checksum = file_data.get("md5Checksum")
        if checksum and checksum in known_hashes:
            duplicates.append(file_id)
            continue
        if checksum:
            known_hashes.add(str(checksum))
        accepted.append(change)
    return accepted, duplicates


def download_file(service: Any, file_id: str) -> bytes:
    try:
        from googleapiclient.http import MediaIoBaseDownload
    except ImportError as exc:
        raise RuntimeError("Instale os extras [drive] do worker de ingestão.") from exc

    stream = io.BytesIO()
    downloader = MediaIoBaseDownload(stream, service.files().get_media(fileId=file_id))
    done = False
    while not done:
        _, done = downloader.next_chunk()
    return stream.getvalue()


def _list_member_emails(service: Any, folder_id: str) -> tuple[str, ...]:
    emails: set[str] = set()
    page_token: str | None = None
    while True:
        response = (
            service.permissions()
            .list(
                fileId=folder_id,
                pageToken=page_token,
                fields="nextPageToken,permissions(type,emailAddress,deleted)",
                supportsAllDrives=True,
            )
            .execute()
        )
        for permission in response.get("permissions", []):
            email = permission.get("emailAddress")
            if email and not permission.get("deleted"):
                emails.add(str(email).strip().lower())
        page_token = response.get("nextPageToken")
        if not page_token:
            break
    return tuple(sorted(emails))


async def sync_incremental(
    service: Any,
    folder_drive_id: str,
    page_token: str,
    on_file: DriveFileHandler,
    on_delete: DriveDeleteHandler,
    known_file_ids: Iterable[str] = (),
    existing_hashes: Iterable[str] = (),
    mirror_acl: bool = False,
) -> DriveSyncResult:
    changes, next_token = await asyncio.to_thread(list_changes, service, page_token)
    known_ids = set(known_file_ids)
    folder_changes: list[Mapping[str, Any]] = []
    removed_ids: list[str] = []

    for change in changes:
        file_id = str(change.get("fileId") or "")
        file_data = change.get("file") or {}
        removed = (
            change.get("removed")
            or file_data.get("trashed")
            or (file_id in known_ids and folder_drive_id not in (file_data.get("parents") or []))
        )
        if removed:
            if file_id in known_ids:
                await on_delete(file_id)
                removed_ids.append(file_id)
            continue
        if (
            folder_drive_id in (file_data.get("parents") or [])
            and file_data.get("mimeType") != "application/vnd.google-apps.folder"
        ):
            folder_changes.append(change)

    accepted, duplicate_ids = deduplicate_by_md5(folder_changes, existing_hashes)
    processed_ids: list[str] = []
    for change in accepted:
        file_data = change.get("file") or {}
        file_id = str(change.get("fileId") or file_data.get("id") or "")
        if not file_id:
            continue
        content = await asyncio.to_thread(download_file, service, file_id)
        await on_file(file_data, content)
        processed_ids.append(file_id)

    members: tuple[str, ...] = ()
    if mirror_acl:
        members = await asyncio.to_thread(_list_member_emails, service, folder_drive_id)

    return DriveSyncResult(
        next_page_token=next_token,
        processed_file_ids=tuple(processed_ids),
        removed_file_ids=tuple(removed_ids),
        duplicate_file_ids=tuple(duplicate_ids),
        member_emails=members,
    )
