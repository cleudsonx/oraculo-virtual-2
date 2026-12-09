from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import logging
import mimetypes
import re
import tempfile
from pathlib import Path
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine, create_async_engine

from worker.chunker import chunk_segments, generate_embeddings
from worker.config import WorkerSettings
from worker.drive_sync import (
    build_drive_service,
    download_file,
    get_start_page_token,
    list_folder_files,
    sync_incremental,
)
from worker.extractors import extract_file
from worker.graph_builder import extract_concepts, persist_document_concepts
from worker.r2_mirror import R2_MEDIA_SUFFIXES, upload_media

logger = logging.getLogger("worker.ingest_local")
SUPPORTED_SUFFIXES = {".pdf", ".docx", ".md", ".txt", *R2_MEDIA_SUFFIXES}


def sha256_file(path: str | Path) -> str:
    digest = hashlib.sha256()
    with Path(path).open("rb") as source:
        for block in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def local_drive_file_id(relative_path: str | Path) -> str:
    normalized_path = Path(relative_path).as_posix()
    path_hash = hashlib.sha256(normalized_path.encode("utf-8")).hexdigest()
    return f"local:{path_hash}"


def is_duplicate_content(file_hash: str, existing_hashes: set[str]) -> bool:
    return file_hash in existing_hashes


def _object_key(folder_id: UUID, file_hash: str, path: Path) -> str:
    return f"{folder_id}/{file_hash}{path.suffix.lower()}"


def _document_year(title: str) -> int | None:
    match = re.search(r"\b(?:19|20)\d{2}\b", title)
    return int(match.group()) if match else None


async def _ensure_local_folder(
    connection: AsyncConnection, folder_id: UUID, folder_name: str
) -> None:
    await connection.execute(
        text(
            """
            INSERT INTO drive_folders (id, drive_folder_id, name)
            VALUES (:id, :drive_folder_id, :name)
            ON CONFLICT (id) DO NOTHING
            """
        ),
        {
            "id": folder_id,
            "drive_folder_id": f"local:{folder_id}",
            "name": folder_name,
        },
    )


