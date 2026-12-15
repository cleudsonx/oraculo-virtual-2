from __future__ import annotations

import asyncio
import base64
import hashlib
import io
import json
import re
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from itertools import combinations
from typing import Any
from urllib.parse import parse_qs, urlparse

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings
from app.db.models import (
    Document,
    DocumentChunk,
    DriveFolder,
    GlossaryTerm,
    GraphConcept,
    GraphDocumentConcept,
    GraphEdge,
    SemanticCache,
)
from app.rag.embedder import get_query_embedder

SUPPORTED_EXPORT_MIME = {
    "application/vnd.google-apps.document": ("text/plain", ".txt"),
}

SUPPORTED_IMAGE_MIMES = {
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/tiff",
}

SUPPORTED_IMAGE_EXTS = (".jpg", ".jpeg", ".png", ".webp", ".tif", ".tiff")

SUPPORTED_AUDIO_MIMES = {
    "audio/mpeg",
    "audio/mp3",
    "audio/mp4",
    "audio/x-m4a",
    "audio/wav",
    "audio/x-wav",
    "audio/ogg",
    "audio/webm",
}

SUPPORTED_AUDIO_EXTS = (".mp3", ".m4a", ".wav", ".ogg", ".webm")

SUPPORTED_BINARY_MIMES = {
    "application/pdf",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "text/plain",
    "text/markdown",
    *SUPPORTED_IMAGE_MIMES,
    *SUPPORTED_AUDIO_MIMES,
}

_OCR_ENGINE: Any = None
_OCR_INIT_FAILED = False


def _get_ocr_engine() -> Any:
    """Inicializa singleton lazy do RapidOCR (ONNX CPU) sem bloquear ambientes sem modelo."""
    global _OCR_ENGINE, _OCR_INIT_FAILED
    if _OCR_INIT_FAILED:
        return None
    if _OCR_ENGINE is None:
        try:
            from rapidocr_onnxruntime import RapidOCR

            _OCR_ENGINE = RapidOCR()
        except Exception:
            _OCR_INIT_FAILED = True
            return None
    return _OCR_ENGINE


def _resize_image_for_vision(
    image_bytes: bytes,
    max_size: tuple[int, int] = (1500, 2000),
) -> bytes:
    """Redimensiona scans de alta resolução para OCR rápido e seguro em memória."""
    try:
        from PIL import Image

        Image.MAX_IMAGE_PIXELS = None
        with Image.open(io.BytesIO(image_bytes)) as img:
            rgb = img.convert("RGB")
            rgb.thumbnail(max_size, Image.Resampling.LANCZOS)
            out = io.BytesIO()
            rgb.save(out, format="JPEG", quality=88)
            return out.getvalue()
    except Exception:
        return image_bytes


def _vision_ocr_cloudflare(image_bytes: bytes, settings: Settings | None) -> str:
    """Transcreve manuscritos, diagramas e scans via Cloudflare Workers AI Vision."""
    if (
        settings is None
        or settings.ENV == "test"
        or not settings.CLOUDFLARE_ACCOUNT_ID
        or not settings.CLOUDFLARE_WORKERS_AI_TOKEN
        or not image_bytes
    ):
        return ""

    import httpx

    resized = _resize_image_for_vision(image_bytes)
    b64 = base64.b64encode(resized).decode("ascii")
    prompt = (
        "Transcreva fielmente todo o texto em português contido nesta imagem "
        "(seja manuscrito cursivo, datilografado, impresso ou diagrama), "
        "preservando parágrafos e nomes próprios, sem adicionar comentários ou introduções."
    )
    headers = {"Authorization": f"Bearer {settings.CLOUDFLARE_WORKERS_AI_TOKEN}"}
    candidates: list[tuple[str, dict[str, Any]]] = [
        ("@cf/google/gemma-4-26b-a4b-it", {"chat_template_kwargs": {"enable_thinking": False}}),
        ("@cf/mistralai/mistral-small-3.1-24b-instruct", {}),
    ]

    for model, extra in candidates:
        url = (
            f"https://api.cloudflare.com/client/v4/accounts/"
            f"{settings.CLOUDFLARE_ACCOUNT_ID}/ai/run/{model}"
        )
        payload: dict[str, Any] = {
            "messages": [
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": prompt},
                        {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{b64}"}},
                    ],
                }
            ],
            "max_tokens": 1200,
            "temperature": 0.0,
            **extra,
        }
        try:
            resp = httpx.post(url, headers=headers, json=payload, timeout=35.0)
            if resp.status_code != 200:
                continue
            result = resp.json().get("result") or {}
            choices = result.get("choices") or []
            if choices:
                content = (choices[0].get("message") or {}).get("content") or ""
                if str(content).strip():
                    return str(content).strip()
            text_resp = result.get("response") or ""
            if str(text_resp).strip():
                return str(text_resp).strip()
        except Exception:
            continue

    return ""


