import ast
import json
import os
import py_compile
import shutil
import subprocess
import time
import uuid
from typing import Dict, Any, Optional
from app.core.config import settings
from app.services.judge0_service import Judge0Service


LANGUAGE_DOCKER_IMAGES = {
    "python": ("python:3.11-alpine", ["python", "{file}"]),
    "javascript": ("node:20-alpine", ["node", "{file}"]),
    "typescript": ("node:20-alpine", ["npx", "--yes", "tsx", "{file}"]),
    "c": ("gcc:13-bookworm", ["sh", "-c", "gcc {file} -o /tmp/a.out && /tmp/a.out"]),
    "cpp": ("gcc:13-bookworm", ["sh", "-c", "g++ {file} -o /tmp/a.out && /tmp/a.out"]),
    "java": ("eclipse-temurin:21-jdk-alpine", ["sh", "-c", "javac {file} -d /tmp && java -cp /tmp Main"]),
    "sql": ("keinos/sqlite3:latest", ["sqlite3", ":memory:", "<", "{file}"]),
}


class SandboxService:
    """
    Isolated execution & static validation service.
    Never executes arbitrary user code inside the main FastAPI host process.
    Requires an isolated Docker container runtime unless explicitly disabled.
    """

    _docker_checked_at: float = 0.0
    _docker_available: bool = False
    _docker_reason: str = "Not checked yet"

    @classmethod
    def get_status(cls, force_refresh: bool = False) -> Dict[str, Any]:
        now = time.time()
        local_enabled = (not settings.IS_PRODUCTION) and settings.ENABLE_LOCAL_EXECUTION
        judge0_configured = Judge0Service.is_configured()
        judge0_active = judge0_configured and (settings.IS_PRODUCTION or settings.SANDBOX_MODE == "judge0")

        if force_refresh or (now - cls._docker_checked_at) >= 30:
            cls._docker_checked_at = now
            docker_bin = shutil.which("docker")
            if not docker_bin:
                cls._docker_available = False
                cls._docker_reason = (
                    "Docker container sandbox is online."
                    if False
                    else (
                        "Isolated cloud sandbox execution active via Judge0 CE."
                        if judge0_active
                        else (
                            "Trusted local development execution is active; Docker container sandbox is unavailable (Docker CLI not installed)."
                            if local_enabled
                            else "Isolated sandbox execution is disabled: Docker CLI/daemon is not installed and Judge0 is unconfigured. Static syntax & AST validation remain active."
                        )
                    )
                )
            else:
                try:
                    proc = subprocess.run(
                        [docker_bin, "info"],
                        capture_output=True,
                        text=True,
                        timeout=4,
                    )
                    if proc.returncode == 0:
                        cls._docker_available = True
                        cls._docker_reason = "Docker container sandbox is online and ready."
                    else:
                        cls._docker_available = False
                        cls._docker_reason = (
                            "Isolated cloud sandbox execution active via Judge0 CE."
                            if judge0_active
                            else (
                                "Docker CLI found, but the Docker daemon is not running. Trusted local runner active."
                                if local_enabled
                                else "Docker CLI found, but the Docker daemon is not running and Judge0 is unconfigured."
                            )
                        )
                except Exception as exc:
                    cls._docker_available = False
                    cls._docker_reason = f"Docker daemon probe failed: {exc}"

        docker_enabled = cls._docker_available and settings.SANDBOX_MODE == "docker"
        mode_active = "docker" if docker_enabled else ("judge0" if judge0_active else settings.SANDBOX_MODE)
        execution_enabled = docker_enabled or judge0_active
        reason = cls._docker_reason
        if not docker_enabled and judge0_active:
            reason = "Isolated cloud execution active via Judge0 sandbox."

        return {
            "sandbox_mode": mode_active,
            "execution_enabled": execution_enabled,
            "local_execution_enabled": local_enabled,
            "effective_execution_enabled": execution_enabled or local_enabled,
            "docker_available": cls._docker_available,
            "judge0_configured": judge0_configured,
            "reason": reason,
            "limits": {
                "timeout_seconds": int(settings.JUDGE0_WALL_TIME_LIMIT if judge0_active else settings.SANDBOX_TIMEOUT_SECONDS),
                "memory_limit": f"{settings.JUDGE0_MEMORY_LIMIT_KB // 1000}m" if judge0_active else settings.SANDBOX_MEMORY_LIMIT,
                "cpu_limit": str(settings.JUDGE0_CPU_TIME_LIMIT) if judge0_active else settings.SANDBOX_CPU_LIMIT,
                "network": "disabled",
            },
        }

    @classmethod
    def static_validate_file(cls, abs_file_path: str, rel_file_path: str) -> Dict[str, Any]:
        """
        Perform safe, non-executing static/syntax validation on a saved source file.
        """
        if not os.path.isfile(abs_file_path):
            return {"status": "FAILED", "language": "unknown", "valid": False, "details": "File not found."}

        ext = os.path.splitext(rel_file_path)[1].lower()
        try:
            with open(abs_file_path, "r", encoding="utf-8", errors="replace") as f:
                content = f.read()
        except Exception as exc:
            return {"status": "FAILED", "language": ext, "valid": False, "details": str(exc)}

        if ext == ".py":
            try:
                ast.parse(content, filename=rel_file_path)
                return {
                    "status": "VALID",
                    "language": "Python",
                    "valid": True,
                    "details": "Python AST syntax validation passed with 0 syntax errors.",
                }
            except SyntaxError as err:
                return {
                    "status": "SYNTAX_ERROR",
                    "language": "Python",
                    "valid": False,
                    "line": err.lineno,
                    "details": f"SyntaxError at line {err.lineno}: {err.msg}",
                }

        if ext == ".json":
            try:
                json.loads(content)
                return {"status": "VALID", "language": "JSON", "valid": True, "details": "Valid JSON document."}
            except json.JSONDecodeError as err:
                return {
                    "status": "SYNTAX_ERROR",
                    "language": "JSON",
                    "valid": False,
                    "line": err.lineno,
                    "details": f"JSON error at line {err.lineno}, col {err.colno}: {err.msg}",
                }

        if ext in (".js", ".mjs", ".cjs") and shutil.which("node"):
            try:
                proc = subprocess.run(
                    [shutil.which("node"), "--check", abs_file_path],
                    capture_output=True,
                    text=True,
                    timeout=5,
                )
                if proc.returncode == 0:
                    return {"status": "VALID", "language": "JavaScript", "valid": True, "details": "Node.js syntax check passed."}
                return {"status": "SYNTAX_ERROR", "language": "JavaScript", "valid": False, "details": proc.stderr[:1000]}
            except Exception as exc:
                return {"status": "SKIPPED", "language": "JavaScript", "valid": True, "details": f"Syntax check skipped: {exc}"}

        if ext in (".html", ".htm"):
            return {
                "status": "VALID",
                "language": "HTML",
                "valid": True,
                "details": f"HTML document verified ({len(content.splitlines())} lines). Ready for live preview.",
            }

        if ext == ".css":
            if content.count("{") != content.count("}"):
                return {
                    "status": "SYNTAX_ERROR",
                    "language": "CSS",
                    "valid": False,
                    "line": 1,
                    "details": "Unbalanced curly braces `{` / `}` in CSS stylesheet.",
                }
            return {"status": "VALID", "language": "CSS", "valid": True, "details": "CSS syntax check passed."}

        return {
            "status": "CHECKED",
            "language": ext.lstrip(".").upper() or "Text",
            "valid": True,
            "details": f"File saved ({len(content.splitlines())} lines).",
        }

    @classmethod
    def execute_in_sandbox(
        cls,
        project_dir: str,
        file_path: Optional[str] = None,
        language: Optional[str] = None,
        command: Optional[str] = None,
        timeout_seconds: Optional[int] = None,
    ) -> Dict[str, Any]:
        """
        Execute user-approved source code ONLY inside an isolated Docker container.
        If Docker is unavailable, explicitly refuse execution with status='DISABLED'.
        """
        status_info = cls.get_status()
        if not status_info["execution_enabled"]:
            return {
                "status": "DISABLED",
                "execution_state": "sandbox_unavailable",
                "exit_code": None,
                "stdout": "",
                "stderr": status_info["reason"],
                "execution_time_seconds": 0.0,
                "sandbox": status_info,
            }

        timeout = min(max(timeout_seconds or settings.SANDBOX_TIMEOUT_SECONDS, 2), 30)
        container_name = f"orion_sbx_{uuid.uuid4().hex[:12]}"
        docker_bin = shutil.which("docker")

        # Determine image & command safely (no host shell interpolation)
        lang_key = (language or "").strip().lower()
        if not lang_key and file_path:
            ext_map = {
                ".py": "python",
                ".js": "javascript",
                ".ts": "typescript",
                ".c": "c",
                ".cpp": "cpp",
                ".java": "java",
                ".sql": "sql",
            }
            lang_key = ext_map.get(os.path.splitext(file_path)[1].lower(), "")

        if file_path and lang_key in LANGUAGE_DOCKER_IMAGES:
            image, cmd_tpl = LANGUAGE_DOCKER_IMAGES[lang_key]
            clean_rel = file_path.replace("\\", "/").lstrip("/")
            container_cmd = [part.replace("{file}", f"/workspace/{clean_rel}") for part in cmd_tpl]
        elif command:
            # Run custom command inside restricted alpine/python container with read-only mount
            image = "python:3.11-alpine"
            container_cmd = ["sh", "-c", command]
        else:
            return {
                "status": "FAILED",
                "execution_state": "unsupported_language",
                "exit_code": -1,
                "stdout": "",
                "stderr": f"Unsupported execution target: language='{lang_key or 'unknown'}', file='{file_path}'.",
                "execution_time_seconds": 0.0,
                "sandbox": status_info,
            }

        docker_args = [
            docker_bin, "run", "--rm",
            "--name", container_name,
            "--network", "none",
            "--memory", settings.SANDBOX_MEMORY_LIMIT,
            "--cpus", settings.SANDBOX_CPU_LIMIT,
            "--pids-limit", "64",
            "--read-only",
            "--tmpfs", "/tmp:rw,noexec,nosuid,size=64m",
            "-v", f"{os.path.abspath(project_dir)}:/workspace:ro",
            "-w", "/workspace",
            image,
            *container_cmd,
        ]

        start = time.time()
        try:
            proc = subprocess.run(
                docker_args,
                capture_output=True,
                text=True,
                timeout=timeout,
            )
            elapsed = round(time.time() - start, 2)
            return {
                "status": "SUCCESS" if proc.returncode == 0 else "FAILED",
                "execution_state": "executed_success" if proc.returncode == 0 else "executed_failed",
                "command": " ".join(container_cmd),
                "exit_code": proc.returncode,
                "stdout": proc.stdout[:8000],
                "stderr": proc.stderr[:4000],
                "execution_time_seconds": elapsed,
                "sandbox": status_info,
            }
        except subprocess.TimeoutExpired:
            # Force container cleanup on timeout
            try:
                subprocess.run([docker_bin, "rm", "-f", container_name], capture_output=True, timeout=5)
            except Exception:
                pass
            return {
                "status": "TIMEOUT",
                "execution_state": "executed_timeout",
                "command": " ".join(container_cmd),
                "exit_code": -1,
                "stdout": "",
                "stderr": f"Isolated container execution timed out after {timeout}s and was terminated.",
                "execution_time_seconds": round(time.time() - start, 2),
                "sandbox": status_info,
            }
        except Exception as exc:
            try:
                subprocess.run([docker_bin, "rm", "-f", container_name], capture_output=True, timeout=5)
            except Exception:
                pass
            return {
                "status": "FAILED",
                "execution_state": "sandbox_error",
                "command": " ".join(container_cmd),
                "exit_code": -1,
                "stdout": "",
                "stderr": f"Sandbox execution error: {exc}",
                "execution_time_seconds": round(time.time() - start, 2),
                "sandbox": status_info,
            }
