from worker.chunker import EMBEDDING_DIMENSION, generate_embeddings
from worker.drive_sync import deduplicate_by_md5
from worker.graph_builder import build_cooccurrence_edges
from worker.ingest_local import local_drive_file_id


class FakeEmbedder:
    def __init__(self) -> None:
        self.inputs: list[str] = []

    def embed(self, texts: list[str]) -> list[list[float]]:
        self.inputs = texts
        return [[0.25] * EMBEDDING_DIMENSION for _ in texts]


def test_drive_changes_are_deduplicated_by_md5_checksum() -> None:
    changes = [
        {"fileId": "already-indexed", "file": {"md5Checksum": "same"}},
        {"fileId": "first-copy", "file": {"md5Checksum": "new"}},
        {"fileId": "second-copy", "file": {"md5Checksum": "new"}},
        {"fileId": "without-checksum", "file": {}},
    ]

    accepted, duplicate_ids = deduplicate_by_md5(changes, {"same"})

    assert [change["fileId"] for change in accepted] == ["first-copy", "without-checksum"]
    assert duplicate_ids == ["already-indexed", "second-copy"]


def test_embeddings_use_passage_prefix_and_have_384_dimensions() -> None:
    model = FakeEmbedder()

    vectors = generate_embeddings(["conteúdo indexado"], model=model)

    assert model.inputs == ["passage: conteúdo indexado"]
    assert len(vectors) == 1
    assert len(vectors[0]) == 384


def test_cooccurrence_edges_are_counted_once_per_document() -> None:
    edges = build_cooccurrence_edges(
        {
            "doc-1": ["Acesso", "Grafo", "Acesso"],
            "doc-2": ["Acesso", "Grafo"],
            "doc-3": ["Acesso", "Glossário"],
        }
    )

    assert edges == {
        ("Acesso", "Glossário"): 1,
        ("Acesso", "Grafo"): 2,
    }


def test_local_drive_id_is_stable_for_the_same_relative_path() -> None:
    first = local_drive_file_id("subpasta/documento.pdf")
    second = local_drive_file_id("subpasta/documento.pdf")

    assert first == second
    assert first.startswith("local:")
