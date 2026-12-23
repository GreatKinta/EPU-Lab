from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")
    app_env: str = "development"
    database_url: str = "postgresql+psycopg://labchain:labchain@localhost:5432/labchain"
    jwt_secret: str = Field(min_length=32)
    access_token_minutes: int = Field(default=30, ge=1, le=120)
    refresh_token_days: int = Field(default=7, ge=1, le=90)
    max_failed_login_attempts: int = Field(default=5, ge=3, le=20)
    account_lockout_minutes: int = Field(default=5, ge=1, le=60)
    cors_origins: list[str] = ["http://localhost:5173"]
    upload_dir: Path = Path("uploads")
    max_upload_bytes: int = 5 * 1024 * 1024
    max_e2ee_media_bytes: int = 25 * 1024 * 1024
    max_import_rows: int = 1000
    ocr_enabled: bool = False
    ocr_languages: list[str] = ["en", "vi"]
    ai_chat_enabled: bool = True
    ai_provider: Literal["gemini", "openai_compatible"] = "gemini"
    ai_api_key: str = ""
    ai_fallback_api_keys: str = ""
    ai_model: str = "gemini-3.1-flash-lite"
    ai_fallback_models: str = (
        "gemini-3.5-flash-lite,gemini-flash-lite-latest,gemini-3-flash-preview"
    )
    ai_base_url: str = ""
    ai_timeout_seconds: float = Field(default=25.0, ge=2.0, le=120.0)
    demo_password: str = ""
    e2ee_demo_passphrase: str = ""

    @model_validator(mode="after")
    def production_checks(self):
        if "replace-with" in self.jwt_secret:
            raise ValueError("Generate JWT_SECRET using scripts/setup_env.py")
        if self.app_env != "development" and self.demo_password:
            raise ValueError("DEMO_PASSWORD must be empty outside development")
        if self.app_env != "development" and self.e2ee_demo_passphrase:
            raise ValueError("E2EE_DEMO_PASSPHRASE must be empty outside development")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
