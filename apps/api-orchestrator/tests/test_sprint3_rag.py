import json
import time
import uuid
from datetime import date

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import (
    Document,
    DocumentChunk,
    DriveFolder,
    DriveFolderMember,
    GlossaryTerm,
    GraphConcept,
    GraphDocumentConcept,
    GraphEdge,
    QuotaUsageDaily,
    Role,
    SemanticCache,
    User,
)
from app.rag.embedder import get_query_embedder
from app.rag.extractive_composer import NOT_FOUND_MESSAGE


def _parse_sse(body: str) -> list[tuple[str, dict]]:
    events: list[tuple[str, dict]] = []
    for block in body.strip().split("\n\n"):
        lines = block.strip().splitlines()
        ev_name = ""
        ev_data = {}
        for line in lines:
            if line.startswith("event: "):
                ev_name = line[7:].strip()
            elif line.startswith("data: "):
                ev_data = json.loads(line[6:].strip())
        if ev_name:
            events.append((ev_name, ev_data))
    return events


async def _seed_corpus(db: AsyncSession) -> dict[str, uuid.UUID]:
    embedder = get_query_embedder()

    f_public = DriveFolder(
        drive_folder_id="fld-public",
        name="Acervo Geral",
        min_access_level=10,
        authority_weight=3,
        mirror_drive_acl=False,
    )
    f_coord = DriveFolder(
        drive_folder_id="fld-coord",
        name="Coordenação",
        min_access_level=30,
        authority_weight=3,
        mirror_drive_acl=False,
    )
    f_mirror = DriveFolder(
        drive_folder_id="fld-mirror",
        name="Pasta Espelhada",
        min_access_level=10,
        authority_weight=2,
        mirror_drive_acl=True,
    )
    db.add_all([f_public, f_coord, f_mirror])
    await db.flush()

    db.add(DriveFolderMember(folder_id=f_mirror.id, email="membro@exemplo.com"))

    d_pub_2010 = Document(
        folder_id=f_public.id,
        drive_file_id="doc-pub-2010",
        title="Manual de Passe",
        mime_type="application/pdf",
        file_hash="h1",
        doc_year=2010,
        authority_weight=3,
        ingestion_status="indexed",
    )
    d_pub_2022 = Document(
        folder_id=f_public.id,
        drive_file_id="doc-pub-2022",
        title="Manual de Passe Atualizado",
        mime_type="audio/mpeg",
        file_hash="h2",
        doc_year=2022,
        authority_weight=3,
        r2_object_key="media/passe.mp3",
        ingestion_status="indexed",
    )
    d_coord = Document(
        folder_id=f_coord.id,
        drive_file_id="doc-coord",
        title="Diretriz Sigilosa Coordenação",
        mime_type="application/pdf",
        file_hash="h3",
        doc_year=2024,
        authority_weight=3,
        ingestion_status="indexed",
    )
    d_mirror = Document(
        folder_id=f_mirror.id,
        drive_file_id="doc-mirror",
        title="Ata Espelhada Exclusiva",
        mime_type="application/pdf",
        file_hash="h4",
        doc_year=2025,
        authority_weight=2,
        ingestion_status="indexed",
    )
    db.add_all([d_pub_2010, d_pub_2022, d_coord, d_mirror])
    await db.flush()

    q_text = "passe magnético fluidoterapia"
    db.add_all(
        [
            DocumentChunk(
                document_id=d_pub_2010.id,
                chunk_index=0,
                content="O passe magnético é uma transmissão fluídica de energia espiritual.",
                parent_content="O passe magnético é uma transmissão fluídica de energia espiritual aplicada com serenidade.",
                citation_label="Pág. 12",
                start_second=None,
                embedding=embedder.embed_query(q_text),
            ),
            DocumentChunk(
                document_id=d_pub_2022.id,
                chunk_index=0,
                content="Na fluidoterapia moderna, o passe magnético deve durar poucos minutos.",
                parent_content="Na fluidoterapia moderna, o passe magnético deve durar poucos minutos em ambiente calmo.",
                citation_label="Áudio 02:05-02:30",
                start_second=125,
                embedding=embedder.embed_query(q_text),
            ),
            DocumentChunk(
                document_id=d_coord.id,
                chunk_index=0,
                content="SEGREDO_COORDENACAO sobre passe magnético restrito.",
                parent_content="SEGREDO_COORDENACAO sobre passe magnético restrito.",
                citation_label="Pág. 1",
                start_second=None,
                embedding=embedder.embed_query(q_text),
            ),
            DocumentChunk(
                document_id=d_mirror.id,
                chunk_index=0,
                content="SEGREDO_MIRROR exclusivo de membro autorizado.",
                parent_content="SEGREDO_MIRROR exclusivo de membro autorizado.",
                citation_label="Pág. 3",
                start_second=None,
                embedding=embedder.embed_query("segredo exclusivo membro"),
            ),
        ]
    )

    db.add(
        GlossaryTerm(
            canonical_term="Passe Magnético",
            variants=["fluidoterapia"],
            definition="Transmissão de fluidos espirituais e magnéticos em auxílio ao próximo.",
            active=True,
        )
    )

    c_pub = GraphConcept(name="Passe Magnético", category="conceito")
    c_priv = GraphConcept(name="Diretriz Sigilosa", category="restrito")
    db.add_all([c_pub, c_priv])
    await db.flush()
    db.add_all(
        [
            GraphDocumentConcept(concept_id=c_pub.id, document_id=d_pub_2010.id),
            GraphDocumentConcept(concept_id=c_priv.id, document_id=d_coord.id),
            GraphEdge(source_concept_id=c_pub.id, target_concept_id=c_priv.id, cooccurrence_weight=2),
        ]
    )

    await db.commit()
    return {
        "d_pub_2010": d_pub_2010.id,
        "d_coord": d_coord.id,
        "d_mirror": d_mirror.id,
    }


