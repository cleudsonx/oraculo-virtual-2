from __future__ import annotations

import difflib
import re

from app.rag.expander import GlossaryMatch
from app.rag.retriever import RetrievedChunk

NOT_FOUND_MESSAGE = "Não encontrado nas fontes autorizadas para o seu nível de acesso."


def _format_audio_timestamp(start_second: int) -> str:
    minutes, seconds = divmod(max(0, start_second), 60)
    return f"{minutes:02d}:{seconds:02d}"


def _format_citation_tag(index: int, chunk: RetrievedChunk) -> str:
    if chunk.start_second is not None:
        return f"[Áudio {_format_audio_timestamp(chunk.start_second)}]"
    return f"[{index}]"


def _highlight_best_sentence(query: str, text: str) -> str:
    sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", text.strip()) if s.strip()]
    if not sentences:
        return text.strip()

    q_tokens = set(re.findall(r"\w+", query.casefold()))
    best_idx = 0
    best_score = -1
    for i, sent in enumerate(sentences):
        s_tokens = set(re.findall(r"\w+", sent.casefold()))
        score = len(q_tokens & s_tokens)
        if score > best_score:
            best_score = score
            best_idx = i

    sentences[best_idx] = f"**{sentences[best_idx]}**"
    return " ".join(sentences)


def _build_chronological_diff_block(chunks: list[RetrievedChunk]) -> str | None:
    dated = [c for c in chunks if c.doc_year is not None]
    distinct_years = sorted({c.doc_year for c in dated if c.doc_year is not None})
    if len(distinct_years) < 2:
        return None

    oldest = next(c for c in dated if c.doc_year == distinct_years[0])
    newest = next(c for c in dated if c.doc_year == distinct_years[-1])

    old_lines = [line.strip() for line in oldest.snippet.splitlines() if line.strip()]
    new_lines = [line.strip() for line in newest.snippet.splitlines() if line.strip()]
    diff_lines = list(
        difflib.unified_diff(
            old_lines,
            new_lines,
            fromfile=f"{oldest.title} ({oldest.doc_year})",
            tofile=f"{newest.title} ({newest.doc_year})",
            lineterm="",
            n=1,
        )
    )
    ratio = difflib.SequenceMatcher(None, oldest.snippet, newest.snippet).ratio()

    lines = [
        "### Alerta Cronológico entre Versões",
        f"Foram encontrados registros de anos distintos ({distinct_years[0]} vs. {distinct_years[-1]}; similaridade textual: {ratio:.0%}).",
    ]
    if diff_lines:
        preview = "\n".join(diff_lines[:10])
        lines.append(f"```diff\n{preview}\n```")
    return "\n".join(lines)


def compose_extractive_answer(
    query: str,
    chunks: list[RetrievedChunk],
    glossary_matches: list[GlossaryMatch],
    min_rrf_score: float = 0.005,
) -> tuple[str, bool]:
    """Constrói resposta do Modo Canônico 100% em Python (0% LLM).

    Retorna `(markdown, found)`.
    """
    if not chunks or max(c.rrf_score for c in chunks) < min_rrf_score:
        return NOT_FOUND_MESSAGE, False

    sections: list[str] = []

    if glossary_matches:
        glossary_lines = ["### Definição do Glossário Oficial"]
        for g in glossary_matches:
            glossary_lines.append(f"- **{g.canonical_term}:** {g.definition}")
        sections.append("\n".join(glossary_lines))

    excerpt_lines = ["### Fontes e Trechos-Chave"]
    for idx, chunk in enumerate(chunks, start=1):
        tag = _format_citation_tag(idx, chunk)
        year_suffix = f" ({chunk.doc_year})" if chunk.doc_year else ""
        highlighted = _highlight_best_sentence(query, chunk.snippet)
        excerpt_lines.append(
            f"{idx}. **{chunk.title}{year_suffix}** — *{chunk.citation_label}* {tag}\n   {highlighted}"
        )
    sections.append("\n".join(excerpt_lines))

    diff_block = _build_chronological_diff_block(chunks)
    if diff_block:
        sections.append(diff_block)

    return "\n\n".join(sections), True