def _ocr_image_bytes(image_bytes: bytes, settings: Settings | None = None) -> str:
    """Executa OCR multimodal (Workers AI Vision com fallback local RapidOCR)."""
    if not image_bytes:
        return ""

    vision_txt = _vision_ocr_cloudflare(image_bytes, settings)
    if vision_txt:
        return vision_txt

    engine = _get_ocr_engine()
    if engine is None:
        return ""
    try:
        resized = _resize_image_for_vision(image_bytes)
        result, _ = engine(resized)
    except Exception:
        return ""
    if not result:
        return ""
    lines = [
        str(item[1]).strip()
        for item in result
        if isinstance(item, (list, tuple)) and len(item) >= 2 and str(item[1]).strip()
    ]
    return "\n".join(lines).strip()


def normalize_drive_folder_ref(raw: str) -> tuple[str, str | None]:
    """Extrai o ID puro da pasta do Google Drive e eventual `resourcekey` de URLs completas."""
    cleaned = raw.strip()
    if not cleaned:
        return "", None

    if cleaned.startswith("local:"):
        return cleaned, None

    parsed = urlparse(cleaned)
    qs = parse_qs(parsed.query)
    resource_key = qs.get("resourcekey", [None])[0] or qs.get("resourceKey", [None])[0]

    folder_match = re.search(r"/folders/([a-zA-Z0-9_-]+)", cleaned)
    if folder_match:
        return folder_match.group(1), resource_key

    if "id" in qs and qs["id"]:
        return qs["id"][0], resource_key

    return cleaned, resource_key


def _format_audio_timestamp(seconds: float | int) -> str:
    sec_int = max(0, int(seconds))
    mins = sec_int // 60
    secs = sec_int % 60
    return f"{mins:02d}:{secs:02d}"


def _transcribe_audio_cloudflare(
    audio_bytes: bytes,
    settings: Settings | None,
) -> list[tuple[str, str, int]]:
    """Transcreve áudio via Cloudflare Workers AI (@cf/openai/whisper-large-v3-turbo) com timestamps."""
    if (
        settings is None
        or settings.ENV == "test"
        or not settings.CLOUDFLARE_ACCOUNT_ID
        or not settings.CLOUDFLARE_WORKERS_AI_TOKEN
        or not audio_bytes
    ):
        return []

    import httpx

    url = (
        f"https://api.cloudflare.com/client/v4/accounts/{settings.CLOUDFLARE_ACCOUNT_ID}"
        "/ai/run/@cf/openai/whisper-large-v3-turbo"
    )
    headers = {
        "Authorization": f"Bearer {settings.CLOUDFLARE_WORKERS_AI_TOKEN}",
        "Content-Type": "application/json",
    }
    b64_audio = base64.b64encode(audio_bytes).decode("ascii")
    try:
        with httpx.Client(timeout=90.0) as client:
            resp = client.post(url, headers=headers, json={"audio": b64_audio})
        if resp.status_code != 200:
            return []
        result = resp.json().get("result") or {}
    except Exception:
        return []

    raw_segments = result.get("segments")
    if isinstance(raw_segments, list) and raw_segments:
        grouped: list[tuple[str, str, int]] = []
        bucket_start: int | None = None
        bucket_texts: list[str] = []
        for seg in raw_segments:
            txt = str(seg.get("text") or "").strip()
            if not txt:
                continue
            start_sec = int(float(seg.get("start") or 0))
            if bucket_start is None:
                bucket_start = start_sec
            bucket_texts.append(txt)
            if start_sec - bucket_start >= 45 and len(" ".join(bucket_texts).split()) >= 40:
                end_sec = int(float(seg.get("end") or start_sec))
                label = f"Áudio {_format_audio_timestamp(bucket_start)}–{_format_audio_timestamp(end_sec)}"
                grouped.append((label, " ".join(bucket_texts), bucket_start))
                bucket_start = None
                bucket_texts = []
        if bucket_texts and bucket_start is not None:
            label = f"Áudio {_format_audio_timestamp(bucket_start)}"
            grouped.append((label, " ".join(bucket_texts), bucket_start))
        if grouped:
            return grouped

    full_txt = str(result.get("text") or "").strip()
    if full_txt:
        return [("Áudio 00:00", full_txt, 0)]
    return []


def _build_contextual_passage(
    folder_name: str,
    title: str,
    doc_year: int | None,
    citation_label: str,
    text: str,
) -> str:
    """Prefixa metadados estruturais ao chunk antes da vetorização (Anthropic Contextual Retrieval)."""
    year_str = str(doc_year) if doc_year else "s/d"
    return f"[Pasta: {folder_name} | Documento: {title} | Ano: {year_str} | Seção: {citation_label}]\n{text}"


def _split_words(text: str, max_words: int) -> list[str]:
    words = text.split()
    if not words:
        return []
    return [" ".join(words[i : i + max_words]) for i in range(0, len(words), max_words)]


