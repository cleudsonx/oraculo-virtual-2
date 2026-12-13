import os

os.environ["ENV"] = "test"

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from datetime import datetime, timezone

from fastapi import FastAPI
from pgvector.sqlalchemy import Vector
from sqlalchemy.dialects.postgresql import TSVECTOR
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.ext.compiler import compiles

from app.config import get_settings
from app.db.models import (
    Base,
    Document,
    DocumentChunk,
    DriveFolder,
    GlossaryTerm,
    GraphConcept,
    GraphDocumentConcept,
    GraphEdge,
    Role,
    SystemSetting,
    User,
)
from app.db.session import get_db
from app.main import app as base_app
from app.rag.embedder import get_query_embedder


@compiles(Vector, "sqlite")
def _compile_vector_sqlite(type_, compiler, **kw):
    return "BLOB"


@compiles(TSVECTOR, "sqlite")
def _compile_tsvector_sqlite(type_, compiler, **kw):
    return "TEXT"


_engine = create_async_engine("sqlite+aiosqlite:///:memory:", echo=False)
_SessionLocal = async_sessionmaker(bind=_engine, class_=AsyncSession, expire_on_commit=False)


async def _seed_demo_data() -> None:
    async with _engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    embedder = get_query_embedder()
    async with _SessionLocal() as db:
        r_geral = Role(slug="geral", label="Visitante / Geral", access_level=10, daily_extractive_cap=100, daily_workers_ai_cap=10, is_admin=False)
        r_est = Role(slug="estudante", label="Estudante / Pesquisador", access_level=20, daily_extractive_cap=250, daily_workers_ai_cap=25, is_admin=False)
        r_coord = Role(slug="coordenacao", label="Coordenação / Instrutor", access_level=30, daily_extractive_cap=500, daily_workers_ai_cap=50, is_admin=False)
        r_admin = Role(slug="admin", label="Administrador", access_level=100, daily_extractive_cap=9999, daily_workers_ai_cap=500, is_admin=True)
        db.add_all([r_geral, r_est, r_coord, r_admin])
        await db.flush()

        db.add_all(
            [
                User(
                    firebase_uid="uid-demo-admin",
                    email="admin@acervovivo.local",
                    full_name="Admin Demo",
                    role_id=r_admin.id,
                    status="active",
                    lgpd_accepted_at=datetime.now(timezone.utc),
                ),
                User(
                    firebase_uid="uid-demo-geral",
                    email="visitante@acervovivo.local",
                    full_name="Visitante Demo",
                    role_id=r_geral.id,
                    status="active",
                    lgpd_accepted_at=datetime.now(timezone.utc),
                ),
                SystemSetting(
                    key="white_label",
                    value={
                        "app_name": "Acervo Vivo IA",
                        "subtitle": "Inteligência Doutrinária (Modo Demo)",
                        "primary_color": "#4f8cff",
                        "accent_color": "#a855f7",
                        "lgpd_notice": "Ambiente de demonstração local. Nenhuma credencial externa é necessária.",
                    },
                ),
                SystemSetting(
                    key="entry_policy",
                    value={"mode": "base_plus_approval", "default_role_slug": "geral"},
                ),
                SystemSetting(
                    key="synthesis_policy",
                    value={"prefer_webgpu": True, "enable_workers_ai_fallback": True, "semantic_cache_enabled": True},
                ),
            ]
        )

        f_pub = DriveFolder(drive_folder_id="demo-fld-pub", name="Acervo Público", min_access_level=10, authority_weight=3)
        f_coord = DriveFolder(drive_folder_id="demo-fld-coord", name="Coordenação Restrita", min_access_level=30, authority_weight=3)
        db.add_all([f_pub, f_coord])
        await db.flush()

        d_2010 = Document(
            folder_id=f_pub.id,
            drive_file_id="demo-doc-1",
            title="Manual de Passe e Fluidoterapia",
            mime_type="application/pdf",
            file_hash="demo1",
            doc_year=2010,
            authority_weight=3,
            ingestion_status="indexed",
        )
        d_2022 = Document(
            folder_id=f_pub.id,
            drive_file_id="demo-doc-2",
            title="Diretrizes Atualizadas de Atendimento",
            mime_type="application/pdf",
            file_hash="demo2",
            doc_year=2022,
            authority_weight=3,
            ingestion_status="indexed",
        )
        d_secret = Document(
            folder_id=f_coord.id,
            drive_file_id="demo-doc-3",
            title="Ata Administrativa da Coordenação",
            mime_type="application/pdf",
            file_hash="demo3",
            doc_year=2025,
            authority_weight=3,
            ingestion_status="indexed",
        )
        db.add_all([d_2010, d_2022, d_secret])
        await db.flush()

        db.add_all(
            [
                DocumentChunk(
                    document_id=d_2010.id,
                    chunk_index=0,
                    content="O passe magnético é uma transmissão fluídica realizada com serenidade e prece.",
                    parent_content="O passe magnético é uma transmissão fluídica realizada com serenidade e prece, visando o equilíbrio psicofísico.",
                    citation_label="Pág. 14",
                    embedding=embedder.embed_query("passe magnético fluidoterapia"),
                ),
                DocumentChunk(
                    document_id=d_2022.id,
                    chunk_index=0,
                    content="Na fluidoterapia contemporânea, o passe magnético deve ser breve e silencioso.",
                    parent_content="Na fluidoterapia contemporânea, o passe magnético deve ser breve e silencioso, sem gesticulação excessiva.",
                    citation_label="Pág. 8",
                    embedding=embedder.embed_query("passe magnético atendimento"),
                ),
                DocumentChunk(
                    document_id=d_secret.id,
                    chunk_index=0,
                    content="Deliberação restrita da coordenação sobre escalas de atendimento fraterno.",
                    parent_content="Deliberação restrita da coordenação sobre escalas de atendimento fraterno.",
                    citation_label="Pág. 2",
                    embedding=embedder.embed_query("escala coordenação restrita"),
                ),
            ]
        )

        db.add_all(
            [
                GlossaryTerm(
                    canonical_term="Passe Magnético",
                    variants=["fluidoterapia", "passe"],
                    definition="Transmissão de fluidos espirituais e magnéticos em auxílio ao equilíbrio do assistido.",
                    active=True,
                ),
                GlossaryTerm(
                    canonical_term="Atendimento Fraterno",
                    variants=["acolhimento", "diálogo fraterno"],
                    definition="Escuta acolhedora e orientação doutrinária individualizada.",
                    active=True,
                ),
            ]
        )

        c1 = GraphConcept(name="Passe Magnético", category="prática", summary="Transmissão fluídica de auxílio.")
        c2 = GraphConcept(name="Fluidoterapia", category="conceito", summary="Aplicação terapêutica dos fluidos.")
        c3 = GraphConcept(name="Atendimento Fraterno", category="prática", summary="Acolhimento e orientação inicial.")
        c4 = GraphConcept(name="Escala Coordenação", category="restrito", summary="Visível apenas para nível >= 30.")
        db.add_all([c1, c2, c3, c4])
        await db.flush()

        db.add_all(
            [
                GraphDocumentConcept(concept_id=c1.id, document_id=d_2010.id),
                GraphDocumentConcept(concept_id=c2.id, document_id=d_2022.id),
                GraphDocumentConcept(concept_id=c3.id, document_id=d_2022.id),
                GraphDocumentConcept(concept_id=c4.id, document_id=d_secret.id),
                GraphEdge(source_concept_id=c1.id, target_concept_id=c2.id, cooccurrence_weight=4),
                GraphEdge(source_concept_id=c2.id, target_concept_id=c3.id, cooccurrence_weight=2),
                GraphEdge(source_concept_id=c3.id, target_concept_id=c4.id, cooccurrence_weight=1),
            ]
        )
        await db.commit()


async def _override_get_db() -> AsyncGenerator[AsyncSession, None]:
    async with _SessionLocal() as session:
        yield session


@asynccontextmanager
async def _lifespan(_: FastAPI):
    get_settings.cache_clear()
    await _seed_demo_data()
    yield
    await _engine.dispose()


base_app.router.lifespan_context = _lifespan
base_app.dependency_overrides[get_db] = _override_get_db
app = base_app
