import logging
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import declarative_base, sessionmaker
from app.core.config import settings

logger = logging.getLogger("orion.db")

DATABASE_URL = settings.DATABASE_URL
IS_SQLITE = DATABASE_URL.startswith("sqlite")

engine_kwargs = {
    "echo": False,
    "future": True,
}

if IS_SQLITE:
    engine_kwargs["connect_args"] = {"check_same_thread": False}
else:
    engine_kwargs["pool_pre_ping"] = True
    engine_kwargs["pool_recycle"] = 300

engine = create_engine(DATABASE_URL, **engine_kwargs)

SessionLocal = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=engine,
    expire_on_commit=False,
)

Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _safe_add_columns():
    """
    Non-destructive schema migration helper for existing SQLite / PostgreSQL databases.
    Adds newly introduced columns without dropping or altering existing user rows.
    """
    migrations = {
        "projects": [
            ("slug", "VARCHAR(120)"),
            ("language", "VARCHAR(64) DEFAULT 'python'"),
            ("framework", "VARCHAR(64)"),
            ("is_active", "INTEGER DEFAULT 1"),
        ],
        "agent_tasks": [
            ("complexity", "VARCHAR(32) DEFAULT 'moderate'"),
            ("plan_json", "TEXT"),
            ("double_verify_enabled", "INTEGER DEFAULT 0"),
            ("verification_status", "VARCHAR(64)"),
            ("verification_notes", "TEXT"),
        ],
        "agent_execution_steps": [
            ("duration_ms", "INTEGER"),
            ("retry_count", "INTEGER DEFAULT 0"),
            ("logs_json", "TEXT"),
        ],
        "chat_sessions": [
            ("project_id", "INTEGER"),
        ],
        "chat_messages": [
            ("verification_notes", "TEXT"),
            ("provider", "VARCHAR(64)"),
        ],
        "agent_settings": [
            ("preferred_provider", "VARCHAR(32) DEFAULT 'auto'"),
            ("double_verify_default", "INTEGER DEFAULT 0"),
        ],
    }

    try:
        inspector = inspect(engine)
        existing_tables = set(inspector.get_table_names())
        with engine.begin() as conn:
            for table, cols in migrations.items():
                if table not in existing_tables:
                    continue
                existing_cols = {c["name"] for c in inspector.get_columns(table)}
                for col_name, col_def in cols:
                    if col_name not in existing_cols:
                        stmt = f"ALTER TABLE {table} ADD COLUMN {col_name} {col_def}"
                        logger.info("Applying safe column migration: %s", stmt)
                        conn.execute(text(stmt))
    except Exception as exc:
        logger.warning("Column migration check warning: %s", exc)


def init_db():
    from app.models import models  # noqa: F401
    Base.metadata.create_all(bind=engine)
    _safe_add_columns()


def check_db_health() -> bool:
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        return True
    except Exception as exc:
        logger.error("Database health check failed: %s", exc)
        return False
