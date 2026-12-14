from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class WorkerSettings:
    database_url: str
    r2_account_id: str
    r2_access_key_id: str
    r2_secret_access_key: str
    r2_bucket_name: str
    embedding_model: str
    whisper_model: str
    google_drive_credentials_json_b64: str

    @classmethod
    def from_environment(cls) -> WorkerSettings:
        try:
            from dotenv import load_dotenv
        except ImportError as exc:
            raise RuntimeError("Instale python-dotenv para carregar o arquivo .env da API.") from exc

        api_env = Path(__file__).resolve().parents[2] / "api-orchestrator" / ".env"
        load_dotenv(api_env)
        return cls(
            database_url=os.getenv(
                "DATABASE_URL",
                "postgresql+asyncpg://acervo:acervo@localhost:5432/acervo_vivo",
            ),
            r2_account_id=os.getenv("R2_ACCOUNT_ID", ""),
            r2_access_key_id=os.getenv("R2_ACCESS_KEY_ID", ""),
            r2_secret_access_key=os.getenv("R2_SECRET_ACCESS_KEY", ""),
            r2_bucket_name=os.getenv("R2_BUCKET_NAME", "acervo-vivo-media"),
            embedding_model=os.getenv(
                "FASTEMBED_MODEL",
                "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2",
            ),
            whisper_model=os.getenv("WHISPER_MODEL", "small"),
            google_drive_credentials_json_b64=os.getenv(
                "GOOGLE_DRIVE_CREDENTIALS_JSON_B64", ""
            ),
        )
