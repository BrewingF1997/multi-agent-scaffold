from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv


APP_DIR = Path(__file__).resolve().parent
BACKEND_DIR = APP_DIR.parent

# Local development reads backend/.env. Explicit process variables keep
# precedence so deployment platforms can override file-based configuration.
load_dotenv(BACKEND_DIR / ".env", override=False)


@dataclass(frozen=True)
class Settings:
    data_dir: Path
    preset_dir: Path
    llm_mode: str
    openai_api_key: str
    openai_base_url: str
    openai_model: str
    database_url: str = ""


def get_settings() -> Settings:
    data_dir = Path(os.getenv("DATA_DIR", BACKEND_DIR / ".data")).resolve()
    database_url = os.getenv("DATABASE_URL", "").strip()
    if not database_url:
        mysql_host = os.getenv("MYSQL_HOST", "").strip()
        if mysql_host:
            from urllib.parse import quote_plus

            user = quote_plus(os.getenv("MYSQL_USER", "root"))
            password = quote_plus(os.getenv("MYSQL_PASSWORD", ""))
            port = os.getenv("MYSQL_PORT", "3306")
            name = os.getenv("MYSQL_DATABASE", "multi_agent_scaffold")
            database_url = f"mysql+pymysql://{user}:{password}@{mysql_host}:{port}/{name}?charset=utf8mb4"
        else:
            database_url = f"sqlite+pysqlite:///{(data_dir / 'app.db').as_posix()}"
    return Settings(
        data_dir=data_dir,
        preset_dir=Path(os.getenv("PRESET_DIR", APP_DIR / "presets")).resolve(),
        llm_mode=os.getenv("LLM_MODE", "mock").strip().lower(),
        openai_api_key=os.getenv("OPENAI_API_KEY", "").strip(),
        openai_base_url=os.getenv("OPENAI_BASE_URL", "https://api.openai.com/v1").rstrip("/"),
        openai_model=os.getenv("OPENAI_MODEL", "gpt-4.1-mini").strip(),
        database_url=database_url,
    )