async def _ingest_file(
    engine: AsyncEngine,
    settings: WorkerSettings,
    path: Path,
    folder_id: UUID,
    drive_file_id: str,
    title: str,
    relative_path: str,
    drive_md5_checksum: str | None = None,
    drive_web_url: str | None = None,
) -> str:
    file_hash = sha256_file(path)
    extracted = extract_file(path, whisper_model=settings.whisper_model)
    if not extracted.segments:
        raise ValueError(f"Nenhum texto foi extraído de {title}.")

    chunks = chunk_segments(extracted.segments)
    vectors = generate_embeddings(
        (chunk.content for chunk in chunks),
        model_name=settings.embedding_model,
    )
    for chunk, vector in zip(chunks, vectors, strict=True):
        chunk.embedding = vector

    async with engine.begin() as connection:
        folder_result = await connection.execute(
            text(
                """
                SELECT authority_weight
                FROM drive_folders
                WHERE id = :folder_id AND sync_enabled = TRUE
                """
            ),
            {"folder_id": folder_id},
        )
        folder = folder_result.mappings().one_or_none()
        if folder is None:
            raise ValueError(f"Pasta de ingestão inexistente ou desativada: {folder_id}")

        same_file = (
            await connection.execute(
                text("SELECT file_hash FROM documents WHERE drive_file_id = :drive_file_id"),
                {"drive_file_id": drive_file_id},
            )
        ).scalar_one_or_none()
        if same_file == file_hash:
            return "unchanged"

        existing_hashes = set(
            (
                await connection.execute(
                    text(
                        """
                        SELECT file_hash FROM documents
                        WHERE folder_id = :folder_id
                          AND ingestion_status <> 'deleted'
                          AND drive_file_id <> :drive_file_id
                        """
                    ),
                    {"folder_id": folder_id, "drive_file_id": drive_file_id},
                )
            ).scalars()
        )
        if is_duplicate_content(file_hash, existing_hashes):
            return "duplicate"

        glossary = (
            await connection.execute(
                text(
                    """
                    SELECT canonical_term, variants, definition
                    FROM glossary_terms
                    WHERE active = TRUE
                    """
                )
            )
        ).mappings().all()
        concepts = extract_concepts(extracted.text, glossary)

        r2_object_key = None
        if path.suffix.lower() in R2_MEDIA_SUFFIXES:
            r2_object_key = _object_key(folder_id, file_hash, path)
            upload_media(path, r2_object_key, settings)

        mime_type = mimetypes.guess_type(title)[0] or "application/octet-stream"
        metadata = json.dumps(
            {
                "source": "drive" if not drive_file_id.startswith("local:") else "local",
                "relative_path": relative_path,
                "media_duration_seconds": extracted.duration_seconds,
                "drive_md5_checksum": drive_md5_checksum,
            },
            ensure_ascii=False,
        )
        document_id = (
            await connection.execute(
                text(
                    """
                    INSERT INTO documents (
                        folder_id, drive_file_id, title, mime_type, file_hash, doc_year,
                        authority_weight, r2_object_key, drive_web_url, media_duration_sec,
                        ingestion_status, metadata, updated_at
                    )
                    VALUES (
                        :folder_id, :drive_file_id, :title, :mime_type, :file_hash, :doc_year,
                        :authority_weight, :r2_object_key, :drive_web_url, :media_duration_sec,
                        'processing', CAST(:metadata AS jsonb), now()
                    )
                    ON CONFLICT (drive_file_id) DO UPDATE SET
                        folder_id = EXCLUDED.folder_id,
                        title = EXCLUDED.title,
                        mime_type = EXCLUDED.mime_type,
                        file_hash = EXCLUDED.file_hash,
                        doc_year = EXCLUDED.doc_year,
                        authority_weight = EXCLUDED.authority_weight,
                        r2_object_key = EXCLUDED.r2_object_key,
                        drive_web_url = EXCLUDED.drive_web_url,
                        media_duration_sec = EXCLUDED.media_duration_sec,
                        ingestion_status = 'processing',
                        error_message = NULL,
                        metadata = EXCLUDED.metadata,
                        updated_at = now()
                    RETURNING id
                    """
                ),
                {
                    "folder_id": folder_id,
                    "drive_file_id": drive_file_id,
                    "title": title,
                    "mime_type": mime_type,
                    "file_hash": file_hash,
                    "doc_year": _document_year(title),
                    "authority_weight": folder["authority_weight"],
                    "r2_object_key": r2_object_key,
                    "drive_web_url": drive_web_url,
                    "media_duration_sec": extracted.duration_seconds,
                    "metadata": metadata,
                },
            )
        ).scalar_one()

        await connection.execute(
            text("DELETE FROM document_chunks WHERE document_id = :document_id"),
            {"document_id": document_id},
        )
        await connection.execute(
            text("DELETE FROM graph_document_concepts WHERE document_id = :document_id"),
            {"document_id": document_id},
        )
        for chunk in chunks:
            if chunk.embedding is None:
                raise RuntimeError("Embedding não foi gerado para um chunk.")
            await connection.execute(
                text(
                    """
                    INSERT INTO document_chunks (
                        document_id, chunk_index, content, parent_content,
                        citation_label, start_second, embedding
                    )
                    VALUES (
                        :document_id, :chunk_index, :content, :parent_content,
                        :citation_label, :start_second, CAST(:embedding AS vector)
                    )
                    """
                ),
                {
                    "document_id": document_id,
                    "chunk_index": chunk.chunk_index,
                    "content": chunk.content,
                    "parent_content": chunk.parent_content,
                    "citation_label": chunk.citation_label,
                    "start_second": chunk.start_second,
                    "embedding": "[" + ",".join(map(str, chunk.embedding)) + "]",
                },
            )

        await persist_document_concepts(connection, document_id, concepts)
        await connection.execute(
            text(
                """
                UPDATE documents
                SET ingestion_status = 'indexed', updated_at = now()
                WHERE id = :document_id
                """
            ),
            {"document_id": document_id},
        )
    return "indexed"


