import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.db.models import DocumentChunk, DriveFolder, Role, User
from app.services.ingestion import normalize_drive_folder_ref


def test_normalize_drive_folder_ref_extracts_id_and_resource_key() -> None:
    fid, rk = normalize_drive_folder_ref(
        "https://drive.google.com/drive/folders/0B-uqxCaPfJ3GT2ZWTTFBV1RWeVk?resourcekey=0-IA1AtyXJjQkbqIaSFG-lCg"
    )
    assert fid == "0B-uqxCaPfJ3GT2ZWTTFBV1RWeVk"
    assert rk == "0-IA1AtyXJjQkbqIaSFG-lCg"

    fid2, rk2 = normalize_drive_folder_ref("1r2UetcVWE1rnGAUya98aCjEWE_pT_5AT")
    assert fid2 == "1r2UetcVWE1rnGAUya98aCjEWE_pT_5AT"
    assert rk2 is None


@pytest.mark.asyncio
async def test_admin_sync_upload_and_internal_cron(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    admin_role = (await db_session.execute(select(Role).where(Role.slug == "admin"))).scalar_one()
    db_session.add(
        User(
            firebase_uid="uid-adm-ingest",
            email="adm-ingest@exemplo.com",
            role_id=admin_role.id,
            status="active",
        )
    )
    await db_session.commit()
    admin_headers = {"Authorization": "Bearer test:uid-adm-ingest:adm-ingest@exemplo.com"}

    # Cria pasta colando URL completa com resourcekey
    created = await client.post(
        "/v1/admin/drive/folders",
        headers=admin_headers,
        json={
            "drive_folder_id": "https://drive.google.com/drive/folders/0B-test-id?resourcekey=0-rk123",
            "name": "Vale Acervo",
            "min_access_level": 10,
            "authority_weight": 3,
        },
    )
    assert created.status_code == 201
    folder_uuid = created.json()["id"]
    assert created.json()["drive_folder_id"] == "0B-test-id"

    folder_row = (await db_session.execute(select(DriveFolder))).scalar_one()
    assert folder_row.resource_key == "0-rk123"

    # Sync em 1 clique
    sync_resp = await client.post(f"/v1/admin/drive/folders/{folder_uuid}/sync", headers=admin_headers)
    assert sync_resp.status_code == 200
    assert sync_resp.json()["indexed"] == 1

    # Upload direto + deduplicação por hash
    up_resp = await client.post(
        f"/v1/admin/drive/folders/{folder_uuid}/upload",
        headers=admin_headers,
        files={"file": ("apostila_2024.md", b"# Capitulo 1\nEstudo doutrinario detalhado.", "text/markdown")},
    )
    assert up_resp.status_code == 201
    assert up_resp.json()["status"] == "indexed"
    assert up_resp.json()["chunks"] >= 1

    dup_resp = await client.post(
        f"/v1/admin/drive/folders/{folder_uuid}/upload",
        headers=admin_headers,
        files={"file": ("apostila_2024.md", b"# Capitulo 1\nEstudo doutrinario detalhado.", "text/markdown")},
    )
    assert dup_resp.status_code == 201
    assert dup_resp.json()["status"] == "skipped"

    chunks = (await db_session.execute(select(DocumentChunk))).scalars().all()
    assert len(chunks) >= 2

    # Cron interno (/v1/internal/sync-all)
    monkeypatch.setenv("WORKER_AUTH_SECRET", "cron-secret-123")
    get_settings.cache_clear()
    try:
        bad_cron = await client.post("/v1/internal/sync-all", headers={"X-Worker-Secret": "wrong"})
        assert bad_cron.status_code == 403

        ok_cron = await client.post("/v1/internal/sync-all", headers={"X-Worker-Secret": "cron-secret-123"})
        assert ok_cron.status_code == 200
        assert ok_cron.json()["synced_folders"] == 1
    finally:
        get_settings.cache_clear()
