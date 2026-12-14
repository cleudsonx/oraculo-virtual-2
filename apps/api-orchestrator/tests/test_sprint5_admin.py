import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import AuditLog, Role, SemanticCache, User


async def _create_admin(db: AsyncSession, email: str = "admin@exemplo.com") -> dict[str, str]:
    admin_role = (await db.execute(select(Role).where(Role.slug == "admin"))).scalar_one()
    db.add(
        User(
            firebase_uid="uid-admin-s5",
            email=email,
            full_name="Admin S5",
            role_id=admin_role.id,
            status="active",
        )
    )
    await db.commit()
    return {"Authorization": f"Bearer test:uid-admin-s5:{email}"}


@pytest.mark.asyncio
async def test_non_admin_and_impersonating_admin_blocked_403(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    resp_user = await client.get(
        "/v1/admin/users",
        headers={"Authorization": "Bearer test:uid-comum:comum@exemplo.com"},
    )
    assert resp_user.status_code == 403

    admin_headers = await _create_admin(db_session)
    resp_imp = await client.get(
        "/v1/admin/users",
        headers={**admin_headers, "X-Impersonate-Level": "30"},
    )
    assert resp_imp.status_code == 403


@pytest.mark.asyncio
async def test_admin_whitelist_and_access_request_approval(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    admin_headers = await _create_admin(db_session)

    # Whitelist de usuário
    wl_resp = await client.post(
        "/v1/admin/users/whitelist",
        headers=admin_headers,
        json={"email": "vip@exemplo.com", "full_name": "VIP", "role_slug": "coordenacao"},
    )
    assert wl_resp.status_code == 201
    assert wl_resp.json()["status"] == "whitelisted"

    # Usuário comum solicita elevação e admin aprova
    user_headers = {"Authorization": "Bearer test:uid-u1:aluno@exemplo.com"}
    req_resp = await client.post(
        "/v1/access-requests",
        headers=user_headers,
        json={"requested_role_slug": "estudante", "justification": "Pesquisa"},
    )
    assert req_resp.status_code == 201
    req_id = req_resp.json()["id"]

    rev_resp = await client.post(
        f"/v1/admin/access-requests/{req_id}/review",
        headers=admin_headers,
        json={"decision": "approved"},
    )
    assert rev_resp.status_code == 200
    assert rev_resp.json()["status"] == "approved"

    me_resp = await client.get("/v1/auth/me", headers=user_headers)
    assert me_resp.json()["role"]["slug"] == "estudante"


@pytest.mark.asyncio
async def test_admin_pin_semantic_cache_and_chat_hit(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    admin_headers = await _create_admin(db_session)

    pin_resp = await client.post(
        "/v1/admin/semantic-cache/pin",
        headers=admin_headers,
        json={
            "effective_level": 10,
            "rigor_mode": "canonical",
            "question_text": "Qual é o objetivo da reunião pública?",
            "answer_markdown": "GABARITO_FIXADO_PELO_ADMIN",
            "citations": [{"index": 1, "title": "Estatuto Oficial"}],
        },
    )
    assert pin_resp.status_code == 201
    assert pin_resp.json()["is_curated_pin"] is True

    # Usuário nível 10 recebe gabarito fixado via semantic_cache
    chat_resp = await client.post(
        "/v1/chat/stream",
        headers={"Authorization": "Bearer test:uid-g1:geral@exemplo.com"},
        json={
            "message": "Qual é o objetivo da reunião pública?",
            "rigor_mode": "canonical",
            "client_webgpu_ready": False,
        },
    )
    assert chat_resp.status_code == 200
    assert "GABARITO_FIXADO_PELO_ADMIN" in chat_resp.text
    assert '"engine_used": "semantic_cache"' in chat_resp.text

    pins = (await db_session.execute(select(SemanticCache).where(SemanticCache.is_curated_pin.is_(True)))).scalars().all()
    assert len(pins) == 1


@pytest.mark.asyncio
async def test_admin_drive_glossary_regression_and_whitelabel(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    admin_headers = await _create_admin(db_session)

    fld_resp = await client.post(
        "/v1/admin/drive/folders",
        headers=admin_headers,
        json={
            "drive_folder_id": "fld-adm-1",
            "name": "Documentos Oficiais",
            "min_access_level": 10,
            "authority_weight": 3,
        },
    )
    assert fld_resp.status_code == 201

    glo_resp = await client.post(
        "/v1/admin/glossary",
        headers=admin_headers,
        json={
            "canonical_term": "Passe",
            "variants": ["fluidoterapia"],
            "definition": "Auxílio fluídico.",
        },
    )
    assert glo_resp.status_code == 201

    reg_create = await client.post(
        "/v1/admin/regression",
        headers=admin_headers,
        json={
            "question": "O que é passe?",
            "expected_keywords": ["não encontrado"],
            "rigor_mode": "canonical",
        },
    )
    assert reg_create.status_code == 201

    reg_run = await client.post("/v1/admin/regression/run", headers=admin_headers)
    assert reg_run.status_code == 200
    assert reg_run.json()["ran"] == 1

    wl_resp = await client.put(
        "/v1/admin/settings/white-label",
        headers=admin_headers,
        json={
            "white_label": {
                "app_name": "Centro Luz IA",
                "subtitle": "Acervo Oficial",
                "primary_color": "#4f8cff",
                "accent_color": "#a855f7",
                "lgpd_notice": "Termo atualizado.",
            }
        },
    )
    assert wl_resp.status_code == 200

    pub_resp = await client.get("/v1/public/branding")
    assert pub_resp.json()["white_label"]["app_name"] == "Centro Luz IA"

    logs = (await db_session.execute(select(AuditLog))).scalars().all()
    assert len(logs) >= 4


@pytest.mark.asyncio
async def test_admin_drive_browse_patch_and_delete(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    non_admin_browse = await client.get(
        "/v1/admin/drive/browse",
        headers={"Authorization": "Bearer test:uid-u2:comum2@exemplo.com"},
    )
    assert non_admin_browse.status_code == 403

    admin_headers = await _create_admin(db_session, email="admin-drive@exemplo.com")

    browse_resp = await client.get("/v1/admin/drive/browse", headers=admin_headers)
    assert browse_resp.status_code == 200
    browse_data = browse_resp.json()
    assert browse_data["configured"] is True
    assert len(browse_data["folders"]) >= 3

    created = await client.post(
        "/v1/admin/drive/folders",
        headers=admin_headers,
        json={
            "drive_folder_id": browse_data["folders"][0]["id"],
            "name": browse_data["folders"][0]["name"],
            "min_access_level": 10,
            "authority_weight": 3,
        },
    )
    assert created.status_code == 201
    folder_uuid = created.json()["id"]

    list_resp = await client.get("/v1/admin/drive/folders", headers=admin_headers)
    assert list_resp.status_code == 200
    assert list_resp.json()["folders"][0]["doc_count"] == 0

    patch_resp = await client.patch(
        f"/v1/admin/drive/folders/{folder_uuid}",
        headers=admin_headers,
        json={"min_access_level": 30, "sync_enabled": False},
    )
    assert patch_resp.status_code == 200
    assert patch_resp.json()["min_access_level"] == 30
    assert patch_resp.json()["sync_enabled"] is False

    del_resp = await client.delete(f"/v1/admin/drive/folders/{folder_uuid}", headers=admin_headers)
    assert del_resp.status_code == 200
    assert del_resp.json()["ok"] is True

    after_del = await client.get("/v1/admin/drive/folders", headers=admin_headers)
    assert after_del.json()["folders"] == []
