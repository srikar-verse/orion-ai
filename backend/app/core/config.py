import os
import logging
from typing import List
from dotenv import load_dotenv

BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
REPO_ROOT = os.path.abspath(os.path.join(BACKEND_DIR, ".."))

# Load backend/.env if present (never override explicit environment variables)
_env_path = os.path.join(BACKEND_DIR, ".env")
if os.path.isfile(_env_path):
    load_dotenv(_env_path, override=False)
else:
    load_dotenv(override=False)


def _bool_env(name: str, default: bool = False) -> bool:
    val = os.getenv(name)
    if val is None:
        return default
    return val.strip().lower() in ("1", "true", "yes", "on")


class Settings:
    APP_NAME: str = "Orion AI Core API"
    APP_VERSION: str = "2.0.0"

    ENVIRONMENT: str = os.getenv("ENVIRONMENT", "development").strip().lower()
    IS_PRODUCTION: bool = ENVIRONMENT == "production"

    # Security / Auth
    _DEFAULT_DEV_SECRET = "dev-only-orion-secret-change-in-production"
    SECRET_KEY: str = os.getenv("SECRET_KEY", _DEFAULT_DEV_SECRET).strip()
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", str(60 * 24)))

    GOOGLE_CLIENT_ID: str = os.getenv("GOOGLE_CLIENT_ID", "").strip()
    ALLOW_DEMO_AUTH: bool = _bool_env("ALLOW_DEMO_AUTH", default=False)

    # Database
    _RAW_DB_URL: str = os.getenv("DATABASE_URL", "").strip()
    if not _RAW_DB_URL:
        DATABASE_URL: str = f"sqlite:///{os.path.join(BACKEND_DIR, 'orion_ai.db').replace(os.sep, '/')}"
    elif _RAW_DB_URL.startswith("postgres://"):
        DATABASE_URL = _RAW_DB_URL.replace("postgres://", "postgresql://", 1)
    elif _RAW_DB_URL.startswith("sqlite:///") and not _RAW_DB_URL.startswith("sqlite:////"):
        # Resolve relative sqlite path deterministically against BACKEND_DIR
        rel_db = _RAW_DB_URL[len("sqlite:///"):]
        if not os.path.isabs(rel_db) and rel_db != ":memory:":
            abs_db = os.path.join(BACKEND_DIR, rel_db).replace(os.sep, "/")
            DATABASE_URL = f"sqlite:///{abs_db}"
        else:
            DATABASE_URL = _RAW_DB_URL
    else:
        DATABASE_URL = _RAW_DB_URL

    if DATABASE_URL.startswith(("postgresql://", "postgresql+psycopg://", "postgresql+psycopg2://")) and ("supabase.co" in DATABASE_URL or "supabase.com" in DATABASE_URL) and "sslmode=" not in DATABASE_URL:
        DATABASE_URL += ("&sslmode=require" if "?" in DATABASE_URL else "?sslmode=require")

    # CORS
    FRONTEND_URL: str = os.getenv("FRONTEND_URL", "http://localhost:3000").strip().rstrip("/")
    _RAW_ORIGINS: str = os.getenv(
        "ALLOWED_ORIGINS",
        "http://localhost:3000,http://127.0.0.1:3000"
    )
    ALLOWED_ORIGINS: List[str] = [
        o.strip().rstrip("/") for o in _RAW_ORIGINS.split(",") if o.strip() and o.strip() != "*"
    ]
    if FRONTEND_URL and FRONTEND_URL != "*" and FRONTEND_URL not in ALLOWED_ORIGINS:
        ALLOWED_ORIGINS.append(FRONTEND_URL)

    # AI Providers
    GEMINI_API_KEY: str = os.getenv("GEMINI_API_KEY", "").strip()
    GEMINI_MODEL: str = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite").strip()
    GEMINI_SECONDARY_MODEL: str = os.getenv("GEMINI_SECONDARY_MODEL", "gemini-3.1-flash-lite").strip()
    GEMINI_FALLBACK_MODELS: List[str] = [
        m.strip()
        for m in os.getenv(
            "GEMINI_FALLBACK_MODELS",
            "gemini-flash-lite-latest,gemini-3.7-flash,gemini-3.8-flash,gemini-3.5-flash",
        ).split(",")
        if m.strip()
    ]
    OPENAI_API_KEY: str = os.getenv("OPENAI_API_KEY", "").strip()
    OPENAI_MODEL: str = os.getenv("OPENAI_MODEL", "gpt-4o-mini").strip()
    AI_REQUEST_TIMEOUT_SECONDS: float = min(max(float(os.getenv("AI_REQUEST_TIMEOUT_SECONDS", "15.0")), 5.0), 60.0)

    # Stripe Billing
    STRIPE_API_KEY: str = os.getenv("STRIPE_API_KEY", "").strip()
    STRIPE_WEBHOOK_SECRET: str = os.getenv("STRIPE_WEBHOOK_SECRET", "").strip()
    STRIPE_PRICE_ID: str = os.getenv("STRIPE_PRICE_ID", "").strip()
    ALLOW_DEV_BILLING: bool = _bool_env("ALLOW_DEV_BILLING", default=(not IS_PRODUCTION))

    # Workspaces & Sandbox
    WORKSPACES_ROOT: str = os.path.abspath(
        os.getenv("ORION_WORKSPACES_ROOT", os.path.join(BACKEND_DIR, "workspaces"))
    )
    SANDBOX_MODE: str = os.getenv("SANDBOX_MODE", "docker").strip().lower()
    SANDBOX_TIMEOUT_SECONDS: int = int(os.getenv("SANDBOX_TIMEOUT_SECONDS", "15"))
    SANDBOX_MEMORY_LIMIT: str = os.getenv("SANDBOX_MEMORY_LIMIT", "128m")
    SANDBOX_CPU_LIMIT: str = os.getenv("SANDBOX_CPU_LIMIT", "0.5")
    ENABLE_LOCAL_EXECUTION: bool = _bool_env("ENABLE_LOCAL_EXECUTION", default=(not IS_PRODUCTION))
    EXECUTION_MAX_OUTPUT_CHARS: int = int(os.getenv("EXECUTION_MAX_OUTPUT_CHARS", "32768"))
    RATE_LIMIT_ENABLED: bool = _bool_env("RATE_LIMIT_ENABLED", default=True)
    AUTH_RATE_LIMIT_PER_MIN: int = int(os.getenv("AUTH_RATE_LIMIT_PER_MIN", "30"))
    API_RATE_LIMIT_PER_MIN: int = int(os.getenv("API_RATE_LIMIT_PER_MIN", "180"))

    @classmethod
    def is_stripe_configured(cls) -> bool:
        return (
            bool(cls.STRIPE_API_KEY)
            and not cls.STRIPE_API_KEY.startswith("sk_test_placeholder")
            and "placeholder" not in cls.STRIPE_API_KEY.lower()
        )

    @classmethod
    def is_stripe_webhook_configured(cls) -> bool:
        return (
            bool(cls.STRIPE_WEBHOOK_SECRET)
            and not cls.STRIPE_WEBHOOK_SECRET.startswith("whsec_placeholder")
            and "placeholder" not in cls.STRIPE_WEBHOOK_SECRET.lower()
        )


settings = Settings()

# Configure structured logging
logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO").upper(),
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
)
logger = logging.getLogger("orion")

if settings.IS_PRODUCTION and settings.SECRET_KEY == settings._DEFAULT_DEV_SECRET:
    logger.warning("SECURITY WARNING: Default SECRET_KEY is active in production mode! Set SECRET_KEY env var.")
elif settings.SECRET_KEY == settings._DEFAULT_DEV_SECRET:
    logger.warning("Using default development SECRET_KEY. Set SECRET_KEY in backend/.env.")

os.makedirs(settings.WORKSPACES_ROOT, exist_ok=True)
