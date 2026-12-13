import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Document, DocumentChunk, DriveFolder
from app.rag.embedder import get_query_embedder


@pytest.mark.asyncio
async def test_sources_endpoint_and_document_filter_respect_acl(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    embedder = get_query_embedder()
    f_pub = DriveFolder(drive_folder_id="src-pub", name="Pública", min_access_level=10, authority_weight=3)
    f_sec = DriveFolder(drive_folder_id="src-sec", name="Secreta", min_access_level=30, authority_weight=3)
    db_session.add_all([f_pub, f_sec])
    await db_session.flush()

    d1 = Document(
        folder_id=f_pub.id,
        drive_file_id="src-d1",
        title="Doc Público 1",
        mime_type="application/pdf",
        file_hash="s1",
        doc_year=2020,
        authority_weight=3,
        ingestion_status="indexed",
    )
    d2 = Document(
        folder_id=f_sec.id,
        drive_file_id="src-d2",
        title="Doc Secreto",
        mime_type="application/pdf",
        file_hash="s2",
        doc_year=2024,
        authority_weight=3,
        ingestion_status="indexed",
    )
    db_session.add_all([d1, d2])
    await db_session.flush()

    db_session.add_all(
        [
            DocumentChunk(
                document_id=d1.id,
                chunk_index=0,
                content="Texto autorizado sobre estudo.",
                parent_content="Texto autorizado sobre estudo.",
                citation_label="Pág. 1",
                embedding=embedder.embed_query("estudo"),
            ),
            DocumentChunk(
                document_id=d2.id,
                chunk_index=0,
                content="SEGREDO_FILTRO sobre estudo.",
                parent_content="SEGREDO_FILTRO sobre estudo.",
                citation_label="Pág. 1",
                embedding=embedder.embed_query("estudo"),
            ),
        ]
    )
    await db_session.commit()

    headers = {"Authorization": "Bearer test:uid-src:geral@exemplo.com"}
    src_resp = await client.get("/v1/sources", headers=headers)
    assert src_resp.status_code == 200
    titles = [item["title"] for item in src_resp.json()["items"]]
    assert titles == ["Doc Público 1"]

    # Mesmo passando document_ids=[d2.id], usuário nível 10 NÃO pode acessar d2
    chat_resp = await client.post(
        "/v1/chat/stream",
        headers=headers,
        json={
            "message": "estudo",
            "rigor_mode": "canonical",
            "client_webgpu_ready": False,
            "document_ids": [str(d2.id)],
        },
    )
    assert chat_resp.status_code == 200
    assert "SEGREDO_FILTRO" not in chat_resp.text
