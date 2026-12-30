"""Application settings loaded from the repository root `.env` file."""

import json
from functools import lru_cache
from pathlib import Path
from typing import Annotated

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

ROOT_DIR = Path(__file__).resolve().parents[3]
ENV_FILE = ROOT_DIR / ".env"
DEFAULT_CORS_ORIGINS = ["http://localhost:3000"]


def normalize_database_url(url: str) -> str:
    """Normalize PostgreSQL URLs to use the SQLAlchemy 2.0 + psycopg3 driver."""
    cleaned = url.strip()
    if not cleaned:
        return ""
    if cleaned.startswith("postgres://"):
        return "postgresql+psycopg://" + cleaned.removeprefix("postgres://")
    if cleaned.startswith("postgresql://"):
        return "postgresql+psycopg://" + cleaned.removeprefix("postgresql://")
    return cleaned


def parse_cors_origins(value: object) -> list[str]:
    """Parse comma-separated or JSON-encoded CORS origins without allowing wildcards."""
    if value is None:
        return list(DEFAULT_CORS_ORIGINS)

    raw_items: list[object]
    if isinstance(value, str):
        stripped = value.strip()
        if not stripped:
            return list(DEFAULT_CORS_ORIGINS)
        if stripped.startswith("["):
            parsed = json.loads(stripped)
            if not isinstance(parsed, list):
                raise ValueError("CORS_ORIGINS JSON value must be a list of origin strings.")
            raw_items = parsed
        else:
            raw_items = [part for part in stripped.split(",")]
    elif isinstance(value, (list, tuple, set)):
        raw_items = list(value)
    else:
        raise ValueError("CORS_ORIGINS must be a comma-separated string or list of origins.")

    origins: list[str] = []
    for item in raw_items:
        cleaned = str(item).strip().rstrip("/")
        if not cleaned:
            continue
        if cleaned == "*":
            raise ValueError(
                "Wildcard '*' is not allowed in CORS_ORIGINS when credentials are enabled."
            )
        if cleaned not in origins:
            origins.append(cleaned)

    return origins or list(DEFAULT_CORS_ORIGINS)


class Settings(BaseSettings):
    """Runtime settings for the PathPulse FastAPI service."""

    model_config = SettingsConfigDict(
        env_file=ENV_FILE,
        env_file_encoding="utf-8",
        extra="ignore",
        populate_by_name=True,
    )

    database_url: str = Field(default="", alias="DATABASE_URL")
    environment: str = Field(default="development", alias="ENVIRONMENT")
    cors_origins: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: list(DEFAULT_CORS_ORIGINS),
        alias="CORS_ORIGINS",
    )
    llm_api_key: str = Field(default="", alias="LLM_API_KEY")
    llm_model: str = Field(default="gemini-3.5-flash-lite", alias="LLM_MODEL")
    llm_embedding_model: str = Field(default="gemini-embedding-001", alias="LLM_EMBEDDING_MODEL")
    rag_similarity_threshold: float = Field(
        default=0.65,
        ge=0.0,
        le=1.0,
        alias="RAG_SIMILARITY_THRESHOLD",
    )

    @field_validator("database_url", mode="before")
    @classmethod
    def _normalize_db_url(cls, value: object) -> str:
        if value is None:
            return ""
        return normalize_database_url(str(value))

    @field_validator("cors_origins", mode="before")
    @classmethod
    def _parse_cors_origins(cls, value: object) -> list[str]:
        return parse_cors_origins(value)


def is_configured_api_key(api_key: str) -> bool:
    """Return True when an LLM API key is populated and not a template placeholder."""
    cleaned = api_key.strip()
    return bool(cleaned) and cleaned != "your-llm-api-key-here"


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached application settings."""
    return Settings()
