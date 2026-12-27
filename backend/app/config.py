"""CarbonLens Backend Configuration (environment-driven, no hardcoded secrets)."""
from __future__ import annotations

import os
from pathlib import Path
from dotenv import load_dotenv

BACKEND_ROOT = Path(__file__).resolve().parent.parent
load_dotenv(BACKEND_ROOT / ".env")

ENV: str = os.getenv("CARBONLENS_ENV", "development")
HOST: str = os.getenv("CARBONLENS_HOST", "127.0.0.1")
PORT: int = int(os.getenv("CARBONLENS_PORT", "8000"))

MONGODB_URI: str = os.getenv("MONGODB_URI", "").strip()
MONGODB_DB: str = os.getenv("MONGODB_DB", "carbonlens").strip()
ALLOW_LOCAL_JSON_IN_PROD: bool = (
    os.getenv("ALLOW_LOCAL_JSON_IN_PROD", "false").strip().lower() == "true"
)

UPLOAD_DIR: Path = Path(os.getenv("UPLOAD_DIR", str(BACKEND_ROOT / "data" / "uploads")))
if not UPLOAD_DIR.is_absolute():
    UPLOAD_DIR = BACKEND_ROOT / UPLOAD_DIR

LOCAL_DB_PATH: Path = Path(os.getenv("LOCAL_DB_PATH", str(BACKEND_ROOT / "data" / "carbonlens_db.json")))
if not LOCAL_DB_PATH.is_absolute():
    LOCAL_DB_PATH = BACKEND_ROOT / LOCAL_DB_PATH

MAX_UPLOAD_MB: int = int(os.getenv("MAX_UPLOAD_MB", "10"))
MAX_UPLOAD_BYTES: int = MAX_UPLOAD_MB * 1024 * 1024

ALLOWED_EXTENSIONS = {".pdf", ".jpg", ".jpeg", ".png", ".webp", ".csv", ".txt"}

CORS_ORIGINS: list[str] = [
    o.strip().rstrip("/")
    for o in os.getenv(
        "CORS_ORIGINS",
        "http://127.0.0.1:5173,http://localhost:5173",
    ).split(",")
    if o.strip().rstrip("/")
]

TESSERACT_CMD: str = os.getenv("TESSERACT_CMD", "").strip()

# Server-side Vision/OCR API keys (NEVER expose these to the frontend)
GEMINI_API_KEY: str = os.getenv("GEMINI_API_KEY", "").strip()
OPENAI_API_KEY: str = os.getenv("OPENAI_API_KEY", "").strip()
VISION_OCR_MODEL: str = os.getenv("VISION_OCR_MODEL", "").strip()

# Admin bootstrap credentials & JWT secret (NEVER hardcoded — set in backend/.env)
ADMIN_EMAIL: str = os.getenv("ADMIN_EMAIL", "").strip().lower()
ADMIN_PASSWORD: str = os.getenv("ADMIN_PASSWORD", "").strip()
JWT_SECRET_KEY: str = os.getenv("JWT_SECRET_KEY", "").strip()
SESSION_TTL_HOURS: int = int(os.getenv("SESSION_TTL_HOURS", "24"))

UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
LOCAL_DB_PATH.parent.mkdir(parents=True, exist_ok=True)
