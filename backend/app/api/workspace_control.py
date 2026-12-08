import mimetypes
import os
import shutil
import time
from typing import Dict, Any, List, Optional
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form, Query
from fastapi.responses import Response, StreamingResponse
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.core.security import get_current_user, create_preview_token, verify_preview_token
from app.models.models import User, Project
from app.schemas.schemas import (
    ReadFileRequest,
    WriteFileRequest,
    DeleteFileRequest,
    RunCommandRequest,
    CreateFolderRequest,
    RenamePathRequest,
    DuplicatePathRequest,
    SearchFilesRequest,
    ApplyFixRequest,
    UndoFixRequest,
    InstallDependencyRequest,
    DetectLanguageRequest,
    ExecuteRequest,
    StopExecutionRequest,
    TerminalCommandRequest,
    PreviewTokenRequest,
    ImportFilesRequest,
    ExecInputRequest,
)
from app.services.debugger_engine import DebuggerEngine
from app.services.dependency_service import DependencyService
from app.services.execution_engine import ExecutionEngine
from app.services.interactive_runner import InteractiveRunner
from app.services.language_service import LanguageService
from app.services.project_service import ProjectWorkspaceService, safe_resolve_within
from app.services.sandbox_service import SandboxService

router = APIRouter(prefix="/api/workspace", tags=["workspace_control"])

# Scoped per-user recent change history (never shared across tenants)
USER_RECENT_CHANGES: Dict[int, List[Dict[str, Any]]] = {}


def record_change(user_id: int, action: str, target_path: str, details: str = "") -> None:
    history = USER_RECENT_CHANGES.setdefault(user_id, [])
    history.insert(0, {
        "timestamp": time.strftime("%H:%M:%S"),
        "action": action,
        "path": target_path,
        "details": details,
    })
    if len(history) > 50:
        history.pop()


@router.get("/sandbox-status")
def get_sandbox_status(current_user: User = Depends(get_current_user)):
    """Report isolated container sandbox and trusted local execution capability."""
    status = SandboxService.get_status(force_refresh=True)
    status["execution_capability"] = ExecutionEngine.get_capability()
    return status


@router.post("/detect-language")
def detect_language(
    payload: DetectLanguageRequest,
    current_user: User = Depends(get_current_user),
):
    """Detect language from explicit identifier, filename/extension, or code content."""
    if payload.language_id:
        explicit = LanguageService.inspect_by_language_id(payload.language_id)
        if explicit:
            return explicit
    return LanguageService.inspect_file_language(payload.path or "", content=payload.content)


