import logging
import os
from fastapi import APIRouter, Depends, HTTPException, Query
import httpx
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.models import User
from app.schemas.schemas import CodeExecuteRequest
from app.services.execution_engine import ExecutionEngine
from app.services.judge0_service import Judge0Service
from app.services.project_service import ProjectWorkspaceService, safe_resolve_within

logger = logging.getLogger("orion.code_exec")
router = APIRouter(prefix="/api/code", tags=["code-execution"])


def _resolve_code_and_project(payload: CodeExecuteRequest, db: Session, current_user: User):
    source_code = payload.source_code
    proj_dir = None
    if payload.project_id is not None or payload.file_path:
        _, proj_dir = ProjectWorkspaceService.resolve_user_project(db, current_user, payload.project_id)
        if source_code is None and payload.file_path:
            abs_file = safe_resolve_within(proj_dir, payload.file_path)
            if not os.path.isfile(abs_file):
                raise LookupError(f"File not found: {payload.file_path}")
            with open(abs_file, "r", encoding="utf-8", errors="replace") as f:
                source_code = f.read()
    return source_code, proj_dir


@router.get("/languages")
async def list_supported_execution_languages(current_user: User = Depends(get_current_user)):
    """Return dynamic language-to-Judge0 ID mappings without exposing Judge0 credentials."""
    if not Judge0Service.is_configured():
        return {"configured": False, "provider": "none", "languages": {}}
    try:
        entries = await Judge0Service.get_languages_async()
        return Judge0Service.build_mappings_dict(entries)
    except httpx.HTTPError as exc:
        logger.warning("Failed to query Judge0 /languages: %s", exc)
        raise HTTPException(status_code=502, detail="Execution provider language catalog temporarily unavailable.")


@router.post("/execute")
async def execute_code(
    payload: CodeExecuteRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Validate and execute code in an isolated Judge0 sandbox (or trusted local runner if Judge0 is disabled in dev).
    """
    try:
        source_code, proj_dir = _resolve_code_and_project(payload, db, current_user)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=403, detail=str(exc))

    norm_key = Judge0Service.normalize_language_key(payload.language, payload.file_path)
    if norm_key in ("html", "css"):
        return {
            "status": "PREVIEW_READY",
            "execution_mode": "html_preview",
            "language": norm_key,
            "compiler_used": "browser",
            "stdout": "",
            "stderr": "",
            "problems": [],
        }

    if not Judge0Service.is_configured():
        cap = ExecutionEngine.get_capability()
        if cap["execution_enabled"] and proj_dir and payload.file_path:
            return ExecutionEngine.execute(
                user_id=current_user.id,
                project_dir=proj_dir,
                file_path=payload.file_path,
                language=payload.language,
                build_only=payload.build_only,
            )
        raise HTTPException(
            status_code=503,
            detail="Isolated Judge0 execution service is not configured on this server.",
        )

    try:
        return await Judge0Service.execute_async(
            source_code=source_code or "",
            language=payload.language,
            file_path=payload.file_path,
            language_id=payload.language_id,
            stdin=payload.stdin or "",
            build_only=payload.build_only,
            cpu_time_limit=payload.cpu_time_limit,
            wall_time_limit=payload.wall_time_limit,
            memory_limit=payload.memory_limit,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except httpx.TimeoutException:
        raise HTTPException(status_code=504, detail="Execution provider timed out.")
    except httpx.HTTPStatusError as exc:
        code = exc.response.status_code
        if code == 429:
            raise HTTPException(status_code=429, detail="Execution provider rate limit reached. Please retry in a moment.")
        if code in (401, 403):
            logger.error("Judge0 authentication rejected (HTTP %s)", code)
            raise HTTPException(status_code=503, detail="Execution service authentication error.")
        logger.warning("Judge0 HTTP error %s", code)
        raise HTTPException(status_code=502, detail=f"Execution service error (HTTP {code}).")
    except httpx.HTTPError as exc:
        logger.warning("Judge0 network error: %s", exc)
        raise HTTPException(status_code=502, detail="Unable to reach isolated execution service.")


@router.post("/submit")
async def submit_code_async(
    payload: CodeExecuteRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Submit code asynchronously to Judge0 and return a submission tracking ID."""
    if not Judge0Service.is_configured():
        raise HTTPException(status_code=503, detail="Isolated Judge0 execution service is not configured.")
    try:
        source_code, _ = _resolve_code_and_project(payload, db, current_user)
        return await Judge0Service.submit_async(
            source_code=source_code or "",
            language=payload.language,
            file_path=payload.file_path,
            language_id=payload.language_id,
            stdin=payload.stdin or "",
            cpu_time_limit=payload.cpu_time_limit,
            wall_time_limit=payload.wall_time_limit,
            memory_limit=payload.memory_limit,
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except httpx.TimeoutException:
        raise HTTPException(status_code=504, detail="Execution provider timed out.")
    except httpx.HTTPStatusError as exc:
        raise HTTPException(status_code=502, detail=f"Execution service returned HTTP {exc.response.status_code}.")
    except httpx.HTTPError:
        raise HTTPException(status_code=502, detail="Unable to reach isolated execution service.")


@router.get("/status/{submission_id}")
async def get_code_submission_status(
    submission_id: str,
    language: str = Query(None),
    file_path: str = Query(None),
    build_only: bool = Query(False),
    current_user: User = Depends(get_current_user),
):
    """Retrieve asynchronous execution status and output for a Judge0 submission ID."""
    if not Judge0Service.is_configured():
        raise HTTPException(status_code=503, detail="Isolated Judge0 execution service is not configured.")
    try:
        return await Judge0Service.get_submission_status_async(
            submission_id=submission_id,
            language=language,
            file_path=file_path,
            build_only=build_only,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except httpx.TimeoutException:
        raise HTTPException(status_code=504, detail="Execution provider timed out.")
    except httpx.HTTPStatusError as exc:
        if exc.response.status_code == 404:
            raise HTTPException(status_code=404, detail="Submission ID not found.")
        raise HTTPException(status_code=502, detail=f"Execution service returned HTTP {exc.response.status_code}.")
    except httpx.HTTPError:
        raise HTTPException(status_code=502, detail="Unable to reach isolated execution service.")