def extract_text_segments_with_meta(
    filename: str,
    mime_type: str,
    data: bytes,
    settings: Settings | None = None,
) -> tuple[list[tuple[str, str]], bool]:
    """Extrai segmentos `(citation_label, text)` com fallback OCR e indica `used_ocr`."""
    lower_name = filename.casefold()
    segments: list[tuple[str, str]] = []
    used_ocr = False

    if mime_type == "application/pdf" or lower_name.endswith(".pdf"):
        import fitz

        page_results: dict[int, tuple[str, str]] = {}
        ocr_tasks: list[tuple[int, bytes, str]] = []
        with fitz.open(stream=data, filetype="pdf") as pdf:
            for idx, page in enumerate(pdf):
                txt = page.get_text("text").strip()
                if len(txt) >= 25:
                    page_results[idx] = (f"Pág. {idx + 1}", txt)
                elif len(ocr_tasks) < 60:
                    png_bytes = page.get_pixmap(dpi=150).tobytes("png")
                    ocr_tasks.append((idx, png_bytes, txt))
                elif txt:
                    page_results[idx] = (f"Pág. {idx + 1}", txt)

        if ocr_tasks:
            def _run_ocr_task(task: tuple[int, bytes, str]) -> tuple[int, str, str]:
                p_idx, p_bytes, fb_txt = task
                return p_idx, _ocr_image_bytes(p_bytes, settings), fb_txt

            with ThreadPoolExecutor(max_workers=min(4, len(ocr_tasks))) as pool:
                for p_idx, ocr_txt, fb_txt in pool.map(_run_ocr_task, ocr_tasks):
                    if ocr_txt:
                        page_results[p_idx] = (f"Pág. {p_idx + 1} (OCR)", ocr_txt)
                        used_ocr = True
                    elif fb_txt:
                        page_results[p_idx] = (f"Pág. {p_idx + 1}", fb_txt)

        segments = [page_results[i] for i in sorted(page_results)]
        return segments, used_ocr

    if mime_type in SUPPORTED_IMAGE_MIMES or lower_name.endswith(SUPPORTED_IMAGE_EXTS):
        ocr_txt = _ocr_image_bytes(data, settings)
        if ocr_txt:
            segments.append(("Imagem (OCR)", ocr_txt))
            used_ocr = True
        return segments, used_ocr

    if (
        mime_type == "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        or lower_name.endswith(".docx")
    ):
        import docx

        doc = docx.Document(io.BytesIO(data))
        paragraphs = [p.text.strip() for p in doc.paragraphs if p.text and p.text.strip()]
        if paragraphs:
            joined = "\n\n".join(paragraphs)
            segments.append(("Documento DOCX", joined))
        return segments, used_ocr

    if mime_type.startswith("text/") or lower_name.endswith((".md", ".txt", ".markdown")):
        decoded = data.decode("utf-8", errors="replace").strip()
        if decoded:
            segments.append(("Texto", decoded))
        return segments, used_ocr

    if mime_type in SUPPORTED_AUDIO_MIMES or lower_name.endswith(SUPPORTED_AUDIO_EXTS):
        audio_segs = _transcribe_audio_cloudflare(data, settings)
        if audio_segs:
            segments.extend((label, txt) for label, txt, _ in audio_segs)
            used_ocr = True
        return segments, used_ocr

    return segments, used_ocr


def extract_text_segments(
    filename: str,
    mime_type: str,
    data: bytes,
    settings: Settings | None = None,
) -> list[tuple[str, str]]:
    """Extrai segmentos `(citation_label, text)` de PDF, imagem (OCR), DOCX, MD ou TXT."""
    segments, _ = extract_text_segments_with_meta(filename, mime_type, data, settings)
    return segments


def _extract_year(title: str, full_text: str) -> int | None:
    for source in (title, full_text[:1000]):
        m = re.search(r"\b(19\d{2}|20\d{2})\b", source)
        if m:
            return int(m.group(1))
    return None


def _try_upload_r2(
    settings: Settings | None,
    folder_id: str,
    drive_file_id: str,
    mime_type: str,
    data: bytes,
) -> str | None:
    if (
        settings is None
        or settings.ENV == "test"
        or not settings.R2_ACCOUNT_ID
        or not settings.R2_ACCESS_KEY_ID
        or not settings.R2_SECRET_ACCESS_KEY
    ):
        return None

    import boto3

    client = boto3.client(
        "s3",
        endpoint_url=f"https://{settings.R2_ACCOUNT_ID}.r2.cloudflarestorage.com",
        aws_access_key_id=settings.R2_ACCESS_KEY_ID,
        aws_secret_access_key=settings.R2_SECRET_ACCESS_KEY,
        region_name="auto",
    )
    key = f"{folder_id}/{drive_file_id}"
    client.put_object(
        Bucket=settings.R2_BUCKET_NAME,
        Key=key,
        Body=data,
        ContentType=mime_type,
    )
    return key


