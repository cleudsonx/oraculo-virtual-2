from __future__ import annotations

import io
from dataclasses import dataclass
from pathlib import Path
from typing import Any


@dataclass(frozen=True)
class ExtractedSegment:
    text: str
    citation_label: str
    page_number: int | None = None
    start_second: int | None = None
    end_second: int | None = None


@dataclass(frozen=True)
class ExtractedDocument:
    segments: list[ExtractedSegment]
    duration_seconds: int | None = None

    @property
    def text(self) -> str:
        return "\n\n".join(segment.text for segment in self.segments)


def _extract_pdf(path: Path) -> ExtractedDocument:
    import fitz

    document = fitz.open(path)
    segments: list[ExtractedSegment] = []
    for page_index, page in enumerate(document):
        page_number = page_index + 1
        text = _pdf_page_text(page)
        image_text: list[str] = []

        if text.strip():
            for image in page.get_images(full=True):
                image_data = document.extract_image(image[0]).get("image")
                if image_data:
                    image_text.extend(_ocr_image(image_data))
        else:
            image_text.extend(_ocr_image(page.get_pixmap(dpi=200).tobytes("png")))

        combined = "\n".join(part for part in (text.strip(), *image_text) if part.strip())
        if combined:
            segments.append(
                ExtractedSegment(
                    text=combined,
                    citation_label=f"Pág. {page_number}",
                    page_number=page_number,
                )
            )
    document.close()
    return ExtractedDocument(segments=segments)


def _pdf_page_text(page: Any) -> str:
    data = page.get_text("dict")
    blocks: list[tuple[float, str]] = []
    font_sizes: list[float] = []
    for block in data.get("blocks", []):
        if "lines" not in block:
            continue
        for line in block["lines"]:
            spans = line.get("spans", [])
            line_text = "".join(span.get("text", "") for span in spans).strip()
            if not line_text:
                continue
            size = max((float(span.get("size", 0)) for span in spans), default=0.0)
            font_sizes.append(size)
            blocks.append((size, line_text))

    average_size = sum(font_sizes) / len(font_sizes) if font_sizes else 0
    lines = []
    for size, line_text in blocks:
        if average_size and size >= average_size * 1.2:
            lines.append(f"# {line_text}")
        else:
            lines.append(line_text)
    return "\n".join(lines)


def _ocr_image(image_data: bytes) -> list[str]:
    try:
        import numpy as np
        from paddleocr import PaddleOCR
        from PIL import Image
    except ImportError as exc:
        raise RuntimeError(
            "OCR é necessário para páginas PDF sem texto ou imagens. "
            "Instale os extras [ocr] do worker de ingestão."
        ) from exc

    image = np.asarray(Image.open(io.BytesIO(image_data)).convert("RGB"))
    engine = _get_ocr_engine(PaddleOCR)
    result = engine.ocr(image, cls=True)
    lines: list[str] = []
    for page_result in result or []:
        for item in page_result or []:
            if len(item) > 1 and item[1]:
                lines.append(str(item[1][0]))
    return lines


_ocr_engine: Any | None = None


def _get_ocr_engine(paddle_ocr: Any) -> Any:
    global _ocr_engine
    if _ocr_engine is None:
        _ocr_engine = paddle_ocr(use_angle_cls=True, lang="pt", show_log=False)
    return _ocr_engine


def _extract_docx(path: Path) -> ExtractedDocument:
    try:
        from docx import Document
    except ImportError as exc:
        raise RuntimeError("Instale python-docx para extrair arquivos DOCX.") from exc

    document = Document(path)
    paragraphs: list[str] = []
    for paragraph in document.paragraphs:
        text = paragraph.text.strip()
        if not text:
            continue
        style_name = paragraph.style.name.lower() if paragraph.style else ""
        if style_name.startswith("heading"):
            text = f"# {text}"
        paragraphs.append(text)

    for table in document.tables:
        for row in table.rows:
            paragraphs.append(" | ".join(cell.text.strip() for cell in row.cells))

    text = "\n".join(paragraphs).strip()
    segments = [ExtractedSegment(text=text, citation_label="DOCX")] if text else []
    return ExtractedDocument(segments=segments)


def _extract_text_file(path: Path) -> ExtractedDocument:
    text = path.read_text(encoding="utf-8-sig").strip()
    segments = [ExtractedSegment(text=text, citation_label="Texto")] if text else []
    return ExtractedDocument(segments=segments)


def _extract_audio(path: Path, model_name: str | None = None) -> ExtractedDocument:
    import os

    try:
        from faster_whisper import WhisperModel
    except ImportError as exc:
        raise RuntimeError("Instale faster-whisper para transcrever arquivos de áudio.") from exc

    selected_model = model_name or os.getenv("WHISPER_MODEL", "small")
    model = WhisperModel(selected_model, device="cpu", compute_type="int8")
    segments, info = model.transcribe(str(path), vad_filter=True)
    extracted = [
        ExtractedSegment(
            text=segment.text.strip(),
            citation_label=f"Áudio {_format_timestamp(segment.start)}",
            start_second=int(segment.start),
            end_second=int(segment.end),
        )
        for segment in segments
        if segment.text.strip()
    ]
    duration = int(info.duration) if info.duration is not None else None
    return ExtractedDocument(segments=extracted, duration_seconds=duration)


def _format_timestamp(seconds: float) -> str:
    total_seconds = max(0, int(seconds))
    minutes, second = divmod(total_seconds, 60)
    hours, minute = divmod(minutes, 60)
    if hours:
        return f"{hours:02d}:{minute:02d}:{second:02d}"
    return f"{minute:02d}:{second:02d}"


def extract_file(path: str | Path, whisper_model: str | None = None) -> ExtractedDocument:
    file_path = Path(path)
    suffix = file_path.suffix.lower()
    if suffix == ".pdf":
        return _extract_pdf(file_path)
    if suffix == ".docx":
        return _extract_docx(file_path)
    if suffix in {".md", ".txt"}:
        return _extract_text_file(file_path)
    if suffix in {".mp3", ".m4a", ".wav", ".ogg"}:
        return _extract_audio(file_path, whisper_model)
    raise ValueError(f"Formato de arquivo não suportado: {suffix or '(sem extensão)'}")