async def ingest_local_folder(
    folder_path: str | Path,
    folder_id: UUID,
    settings: WorkerSettings | None = None,
) -> dict[str, int]:
    root = Path(folder_path).expanduser().resolve()
    if not root.is_dir():
        raise ValueError(f"A pasta local não existe: {root}")
    settings = settings or WorkerSettings.from_environment()
    engine = create_async_engine(settings.database_url, pool_pre_ping=True)
    counts = {"indexed": 0, "unchanged": 0, "duplicate": 0}
    try:
        async with engine.begin() as connection:
            await _ensure_local_folder(connection, folder_id, root.name)

        files = sorted(
            path
            for path in root.rglob("*")
            if path.is_file() and path.suffix.lower() in SUPPORTED_SUFFIXES
        )
        for path in files:
            relative_path = path.relative_to(root).as_posix()
            status = await _ingest_file(
                engine=engine,
                settings=settings,
                path=path,
                folder_id=folder_id,
                drive_file_id=local_drive_file_id(relative_path),
                title=path.name,
                relative_path=relative_path,
            )
            counts[status] += 1
            logger.info("%s: %s", status, relative_path)
    finally:
        await engine.dispose()
    return counts


async def sync_drive_folder(
    folder_id: UUID,
    settings: WorkerSettings | None = None,
) -> dict[str, int]:
    settings = settings or WorkerSettings.from_environment()
    engine = create_async_engine(settings.database_url, pool_pre_ping=True)
    try:
        async with engine.connect() as connection:
            folder_result = await connection.execute(
                text(
                    """
                    SELECT drive_folder_id, drive_page_token, mirror_drive_acl
                    FROM drive_folders
                    WHERE id = :folder_id AND sync_enabled = TRUE
                    """
                ),
                {"folder_id": folder_id},
            )
            folder = folder_result.mappings().one_or_none()
            if folder is None:
                raise ValueError(f"Pasta Drive inexistente ou desativada: {folder_id}")
            file_rows = (
                await connection.execute(
                    text(
                        """
                        SELECT drive_file_id, metadata->>'drive_md5_checksum' AS drive_md5_checksum
                        FROM documents
                        WHERE folder_id = :folder_id
                        """
                    ),
                    {"folder_id": folder_id},
                )
            ).mappings().all()

        known_ids = {row["drive_file_id"] for row in file_rows}
        known_hashes = {
            row["drive_md5_checksum"]
            for row in file_rows
            if row["drive_md5_checksum"]
        }
        service = build_drive_service(settings)

        async def on_file(file_data: dict[str, Any], content: bytes) -> None:
            title = str(file_data.get("name") or file_data["id"])
            suffix = Path(title).suffix or mimetypes.guess_extension(
                str(file_data.get("mimeType") or "")
            )
            with tempfile.TemporaryDirectory(prefix="acervo-drive-") as temporary_dir:
                temporary_path = Path(temporary_dir) / f"drive-file{suffix or '.bin'}"
                temporary_path.write_bytes(content)
                await _ingest_file(
                    engine=engine,
                    settings=settings,
                    path=temporary_path,
                    folder_id=folder_id,
                    drive_file_id=str(file_data["id"]),
                    title=title,
                    relative_path=title,
                    drive_md5_checksum=file_data.get("md5Checksum"),
                    drive_web_url=file_data.get("webViewLink"),
                )

        async def on_delete(file_id: str) -> None:
            async with engine.begin() as connection:
                await connection.execute(
                    text(
                        """
                        UPDATE documents
                        SET ingestion_status = 'deleted', updated_at = now()
                        WHERE folder_id = :folder_id AND drive_file_id = :drive_file_id
                        """
                    ),
                    {"folder_id": folder_id, "drive_file_id": file_id},
                )

        page_token = folder["drive_page_token"]
        initial_file_ids: set[str] = set()
        initial_hashes: set[str] = set()
        initial_files: list[dict[str, Any]] = []
        if not page_token:
            page_token = await asyncio.to_thread(get_start_page_token, service)
            initial_files = await asyncio.to_thread(
                list_folder_files,
                service,
                folder["drive_folder_id"],
            )
            for file_data in initial_files:
                if file_data.get("mimeType") == "application/vnd.google-apps.folder":
                    continue
                file_id = str(file_data.get("id") or "")
                if not file_id:
                    continue
                checksum = file_data.get("md5Checksum")
                if checksum and checksum in known_hashes.union(initial_hashes):
                    continue
                await on_file(file_data, await asyncio.to_thread(download_file, service, file_id))
                initial_file_ids.add(file_id)
                if checksum:
                    initial_hashes.add(str(checksum))
            known_ids.update(initial_file_ids)
            known_hashes.update(initial_hashes)

        sync_result = await sync_incremental(
            service=service,
            folder_drive_id=folder["drive_folder_id"],
            page_token=page_token,
            on_file=on_file,
            on_delete=on_delete,
            known_file_ids=known_ids,
            existing_hashes=known_hashes,
            mirror_acl=folder["mirror_drive_acl"],
        )
        async with engine.begin() as connection:
            await connection.execute(
                text(
                    "UPDATE drive_folders SET drive_page_token = :page_token, last_synced_at = now() "
                    "WHERE id = :folder_id"
                ),
                {"page_token": sync_result.next_page_token, "folder_id": folder_id},
            )
            if folder["mirror_drive_acl"]:
                await connection.execute(
                    text("DELETE FROM drive_folder_members WHERE folder_id = :folder_id"),
                    {"folder_id": folder_id},
                )
                for email in sync_result.member_emails:
                    await connection.execute(
                        text(
                            """
                            INSERT INTO drive_folder_members (folder_id, email)
                            VALUES (:folder_id, :email)
                            ON CONFLICT (folder_id, email) DO UPDATE SET synced_at = now()
                            """
                        ),
                        {"folder_id": folder_id, "email": email},
                    )
        return {
            "indexed": len(sync_result.processed_file_ids),
            "initially_processed": len(initial_file_ids),
            "deleted": len(sync_result.removed_file_ids),
            "duplicate": len(sync_result.duplicate_file_ids) + len(initial_files) - len(initial_file_ids)
            if not folder["drive_page_token"]
            else len(sync_result.duplicate_file_ids),
        }
    finally:
        await engine.dispose()


async def _run(args: argparse.Namespace) -> None:
    folder_id = UUID(args.folder_id)
    if args.drive_sync:
        result = await sync_drive_folder(folder_id)
    else:
        result = await ingest_local_folder(args.folder_path, folder_id)
    logger.info("Ingestão concluída: %s", result)


def main() -> None:
    parser = argparse.ArgumentParser(description="Ingere documentos locais ou sincroniza uma pasta do Drive.")
    parser.add_argument("--folder-id", required=True, help="UUID da pasta em drive_folders.")
    parser.add_argument("--folder-path", help="Pasta local para ingestão recursiva.")
    parser.add_argument(
        "--drive-sync",
        action="store_true",
        help="Sincroniza incrementalmente a pasta Drive identificada por --folder-id.",
    )
    args = parser.parse_args()
    if args.drive_sync == bool(args.folder_path):
        parser.error("Use --folder-path para ingestão local ou --drive-sync para sincronização do Drive.")
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    asyncio.run(_run(args))


if __name__ == "__main__":
    main()
