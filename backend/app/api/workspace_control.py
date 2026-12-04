import os
import shutil
import time
from typing import Dict, Any, List, Optional
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form, Query
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.core.security import get_current_user
from app.models.models import User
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
)
from app.services.debugger_engine import DebuggerEngine
from app.services.dependency_service import DependencyService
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
    """Report isolated container execution availability and limits."""
    return SandboxService.get_status(force_refresh=True)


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
            "language": LanguageService.inspect_file_language(payload.path),
            "run_info": LanguageService.determine_execution_command(payload.path),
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
    """Execute project code ONLY inside an isolated Docker sandbox (never directly inside FastAPI host process)."""
    try:
        _, proj_dir = ProjectWorkspaceService.resolve_user_project(db, current_user, payload.project_id)
        if payload.file_path:
            safe_resolve_within(proj_dir, payload.file_path)

        return SandboxService.execute_in_sandbox(
            project_dir=proj_dir,
            file_path=payload.file_path,
            language=payload.language,
            command=payload.command,
            timeout_seconds=payload.timeout_seconds,
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=403, detail=str(exc))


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
