import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1 import media
from app.config import Settings, get_settings
from app.db.models import Document, DriveFolder, Role, User
from app.main import app


@pytest.mark.asyncio
async def test_signed_url_rejects_user_below_folder_access_level(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    role = (await db_session.execute(select(Role).where(Role.slug == "geral"))).scalar_one()
    user = User(
        firebase_uid="media-user",
        email="media-user@example.com",
        role_id=role.id,
        status="active",
    )
    folder = DriveFolder(
        drive_folder_id="drive-folder-private",
        name="Restrita",
        min_access_level=20,
    )
    db_session.add_all([user, folder])
    await db_session.flush()
    document = Document(
        folder_id=folder.id,
        drive_file_id="drive-file-private",
        title="restrito.pdf",
        mime_type="application/pdf",
        file_hash="hash-private",
        authority_weight=2,
        r2_object_key="restricted/document.pdf",
        ingestion_status="indexed",
    )
    db_session.add(document)
    await db_session.commit()

    response = await client.get(
        f"/v1/media/{document.id}/signed-url",
        headers={"Authorization": "Bearer test:media-user:media-user@example.com"},
    )

    assert response.status_code == 403


@pytest.mark.asyncio
async def test_signed_url_uses_15_minute_ttl_for_authorized_user(
    client: AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    role = (await db_session.execute(select(Role).where(Role.slug == "geral"))).scalar_one()
    user = User(
        firebase_uid="media-user-authorized",
        email="authorized@example.com",
        role_id=role.id,
        status="active",
    )
    folder = DriveFolder(
        drive_folder_id="drive-folder-public",
        name="Geral",
        min_access_level=10,
    )
    db_session.add_all([user, folder])
    await db_session.flush()
    document = Document(
        folder_id=folder.id,
        drive_file_id="drive-file-public",
        title="publico.pdf",
        mime_type="application/pdf",
        file_hash="hash-public",
        authority_weight=2,
        r2_object_key="public/document.pdf",
        ingestion_status="indexed",
    )
    db_session.add(document)
    await db_session.commit()

    class FakeS3:
        def generate_presigned_url(self, operation: str, Params: dict, ExpiresIn: int) -> str:
            assert operation == "get_object"
            assert Params == {"Bucket": "acervo-vivo-media", "Key": "public/document.pdf"}
            assert ExpiresIn == 900
            return "https://r2.example/signed"

    monkeypatch.setattr(media, "create_r2_client", lambda settings: FakeS3())
    response = await client.get(
        f"/v1/media/{document.id}/signed-url",
        headers={"Authorization": "Bearer test:media-user-authorized:authorized@example.com"},
    )

    assert response.status_code == 200
    assert response.json()["expires_in"] == 900
    assert response.json()["url"] == "https://r2.example/signed"


@pytest.mark.asyncio
async def test_drive_webhook_requires_matching_channel_token(client: AsyncClient) -> None:
    app_settings = Settings(GOOGLE_DRIVE_WEBHOOK_SECRET="expected-token")
    app.dependency_overrides[get_settings] = lambda: app_settings

    rejected = await client.post(
        "/v1/webhooks/drive",
        headers={"X-Goog-Channel-Token": "incorrect-token"},
    )
    accepted = await client.post(
        "/v1/webhooks/drive",
        headers={"X-Goog-Channel-Token": "expected-token"},
    )

    assert rejected.status_code == 403
    assert accepted.status_code == 202
    assert accepted.headers["X-Goog-Accept"] == "received"