_GRAPH_STOPWORDS = {
    "sobre", "entre", "para", "como", "mais", "menos", "pela", "pelo", "pelos", "pelas",
    "esta", "este", "esse", "essa", "isso", "isto", "aquele", "aquela", "muito", "muita",
    "todos", "todas", "cada", "onde", "quando", "porque", "assim", "entao", "então",
    "ainda", "tambem", "também", "mesmo", "mesma", "forma", "parte", "texto", "carta",
    "cartas", "abertas", "indice", "índice", "capitulo", "capítulo", "pagina", "página",
    "livro", "leis", "documento", "anexo", "folha", "suplemento", "atual", "complemento",
    "nosso", "nossa", "seu", "sua", "seus", "suas", "dele", "dela", "foram", "seria",
    "estava", "estao", "estão", "tinha", "temos", "podem", "pode", "deve", "sendo",
    "atraves", "através", "durante", "antes", "depois", "agora", "sempre", "nunca",
    "imagem", "trecho",
}

_PT_LOWER_CONNECTORS = {"de", "da", "do", "das", "dos", "e"}


def _extract_auto_concepts(
    title: str, full_text: str, max_concepts: int = 8
) -> list[tuple[str, str]]:
    """Extrai conceitos-chave compostos e termos recorrentes para popular o Grafo Vivo."""
    from collections import Counter

    sample = f"{title}\n{full_text[:12000]}"
    # Expressões compostas capitalizadas (2 a 3 palavras significativas)
    phrase_pattern = re.compile(
        r"\b([A-ZÁÉÍÓÚÂÊÔÃÕÇ][a-záéíóúâêôãõç]{2,}(?:\s+(?:de|da|do|das|dos)\s+|\s+)[A-ZÁÉÍÓÚÂÊÔÃÕÇ][a-záéíóúâêôãõç]{2,}(?:\s+[A-ZÁÉÍÓÚÂÊÔÃÕÇ][a-záéíóúâêôãõç]{2,})?)\b"
    )
    phrase_counts: Counter[str] = Counter()
    for match in phrase_pattern.findall(sample):
        clean = " ".join(match.split())
        words = [w.casefold() for w in clean.split() if w.casefold() not in _PT_LOWER_CONNECTORS]
        if len(words) < 2 or any(w in _GRAPH_STOPWORDS for w in words):
            continue
        phrase_counts[clean] += 1

    chosen: list[tuple[str, str]] = []
    seen_lower: set[str] = set()
    for phrase, _ in phrase_counts.most_common(max_concepts):
        key = phrase.casefold()
        if key not in seen_lower:
            seen_lower.add(key)
            chosen.append((phrase, "Conceito extraído automaticamente do acervo."))

    if len(chosen) < 4:
        word_counts: Counter[str] = Counter()
        for raw_w in re.findall(r"\b[A-Za-zÁÉÍÓÚÂÊÔÃÕÇáéíóúâêôãõç]{5,}\b", full_text[:15000]):
            lw = raw_w.casefold()
            if lw in _GRAPH_STOPWORDS or lw in seen_lower:
                continue
            word_counts[lw] += 1
        for lw, cnt in word_counts.most_common(max_concepts * 2):
            if cnt < 2:
                break
            display = lw.capitalize()
            if lw not in seen_lower:
                seen_lower.add(lw)
                chosen.append((display, "Termo recorrente identificado no acervo."))
            if len(chosen) >= max_concepts:
                break

    return chosen[:max_concepts]


async def _upsert_doc_concept(
    db: AsyncSession,
    document: Document,
    name: str,
    category: str,
    summary: str | None,
    relevance: float,
) -> GraphConcept:
    concept = (
        await db.execute(select(GraphConcept).where(GraphConcept.name == name))
    ).scalar_one_or_none()
    if concept is None:
        concept = GraphConcept(name=name, category=category, summary=summary)
        db.add(concept)
        await db.flush()

    existing_link = (
        await db.execute(
            select(GraphDocumentConcept).where(
                GraphDocumentConcept.concept_id == concept.id,
                GraphDocumentConcept.document_id == document.id,
            )
        )
    ).scalar_one_or_none()
    if existing_link is None:
        db.add(
            GraphDocumentConcept(
                concept_id=concept.id,
                document_id=document.id,
                relevance=relevance,
            )
        )
    return concept


async def _update_graph_from_glossary(
    db: AsyncSession,
    document: Document,
    full_text: str,
) -> None:
    terms = (
        await db.execute(select(GlossaryTerm).where(GlossaryTerm.active.is_(True)))
    ).scalars().all()

    norm_text = full_text.casefold()
    matched_concepts: list[GraphConcept] = []
    seen_ids: set[Any] = set()

    for term in terms:
        candidates = [term.canonical_term, *(term.variants or [])]
        if any(c.casefold() in norm_text for c in candidates if c):
            concept = await _upsert_doc_concept(
                db, document, term.canonical_term, "glossario", term.definition, 0.900
            )
            if concept.id not in seen_ids:
                seen_ids.add(concept.id)
                matched_concepts.append(concept)

    for auto_name, auto_summary in _extract_auto_concepts(document.title, full_text):
        concept = await _upsert_doc_concept(
            db, document, auto_name, "conceito", auto_summary, 0.780
        )
        if concept.id not in seen_ids:
            seen_ids.add(concept.id)
            matched_concepts.append(concept)

    for c1, c2 in combinations(matched_concepts, 2):
        src, dst = (c1.id, c2.id) if str(c1.id) < str(c2.id) else (c2.id, c1.id)
        edge = (
            await db.execute(
                select(GraphEdge).where(
                    GraphEdge.source_concept_id == src,
                    GraphEdge.target_concept_id == dst,
                )
            )
        ).scalar_one_or_none()
        if edge is None:
            db.add(GraphEdge(source_concept_id=src, target_concept_id=dst, cooccurrence_weight=1))
        else:
            edge.cooccurrence_weight += 1


