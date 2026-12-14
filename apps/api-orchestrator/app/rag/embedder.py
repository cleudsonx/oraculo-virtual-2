from __future__ import annotations

import hashlib
import math
from typing import Protocol

from app.config import get_settings


class EmbedderProtocol(Protocol):
    def embed_query(self, text: str) -> list[float]: ...
    def embed_passages(self, texts: list[str]) -> list[list[float]]: ...


class FastEmbedQueryEmbedder:
    """Singleton FastEmbed ONNX para consultas com prefixo E5 obrigatório."""

    def __init__(self, model_name: str) -> None:
        from fastembed import TextEmbedding

        self._model = TextEmbedding(model_name=model_name)

    def embed_query(self, text: str) -> list[float]:
        prefixed = f"query: {text.strip()}"
        vec = next(self._model.embed([prefixed]))
        return [float(x) for x in vec.tolist()]

    def embed_passages(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []
        prefixed = [f"passage: {t.strip()}" for t in texts]
        return [[float(x) for x in v.tolist()] for v in self._model.embed(prefixed)]


class DeterministicTestEmbedder:
    """Fallback determinístico 384d para ENV=test sem baixar pesos ONNX."""

    def __init__(self, dim: int = 384) -> None:
        self._dim = dim

    def embed_query(self, text: str) -> list[float]:
        tokens = text.lower().split()
        vec = [0.0] * self._dim
        if not tokens:
            vec[0] = 1.0
            return vec
        for tok in tokens:
            digest = hashlib.sha256(tok.encode("utf-8")).digest()
            idx = int.from_bytes(digest[:4], "big") % self._dim
            sign = 1.0 if (digest[4] % 2 == 0) else -1.0
            vec[idx] += sign
        norm = math.sqrt(sum(v * v for v in vec)) or 1.0
        return [v / norm for v in vec]

    def embed_passages(self, texts: list[str]) -> list[list[float]]:
        return [self.embed_query(t) for t in texts]


_embedder_instance: EmbedderProtocol | None = None


def set_embedder_for_tests(embedder: EmbedderProtocol | None) -> None:
    global _embedder_instance
    _embedder_instance = embedder


def get_query_embedder() -> EmbedderProtocol:
    global _embedder_instance
    if _embedder_instance is not None:
        return _embedder_instance

    settings = get_settings()
    if settings.ENV == "test":
        _embedder_instance = DeterministicTestEmbedder(dim=settings.EMBEDDING_DIM)
        return _embedder_instance

    try:
        _embedder_instance = FastEmbedQueryEmbedder(model_name=settings.FASTEMBED_MODEL)
    except ImportError:
        _embedder_instance = DeterministicTestEmbedder(dim=settings.EMBEDDING_DIM)
    return _embedder_instance
