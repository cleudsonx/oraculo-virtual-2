import os

os.environ["ENV"] = "test"

from collections.abc import AsyncGenerator

import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from pgvector.sqlalchemy import Vector
from sqlalchemy.dialects.postgresql import TSVECTOR
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.ext.compiler import compiles

from app.config import get_settings
from app.db.models import Base, Role, SystemSetting
from app.db.session import get_db
from app.main import app


@compiles(Vector, "sqlite")
def _compile_vector_sqlite(type_, compiler, **kw):
    return "BLOB"


@compiles(TSVECTOR, "sqlite")
def _compile_tsvector_sqlite(type_, compiler, **kw):
    return "TEXT"


@pytest_asyncio.fixture
async def db_session() -> AsyncGenerator[AsyncSession, None]:
    engine = create_async_engine("sqlite+aiosqlite:///:memory:", echo=False)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        session.add_all(
            [
                Role(slug="geral", label="Visitante / Geral", access_level=10, daily_extractive_cap=100, daily_workers_ai_cap=10, is_admin=False),
                Role(slug="estudante", label="Estudante / Pesquisador", access_level=20, daily_extractive_cap=250, daily_workers_ai_cap=25, is_admin=False),
                Role(slug="coordenacao", label="Coordenação / Instrutor", access_level=30, daily_extractive_cap=500, daily_workers_ai_cap=50, is_admin=False),
                Role(slug="admin", label="Administrador", access_level=100, daily_extractive_cap=9999, daily_workers_ai_cap=500, is_admin=True),
                SystemSetting(
                    key="white_label",
                    value={
                        "app_name": "Acervo Vivo IA",
                        "subtitle": "Inteligência Doutrinária",
                        "primary_color": "#4f8cff",
                        "accent_color": "#a855f7",
                        "lgpd_notice": "Termo LGPD de teste.",
                    },
                ),
                SystemSetting(
                    key="entry_policy",
                    value={"mode": "base_plus_approval", "default_role_slug": "geral"},
                ),
            ]
        )
        await session.commit()
        yield session

    await engine.dispose()


@pytest_asyncio.fixture
async def client(db_session: AsyncSession) -> AsyncGenerator[AsyncClient, None]:
    get_settings.cache_clear()

    async def _override_get_db() -> AsyncGenerator[AsyncSession, None]:
        yield db_session

    app.dependency_overrides[get_db] = _override_get_db
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac
    app.dependency_overrides.clear()