async def rebuild_knowledge_graph(db: AsyncSession) -> dict[str, int]:
    """Reconstrói nós e arestas do Grafo Vivo de forma idempotente e sem queries N+1."""
    from sqlalchemy import func

    # Limpa vínculos e arestas antes de recalcular para evitar acúmulo infinito de pesos e nós órfãos
    await db.execute(delete(GraphEdge))
    await db.execute(delete(GraphDocumentConcept))

    docs = (
        await db.execute(select(Document).where(Document.ingestion_status == "indexed"))
    ).scalars().all()
    if not docs:
        await db.commit()
        return {"documents_processed": 0, "concepts": 0, "edges": 0}

    terms = (
        await db.execute(select(GlossaryTerm).where(GlossaryTerm.active.is_(True)))
    ).scalars().all()

    doc_ids = [d.id for d in docs]
    chunk_rows = (
        await db.execute(
            select(DocumentChunk.document_id, DocumentChunk.content)
            .where(DocumentChunk.document_id.in_(doc_ids))
            .order_by(DocumentChunk.document_id, DocumentChunk.chunk_index.asc())
        )
    ).all()
    chunks_by_doc: dict[Any, list[str]] = {}
    for doc_id, content in chunk_rows:
        chunks_by_doc.setdefault(doc_id, []).append(content)

    existing_concepts = {
        c.name: c
        for c in (await db.execute(select(GraphConcept))).scalars().all()
    }

    doc_concept_rows: list[GraphDocumentConcept] = []
    edge_weights: Counter[tuple[Any, Any]] = Counter()
    processed = 0

    for doc in docs:
        chunk_texts = chunks_by_doc.get(doc.id)
        if not chunk_texts:
            continue
        processed += 1
        full_text = "\n\n".join(chunk_texts)
        norm_text = full_text.casefold()

        doc_concepts: list[tuple[GraphConcept, float]] = []
        seen_names: set[str] = set()

        for term in terms:
            candidates = [term.canonical_term, *(term.variants or [])]
            if any(c.casefold() in norm_text for c in candidates if c):
                concept = existing_concepts.get(term.canonical_term)
                if concept is None:
                    concept = GraphConcept(
                        name=term.canonical_term,
                        category="glossario",
                        summary=term.definition,
                    )
                    db.add(concept)
                    await db.flush()
                    existing_concepts[term.canonical_term] = concept
                if term.canonical_term not in seen_names:
                    seen_names.add(term.canonical_term)
                    doc_concepts.append((concept, 0.900))

        for auto_name, auto_summary in _extract_auto_concepts(doc.title, full_text):
            concept = existing_concepts.get(auto_name)
            if concept is None:
                concept = GraphConcept(
                    name=auto_name,
                    category="conceito",
                    summary=auto_summary,
                )
                db.add(concept)
                await db.flush()
                existing_concepts[auto_name] = concept
            if auto_name not in seen_names:
                seen_names.add(auto_name)
                doc_concepts.append((concept, 0.780))

        for concept, relevance in doc_concepts:
            doc_concept_rows.append(
                GraphDocumentConcept(
                    concept_id=concept.id,
                    document_id=doc.id,
                    relevance=relevance,
                )
            )

        for (c1, _), (c2, _) in combinations(doc_concepts, 2):
            src, dst = (c1.id, c2.id) if str(c1.id) < str(c2.id) else (c2.id, c1.id)
            edge_weights[(src, dst)] += 1

    if doc_concept_rows:
        db.add_all(doc_concept_rows)
    if edge_weights:
        db.add_all(
            [
                GraphEdge(source_concept_id=src, target_concept_id=dst, cooccurrence_weight=weight)
                for (src, dst), weight in edge_weights.items()
            ]
        )

    await db.commit()
    concepts_count = (await db.execute(select(func.count(GraphConcept.id)))).scalar_one()
    edges_count = (await db.execute(select(func.count(GraphEdge.source_concept_id)))).scalar_one()
    return {
        "documents_processed": processed,
        "concepts": int(concepts_count or 0),
        "edges": int(edges_count or 0),
    }


