import asyncio
import sys
import io
import logging
import threading
import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import IntegrityError

if sys.platform == "win32" and "pytest" not in sys.modules:
    if hasattr(sys.stdout, "buffer") and getattr(sys.stdout, "encoding", "").lower() != "utf-8":
        sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")
    if hasattr(sys.stderr, "buffer") and getattr(sys.stderr, "encoding", "").lower() != "utf-8":
        sys.stderr = io.TextIOWrapper(sys.stderr.buffer, encoding="utf-8", errors="replace")

import app.core.config as app_config
from app.core.config import settings
from app.core.database import init_db, check_db_health, check_db_diagnostics
from app.services.ai_service import AIService
from app.services.sandbox_service import SandboxService
from app.api import (
    auth,
    chat,
    documents,
    workspace,
    user,
    stripe,
    agents,
    workspace_control,
    context,
    projects,
    code_exec,
)

logger = logging.getLogger("orion.main")


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("Initializing Orion AI Core API (%s)...", settings.ENVIRONMENT)
    init_db()
    yield
    logger.info("Shutting down Orion AI Core API.")


app = FastAPI(
    title="Orion AI API",
    description="Production API Gateway for the Orion AI Software Development Platform",
    version=settings.APP_VERSION,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

_RATE_LOCK = threading.Lock()
_RATE_BUCKETS: dict[str, deque] = defaultdict(deque)


@app.middleware("http")
async def ip_rate_limit_middleware(request: Request, call_next):
    cfg = app_config.settings
    path = request.url.path
    if not cfg.RATE_LIMIT_ENABLED or request.method == "OPTIONS" or not path.startswith("/api/"):
        return await call_next(request)

    forwarded = request.headers.get("x-forwarded-for", "")
    client_ip = (forwarded.split(",")[0].strip() if forwarded else None) or (
        request.client.host if request.client else "unknown"
    )
    is_auth = path.startswith("/api/auth/")
    is_code_exec = path.startswith("/api/code/")
    if is_auth:
        bucket_key = f"auth:{client_ip}"
        limit = cfg.AUTH_RATE_LIMIT_PER_MIN
    elif is_code_exec:
        bucket_key = f"code:{client_ip}"
        limit = cfg.CODE_EXEC_RATE_LIMIT_PER_MIN
    else:
        bucket_key = f"api:{client_ip}"
        limit = cfg.API_RATE_LIMIT_PER_MIN
    now = time.monotonic()

    if limit > 0:
        with _RATE_LOCK:
            q = _RATE_BUCKETS[bucket_key]
            while q and (now - q[0]) >= 60.0:
                q.popleft()
            if len(q) >= limit:
                retry_after = max(1, int(60.0 - (now - q[0])))
                return JSONResponse(
                    status_code=429,
                    headers={"Retry-After": str(retry_after)},
                    content={
                        "detail": "Rate limit exceeded. Please wait before sending more requests.",
                        "code": "rate_limit_exceeded",
                    },
                )
            q.append(now)

    return await call_next(request)


@app.exception_handler(IntegrityError)
async def integrity_error_handler(request: Request, exc: IntegrityError):
    logger.warning("Database conflict on %s %s: %s", request.method, request.url.path, exc)
    return JSONResponse(
        status_code=409,
        content={"detail": "Resource conflict or duplicate record.", "code": "conflict"},
    )


@app.exception_handler(asyncio.TimeoutError)
async def timeout_error_handler(request: Request, exc: asyncio.TimeoutError):
    logger.warning("Request timed out on %s %s", request.method, request.url.path)
    return JSONResponse(
        status_code=504,
        content={"detail": "Upstream request timed out. Please retry.", "code": "gateway_timeout"},
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    logger.exception("Unhandled error on %s %s: %s", request.method, request.url.path, exc)
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal server error", "code": "internal_error"},
    )

# Register Routers
app.include_router(auth.router)
app.include_router(chat.router)
app.include_router(documents.router)
app.include_router(workspace.router)
app.include_router(user.router)
app.include_router(stripe.router)
app.include_router(agents.router)
app.include_router(workspace_control.router)
app.include_router(context.router)
app.include_router(projects.router)
app.include_router(code_exec.router)


@app.get("/")
def read_root():
    db_ok = check_db_health()
    return {
        "status": "online" if db_ok else "degraded",
        "system": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "database": "connected" if db_ok else "unreachable",
    }


@app.get("/health")
def health_check():
    """Structured health endpoint probing DB, AI provider configuration, and sandbox readiness."""
    db_diag = check_db_diagnostics()
    db_ok = db_diag["connected"]
    ai_status = AIService.get_provider_status()
    sandbox_status = SandboxService.get_status()
    return {
        "status": "healthy" if db_ok else "degraded",
        "version": settings.APP_VERSION,
        "environment": settings.ENVIRONMENT,
        "database": db_diag,
        "ai_providers": ai_status,
        "sandbox": {
            "mode": sandbox_status["sandbox_mode"],
            "execution_enabled": sandbox_status["effective_execution_enabled"],
            "docker_available": sandbox_status["docker_available"],
            "judge0_configured": sandbox_status.get("judge0_configured", False),
        },
        "billing": {"stripe_configured": settings.is_stripe_configured()},
    }


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
