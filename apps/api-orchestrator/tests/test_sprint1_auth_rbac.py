import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import AuditLog, Role, User


@pytest.mark.asyncio
async def test_public_branding_no_auth(client: AsyncClient) -> None:
    resp = await client.get("/v1/public/branding")
    assert resp.status_code == 200
    data = resp.json()
    assert data["white_label"]["app_name"] == "Acervo Vivo IA"
    assert "lgpd_notice" in data["white_label"]


@pytest.mark.asyncio
async def test_unauthenticated_blocked(client: AsyncClient) -> None:
    resp = await client.get("/v1/auth/me")
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_new_user_created_in_base_role_geral(client: AsyncClient) -> None:
    resp = await client.get(
        "/v1/auth/me",
        headers={"Authorization": "Bearer test:uid-1:novo@exemplo.com:Novo Usuario"},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["email"] == "novo@exemplo.com"
    assert data["role"]["slug"] == "geral"
    assert data["role"]["access_level"] == 10
    assert data["effective_level"] == 10
    assert data["effective_is_admin"] is False
    assert data["lgpd_accepted_at"] is None


@pytest.mark.asyncio
async def test_whitelisted_user_activates_with_assigned_role(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    coord_role = (await db_session.execute(select(Role).where(Role.slug == "coordenacao"))).scalar_one()
    db_session.add(
        User(
            firebase_uid=None,
            email="coord@exemplo.com",
            full_name="Coord Pré-cadastrado",
            role_id=coord_role.id,
            status="whitelisted",
        )
    )
    await db_session.commit()

    resp = await client.get(
        "/v1/auth/me",
        headers={"Authorization": "Bearer test:uid-coord:coord@exemplo.com"},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "active"
    assert data["role"]["slug"] == "coordenacao"
    assert data["effective_level"] == 30


@pytest.mark.asyncio
async def test_non_admin_impersonate_header_returns_403(client: AsyncClient) -> None:
    resp = await client.get(
        "/v1/auth/me",
        headers={
            "Authorization": "Bearer test:uid-2:comum@exemplo.com",
            "X-Impersonate-Level": "100",
        },
    )
    assert resp.status_code == 403


@pytest.mark.asyncio
async def test_admin_impersonate_level_is_audited_and_drops_admin_flag(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    admin_role = (await db_session.execute(select(Role).where(Role.slug == "admin"))).scalar_one()
    db_session.add(
        User(
            firebase_uid="uid-admin",
            email="admin@exemplo.com",
            full_name="Admin",
            role_id=admin_role.id,
            status="active",
        )
    )
    await db_session.commit()

    resp = await client.get(
        "/v1/auth/me",
        headers={
            "Authorization": "Bearer test:uid-admin:admin@exemplo.com",
            "X-Impersonate-Level": "20",
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["effective_level"] == 20
    assert data["effective_is_admin"] is False
    assert data["is_impersonating"] is True

    logs = (await db_session.execute(select(AuditLog).where(AuditLog.action == "impersonate_level"))).scalars().all()
    assert len(logs) == 1
    assert logs[0].target_ref == "20"


@pytest.mark.asyncio
async def test_lgpd_accept_and_access_request(client: AsyncClient) -> None:
    headers = {"Authorization": "Bearer test:uid-3:estudante@exemplo.com"}

    lgpd_resp = await client.post("/v1/auth/lgpd-accept", headers=headers)
    assert lgpd_resp.status_code == 200
    assert lgpd_resp.json()["ok"] is True
    assert lgpd_resp.json()["lgpd_accepted_at"] is not None

    req_resp = await client.post(
        "/v1/access-requests",
        headers=headers,
        json={"requested_role_slug": "estudante", "justification": "Aluno regular"},
    )
    assert req_resp.status_code == 201
    assert req_resp.json()["requested_role_slug"] == "estudante"
    assert req_resp.json()["status"] == "pending"

    dup_resp = await client.post(
        "/v1/access-requests",
        headers=headers,
        json={"requested_role_slug": "coordenacao"},
    )
    assert dup_resp.status_code == 409