@router.get("/run-config")
def get_project_run_config(
    project_id: Optional[int] = Query(None),
    active_file: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Inspect active project entry points, npm scripts, smart run action, and installed toolchains."""
    try:
        project, proj_dir = ProjectWorkspaceService.resolve_user_project(db, current_user, project_id)
        cfg = LanguageService.analyze_project_run_config(proj_dir, active_file=active_file)
        cfg["project_id"] = project.id
        cfg["capability"] = ExecutionEngine.get_capability()
        return cfg
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.get("/languages")
def get_workspace_languages(
    project_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        _, proj_dir = ProjectWorkspaceService.resolve_user_project(db, current_user, project_id)
        return LanguageService.scan_project_languages(proj_dir)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.get("/dependencies")
def inspect_workspace_dependencies(
    project_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        _, proj_dir = ProjectWorkspaceService.resolve_user_project(db, current_user, project_id)
        return {
            "python_requirements": DependencyService.get_python_requirements(proj_dir),
            "node_dependencies": DependencyService.get_node_dependencies(proj_dir),
        }
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.get("/tree")
def list_workspace_files(
    project_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        project, proj_dir = ProjectWorkspaceService.resolve_user_project(db, current_user, project_id)
        return {
            "project_id": project.id,
            "project_name": project.name,
            "workspace_root": project.path,
            "files": ProjectWorkspaceService.build_tree(proj_dir),
        }
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/search")
def search_workspace_files(
    payload: SearchFilesRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        project, proj_dir = ProjectWorkspaceService.resolve_user_project(db, current_user, payload.project_id)
        return {
            "project_id": project.id,
            "query": payload.query,
            "results": ProjectWorkspaceService.search_files(proj_dir, payload.query),
        }
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/read")
def read_workspace_file(
    payload: ReadFileRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        project, proj_dir = ProjectWorkspaceService.resolve_user_project(db, current_user, payload.project_id)
        abs_path = safe_resolve_within(proj_dir, payload.path)
        if not os.path.isfile(abs_path):
            raise HTTPException(status_code=404, detail=f"File not found: {payload.path}")

        with open(abs_path, "r", encoding="utf-8", errors="replace") as f:
            content = f.read()

        return {
            "project_id": project.id,
            "path": payload.path,
            "content": content,
            "language": LanguageService.inspect_file_language(payload.path, content=content),
            "run_info": LanguageService.determine_execution_command(payload.path, content=content),
            "line_count": len(content.splitlines()),
        }
    except HTTPException:
        raise
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=403, detail=str(exc))


@router.post("/write")
def write_workspace_file(
    payload: WriteFileRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        project, proj_dir = ProjectWorkspaceService.resolve_user_project(db, current_user, payload.project_id)
        abs_path = safe_resolve_within(proj_dir, payload.path)
        if abs_path == os.path.abspath(proj_dir):
            raise HTTPException(status_code=400, detail="File path cannot be the project root directory.")

        os.makedirs(os.path.dirname(abs_path), exist_ok=True)
        was_modified = os.path.isfile(abs_path)

        with open(abs_path, "w", encoding="utf-8") as f:
            f.write(payload.content)

        action = "Modified file" if was_modified else "Created file"
        record_change(current_user.id, action, payload.path, f"{len(payload.content)} bytes written")
        ProjectWorkspaceService.touch_project(db, project)

        static_check = SandboxService.static_validate_file(abs_path, payload.path)
        return {
            "status": "success",
            "project_id": project.id,
            "path": payload.path,
            "bytes_written": len(payload.content),
            "was_modified": was_modified,
            "static_check": static_check,
        }
    except HTTPException:
        raise
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=403, detail=str(exc))


@router.post("/static-check")
def static_check_workspace_file(
    payload: ReadFileRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        _, proj_dir = ProjectWorkspaceService.resolve_user_project(db, current_user, payload.project_id)
        abs_path = safe_resolve_within(proj_dir, payload.path)
        if not os.path.isfile(abs_path):
            raise HTTPException(status_code=404, detail=f"File not found: {payload.path}")
        return SandboxService.static_validate_file(abs_path, payload.path)
    except HTTPException:
        raise
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=403, detail=str(exc))


@router.post("/create-folder")
def create_workspace_folder(
    payload: CreateFolderRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        project, proj_dir = ProjectWorkspaceService.resolve_user_project(db, current_user, payload.project_id)
        abs_path = safe_resolve_within(proj_dir, payload.path)
        os.makedirs(abs_path, exist_ok=True)
        record_change(current_user.id, "Created folder", payload.path)
        ProjectWorkspaceService.touch_project(db, project)
        return {"status": "success", "path": payload.path}
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=403, detail=str(exc))


@router.post("/upload-file")
async def upload_workspace_file(
    file: UploadFile = File(...),
    target_dir: str = Form("."),
    project_id: Optional[int] = Form(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        project, proj_dir = ProjectWorkspaceService.resolve_user_project(db, current_user, project_id)
        safe_filename = os.path.basename((file.filename or "uploaded_file").replace("\\", "/"))
        if not safe_filename or safe_filename in (".", ".."):
            raise HTTPException(status_code=400, detail="Invalid filename.")

        dir_path = safe_resolve_within(proj_dir, target_dir)
        os.makedirs(dir_path, exist_ok=True)
        dest_rel = os.path.relpath(os.path.join(dir_path, safe_filename), proj_dir).replace("\\", "/")
        abs_dest = safe_resolve_within(proj_dir, dest_rel)

        with open(abs_dest, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer)

        record_change(current_user.id, "Uploaded file", dest_rel)
        ProjectWorkspaceService.touch_project(db, project)
        return {"status": "success", "path": dest_rel, "filename": safe_filename}
    except HTTPException:
        raise
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=403, detail=str(exc))


@router.post("/rename")
def rename_workspace_path(
    payload: RenamePathRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        project, proj_dir = ProjectWorkspaceService.resolve_user_project(db, current_user, payload.project_id)
        abs_old = safe_resolve_within(proj_dir, payload.old_path)
        abs_new = safe_resolve_within(proj_dir, payload.new_path)

        if abs_old == os.path.abspath(proj_dir) or abs_new == os.path.abspath(proj_dir):
            raise HTTPException(status_code=400, detail="Cannot rename project root.")
        if not os.path.exists(abs_old):
            raise HTTPException(status_code=404, detail="Original path not found")

        os.makedirs(os.path.dirname(abs_new), exist_ok=True)
        os.rename(abs_old, abs_new)
        record_change(current_user.id, "Renamed path", payload.old_path, f"Renamed to {payload.new_path}")
        ProjectWorkspaceService.touch_project(db, project)
        return {"status": "success", "old_path": payload.old_path, "new_path": payload.new_path}
    except HTTPException:
        raise
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=403, detail=str(exc))


@router.post("/delete-info")
def get_delete_info(
    payload: DeleteFileRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        _, proj_dir = ProjectWorkspaceService.resolve_user_project(db, current_user, payload.project_id)
        abs_path = safe_resolve_within(proj_dir, payload.path)
        if abs_path == os.path.abspath(proj_dir):
            raise HTTPException(status_code=400, detail="Cannot delete project root via file delete.")
        if not os.path.exists(abs_path):
            raise HTTPException(status_code=404, detail="Path not found")

        if os.path.isdir(abs_path):
            file_count = 0
            total_size = 0
            for root, _, files in os.walk(abs_path):
                file_count += len(files)
                for f in files:
                    total_size += os.path.getsize(os.path.join(root, f))
            return {"path": payload.path, "is_dir": True, "file_count": file_count, "size_bytes": total_size}

        size_bytes = os.path.getsize(abs_path)
        with open(abs_path, "r", encoding="utf-8", errors="ignore") as f:
            line_count = sum(1 for _ in f)
        return {"path": payload.path, "is_dir": False, "line_count": line_count, "size_bytes": size_bytes}
    except HTTPException:
        raise
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=403, detail=str(exc))


@router.post("/delete")
def delete_workspace_file(
    payload: DeleteFileRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        project, proj_dir = ProjectWorkspaceService.resolve_user_project(db, current_user, payload.project_id)
        abs_path = safe_resolve_within(proj_dir, payload.path)
        if abs_path == os.path.abspath(proj_dir):
            raise HTTPException(status_code=400, detail="Refusing to delete project root directory.")
        if not os.path.exists(abs_path):
            raise HTTPException(status_code=404, detail="File or folder not found")

        if os.path.isdir(abs_path):
            shutil.rmtree(abs_path)
            record_change(current_user.id, "Deleted directory", payload.path)
        else:
            os.remove(abs_path)
            record_change(current_user.id, "Deleted file", payload.path)

        ProjectWorkspaceService.touch_project(db, project)
        return {"status": "success", "path": payload.path}
    except HTTPException:
        raise
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=403, detail=str(exc))


@router.post("/duplicate")
def duplicate_workspace_file(
    payload: DuplicatePathRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        project, proj_dir = ProjectWorkspaceService.resolve_user_project(db, current_user, payload.project_id)
        abs_path = safe_resolve_within(proj_dir, payload.path)
        if not os.path.isfile(abs_path):
            raise HTTPException(status_code=404, detail="File not found")

        dir_name = os.path.dirname(abs_path)
        base_name, ext = os.path.splitext(os.path.basename(abs_path))
        dup_abs = os.path.join(dir_name, f"{base_name}_copy{ext}")
        shutil.copy2(abs_path, dup_abs)
        rel_dup = os.path.relpath(dup_abs, proj_dir).replace("\\", "/")
        record_change(current_user.id, "Duplicated file", payload.path, f"Copy created: {rel_dup}")
        ProjectWorkspaceService.touch_project(db, project)
        return {"status": "success", "original": payload.path, "duplicate": rel_dup}
    except HTTPException:
        raise
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=403, detail=str(exc))


@router.post("/run-command")
def run_workspace_command(
    payload: RunCommandRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Execute project code via Docker sandbox or trusted local runner (never runs unsandboxed on public servers)."""
    try:
        _, proj_dir = ProjectWorkspaceService.resolve_user_project(db, current_user, payload.project_id)
        if payload.file_path:
            safe_resolve_within(proj_dir, payload.file_path)
            return ExecutionEngine.execute(
                user_id=current_user.id,
                project_dir=proj_dir,
                file_path=payload.file_path,
                language=payload.language,
                timeout_seconds=payload.timeout_seconds,
            )
        if payload.command:
            return ExecutionEngine.run_terminal_command(
                user_id=current_user.id,
                project_dir=proj_dir,
                command=payload.command,
                timeout_seconds=payload.timeout_seconds or 15,
            )
        return ExecutionEngine.execute(
            user_id=current_user.id,
            project_dir=proj_dir,
            file_path=payload.file_path,
            language=payload.language,
            timeout_seconds=payload.timeout_seconds,
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=403, detail=str(exc))


@router.post("/build")
def build_workspace_target(
    payload: ExecuteRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Compile or statically validate the target file without running it."""
    try:
        _, proj_dir = ProjectWorkspaceService.resolve_user_project(db, current_user, payload.project_id)
        if payload.file_path:
            safe_resolve_within(proj_dir, payload.file_path)
        return ExecutionEngine.execute(
            user_id=current_user.id,
            project_dir=proj_dir,
            file_path=payload.file_path,
            language=payload.language,
            npm_script=payload.npm_script,
            build_only=True,
            stdin=payload.stdin or "",
            timeout_seconds=payload.timeout_seconds,
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=403, detail=str(exc))


@router.post("/run")
def run_workspace_target(
    payload: ExecuteRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Intelligently compile/run a file or project script using real host toolchains or Docker."""
    try:
        _, proj_dir = ProjectWorkspaceService.resolve_user_project(db, current_user, payload.project_id)
        if payload.file_path:
            safe_resolve_within(proj_dir, payload.file_path)
        return ExecutionEngine.execute(
            user_id=current_user.id,
            project_dir=proj_dir,
            file_path=payload.file_path,
            language=payload.language,
            npm_script=payload.npm_script,
            build_only=payload.build_only,
            stdin=payload.stdin or "",
            timeout_seconds=payload.timeout_seconds,
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=403, detail=str(exc))


@router.post("/stop")
def stop_workspace_execution(
    payload: StopExecutionRequest,
    current_user: User = Depends(get_current_user),
):
    """Terminate an active user process started from Run, Build, or Terminal."""
    return ExecutionEngine.stop_execution(current_user.id, payload.run_id)


@router.post("/exec/start")
def start_interactive_execution(
    payload: ExecuteRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Start a persistent interactive program session with live stdin/stdout/stderr."""
    try:
        project, proj_dir = ProjectWorkspaceService.resolve_user_project(db, current_user, payload.project_id)
        if payload.file_path:
            safe_resolve_within(proj_dir, payload.file_path)
        return InteractiveRunner.start_session(
            user_id=current_user.id,
            project_id=project.id,
            project_dir=proj_dir,
            file_path=payload.file_path,
            language=payload.language,
            npm_script=payload.npm_script,
            timeout_seconds=payload.timeout_seconds,
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=403, detail=str(exc))


@router.get("/exec/{session_id}")
def poll_interactive_execution(
    session_id: str,
    since: int = Query(0, ge=0),
    current_user: User = Depends(get_current_user),
):
    """Fetch buffered stdout/stderr chunks, status, and exit code since event sequence `since`."""
    try:
        session = InteractiveRunner.get_session(current_user.id, session_id)
        return session.get_events_since(since)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.get("/exec/{session_id}/stream")
def stream_interactive_execution(
    session_id: str,
    since: int = Query(0, ge=0),
    current_user: User = Depends(get_current_user),
):
    """Stream real-time stdout/stderr/exit events over SSE while program executes and awaits stdin."""
    try:
        InteractiveRunner.get_session(current_user.id, session_id)
        return StreamingResponse(
            InteractiveRunner.stream_events_sse(current_user.id, session_id, since=since),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/exec/{session_id}/input")
def send_interactive_stdin(
    session_id: str,
    payload: ExecInputRequest,
    current_user: User = Depends(get_current_user),
):
    """Write live keyboard input bytes into a running program's stdin stream."""
    try:
        return InteractiveRunner.send_input(
            user_id=current_user.id,
            session_id=session_id,
            data=payload.data,
            append_newline=payload.append_newline,
            eof=payload.eof,
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/exec/{session_id}/stop")
def stop_interactive_execution(
    session_id: str,
    current_user: User = Depends(get_current_user),
):
    """Stop a running interactive program session."""
    try:
        return InteractiveRunner.stop_session(current_user.id, session_id)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/terminal")
def execute_terminal_command(
    payload: TerminalCommandRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Genuine project-scoped terminal supporting safe developer binaries in trusted local mode."""
    try:
        _, proj_dir = ProjectWorkspaceService.resolve_user_project(db, current_user, payload.project_id)
        return ExecutionEngine.run_terminal_command(
            user_id=current_user.id,
            project_dir=proj_dir,
            command=payload.command,
            cwd_rel=payload.cwd,
            timeout_seconds=payload.timeout_seconds,
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=403, detail=str(exc))


@router.post("/import-zip")
async def import_project_zip(
    file: UploadFile = File(...),
    project_id: Optional[int] = Form(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Import an existing project from a ZIP archive cleanly into the workspace."""
    try:
        project, proj_dir = ProjectWorkspaceService.resolve_user_project(db, current_user, project_id)
        raw = await file.read()
        if len(raw) > 20 * 1024 * 1024:
            raise HTTPException(status_code=400, detail="ZIP archive exceeds 20 MB limit.")
        imported = ProjectWorkspaceService.import_zip_bytes(proj_dir, raw)
        record_change(current_user.id, "Imported ZIP", file.filename or "project.zip", f"{len(imported)} files imported")
        ProjectWorkspaceService.touch_project(db, project)
        return {"status": "success", "imported_count": len(imported), "files": imported}
    except HTTPException:
        raise
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid ZIP archive: {exc}")


@router.post("/import-files")
def import_project_files(
    payload: ImportFilesRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Import multiple files (preserving nested folder hierarchy) into a project workspace."""
    try:
        project, proj_dir = ProjectWorkspaceService.resolve_user_project(db, current_user, payload.project_id)
        imported: List[str] = []
        for item in payload.files[:250]:
            rel = item.path.replace("\\", "/").lstrip("/")
            if not rel:
                continue
            segments = [s for s in rel.split("/") if s]
            if any(seg in ProjectWorkspaceService.IGNORED_DIRS or seg in ("..", ".") for seg in segments):
                continue
            abs_p = safe_resolve_within(proj_dir, rel)
            os.makedirs(os.path.dirname(abs_p), exist_ok=True)
            with open(abs_p, "w", encoding="utf-8") as f:
                f.write(item.content)
            imported.append(rel)
        record_change(current_user.id, "Imported folder", project.name, f"{len(imported)} file(s)")
        ProjectWorkspaceService.touch_project(db, project)
        return {"status": "success", "imported_count": len(imported), "files": imported}
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=403, detail=str(exc))


@router.post("/preview-token")
def issue_preview_token(
    payload: PreviewTokenRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Mint a short-lived signed token for embedded iframe and external browser HTML live preview."""
    try:
        project, proj_dir = ProjectWorkspaceService.resolve_user_project(db, current_user, payload.project_id)
        entry = payload.entry_file or LanguageService.find_html_entry(proj_dir) or "index.html"
        safe_resolve_within(proj_dir, entry)
        token = create_preview_token(current_user.id, project.id)
        entry_clean = entry.replace("\\", "/").lstrip("/")
        return {
            "project_id": project.id,
            "entry_file": entry_clean,
            "preview_token": token,
            "preview_path": f"/api/workspace/preview/{token}/{entry_clean}",
        }
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=403, detail=str(exc))


_PREVIEW_ERROR_BRIDGE = """<script>(function(){if(window.parent&&window.parent!==window){function send(t,m,l,c){try{window.parent.postMessage({source:"orion-preview",type:t,message:String(m||""),line:l||1,column:c||1},"*");}catch(e){}}window.addEventListener("error",function(e){send("error",e.message||(e.error&&e.error.message)||"Runtime error",e.lineno,e.colno);});window.addEventListener("unhandledrejection",function(e){send("error","Unhandled Promise Rejection: "+(e.reason&&e.reason.message?e.reason.message:e.reason),1,1);});var origErr=console.error;console.error=function(){try{send("console.error",Array.prototype.slice.call(arguments).map(function(a){return typeof a==="object"?JSON.stringify(a):String(a);}).join(" "),1,1);}catch(e){}return origErr.apply(console,arguments);};}})();</script>"""


@router.get("/preview/{preview_token}/{asset_path:path}")
def serve_preview_asset(
    preview_token: str,
    asset_path: str,
    db: Session = Depends(get_db),
):
    """Serve live project HTML, CSS, JS, and static assets cleanly under a signed workspace token."""
    claims = verify_preview_token(preview_token)
    project = db.query(Project).filter(Project.id == claims["pid"], Project.user_id == claims["uid"]).first()
    if not project:
        raise HTTPException(status_code=404, detail="Preview workspace not found")
    proj_dir = ProjectWorkspaceService.get_project_dir(project)
    rel = (asset_path or "index.html").strip().lstrip("/") or "index.html"
    try:
        abs_path = safe_resolve_within(proj_dir, rel)
    except ValueError as exc:
        raise HTTPException(status_code=403, detail=str(exc))

    if os.path.isdir(abs_path):
        abs_path = safe_resolve_within(proj_dir, f"{rel.rstrip('/')}/index.html")
    if not os.path.isfile(abs_path):
        raise HTTPException(status_code=404, detail=f"Preview asset not found: {rel}")

    ext = os.path.splitext(abs_path)[1].lower()
    mime_type, _ = mimetypes.guess_type(abs_path)
    if ext in (".html", ".htm"):
        with open(abs_path, "r", encoding="utf-8", errors="replace") as f:
            html_src = f.read()
        if "</head>" in html_src:
            html_src = html_src.replace("</head>", _PREVIEW_ERROR_BRIDGE + "</head>", 1)
        elif "<body" in html_src:
            idx = html_src.find(">", html_src.find("<body"))
            html_src = html_src[:idx + 1] + _PREVIEW_ERROR_BRIDGE + html_src[idx + 1:]
        else:
            html_src = _PREVIEW_ERROR_BRIDGE + html_src
        return Response(
            content=html_src,
            media_type="text/html; charset=utf-8",
            headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
        )

    if ext == ".js" or ext == ".mjs":
        mime_type = "application/javascript; charset=utf-8"
    elif ext == ".css":
        mime_type = "text/css; charset=utf-8"
    elif not mime_type:
        mime_type = "application/octet-stream"

    with open(abs_path, "rb") as f:
        data = f.read()
    return Response(
        content=data,
        media_type=mime_type,
        headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
    )


@router.get("/git-status")
def get_git_status(
    project_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        _, proj_dir = ProjectWorkspaceService.resolve_user_project(db, current_user, project_id)
        git_dir = os.path.join(proj_dir, ".git")
        if not os.path.exists(git_dir):
            return {"has_git": False, "branch": None, "modified": [], "untracked": []}
        import subprocess
        branch_res = subprocess.run(["git", "branch", "--show-current"], cwd=proj_dir, capture_output=True, text=True, timeout=5)
        status_res = subprocess.run(["git", "status", "--porcelain"], cwd=proj_dir, capture_output=True, text=True, timeout=5)
        modified, untracked = [], []
        for line in status_res.stdout.splitlines():
            code = line[:2]
            fname = line[3:].strip()
            if "??" in code:
                untracked.append(fname)
            else:
                modified.append(fname)
        return {
            "has_git": True,
            "branch": branch_res.stdout.strip() or "main",
            "modified": modified,
            "untracked": untracked,
        }
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception:
        return {"has_git": False, "branch": None, "modified": [], "untracked": []}


@router.post("/debug")
def execute_debugging_cycle(
    payload: Dict[str, Any],
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        project_id = payload.get("project_id")
        _, proj_dir = ProjectWorkspaceService.resolve_user_project(db, current_user, project_id)
        return DebuggerEngine.execute_debugging_workflow(
            project_dir=proj_dir,
            task_prompt=payload.get("prompt", "Analyze project error"),
            command_output=payload.get("output", ""),
            target_file=payload.get("target_file"),
            run_command=payload.get("run_command"),
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/apply-fix")
def apply_debugging_fix(
    payload: ApplyFixRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        project, proj_dir = ProjectWorkspaceService.resolve_user_project(db, current_user, payload.project_id)
        res = DebuggerEngine.apply_and_verify_fix(
            project_dir=proj_dir,
            target_file=payload.target_file,
            fixed_code=payload.fixed_code,
            original_code=payload.original_code,
            run_command=payload.run_command,
        )
        if res.get("status") != "FAILED":
            record_change(current_user.id, "Applied AI fix", payload.target_file, "Patch applied with backup")
            ProjectWorkspaceService.touch_project(db, project)
        return res
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/undo-fix")
def undo_debugging_fix(
    payload: UndoFixRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        project, proj_dir = ProjectWorkspaceService.resolve_user_project(db, current_user, payload.project_id)
        success = DebuggerEngine.restore_file_backup(proj_dir, payload.target_file)
        if success:
            record_change(current_user.id, "Reverted fix", payload.target_file, "Restored from pre-fix backup")
            ProjectWorkspaceService.touch_project(db, project)
            return {"status": "SUCCESS", "message": f"Restored {payload.target_file} from backup."}
        raise HTTPException(status_code=400, detail="No backup found for this file.")
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/install-dependency")
def install_package_dependency(
    payload: InstallDependencyRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        project, proj_dir = ProjectWorkspaceService.resolve_user_project(db, current_user, payload.project_id)
        res = DependencyService.install_missing_dependency(payload.ecosystem, payload.package_name, proj_dir)
        if res.get("status") == "SUCCESS":
            record_change(current_user.id, "Added dependency", payload.package_name, f"Ecosystem: {payload.ecosystem}")
            ProjectWorkspaceService.touch_project(db, project)
        return res
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.get("/recent-changes")
def get_recent_changes(current_user: User = Depends(get_current_user)):
    return {"changes": USER_RECENT_CHANGES.get(current_user.id, [])}