async def ingest_bytes_into_folder(
    db: AsyncSession,
    folder: DriveFolder,
    drive_file_id: str,
    title: str,
    mime_type: str,
    data: bytes,
    drive_web_url: str | None = None,
    md5_checksum: str | None = None,
    settings: Settings | None = None,
) -> dict[str, Any]:
    """Ingere e indexa bytes de documento em uma pasta, com deduplicação por hash."""
    file_hash = hashlib.sha256(data).hexdigest()

    doc = (
        await db.execute(select(Document).where(Document.drive_file_id == drive_file_id))
    ).scalar_one_or_none()

    if doc is not None and doc.file_hash == file_hash and doc.ingestion_status == "indexed":
        return {"status": "skipped", "document_id": str(doc.id), "title": title, "used_ocr": False}

    start_seconds_by_label: dict[str, int] = {}
    lower_name = title.casefold()
    if mime_type in SUPPORTED_AUDIO_MIMES or lower_name.endswith(SUPPORTED_AUDIO_EXTS):
        audio_segs = await asyncio.to_thread(_transcribe_audio_cloudflare, data, settings)
        segments = [(lbl, txt) for lbl, txt, _ in audio_segs]
        start_seconds_by_label = {lbl: sec for lbl, _, sec in audio_segs}
        used_ocr = bool(segments)
    else:
        segments, used_ocr = await asyncio.to_thread(
            extract_text_segments_with_meta, title, mime_type, data, settings
        )
    if not segments:
        if doc is None:
            doc = Document(
                folder_id=folder.id,
                drive_file_id=drive_file_id,
                title=title,
                mime_type=mime_type,
                file_hash=file_hash,
                authority_weight=folder.authority_weight,
                drive_web_url=drive_web_url,
                ingestion_status="error",
                error_message="Nenhum texto extraível encontrado (imagem ilegível ou formato não suportado).",
                metadata_={"md5_checksum": md5_checksum} if md5_checksum else {},
            )
            db.add(doc)
        else:
            doc.ingestion_status = "error"
            doc.error_message = "Nenhum texto extraível encontrado."
            doc.updated_at = datetime.now(timezone.utc)
        await db.commit()
        await db.refresh(doc)
        return {"status": "error", "document_id": str(doc.id), "title": title, "used_ocr": False}

    full_text = "\n\n".join(txt for _, txt in segments)
    doc_year = _extract_year(title, full_text)
    r2_key = await asyncio.to_thread(
        _try_upload_r2,
        settings,
        str(folder.id),
        drive_file_id,
        mime_type,
        data,
    )

    auto_topics = [name for name, _ in _extract_auto_concepts(title, full_text, max_concepts=4)]
    clean_excerpt = " ".join(full_text.split())[:260]
    if len(full_text) > 260:
        clean_excerpt = f"{clean_excerpt}..."

    base_meta: dict[str, Any] = {
        "used_ocr": used_ocr,
        "source_guide": {
            "summary_excerpt": clean_excerpt,
            "key_topics": auto_topics,
        },
    }
    if md5_checksum:
        base_meta["md5_checksum"] = md5_checksum

    if doc is None:
        doc = Document(
            folder_id=folder.id,
            drive_file_id=drive_file_id,
            title=title,
            mime_type=mime_type,
            file_hash=file_hash,
            doc_year=doc_year,
            authority_weight=folder.authority_weight,
            r2_object_key=r2_key,
            drive_web_url=drive_web_url,
            ingestion_status="processing",
            metadata_=base_meta,
        )
        db.add(doc)
        await db.flush()
    else:
        doc.folder_id = folder.id
        doc.title = title
        doc.mime_type = mime_type
        doc.file_hash = file_hash
        doc.doc_year = doc_year
        doc.authority_weight = folder.authority_weight
        if r2_key:
            doc.r2_object_key = r2_key
        if drive_web_url:
            doc.drive_web_url = drive_web_url
        doc.error_message = None
        doc.ingestion_status = "processing"
        doc.updated_at = datetime.now(timezone.utc)
        doc.metadata_ = {**(doc.metadata_ or {}), **base_meta}
        await db.execute(delete(DocumentChunk).where(DocumentChunk.document_id == doc.id))

    raw_chunks: list[tuple[str, str, str, int | None]] = []
    for citation_label, seg_text in segments:
        start_sec = start_seconds_by_label.get(citation_label)
        if start_sec is None:
            m_audio = re.match(r"Áudio\s+(\d{2}):(\d{2})", citation_label)
            if m_audio:
                start_sec = int(m_audio.group(1)) * 60 + int(m_audio.group(2))
        for parent_text in _split_words(seg_text, 1400):
            for child_text in _split_words(parent_text, 350):
                raw_chunks.append((child_text, parent_text, citation_label, start_sec))

    contextual_passages = [
        _build_contextual_passage(folder.name, title, doc_year, citation_label, child_text)
        for child_text, _, citation_label, _ in raw_chunks
    ]
    embedder = get_query_embedder()
    vectors = await asyncio.to_thread(
        embedder.embed_passages,
        contextual_passages,
    )

    for idx, ((child_text, parent_text, citation_label, start_sec), vec) in enumerate(
        zip(raw_chunks, vectors)
    ):
        db.add(
            DocumentChunk(
                document_id=doc.id,
                chunk_index=idx,
                content=child_text,
                parent_content=parent_text,
                citation_label=citation_label,
                start_second=start_sec,
                embedding=vec,
            )
        )

    doc.ingestion_status = "indexed"
    doc.updated_at = datetime.now(timezone.utc)

    await _update_graph_from_glossary(db, doc, full_text)
    await db.execute(delete(SemanticCache).where(SemanticCache.is_curated_pin.is_(False)))
    await db.commit()
    await db.refresh(doc)

    return {
        "status": "indexed",
        "document_id": str(doc.id),
        "title": doc.title,
        "chunks": len(raw_chunks),
        "used_ocr": used_ocr,
    }


