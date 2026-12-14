import fitz
import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.db.models import DocumentChunk, DriveFolder, GraphConcept, GraphDocumentConcept, GraphEdge, Role, User
from app.services import ingestion as ingestion_svc
from app.services.ingestion import extract_text_segments_with_meta, normalize_drive_folder_ref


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


@pytest.mark.asyncio
async def test_image_upload_ocr_and_pdf_fallback(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    admin_role = (await db_session.execute(select(Role).where(Role.slug == "admin"))).scalar_one()
    db_session.add(
        User(
            firebase_uid="uid-adm-ocr",
            email="adm-ocr@exemplo.com",
            role_id=admin_role.id,
            status="active",
        )
    )
    await db_session.commit()
    admin_headers = {"Authorization": "Bearer test:uid-adm-ocr:adm-ocr@exemplo.com"}

    created = await client.post(
        "/v1/admin/drive/folders",
        headers=admin_headers,
        json={
            "drive_folder_id": "local:cartas-ocr",
            "name": "Cartas Digitalizadas",
            "min_access_level": 10,
            "authority_weight": 3,
        },
    )
    assert created.status_code == 201
    folder_uuid = created.json()["id"]

    # 1. Mock OCR para imagem JPEG
    ocr_calls: list[bytes] = []

    def fake_ocr(img_bytes: bytes, settings=None) -> str:
        ocr_calls.append(img_bytes)
        return "Carta Aberta número 002 - Estudo doutrinário digitalizado."

    monkeypatch.setattr(ingestion_svc, "_ocr_image_bytes", fake_ocr)

    up_img = await client.post(
        f"/v1/admin/drive/folders/{folder_uuid}/upload",
        headers=admin_headers,
        files={"file": ("carta_002.jpg", b"\xff\xd8\xff\xe0fake-jpeg", "image/jpeg")},
    )
    assert up_img.status_code == 201
    body = up_img.json()
    assert body["status"] == "indexed"
    assert body["used_ocr"] is True
    assert body["chunks"] >= 1
    assert len(ocr_calls) == 1

    chunks = (
        await db_session.execute(
            select(DocumentChunk).where(DocumentChunk.citation_label == "Imagem (OCR)")
        )
    ).scalars().all()
    assert len(chunks) >= 1

    # 2. PDF sem texto selecionável aciona fallback OCR -> Pág. 1 (OCR)
    pdf_doc = fitz.open()
    pdf_doc.new_page()
    pdf_bytes = pdf_doc.tobytes()
    pdf_doc.close()

    segs, used_ocr = extract_text_segments_with_meta("livro_scan.pdf", "application/pdf", pdf_bytes)
    assert used_ocr is True
    assert len(segs) == 1
    assert segs[0][0] == "Pág. 1 (OCR)"
    assert "Estudo doutrinário digitalizado" in segs[0][1]
    assert len(ocr_calls) == 2


@pytest.mark.asyncio
async def test_sync_drive_folder_permission_error_returns_403(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    admin_role = (await db_session.execute(select(Role).where(Role.slug == "admin"))).scalar_one()
    db_session.add(
        User(
            firebase_uid="uid-adm-perm",
            email="adm-perm@exemplo.com",
            role_id=admin_role.id,
            status="active",
        )
    )
    await db_session.commit()
    admin_headers = {"Authorization": "Bearer test:uid-adm-perm:adm-perm@exemplo.com"}

    created = await client.post(
        "/v1/admin/drive/folders",
        headers=admin_headers,
        json={
            "drive_folder_id": "1pOGBIaE--_8_A1xB7rGuDogy295JIg2x",
            "name": "Pasta Privada",
            "min_access_level": 100,
            "authority_weight": 3,
        },
    )
    assert created.status_code == 201
    folder_uuid = created.json()["id"]

    async def fake_sync_perm_error(*args, **kwargs):
        raise PermissionError(
            "Pasta '1pOGBIaE--_8_A1xB7rGuDogy295JIg2x' inacessível no Google Drive (HTTP 404). "
            "Compartilhe a pasta como Leitor com oraculo-drive-sync@acervo-vivo-ia.iam.gserviceaccount.com e tente novamente."
        )

    monkeypatch.setattr("app.api.v1.admin.sync_drive_folder", fake_sync_perm_error)

    resp = await client.post(f"/v1/admin/drive/folders/{folder_uuid}/sync", headers=admin_headers)
    assert resp.status_code == 403
    assert "oraculo-drive-sync@acervo-vivo-ia.iam.gserviceaccount.com" in resp.json()["detail"]


def test_document_chunk_omits_generated_fts_vector_column() -> None:
    assert "fts_vector" not in DocumentChunk.__table__.columns


def test_ocr_image_bytes_prioritizes_vision_with_rapidocr_fallback(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # 1. Quando Vision API retorna texto, não aciona RapidOCR local
    monkeypatch.setattr(
        ingestion_svc,
        "_vision_ocr_cloudflare",
        lambda img_bytes, settings: "Transcrição fiel via Gemma 4 Vision",
    )

    def fail_engine():
        raise AssertionError("RapidOCR não deve ser chamado quando Vision retorna texto")

    monkeypatch.setattr(ingestion_svc, "_get_ocr_engine", fail_engine)
    assert ingestion_svc._ocr_image_bytes(b"fake-img", settings=None) == "Transcrição fiel via Gemma 4 Vision"

    # 2. Quando Vision retorna vazio, cai no fallback RapidOCR local
    monkeypatch.setattr(ingestion_svc, "_vision_ocr_cloudflare", lambda img_bytes, settings: "")
    monkeypatch.setattr(
        ingestion_svc,
        "_get_ocr_engine",
        lambda: (lambda _img: ([[None, "Linha fallback RapidOCR", 0.99]], None)),
    )
    assert ingestion_svc._ocr_image_bytes(b"fake-img", settings=None) == "Linha fallback RapidOCR"


def test_parallel_pdf_ocr_preserves_page_order(monkeypatch: pytest.MonkeyPatch) -> None:
    pdf_doc = fitz.open()
    pdf_doc.new_page()  # Pág. 1: escaneada
    page2 = pdf_doc.new_page()
    page2.insert_text((72, 72), "Conteúdo nativo suficientemente longo para dispensar OCR nesta página.")
    pdf_doc.new_page()  # Pág. 3: escaneada
    pdf_bytes = pdf_doc.tobytes()
    pdf_doc.close()

    counter = {"n": 0}

    def fake_parallel_ocr(_img_bytes: bytes, settings=None) -> str:
        counter["n"] += 1
        return f"Texto transcrito #{counter['n']}"

    monkeypatch.setattr(ingestion_svc, "_ocr_image_bytes", fake_parallel_ocr)

    segs, used_ocr = extract_text_segments_with_meta("livro_misto.pdf", "application/pdf", pdf_bytes)
    assert used_ocr is True
    assert [label for label, _ in segs] == ["Pág. 1 (OCR)", "Pág. 2", "Pág. 3 (OCR)"]
    assert "Conteúdo nativo" in segs[1][1]


@pytest.mark.asyncio
async def test_sync_drive_folder_global_md5_dedup_across_nested_folders(
    db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    sub_folder = DriveFolder(
        drive_folder_id="sub-123",
        name="Cartas Abertas",
        min_access_level=10,
        authority_weight=3,
    )
    parent_folder = DriveFolder(
        drive_folder_id="parent-123",
        name="Acervo do Jaguar",
        min_access_level=100,
        authority_weight=3,
    )
    db_session.add_all([sub_folder, parent_folder])
    await db_session.commit()

    # Documento já indexado em outra pasta com md5_checksum conhecido
    await ingestion_svc.ingest_bytes_into_folder(
        db=db_session,
        folder=sub_folder,
        drive_file_id="drive-file-shared-1",
        title="carta_shared.txt",
        mime_type="text/plain",
        data=b"Conteudo compartilhado da subpasta",
        md5_checksum="abc123md5",
        settings=get_settings(),
    )

    captured_md5_maps: list[dict[str, str]] = []

    def fake_list_sync(creds_b64, clean_id, rk, md5_map, *args, **kwargs):
        captured_md5_maps.append(dict(md5_map))
        return {
            "items": [{"id": "drive-file-shared-1", "name": "carta_shared.txt", "skipped_md5": True}],
            "unsupported": 0,
            "pending": 0,
        }

    monkeypatch.setattr(ingestion_svc, "_list_and_download_drive_files_sync", fake_list_sync)
    prod_like_settings = get_settings().model_copy(
        update={"ENV": "production", "GOOGLE_DRIVE_CREDENTIALS_JSON_B64": "ZHVtbXk="}
    )

    res = await ingestion_svc.sync_drive_folder(
        db=db_session,
        folder=parent_folder,
        settings=prod_like_settings,
    )
    assert len(captured_md5_maps) == 1
    assert captured_md5_maps[0].get("drive-file-shared-1") == "abc123md5"
    assert res["skipped"] == 1
    assert res["indexed"] == 0


@pytest.mark.asyncio
async def test_auto_graph_concept_extraction_without_glossary(db_session: AsyncSession) -> None:
    folder = DriveFolder(
        drive_folder_id="local:graph-auto",
        name="Acervo Doutrinario",
        min_access_level=10,
        authority_weight=3,
    )
    db_session.add(folder)
    await db_session.commit()

    sample_text = (
        "Na doutrina do Vale do Amanhecer transmitida por Tia Neiva, o trabalho de Sol Simétrico "
        "e as forças de Pai Seta Branca orientam os médiuns em sua jornada espiritual. "
        "Estudos sobre Sol Simétrico e Tia Neiva fortalecem a união no Vale do Amanhecer."
    ).encode("utf-8")

    res = await ingestion_svc.ingest_bytes_into_folder(
        db=db_session,
        folder=folder,
        drive_file_id="doc-graph-1",
        title="Carta do Sol Simétrico.txt",
        mime_type="text/plain",
        data=sample_text,
        settings=get_settings(),
    )
    assert res["status"] == "indexed"

    concepts = (await db_session.execute(select(GraphConcept))).scalars().all()
    concept_names = {c.name for c in concepts}
    assert "Sol Simétrico" in concept_names
    assert "Tia Neiva" in concept_names

    links = (await db_session.execute(select(GraphDocumentConcept))).scalars().all()
    edges = (await db_session.execute(select(GraphEdge))).scalars().all()
    assert len(links) >= 2
    assert len(edges) >= 1


def test_build_locked_system_prompt_enforces_strict_grounding_and_budget() -> None:
    from uuid import uuid4
    from app.rag.retriever import RetrievedChunk
    from app.rag.synthesizer import MAX_TOTAL_CONTEXT_CHARS, build_locked_system_prompt

    chunks = [
        RetrievedChunk(
            chunk_id=uuid4(),
            document_id=uuid4(),
            title=f"Doc {i}",
            folder_name="Acervo",
            doc_year=2024,
            authority_weight=3,
            mime_type="text/plain",
            drive_web_url=None,
            has_r2_media=False,
            snippet=f"Trecho curto {i}",
            parent_content=("Palavra " * 500).strip(),
            citation_label=f"Pág. {i}",
            start_second=None,
            rrf_score=0.9,
            cosine_sim=0.9,
        )
        for i in range(1, 8)
    ]

    sys_prompt, ctx = build_locked_system_prompt("oraculo_literal", chunks)
    assert "PROIBIÇÃO ABSOLUTA DE CONHECIMENTO EXTERNO" in sys_prompt
    assert "Não encontrei informações suficientes" in sys_prompt
    assert len(ctx) <= MAX_TOTAL_CONTEXT_CHARS
    assert "[1] Doc 1" in ctx
    assert "[7]" not in ctx
