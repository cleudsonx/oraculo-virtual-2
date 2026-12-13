from __future__ import annotations

from typing import Protocol

from app.config import get_settings
from app.rag.retriever import RetrievedChunk


class RerankerProtocol(Protocol):
    def rerank(self, query: str, candidates: list[RetrievedChunk], top_n: int = 6) -> list[RetrievedChunk]: ...


class FastEmbedCrossEncoderReranker:
    def __init__(self, model_name: str) -> None:
        from fastembed.rerank.cross_encoder import TextCrossEncoder

        self._model = TextCrossEncoder(model_name=model_name)

    def rerank(self, query: str, candidates: list[RetrievedChunk], top_n: int = 6) -> list[RetrievedChunk]:
        if len(candidates) <= 1:
            return candidates[:top_n]
        scores = list(self._model.rerank(query, [c.snippet for c in candidates]))
        paired = sorted(zip(candidates, scores), key=lambda item: float(item[1]), reverse=True)
        return [item[0] for item in paired[:top_n]]


class PassthroughReranker:
    """Preserva ordenação RRF+autoridade em ENV=test sem baixar pesos ONNX."""

    def rerank(self, query: str, candidates: list[RetrievedChunk], top_n: int = 6) -> list[RetrievedChunk]:
        return candidates[:top_n]


_reranker_instance: RerankerProtocol | None = None


def get_reranker() -> RerankerProtocol:
    global _reranker_instance
    if _reranker_instance is not None:
        return _reranker_instance

    settings = get_settings()
    if settings.ENV == "test":
        _reranker_instance = PassthroughReranker()
        return _reranker_instance

    try:
        _reranker_instance = FastEmbedCrossEncoderReranker(model_name=settings.RERANKER_ONNX_MODEL)
    except ImportError:
        _reranker_instance = PassthroughReranker()
    return _reranker_instance