def _list_and_download_drive_files_sync(
    credentials_b64: str,
    root_folder_id: str,
    resource_key: str | None,
    existing_md5_by_file_id: dict[str, str],
    max_files: int = 5000,
    max_batch_weight: int = 4,
) -> dict[str, Any]:
    from google.oauth2 import service_account
    from googleapiclient.discovery import build
    from googleapiclient.errors import HttpError
    from googleapiclient.http import MediaIoBaseDownload

    info = json.loads(base64.b64decode(credentials_b64).decode("utf-8"))
    service_email = info.get("client_email", "service-account")
    creds = service_account.Credentials.from_service_account_info(
        info,
        scopes=["https://www.googleapis.com/auth/drive.readonly"],
    )
    service = build("drive", "v3", credentials=creds, cache_discovery=False)

    extra_headers = {}
    if resource_key:
        extra_headers["X-Goog-Drive-Resource-Keys"] = f"{root_folder_id}/{resource_key}"

    try:
        root_req = service.files().get(
            fileId=root_folder_id,
            fields="id, name, mimeType, shortcutDetails(targetId, targetMimeType)",
            supportsAllDrives=True,
        )
        if extra_headers:
            root_req.headers.update(extra_headers)
        root_meta = root_req.execute()
    except HttpError as exc:
        code = getattr(exc.resp, "status", None)
        if code in (403, 404):
            raise PermissionError(
                f"Pasta '{root_folder_id}' inacessível no Google Drive (HTTP {code}). "
                f"Compartilhe a pasta como Leitor com {service_email} e tente novamente."
            ) from exc
        raise

    effective_root_id = root_meta.get("id", root_folder_id)
    if root_meta.get("mimeType") == "application/vnd.google-apps.shortcut":
        sd = root_meta.get("shortcutDetails") or {}
        if sd.get("targetId"):
            effective_root_id = sd["targetId"]

    discovered: list[dict[str, Any]] = []
    unsupported_count = 0
    queue: list[tuple[str, int]] = [(effective_root_id, 0)]
    visited: set[str] = set()

    while queue and len(discovered) < max_files:
        curr_folder, depth = queue.pop(0)
        if curr_folder in visited or depth > 12:
            continue
        visited.add(curr_folder)

        page_token: str | None = None
        while len(discovered) < max_files:
            req = service.files().list(
                q=f"'{curr_folder}' in parents and trashed = false",
                fields="nextPageToken, files(id, name, mimeType, md5Checksum, webViewLink, size, shortcutDetails(targetId, targetMimeType))",
                pageSize=100,
                pageToken=page_token,
                supportsAllDrives=True,
                includeItemsFromAllDrives=True,
            )
            if extra_headers:
                req.headers.update(extra_headers)
            resp = req.execute()

            for item in resp.get("files", []):
                mime = item.get("mimeType", "")
                fid = item["id"]
                if mime == "application/vnd.google-apps.shortcut":
                    sd = item.get("shortcutDetails") or {}
                    target_id = sd.get("targetId")
                    target_mime = sd.get("targetMimeType", "")
                    if not target_id:
                        continue
                    mime = target_mime
                    fid = target_id

                if mime == "application/vnd.google-apps.folder":
                    queue.append((fid, depth + 1))
                    continue

                if mime not in SUPPORTED_EXPORT_MIME and mime not in SUPPORTED_BINARY_MIMES:
                    unsupported_count += 1
                    continue

                discovered.append({**item, "id": fid, "mimeType": mime})
                if len(discovered) >= max_files:
                    break

            page_token = resp.get("nextPageToken")
            if not page_token:
                break

    payloads: list[dict[str, Any]] = []
    batch_weight = 0
    pending_count = 0
    for item in discovered:
        fid = item["id"]
        mime = item.get("mimeType", "")
        md5 = item.get("md5Checksum")
        if md5 and existing_md5_by_file_id.get(fid) == md5:
            payloads.append({"id": fid, "name": item["name"], "skipped_md5": True})
            continue

        item_weight = 4 if (mime == "application/pdf" or mime in SUPPORTED_AUDIO_MIMES) else 1
        if batch_weight > 0 and batch_weight + item_weight > max_batch_weight:
            pending_count += 1
            continue

        buf = io.BytesIO()
        if mime in SUPPORTED_EXPORT_MIME:
            export_mime, _ = SUPPORTED_EXPORT_MIME[mime]
            dl_req = service.files().export_media(fileId=fid, mimeType=export_mime)
            effective_mime = export_mime
        else:
            dl_req = service.files().get_media(fileId=fid, supportsAllDrives=True)
            effective_mime = mime

        if extra_headers:
            dl_req.headers.update(extra_headers)

        downloader = MediaIoBaseDownload(buf, dl_req)
        done = False
        while not done:
            _, done = downloader.next_chunk()

        batch_weight += item_weight
        payloads.append(
            {
                "id": fid,
                "name": item["name"],
                "mime_type": effective_mime,
                "web_view_link": item.get("webViewLink"),
                "md5": md5,
                "data": buf.getvalue(),
                "skipped_md5": False,
            }
        )

    return {
        "items": payloads,
        "unsupported": unsupported_count,
        "pending": pending_count,
    }


