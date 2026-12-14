from functools import lru_cache
from typing import List
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    ENV: str = "development"
    DATABASE_URL: str = "postgresql+asyncpg://acervo:acervo@localhost:5432/acervo_vivo"

    FIREBASE_PROJECT_ID: str = ""
    FIREBASE_SERVICE_ACCOUNT_JSON_B64: str = ""

    FASTEMBED_MODEL: str = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"
    EMBEDDING_DIM: int = 384
    RERANKER_ONNX_MODEL: str = "Xenova/ms-marco-MiniLM-L-6-v2"
    SEMANTIC_CACHE_THRESHOLD: float = 0.94

    CLOUDFLARE_ACCOUNT_ID: str = ""
    CLOUDFLARE_WORKERS_AI_TOKEN: str = ""
    WORKERS_AI_MODEL: str = "@cf/meta/llama-3.1-8b-instruct-fast"

    GOOGLE_DRIVE_CREDENTIALS_JSON_B64: str = ""
    GOOGLE_DRIVE_WEBHOOK_SECRET: str = ""

    R2_ACCOUNT_ID: str = ""
    R2_ACCESS_KEY_ID: str = ""
    R2_SECRET_ACCESS_KEY: str = ""
    R2_BUCKET_NAME: str = "acervo-vivo-media"
    R2_SIGNED_URL_TTL_SECONDS: int = 900

    WORKER_INTERNAL_URL: str = ""
    WORKER_AUTH_SECRET: str = ""
    ALLOWED_ORIGINS: str = "http://localhost:3000"

    @property
    def allowed_origins_list(self) -> List[str]:
        return [origin.strip() for origin in self.ALLOWED_ORIGINS.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
