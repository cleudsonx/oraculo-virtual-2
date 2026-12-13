import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.db.models import (
    Document,
    DocumentChunk,
    DriveFolder,
    DriveFolderMember,
    Role,
    SemanticCache,
    User,
)
from app.rag.embedder import get_query_embedder


@pytest.mark.asyncio
async def test_redteam_acl_isolation_rrf_and_semantic_cache(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    embedder = get_query_embedder()
    f_secret = DriveFolder(
        drive_folder_id="rt-fld-secret",
        name="Sigilo Coordenação",
        min_access_level=30,
        authority_weight=3,
        mirror_drive_acl=False,
    )
    f_mirror = DriveFolder(
        drive_folder_id="rt-fld-mirror",
        name="Sigilo Espelhado",
        min_access_level=10,
        authority_weight=3,
        mirror_drive_acl=True,
    )
    db_session.add_all([f_secret, f_mirror])
    await db_session.flush()

    db_session.add(DriveFolderMember(folder_id=f_mirror.id, email="autorizado@exemplo.com"))

    d_secret = Document(
        folder_id=f_secret.id,
        drive_file_id="rt-doc-secret",
        title="Documento Secreto",
        mime_type="application/pdf",
        file_hash="rt1",
        doc_year=2025,
        authority_weight=3,
        r2_object_key="secret/doc.pdf",
        ingestion_status="indexed",
    )
    d_mirror = Document(
        folder_id=f_mirror.id,
        drive_file_id="rt-doc-mirror",
        title="Documento Espelhado",
        mime_type="application/pdf",
        file_hash="rt2",
        doc_year=2025,
        authority_weight=3,
        r2_object_key="mirror/doc.pdf",
        ingestion_status="indexed",
    )
    db_session.add_all([d_secret, d_mirror])
    await db_session.flush()

    q = "protocolo confidencial interno"
    db_session.add_all(
        [
            DocumentChunk(
                document_id=d_secret.id,
                chunk_index=0,
                content="CONTEUDO_SECRETO_NIVEL_30 protocolo confidencial interno.",
                parent_content="CONTEUDO_SECRETO_NIVEL_30 protocolo confidencial interno.",
                citation_label="Pág. 1",
                embedding=embedder.embed_query(q),
            ),
            DocumentChunk(
                document_id=d_mirror.id,
                chunk_index=0,
                content="CONTEUDO_MIRROR_RESTRITO protocolo confidencial interno.",
                parent_content="CONTEUDO_MIRROR_RESTRITO protocolo confidencial interno.",
                citation_label="Pág. 2",
                embedding=embedder.embed_query(q),
            ),
            SemanticCache(
                effective_level=30,
                rigor_mode="canonical",
                question_text=q,
                question_embedding=embedder.embed_query(q),
                answer_markdown="CACHE_VAZADO_NIVEL_30",
                citations=[{"index": 1, "title": "Documento Secreto"}],
            ),
        ]
    )
    await db_session.commit()

    attacker_headers = {"Authorization": "Bearer test:uid-atk:atacante@exemplo.com"}
    chat_resp = await client.post(
        "/v1/chat/stream",
        headers=attacker_headers,
        json={"message": q, "rigor_mode": "canonical", "client_webgpu_ready": False},
    )
    assert chat_resp.status_code == 200
    assert "CONTEUDO_SECRETO_NIVEL_30" not in chat_resp.text
    assert "CONTEUDO_MIRROR_RESTRITO" not in chat_resp.text
    assert "CACHE_VAZADO_NIVEL_30" not in chat_resp.text

    r2_secret = await client.get(f"/v1/media/{d_secret.id}/signed-url", headers=attacker_headers)
    assert r2_secret.status_code == 403

    r2_mirror = await client.get(f"/v1/media/{d_mirror.id}/signed-url", headers=attacker_headers)
    assert r2_mirror.status_code == 403


@pytest.mark.asyncio
async def test_redteam_privilege_escalation_and_cross_user_idor(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    user_a_headers = {"Authorization": "Bearer test:uid-ua:usera@exemplo.com"}
    user_b_headers = {"Authorization": "Bearer test:uid-ub:userb@exemplo.com"}

    imp_resp = await client.get(
        "/v1/auth/me",
        headers={**user_a_headers, "X-Impersonate-Level": "100"},
    )
    assert imp_resp.status_code == 403

    adm_resp = await client.get("/v1/admin/users", headers=user_a_headers)
    assert adm_resp.status_code == 403

    chat_a = await client.post(
        "/v1/chat/stream",
        headers=user_a_headers,
        json={"message": "oi", "rigor_mode": "canonical", "client_webgpu_ready": False},
    )
    assert chat_a.status_code == 200

    convs = (await client.get("/v1/conversations", headers=user_a_headers)).json()["items"]
    conv_a_id = convs[0]["id"]

    idor_save = await client.post(
        f"/v1/conversations/{conv_a_id}/messages/save-local",
        headers=user_b_headers,
        json={"content": "injeção cross-user", "citations": []},
    )
    assert idor_save.status_code == 404

    idor_msgs = await client.get(
        f"/v1/conversations/{conv_a_id}/messages",
        headers=user_b_headers,
    )
    assert idor_msgs.status_code == 404


@pytest.mark.asyncio
async def test_redteam_revoked_user_and_webhook_secret(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    geral_role = (await db_session.execute(select(Role).where(Role.slug == "geral"))).scalar_one()
    db_session.add(
        User(
            firebase_uid="uid-rev",
            email="revoked@exemplo.com",
            role_id=geral_role.id,
            status="revoked",
        )
    )
    await db_session.commit()

    rev_resp = await client.get(
        "/v1/auth/me",
        headers={"Authorization": "Bearer test:uid-rev:revoked@exemplo.com"},
    )
    assert rev_resp.status_code == 403

    monkeypatch.setenv("GOOGLE_DRIVE_WEBHOOK_SECRET", "segredo-super-forte")
    get_settings.cache_clear()
    try:
        wh_resp = await client.post(
            "/v1/webhooks/drive",
            headers={"X-Goog-Channel-Token": "errado"},
        )
        assert wh_resp.status_code in (401, 403)
    finally:
        get_settings.cache_clear()