async def sync_drive_folder(
    db: AsyncSession,
    folder: DriveFolder,
    settings: Settings,
    retry_errors: bool = False,
) -> dict[str, Any]:
    """Sincroniza uma pasta do Google Drive (ou gera amostra determinística em ENV=test)."""
    if settings.ENV == "test":
        demo_bytes = (
            f"Documento sincronizado automaticamente da pasta {folder.name} (2025).\n"
            "Estudo e consulta doutrinária com fidelidade às fontes autorizadas."
        ).encode("utf-8")
        res = await ingest_bytes_into_folder(
            db=db,
            folder=folder,
            drive_file_id=f"demo-sync-{folder.id}",
            title=f"Síntese {folder.name} (2025).txt",
            mime_type="text/plain",
            data=demo_bytes,
            settings=settings,
        )
        folder.last_synced_at = datetime.now(timezone.utc)
        await db.commit()
        return {
            "folder_id": str(folder.id),
            "folder_name": folder.name,
            "scanned": 1,
            "indexed": 1 if res["status"] == "indexed" else 0,
            "ocr_used": 1 if res.get("used_ocr") else 0,
            "skipped": 1 if res["status"] == "skipped" else 0,
            "errors": 1 if res["status"] == "error" else 0,
            "unsupported": 0,
            "pending": 0,
            "processed_titles": [],
        }

    if folder.drive_folder_id.startswith("local:"):
        return {
            "folder_id": str(folder.id),
            "folder_name": folder.name,
            "scanned": 0,
            "indexed": 0,
            "ocr_used": 0,
            "skipped": 0,
            "errors": 0,
            "unsupported": 0,
            "pending": 0,
            "processed_titles": [],
            "detail": "Pasta local usa upload direto ou ingest_local.py.",
        }

    if not settings.GOOGLE_DRIVE_CREDENTIALS_JSON_B64:
        raise RuntimeError("GOOGLE_DRIVE_CREDENTIALS_JSON_B64 não configurado no servidor.")

    clean_id, extracted_rk = normalize_drive_folder_ref(folder.drive_folder_id)
    effective_rk = folder.resource_key or extracted_rk

    if retry_errors:
        await db.execute(
            delete(Document).where(
                Document.folder_id == folder.id,
                Document.ingestion_status == "error",
            )
        )
        await db.commit()

    existing_docs = (
        await db.execute(select(Document).where(Document.ingestion_status == "indexed"))
    ).scalars().all()
    md5_map = {
        d.drive_file_id: str(d.metadata_.get("md5_checksum"))
        for d in existing_docs
        if d.metadata_ and d.metadata_.get("md5_checksum")
    }

    scan_result = await asyncio.to_thread(
        _list_and_download_drive_files_sync,
        settings.GOOGLE_DRIVE_CREDENTIALS_JSON_B64,
        clean_id,
        effective_rk,
        md5_map,
    )
    items = scan_result["items"]
    unsupported = int(scan_result.get("unsupported", 0))
    pending = int(scan_result.get("pending", 0))

    indexed = 0
    ocr_used = 0
    skipped = 0
    errors = 0
    processed_titles: list[str] = []
    for item in items:
        if item.get("skipped_md5"):
            skipped += 1
            continue
        res = await ingest_bytes_into_folder(
            db=db,
            folder=folder,
            drive_file_id=item["id"],
            title=item["name"],
            mime_type=item["mime_type"],
            data=item["data"],
            drive_web_url=item.get("web_view_link"),
            md5_checksum=item.get("md5"),
            settings=settings,
        )
        processed_titles.append(item["name"])
        if res["status"] == "indexed":
            indexed += 1
            if res.get("used_ocr"):
                ocr_used += 1
        elif res["status"] == "skipped":
            skipped += 1
        else:
            errors += 1

    folder.last_synced_at = datetime.now(timezone.utc)
    await db.commit()

    return {
        "folder_id": str(folder.id),
        "folder_name": folder.name,
        "scanned": len(items),
        "indexed": indexed,
        "ocr_used": ocr_used,
        "skipped": skipped,
        "errors": errors,
        "unsupported": unsupported,
        "pending": pending,
        "processed_titles": processed_titles,
    }
