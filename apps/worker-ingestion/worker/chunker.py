from __future__ import annotations

import math
import os
from collections.abc import Iterable
from dataclasses import dataclass
from functools import lru_cache
from typing import Any

from worker.extractors import ExtractedSegment

EMBEDDING_DIMENSION = 384
DEFAULT_EMBEDDING_MODEL = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"


@dataclass
class DocumentChunk:
    chunk_index: int
    content: str
    parent_content: str
    citation_label: str
    start_second: int | None = None
    embedding: list[float] | None = None


def _split_words(text: str, max_words: int) -> list[str]:
    words = text.split()
    return [
        " ".join(words[index : index + max_words])
        for index in range(0, len(words), max_words)
    ]


def chunk_segments(
    segments: Iterable[ExtractedSegment],
    child_tokens: int = 400,
    parent_tokens: int = 1600,
) -> list[DocumentChunk]:
    if child_tokens < 1 or parent_tokens < child_tokens:
        raise ValueError("parent_tokens deve ser maior ou igual a child_tokens positivos.")

    chunks: list[DocumentChunk] = []
    for segment in segments:
        for parent_text in _split_words(segment.text, parent_tokens):
            for child_text in _split_words(parent_text, child_tokens):
                chunks.append(
                    DocumentChunk(
                        chunk_index=len(chunks),
                        content=child_text,
                        parent_content=parent_text,
                        citation_label=segment.citation_label,
                        start_second=segment.start_second,
                    )
                )
    return chunks


@lru_cache(maxsize=1)
def _load_embedding_model(model_name: str) -> Any:
    try:
        from fastembed import TextEmbedding
    except ImportError as exc:
        raise RuntimeError("Instale fastembed para gerar embeddings locais.") from exc
    return TextEmbedding(
        model_name=model_name,
        threads=max(1, (os.cpu_count() or 2) - 1),
        providers=["CPUExecutionProvider"],
    )


def generate_embeddings(
    texts: Iterable[str],
    model: Any | None = None,
    model_name: str = DEFAULT_EMBEDDING_MODEL,
) -> list[list[float]]:
    source_texts = list(texts)
    if not source_texts:
        return []

    embedder = model or _load_embedding_model(model_name)
    vectors = list(embedder.embed([f"passage: {text}" for text in source_texts]))
    if len(vectors) != len(source_texts):
        raise ValueError("O modelo retornou quantidade de embeddings diferente da entrada.")

    result: list[list[float]] = []
    for vector in vectors:
        values = [float(value) for value in vector]
        if len(values) != EMBEDDING_DIMENSION:
            raise ValueError(
                f"Embedding inválido: esperadas {EMBEDDING_DIMENSION} dimensões, "
                f"recebidas {len(values)}."
            )
        if not all(math.isfinite(value) for value in values):
            raise ValueError("Embedding contém valores não finitos.")
        result.append(values)
    return result