@pytest.mark.asyncio
async def test_canonical_mode_extractive_acl_and_chronological_diff(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await _seed_corpus(db_session)

    t0 = time.perf_counter()
    resp = await client.post(
        "/v1/chat/stream",
        headers={"Authorization": "Bearer test:uid-g1:geral@exemplo.com"},
        json={
            "message": "Como funciona o passe magnético?",
            "rigor_mode": "canonical",
            "gem_slug": "oraculo_literal",
            "client_webgpu_ready": False,
        },
    )
    elapsed_ms = (time.perf_counter() - t0) * 1000
    assert resp.status_code == 200
    assert elapsed_ms < 2000

    events = _parse_sse(resp.text)
    ev_names = [e[0] for e in events]
    assert ev_names == ["citations", "token", "suggestions", "done"]
    assert len(events[2][1]["suggestions"]) >= 1

    citations = events[0][1]["citations"]
    titles = {c["title"] for c in citations}
    assert "Manual de Passe" in titles
    assert "Manual de Passe Atualizado" in titles
    assert "Diretriz Sigilosa Coordenação" not in titles
    assert "Ata Espelhada Exclusiva" not in titles

    token_md = events[1][1]["token"]
    assert "Definição do Glossário Oficial" in token_md
    assert "Alerta Cronológico entre Versões" in token_md
    assert "[Áudio 02:05]" in token_md
    assert "SEGREDO_COORDENACAO" not in token_md
    assert events[3][1]["engine_used"] == "extractive"


@pytest.mark.asyncio
async def test_semantic_cache_isolated_by_effective_level_and_mirror_acl(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await _seed_corpus(db_session)
    embedder = get_query_embedder()
    q = "Qual a diretriz sigilosa?"

    # Cache salvo para nível 30 (Coordenação)
    db_session.add(
        SemanticCache(
            effective_level=30,
            rigor_mode="canonical",
            question_text=q,
            question_embedding=embedder.embed_query(q),
            answer_markdown="RESPOSTA_CACHE_NIVEL_30",
            citations=[{"index": 1, "title": "Diretriz Sigilosa Coordenação"}],
        )
    )
    await db_session.commit()

    # Usuário nível 10 NÃO pode receber o cache do nível 30
    resp_geral = await client.post(
        "/v1/chat/stream",
        headers={"Authorization": "Bearer test:uid-g2:geral2@exemplo.com"},
        json={"message": q, "rigor_mode": "canonical", "client_webgpu_ready": False},
    )
    assert resp_geral.status_code == 200
    assert "RESPOSTA_CACHE_NIVEL_30" not in resp_geral.text

    # Membro de pasta mirror_drive_acl=TRUE acessa, mas NÃO grava no semantic_cache compartilhado
    resp_mirror = await client.post(
        "/v1/chat/stream",
        headers={"Authorization": "Bearer test:uid-mem:membro@exemplo.com"},
        json={"message": "segredo exclusivo membro", "rigor_mode": "canonical", "client_webgpu_ready": False},
    )
    assert resp_mirror.status_code == 200
    assert "SEGREDO_MIRROR" in resp_mirror.text

    cached_mirror = (
        await db_session.execute(
            select(SemanticCache).where(SemanticCache.question_text == "segredo exclusivo membro")
        )
    ).scalar_one_or_none()
    assert cached_mirror is None


@pytest.mark.asyncio
async def test_canonical_returns_literal_not_found_when_no_authorized_docs(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    # Sem documentos indexados para o usuário
    resp = await client.post(
        "/v1/chat/stream",
        headers={"Authorization": "Bearer test:uid-empty:vazio@exemplo.com"},
        json={"message": "assunto inexistente", "rigor_mode": "canonical", "client_webgpu_ready": False},
    )
    assert resp.status_code == 200
    events = _parse_sse(resp.text)
    assert events[1][1]["token"] == NOT_FOUND_MESSAGE


@pytest.mark.asyncio
async def test_webgpu_context_and_save_local_and_history_and_flag(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await _seed_corpus(db_session)
    headers = {"Authorization": "Bearer test:uid-webgpu:webgpu@exemplo.com"}

    resp = await client.post(
        "/v1/chat/stream",
        headers=headers,
        json={
            "message": "Explique o passe magnético",
            "rigor_mode": "synthesis",
            "gem_slug": "tutor_estudo",
            "client_webgpu_ready": True,
        },
    )
    assert resp.status_code == 200
    events = _parse_sse(resp.text)
    assert [e[0] for e in events] == ["citations", "webgpu_context", "done"]
    conv_id = events[1][1]["conversation_id"]
    assert "REGRA DE SEGURANÇA INEGOCIÁVEL" in events[1][1]["system_prompt"]
    assert events[2][1]["engine_used"] == "webgpu_local"

    save_resp = await client.post(
        f"/v1/conversations/{conv_id}/messages/save-local",
        headers=headers,
        json={
            "content": "Síntese gerada localmente via WebGPU [1].",
            "citations": events[0][1]["citations"],
        },
    )
    assert save_resp.status_code == 201
    msg_id = save_resp.json()["id"]
    assert save_resp.json()["engine_used"] == "webgpu_local"

    hist_resp = await client.get(f"/v1/conversations/{conv_id}/messages", headers=headers)
    assert hist_resp.status_code == 200
    assert len(hist_resp.json()["items"]) == 2

    flag_resp = await client.post(
        "/v1/feedback/flag",
        headers=headers,
        json={"message_id": msg_id, "reason": "Citação incompleta"},
    )
    assert flag_resp.status_code == 201
    assert flag_resp.json()["status"] == "open"


@pytest.mark.asyncio
async def test_workers_ai_quota_limit_returns_429(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    geral_role = (await db_session.execute(select(Role).where(Role.slug == "geral"))).scalar_one()
    user = User(
        firebase_uid="uid-quota",
        email="quota@exemplo.com",
        role_id=geral_role.id,
        status="active",
    )
    db_session.add(user)
    await db_session.flush()

    db_session.add(
        QuotaUsageDaily(
            user_id=user.id,
            usage_date=date.today(),
            extractive_count=0,
            webgpu_count=0,
            workers_ai_count=geral_role.daily_workers_ai_cap,
        )
    )
    await db_session.commit()

    resp = await client.post(
        "/v1/chat/stream",
        headers={"Authorization": "Bearer test:uid-quota:quota@exemplo.com"},
        json={
            "message": "Teste cota",
            "rigor_mode": "synthesis",
            "client_webgpu_ready": False,
        },
    )
    assert resp.status_code == 429


@pytest.mark.asyncio
async def test_graph_endpoint_respects_acl(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await _seed_corpus(db_session)

    resp = await client.get(
        "/v1/graph",
        headers={"Authorization": "Bearer test:uid-graph:graph@exemplo.com"},
    )
    assert resp.status_code == 200
    data = resp.json()
    node_names = {n["name"] for n in data["nodes"]}
    assert "Passe Magnético" in node_names
    assert "Diretriz Sigilosa" not in node_names
    assert data["edges"] == []


@pytest.mark.asyncio
async def test_semantic_cache_isolated_by_gem_and_invalidated_on_acl_change(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await _seed_corpus(db_session)
    embedder = get_query_embedder()
    q = "Explique o passe magnético"

    db_session.add(
        SemanticCache(
            effective_level=10,
            rigor_mode="synthesis",
            gem_slug="tutor_estudo",
            question_text=q,
            question_embedding=embedder.embed_query(q),
            answer_markdown="RESPOSTA_TUTOR_ESTUDO [1]",
            citations=[{"index": 1, "title": "Manual de Passe"}],
        )
    )
    await db_session.commit()

    # Gem diferente NÃO pode reutilizar cache de outro Gem (usa WebGPU pronto para evitar Workers AI externo)
    resp_other_gem = await client.post(
        "/v1/chat/stream",
        headers={"Authorization": "Bearer test:uid-gem1:gem1@exemplo.com"},
        json={
            "message": q,
            "rigor_mode": "synthesis",
            "gem_slug": "estruturador_roteiros",
            "client_webgpu_ready": True,
        },
    )
    assert resp_other_gem.status_code == 200
    assert "RESPOSTA_TUTOR_ESTUDO" not in resp_other_gem.text

    # Mesmo Gem recebe cache hit imediato
    resp_same_gem = await client.post(
        "/v1/chat/stream",
        headers={"Authorization": "Bearer test:uid-gem2:gem2@exemplo.com"},
        json={
            "message": q,
            "rigor_mode": "synthesis",
            "gem_slug": "tutor_estudo",
            "client_webgpu_ready": True,
        },
    )
    assert resp_same_gem.status_code == 200
    assert "RESPOSTA_TUTOR_ESTUDO" in resp_same_gem.text

    # Alteração administrativa de pasta/ACL invalida o semantic_cache
    admin_role = (await db_session.execute(select(Role).where(Role.slug == "admin"))).scalar_one()
    db_session.add(
        User(
            firebase_uid="uid-admin-gem",
            email="admin-gem@exemplo.com",
            full_name="Admin Gem",
            role_id=admin_role.id,
            status="active",
        )
    )
    await db_session.commit()

    admin_resp = await client.post(
        "/v1/admin/drive/folders",
        headers={"Authorization": "Bearer test:uid-admin-gem:admin-gem@exemplo.com"},
        json={
            "drive_folder_id": "fld-public",
            "name": "Acervo Geral",
            "min_access_level": 20,
            "authority_weight": 3,
            "mirror_drive_acl": False,
            "sync_enabled": True,
        },
    )
    assert admin_resp.status_code == 201
    remaining_cache = (await db_session.execute(select(SemanticCache))).scalars().all()
    assert remaining_cache == []


@pytest.mark.asyncio
async def test_rebuild_knowledge_graph_is_idempotent(
    db_session: AsyncSession,
) -> None:
    from app.services.ingestion import rebuild_knowledge_graph

    await _seed_corpus(db_session)
    first = await rebuild_knowledge_graph(db_session)
    second = await rebuild_knowledge_graph(db_session)

    assert first["documents_processed"] == second["documents_processed"]
    assert first["edges"] == second["edges"]
    edges = (await db_session.execute(select(GraphEdge))).scalars().all()
    assert all(e.cooccurrence_weight == 1 for e in edges)


@pytest.mark.asyncio
async def test_sprint_c_contextual_header_graph_docs_and_source_guide(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    from app.services.ingestion import _build_contextual_passage, ingest_bytes_into_folder

    headered = _build_contextual_passage("Cartas", "Carta IV.jpg", 1978, "Imagem (OCR)", "Conteúdo teste")
    assert headered.startswith("[Pasta: Cartas | Documento: Carta IV.jpg | Ano: 1978 | Seção: Imagem (OCR)]")

    folder = DriveFolder(drive_folder_id="fld-ctx", name="Cartas", min_access_level=10, authority_weight=3)
    db_session.add(folder)
    await db_session.flush()

    res = await ingest_bytes_into_folder(
        db=db_session,
        folder=folder,
        drive_file_id="doc-ctx-1",
        title="Carta do Amanhecer (1980).txt",
        mime_type="text/plain",
        data=b"Doutrina do Amanhecer e Passe Magnetico para estudo dos Jaguares em 1980.",
    )
    assert res["status"] == "indexed"

    src_resp = await client.get(
        "/v1/sources",
        headers={"Authorization": "Bearer test:uid-ctx:ctx@exemplo.com"},
    )
    assert src_resp.status_code == 200
    items = src_resp.json()["items"]
    assert len(items) == 1
    assert "Doutrina do Amanhecer" in (items[0].get("summary_excerpt") or "")

    graph_resp = await client.get(
        "/v1/graph",
        headers={"Authorization": "Bearer test:uid-ctx:ctx@exemplo.com"},
    )
    assert graph_resp.status_code == 200
    nodes = graph_resp.json()["nodes"]
    assert any(len(n.get("document_ids") or []) >= 1 for n in nodes)


