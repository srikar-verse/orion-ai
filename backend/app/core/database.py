import logging
import os
import re
from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.orm import declarative_base, sessionmaker
from app.core.config import settings

logger = logging.getLogger("orion.db")

DATABASE_URL = settings.DATABASE_URL
ENGINE_DATABASE_URL = settings.get_sqlalchemy_database_url()
IS_SQLITE = ENGINE_DATABASE_URL.startswith("sqlite")

engine_kwargs = {
    "echo": False,
    "future": True,
}

if IS_SQLITE:
    engine_kwargs["connect_args"] = {"check_same_thread": False}
else:
    # Bounded pooling prevents connection exhaustion on Supabase Postgres / PgBouncer
    engine_kwargs["pool_size"] = min(max(int(os.getenv("DB_POOL_SIZE", "5")), 1), 30)
    engine_kwargs["max_overflow"] = min(max(int(os.getenv("DB_MAX_OVERFLOW", "10")), 0), 30)
    engine_kwargs["pool_timeout"] = 30
    engine_kwargs["pool_pre_ping"] = True
    engine_kwargs["pool_recycle"] = 300

engine = create_engine(ENGINE_DATABASE_URL, **engine_kwargs)


@event.listens_for(engine, "connect")
def _configure_connection(dbapi_conn, connection_record):
    cur = dbapi_conn.cursor()
    try:
        if IS_SQLITE:
            cur.execute("PRAGMA journal_mode=WAL")
            cur.execute("PRAGMA synchronous=NORMAL")
            cur.execute("PRAGMA foreign_keys=ON")
        else:
            # Enforce bounded statement & idle-in-transaction timeouts (compatible with PgBouncer session/transaction)
            cur.execute("SET statement_timeout = '30s'")
            cur.execute("SET idle_in_transaction_session_timeout = '60s'")
            if getattr(dbapi_conn, "autocommit", True) is False:
                dbapi_conn.commit()
    except Exception as exc:
        logger.debug("Connection pragma/timeout tuning skipped: %s", exc)
    finally:
        cur.close()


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


def _safe_add_indexes():
    """Idempotently add composite, foreign-key, and partial indexes for hot Postgres & SQLite queries."""
    index_ddls = [
        "CREATE INDEX IF NOT EXISTS ix_users_stripe_sub_active ON users (stripe_subscription_id) WHERE stripe_subscription_id IS NOT NULL",
        "CREATE INDEX IF NOT EXISTS ix_projects_user_updated ON projects (user_id, updated_at DESC)",
        "CREATE INDEX IF NOT EXISTS ix_agent_tasks_user_created ON agent_tasks (user_id, created_at DESC)",
        "CREATE INDEX IF NOT EXISTS ix_agent_tasks_user_status ON agent_tasks (user_id, status)",
        "CREATE INDEX IF NOT EXISTS ix_agent_steps_task_id_id ON agent_execution_steps (task_id, id)",
        "CREATE INDEX IF NOT EXISTS ix_chat_sessions_user_updated ON chat_sessions (user_id, updated_at DESC)",
        "CREATE INDEX IF NOT EXISTS ix_chat_sessions_project_id ON chat_sessions (project_id) WHERE project_id IS NOT NULL",
        "CREATE INDEX IF NOT EXISTS ix_chat_messages_session_created_id ON chat_messages (session_id, created_at, id)",
        "CREATE INDEX IF NOT EXISTS ix_documents_user_created ON documents (user_id, created_at DESC)",
        "CREATE INDEX IF NOT EXISTS ix_saved_documents_user_created ON saved_documents (user_id, created_at DESC)",
        "CREATE INDEX IF NOT EXISTS ix_memories_user_proj_updated ON memories (user_id, project_id, updated_at DESC)",
        "CREATE INDEX IF NOT EXISTS ix_memories_pinned_lookup ON memories (user_id, project_id, title) WHERE category = 'pinned_file'",
        "CREATE INDEX IF NOT EXISTS ix_reset_tokens_active_lookup ON password_reset_tokens (token_hash, expires_at) WHERE used = 0",
    ]
    try:
        with engine.begin() as conn:
            for ddl in index_ddls:
                conn.execute(text(ddl))
    except Exception as exc:
        logger.warning("Index migration check warning: %s", exc)


def _sanitize_db_error(exc: Exception) -> str:
    """Redact credentials in any database exception text before logging or exposing diagnostics."""
    msg = re.sub(r"(postgres(?:ql)?(?:\+\w+)?://[^:\s]+:)[^@\s]+@", r"\1***@", str(exc))
    return msg[:300]


def init_db():
    """Safely initialize missing tables, columns, and indexes without deleting existing rows."""
    from app.models import models  # noqa: F401
    try:
        Base.metadata.create_all(bind=engine)
    except Exception as exc:
        safe_msg = _sanitize_db_error(exc)
        logger.error("Database initialization failed (%s): %s", engine.dialect.name, safe_msg)
        if not IS_SQLITE and ("EINVALIDUSERINFO" in safe_msg or "password authentication" in safe_msg):
            logger.error(
                "Supabase connection hint: verify DATABASE_URL uses username 'postgres.<project-ref>', "
                "URL-encoded password, IPv4 Session Pooler host, and '?sslmode=require'."
            )
        raise
    _safe_add_columns()
    _safe_add_indexes()


def check_db_diagnostics() -> dict:
    """Return structured, secret-free database connectivity diagnostics for /health."""
    info = {
        "connected": False,
        "dialect": engine.dialect.name,
        "driver": engine.dialect.driver,
    }
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        info["connected"] = True
    except Exception as exc:
        safe_msg = _sanitize_db_error(exc)
        logger.error("Database health check failed: %s", safe_msg)
        info["error"] = safe_msg
    return info


def check_db_health() -> bool:
    return bool(check_db_diagnostics()["connected"])
