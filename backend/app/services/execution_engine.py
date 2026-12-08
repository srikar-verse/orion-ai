import datetime
import json
import os
import re
import shlex
import shutil
import sqlite3
import subprocess
import tempfile
import threading
import time
import uuid
from typing import Any, Dict, List, Optional, Tuple

from app.core.config import settings
from app.services.judge0_service import Judge0Service
from app.services.language_service import LanguageService, resolve_executable
from app.services.project_service import safe_resolve_within
from app.services.sandbox_service import SandboxService

# Active running processes keyed by run_id -> {"user_id": int, "proc": Popen, "started_at": float}
_PROC_LOCK = threading.Lock()
_ACTIVE_RUNS: Dict[str, Dict[str, Any]] = {}

# Explicit allowlist for interactive Terminal commands in trusted local development
ALLOWED_TERMINAL_BINARIES = {
    "python", "python3", "pip", "pytest",
    "node", "npm", "npx", "tsc",
    "javac", "java", "go", "gcc", "g++", "clang",
    "rustc", "cargo", "php", "ruby", "dotnet", "sqlite3", "git",
}

FORBIDDEN_TERMINAL_TOKENS = ("&&", "||", ";", "|", ">", "<", "`", "$(", "\n", "\r")


def _utc_ts() -> str:
    return datetime.datetime.now(datetime.timezone.utc).strftime("%H:%M:%S.%f")[:-3] + "Z"


def _log_entry(logs: List[Dict[str, str]], stage: str, message: str, level: str = "info") -> None:
    logs.append({
        "timestamp": _utc_ts(),
        "stage": stage,
        "level": level,
        "message": message,
    })


def _truncate(text: str, max_chars: int = settings.EXECUTION_MAX_OUTPUT_CHARS) -> str:
    if not text:
        return ""
    if len(text) <= max_chars:
        return text
    return text[:max_chars] + f"\n... [truncated {len(text) - max_chars} chars]"


def _kill_proc_tree(proc: subprocess.Popen) -> None:
    try:
        if os.name == "nt":
            subprocess.run(
                ["taskkill", "/F", "/T", "/PID", str(proc.pid)],
                capture_output=True,
                timeout=4,
            )
        else:
            proc.kill()
    except Exception:
        try:
            proc.kill()
        except Exception:
            pass


def parse_compiler_problems(
    stderr_text: str,
    rel_file: str,
    lang_id: str,
    source_name: str,
) -> List[Dict[str, Any]]:
    """Extract structured line/column diagnostics from compiler and runtime stderr."""
    problems: List[Dict[str, Any]] = []
    if not stderr_text:
        return problems

    seen = set()

    def add_prob(file_path: str, line: int, col: int, severity: str, message: str) -> None:
        key = (file_path, line, col, severity, message)
        if key in seen or len(problems) >= 50:
            return
        seen.add(key)
        problems.append({
            "file": file_path or rel_file,
            "line": max(1, int(line)),
            "column": max(1, int(col)),
            "severity": severity,
            "message": message.strip(),
            "source": source_name,
        })

    lines = stderr_text.splitlines()

    if lang_id in ("c", "cpp", "rust"):
        # GCC/G++ pattern: file.c:12:5: error: expected ';' before '}' token
        pat = re.compile(r"^(.+?):(\d+):(\d+):\s*(error|warning|fatal error):\s*(.+)$", re.IGNORECASE)
        for ln in lines:
            m = pat.match(ln.strip())
            if m:
                sev = "warning" if "warning" in m.group(4).lower() else "error"
                add_prob(rel_file, int(m.group(2)), int(m.group(3)), sev, m.group(5))

    elif lang_id == "java":
        # javac pattern: Main.java:7: error: ';' expected
        pat = re.compile(r"^(.+?\.java):(\d+):\s*(error|warning):\s*(.+)$", re.IGNORECASE)
        for ln in lines:
            m = pat.match(ln.strip())
            if m:
                sev = "warning" if "warning" in m.group(3).lower() else "error"
                add_prob(rel_file, int(m.group(2)), 1, sev, m.group(4))

    elif lang_id in ("typescript", "tsx"):
        # tsc pattern: index.ts(4,12): error TS2304: Cannot find name 'x'.
        pat = re.compile(r"^(.+?)\((\d+),(\d+)\):\s*(error|warning)\s+TS\d+:\s*(.+)$")
        for ln in lines:
            m = pat.match(ln.strip())
            if m:
                add_prob(rel_file, int(m.group(2)), int(m.group(3)), m.group(4), m.group(5))

    elif lang_id == "go":
        # Go pattern: ./main.go:8:2: undefined: fmt
        pat = re.compile(r"^(.+?\.go):(\d+):(\d+):\s*(.+)$")
        for ln in lines:
            m = pat.match(ln.strip())
            if m:
                add_prob(rel_file, int(m.group(2)), int(m.group(3)), "error", m.group(4))

    elif lang_id == "python":
        # Traceback: File "...", line 5
        pat = re.compile(r'File\s+"([^"]+)",\s+line\s+(\d+)')
        last_line = lines[-1].strip() if lines else "Python error"
        matches = list(pat.finditer(stderr_text))
        if matches:
            m = matches[-1]
            add_prob(rel_file, int(m.group(2)), 1, "error", last_line)

    elif lang_id in ("javascript", "jsx"):
        # Node pattern: /path/index.js:12
        pat = re.compile(r"^(.+\.(?:js|mjs|cjs|jsx)):(\d+)(?::(\d+))?$")
        for idx, ln in enumerate(lines):
            m = pat.match(ln.strip())
            if m:
                msg = lines[idx + 1].strip() if idx + 1 < len(lines) else "JavaScript Error"
                for candidate in lines[idx + 1:]:
                    s = candidate.strip()
                    if any(s.startswith(err) for err in ("SyntaxError:", "ReferenceError:", "TypeError:", "Error:", "RangeError:")):
                        msg = s
                        break
                add_prob(rel_file, int(m.group(2)), int(m.group(3) or 1), "error", msg)
                break

    if not problems and stderr_text.strip():
        first_err = next((ln.strip() for ln in lines if ln.strip()), "Execution failed")
        add_prob(rel_file, 1, 1, "error", first_err[:300])

    return problems


def _extract_java_fqcn(abs_file: str) -> str:
    stem = os.path.splitext(os.path.basename(abs_file))[0]
    try:
        with open(abs_file, "r", encoding="utf-8", errors="replace") as f:
            src = f.read()
        pkg_match = re.search(r"^\s*package\s+([\w.]+)\s*;", src, re.MULTILINE)
        cls_match = re.search(r"\bpublic\s+class\s+(\w+)", src)
        cls_name = cls_match.group(1) if cls_match else stem
        if pkg_match:
            return f"{pkg_match.group(1)}.{cls_name}"
        return cls_name
    except Exception:
        return stem


def _run_subprocess_tracked(
    args: List[str],
    cwd: str,
    timeout: int,
    user_id: int,
    run_id: str,
    env: Optional[Dict[str, str]] = None,
) -> Tuple[int, str, str, bool, bool]:
    """
    Execute an argument-array subprocess with output capture, timeout, and user Stop support.
    Returns (exit_code, stdout, stderr, timed_out, was_stopped).
    """
    merged_env = os.environ.copy()
    if env:
        merged_env.update(env)

    proc = subprocess.Popen(
        args,
        cwd=cwd,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=merged_env,
        shell=False,
    )
    with _PROC_LOCK:
        _ACTIVE_RUNS[run_id] = {
            "user_id": user_id,
            "proc": proc,
            "started_at": time.time(),
            "stopped": False,
        }

    timed_out = False
    was_stopped = False
    try:
        stdout, stderr = proc.communicate(timeout=timeout)
        with _PROC_LOCK:
            was_stopped = bool(_ACTIVE_RUNS.get(run_id, {}).get("stopped"))
        return proc.returncode, stdout or "", stderr or "", False, was_stopped
    except subprocess.TimeoutExpired:
        timed_out = True
        _kill_proc_tree(proc)
        try:
            stdout, stderr = proc.communicate(timeout=3)
        except Exception:
            stdout, stderr = "", ""
        return -1, stdout or "", stderr or f"Execution timed out after {timeout}s and was terminated.", timed_out, False
    finally:
        with _PROC_LOCK:
            _ACTIVE_RUNS.pop(run_id, None)


class ExecutionEngine:
    """
    Production-safe compilation & execution engine.
    Separates trusted local development execution from public deployment (which requires Docker or stays disabled).
    """

    @classmethod
    def get_capability(cls) -> Dict[str, Any]:
        docker_status = SandboxService.get_status()
        local_allowed = (not settings.IS_PRODUCTION) and settings.ENABLE_LOCAL_EXECUTION
        judge0_ready = Judge0Service.is_configured()
        if docker_status["docker_available"] and settings.SANDBOX_MODE == "docker":
            mode = "docker_sandbox"
            enabled = True
            reason = docker_status["reason"]
        elif judge0_ready and (settings.IS_PRODUCTION or settings.SANDBOX_MODE == "judge0"):
            mode = "judge0_sandbox"
            enabled = True
            reason = "Isolated cloud execution active via Judge0 CE sandbox."
        elif local_allowed:
            mode = "local_trusted"
            enabled = True
            reason = (
                "Trusted local development runner active using installed host toolchains, "
                "temporary build directories, process timeouts, and workspace path isolation."
            )
        else:
            mode = "disabled"
            enabled = False
            reason = (
                "Code execution is disabled in public production without an isolated Docker daemon or Judge0 sandbox. "
                "Static syntax validation remains active."
            )

        return {
            "mode": mode,
            "execution_enabled": enabled,
            "is_production": settings.IS_PRODUCTION,
            "local_execution_enabled": local_allowed,
            "docker_available": docker_status["docker_available"],
            "judge0_configured": judge0_ready,
            "reason": reason,
            "limits": {
                "timeout_seconds": int(settings.JUDGE0_WALL_TIME_LIMIT if mode == "judge0_sandbox" else settings.SANDBOX_TIMEOUT_SECONDS),
                "max_output_chars": settings.EXECUTION_MAX_OUTPUT_CHARS,
            },
        }

    @classmethod
    def stop_execution(cls, user_id: int, run_id: Optional[str] = None) -> Dict[str, Any]:
        stopped_ids: List[str] = []
        with _PROC_LOCK:
            targets = [
                (rid, info)
                for rid, info in list(_ACTIVE_RUNS.items())
                if info["user_id"] == user_id and (run_id is None or rid == run_id)
            ]
            for _, info in targets:
                info["stopped"] = True

        for rid, info in targets:
            _kill_proc_tree(info["proc"])
            stopped_ids.append(rid)

        return {
            "status": "STOPPED" if stopped_ids else "NO_ACTIVE_PROCESS",
            "stopped_run_ids": stopped_ids,
        }

    @classmethod
    def execute(
        cls,
        user_id: int,
        project_dir: str,
        file_path: Optional[str] = None,
        language: Optional[str] = None,
        npm_script: Optional[str] = None,
        build_only: bool = False,
        stdin: str = "",
        timeout_seconds: Optional[int] = None,
    ) -> Dict[str, Any]:
        capability = cls.get_capability()
        run_id = uuid.uuid4().hex[:12]
        timeout = min(max(timeout_seconds or settings.SANDBOX_TIMEOUT_SECONDS, 2), 60)
        logs: List[Dict[str, str]] = []
        started_at = time.time()

        # Check trust boundary
        if not capability["execution_enabled"]:
            _log_entry(logs, "policy", capability["reason"], "warning")
            return {
                "run_id": run_id,
                "status": "DISABLED",
                "execution_state": "execution_disabled",
                "execution_mode": capability["mode"],
                "language": language or "unknown",
                "compiler_used": "none",
                "build_only": build_only,
                "exit_code": None,
                "stdout": "",
                "stderr": capability["reason"],
                "duration_ms": 0,
                "execution_time_seconds": 0.0,
                "compiler_logs": logs,
                "problems": [],
                "capability": capability,
            }

        # Handle Judge0 isolated cloud sandbox execution
        if capability["mode"] == "judge0_sandbox" and not npm_script:
            if not file_path:
                return cls._fail_result(
                    run_id, capability, logs, "unknown", "judge0", build_only, started_at,
                    "No target file specified for execution.",
                )
            abs_file = safe_resolve_within(project_dir, file_path)
            if not os.path.isfile(abs_file):
                return cls._fail_result(
                    run_id, capability, logs, language or "unknown", "judge0", build_only, started_at,
                    f"File not found: {file_path}",
                )
            with open(abs_file, "r", encoding="utf-8", errors="replace") as f:
                src = f.read()

            lang_meta = (
                LanguageService.inspect_by_language_id(language) if language else None
            ) or LanguageService.inspect_file_language(file_path, content=src)
            if lang_meta["id"] in ("html", "css"):
                entry = LanguageService.find_html_entry(project_dir, active_file=file_path)
                duration_ms = int((time.time() - started_at) * 1000)
                return {
                    "run_id": run_id,
                    "status": "PREVIEW_READY",
                    "execution_state": "preview_ready",
                    "execution_mode": "html_preview",
                    "language": lang_meta["language"],
                    "compiler_used": "browser-preview",
                    "build_only": False,
                    "html_entry": entry,
                    "exit_code": 0,
                    "stdout": f"HTML live preview ready for {entry or file_path}.",
                    "stderr": "",
                    "duration_ms": duration_ms,
                    "execution_time_seconds": round(duration_ms / 1000, 3),
                    "compiler_logs": logs,
                    "problems": [],
                    "capability": capability,
                }
            try:
                j_res = Judge0Service.execute_sync(
                    source_code=src,
                    language=language or lang_meta["id"],
                    file_path=file_path,
                    stdin=stdin or "",
                    build_only=build_only,
                )
                j_res["capability"] = capability
                return j_res
            except ValueError as exc:
                return cls._fail_result(run_id, capability, logs, lang_meta["language"], "judge0", build_only, started_at, str(exc))
            except Exception as exc:
                return cls._fail_result(run_id, capability, logs, lang_meta["language"], "judge0", build_only, started_at, f"Judge0 execution failed: {exc}")

        # Handle Docker sandbox path if Docker is online and no npm_script/build_only special local flow
        if capability["mode"] == "docker_sandbox" and not npm_script and not build_only:
            res = SandboxService.execute_in_sandbox(
                project_dir=project_dir,
                file_path=file_path,
                language=language,
                timeout_seconds=timeout,
            )
            res["run_id"] = run_id
            res["execution_mode"] = "docker_sandbox"
            res["compiler_used"] = "docker"
            res["duration_ms"] = int(round(res.get("execution_time_seconds", 0.0) * 1000))
            _log_entry(logs, "docker", f"Docker execution finished with status={res['status']}", "info")
            res["compiler_logs"] = logs
            res["problems"] = []
            return res

        # 1. NPM Script execution (Scenario E)
        if npm_script:
            return cls._run_npm_script(user_id, run_id, project_dir, npm_script, timeout, logs, capability, started_at)

        # Resolve target file
        if not file_path:
            return cls._fail_result(
                run_id, capability, logs, "unknown", "none", build_only, started_at,
                "No target file specified for execution.",
            )

        abs_file = safe_resolve_within(project_dir, file_path)
        if not os.path.isfile(abs_file):
            return cls._fail_result(
                run_id, capability, logs, language or "unknown", "none", build_only, started_at,
                f"File not found: {file_path}",
            )

        with open(abs_file, "r", encoding="utf-8", errors="replace") as f:
            file_content = f.read()

        # Detect language by explicit override OR file extension/filename/content
        lang_meta = None
        if language:
            lang_meta = LanguageService.inspect_by_language_id(language)
        if not lang_meta:
            lang_meta = LanguageService.inspect_file_language(file_path, content=file_content)
        lang_id = lang_meta["id"]
        lang_name = lang_meta["language"]

        # HTML / CSS trigger preview workflow
        if lang_id in ("html", "css"):
            entry = LanguageService.find_html_entry(project_dir, active_file=file_path)
            _log_entry(logs, "preview", f"Detected web preview entry: {entry or file_path}", "info")
            duration_ms = int((time.time() - started_at) * 1000)
            return {
                "run_id": run_id,
                "status": "PREVIEW_READY",
                "execution_state": "preview_ready",
                "execution_mode": "html_preview",
                "language": lang_name,
                "compiler_used": "browser-preview",
                "build_only": False,
                "html_entry": entry,
                "exit_code": 0,
                "stdout": f"HTML live preview ready for {entry or file_path}.",
                "stderr": "",
                "duration_ms": duration_ms,
                "execution_time_seconds": round(duration_ms / 1000, 3),
                "compiler_logs": logs,
                "problems": [],
                "capability": capability,
            }

        # Route to modular language runner
        return cls._dispatch_language_runner(
            user_id=user_id,
            run_id=run_id,
            project_dir=project_dir,
            rel_file=file_path.replace("\\", "/"),
            abs_file=abs_file,
            file_content=file_content,
            lang_id=lang_id,
            lang_name=lang_name,
            build_only=build_only,
            timeout=timeout,
            logs=logs,
            capability=capability,
            started_at=started_at,
        )

    @classmethod
    def _run_npm_script(
        cls,
        user_id: int,
        run_id: str,
        project_dir: str,
        script_name: str,
        timeout: int,
        logs: List[Dict[str, str]],
        capability: Dict[str, Any],
        started_at: float,
    ) -> Dict[str, Any]:
        scripts = LanguageService.read_package_json_scripts(project_dir)
        if script_name not in scripts:
            return cls._fail_result(
                run_id, capability, logs, "JavaScript", "npm", False, started_at,
                f"Script '{script_name}' not found in package.json.",
            )
        npm_bin = resolve_executable("npm", project_dir)
        if not npm_bin:
            return cls._missing_toolchain(
                run_id, capability, logs, "JavaScript", "npm", False, started_at,
                "npm executable not found. Install Node.js and ensure npm is on PATH.",
            )
        _log_entry(logs, "execute", f"Execution started: npm run {script_name} ({scripts[script_name]})", "info")
        rc, out, err, timed_out, stopped = _run_subprocess_tracked(
            [npm_bin, "run", script_name], project_dir, timeout, user_id, run_id
        )
        return cls._finish_exec_result(
            run_id, capability, logs, "Node.js Script", f"npm run {script_name}",
            False, started_at, rc, out, err, timed_out, stopped,
            parse_compiler_problems(err, "package.json", "javascript", "npm"),
        )

    @classmethod
    def _dispatch_language_runner(
        cls,
        user_id: int,
        run_id: str,
        project_dir: str,
        rel_file: str,
        abs_file: str,
        file_content: str,
        lang_id: str,
        lang_name: str,
        build_only: bool,
        timeout: int,
        logs: List[Dict[str, str]],
        capability: Dict[str, Any],
        started_at: float,
    ) -> Dict[str, Any]:
        file_dir = os.path.dirname(abs_file) or project_dir
        compile_timeout = max(timeout, 35)

        # SQL (uses sqlite3 CLI or Python stdlib sqlite3 cleanly)
        if lang_id == "sql":
            if build_only:
                _log_entry(logs, "compile", "SQL is interpreted at runtime; no separate compile step.", "info")
                return cls._finish_exec_result(run_id, capability, logs, lang_name, "sqlite3", True, started_at, 0, "SQL syntax check ready.", "", False, False, [])
            return cls._run_sql(run_id, capability, logs, lang_name, rel_file, file_content, started_at)

        # Interpreted languages
        if lang_id == "python":
            py_bin = resolve_executable("python", project_dir)
            if not py_bin:
                return cls._missing_toolchain(
                    run_id, capability, logs, lang_name, "python", build_only, started_at,
                    "Python interpreter not found. Install Python and configure its executable path.",
                )
            if build_only:
                # Non-executing syntax/compile check via ast
                import ast
                try:
                    ast.parse(file_content, filename=rel_file)
                    _log_entry(logs, "compile", f"Syntax/AST validation passed via {py_bin}", "info")
                    return cls._finish_exec_result(run_id, capability, logs, lang_name, py_bin, True, started_at, 0, "Python syntax check passed.", "", False, False, [])
                except SyntaxError as exc:
                    msg = f"SyntaxError at line {exc.lineno}: {exc.msg}"
                    _log_entry(logs, "compile", msg, "error")
                    probs = [{"file": rel_file, "line": exc.lineno or 1, "column": exc.offset or 1, "severity": "error", "message": msg, "source": "python"}]
                    return cls._finish_exec_result(run_id, capability, logs, lang_name, py_bin, True, started_at, 1, "", msg, False, False, probs)

            _log_entry(logs, "execute", f"Execution started with Python interpreter ({py_bin})", "info")
            rc, out, err, timed_out, stopped = _run_subprocess_tracked(
                [py_bin, "-u", abs_file], project_dir, timeout, user_id, run_id,
                env={"PYTHONUTF8": "1", "PYTHONIOENCODING": "utf-8"},
            )
            return cls._finish_exec_result(
                run_id, capability, logs, lang_name, py_bin, False, started_at, rc, out, err, timed_out, stopped,
                parse_compiler_problems(err, rel_file, "python", "python"),
            )

        if lang_id in ("javascript", "jsx"):
            node_bin = resolve_executable("node", project_dir)
            if not node_bin:
                return cls._missing_toolchain(
                    run_id, capability, logs, lang_name, "node", build_only, started_at,
                    "Node.js runtime not found. Install Node.js and ensure `node` is on PATH.",
                )
            if build_only:
                _log_entry(logs, "compile", f"Checking JS syntax with {node_bin} --check", "info")
                rc, out, err, timed_out, stopped = _run_subprocess_tracked(
                    [node_bin, "--check", abs_file], project_dir, timeout, user_id, run_id
                )
                return cls._finish_exec_result(
                    run_id, capability, logs, lang_name, f"{node_bin} --check", True, started_at,
                    rc, out or ("JavaScript syntax check passed." if rc == 0 else ""), err, timed_out, stopped,
                    parse_compiler_problems(err, rel_file, "javascript", "node"),
                )
            _log_entry(logs, "execute", f"Execution started with Node.js ({node_bin})", "info")
            rc, out, err, timed_out, stopped = _run_subprocess_tracked(
                [node_bin, abs_file], project_dir, timeout, user_id, run_id
            )
            return cls._finish_exec_result(
                run_id, capability, logs, lang_name, node_bin, False, started_at, rc, out, err, timed_out, stopped,
                parse_compiler_problems(err, rel_file, "javascript", "node"),
            )

        if lang_id in ("php", "ruby"):
            exe = resolve_executable(lang_id, project_dir)
            label = "PHP CLI" if lang_id == "php" else "Ruby"
            if not exe:
                return cls._missing_toolchain(
                    run_id, capability, logs, lang_name, lang_id, build_only, started_at,
                    f"{label} ({lang_id}) not found. Install {label} and ensure `{lang_id}` is on PATH.",
                )
            if build_only:
                flag = "-l" if lang_id == "php" else "-c"
                _log_entry(logs, "compile", f"Checking syntax with {exe} {flag}", "info")
                rc, out, err, timed_out, stopped = _run_subprocess_tracked([exe, flag, abs_file], project_dir, timeout, user_id, run_id)
                return cls._finish_exec_result(run_id, capability, logs, lang_name, exe, True, started_at, rc, out, err, timed_out, stopped, [])
            _log_entry(logs, "execute", f"Execution started with {exe}", "info")
            rc, out, err, timed_out, stopped = _run_subprocess_tracked([exe, abs_file], project_dir, timeout, user_id, run_id)
            return cls._finish_exec_result(run_id, capability, logs, lang_name, exe, False, started_at, rc, out, err, timed_out, stopped, parse_compiler_problems(err, rel_file, lang_id, lang_id))

        # Compiled Languages inside temporary build directories
        tmp_dir = tempfile.mkdtemp(prefix="orion_build_")
        try:
            if lang_id in ("c", "cpp"):
                compiler = "gcc" if lang_id == "c" else "g++"
                comp_bin = resolve_executable(compiler, project_dir)
                if not comp_bin:
                    return cls._missing_toolchain(
                        run_id, capability, logs, lang_name, compiler, build_only, started_at,
                        f"{compiler.upper()} compiler ({compiler}) not found. Install MinGW-w64 / GCC and ensure `{compiler}` is on PATH.",
                    )
                out_bin = os.path.join(tmp_dir, "program.exe" if os.name == "nt" else "program")
                _log_entry(logs, "compile", f"Compilation started with {comp_bin}", "info")
                rc_c, out_c, err_c, to_c, st_c = _run_subprocess_tracked(
                    [comp_bin, abs_file, "-o", out_bin], file_dir, compile_timeout, user_id, run_id
                )
                probs = parse_compiler_problems(err_c, rel_file, lang_id, compiler)
                if rc_c != 0 or to_c or st_c or build_only:
                    _log_entry(logs, "compile", f"Compilation {'succeeded' if rc_c == 0 else 'failed'} (exit={rc_c})", "info" if rc_c == 0 else "error")
                    status_override = "COMPILATION_ERROR" if (rc_c != 0 and not to_c and not st_c) else None
                    return cls._finish_exec_result(
                        run_id, capability, logs, lang_name, comp_bin, build_only, started_at,
                        rc_c, out_c or ("Compilation succeeded." if rc_c == 0 else ""), err_c, to_c, st_c, probs, status_override=status_override,
                    )
                _log_entry(logs, "compile", "Compilation completed successfully.", "info")
                _log_entry(logs, "execute", f"Execution started: {os.path.basename(out_bin)}", "info")
                rc_r, out_r, err_r, to_r, st_r = _run_subprocess_tracked([out_bin], project_dir, timeout, user_id, run_id)
                return cls._finish_exec_result(run_id, capability, logs, lang_name, comp_bin, False, started_at, rc_r, out_r, err_r, to_r, st_r, probs)

            if lang_id == "java":
                javac_bin = resolve_executable("javac", project_dir)
                java_bin = resolve_executable("java", project_dir)
                if not javac_bin or not java_bin:
                    return cls._missing_toolchain(
                        run_id, capability, logs, lang_name, "javac", build_only, started_at,
                        "Java JDK (javac / java) not found. Install JDK 17+ and configure PATH.",
                    )
                _log_entry(logs, "compile", f"Compilation started with {javac_bin}", "info")
                rc_c, out_c, err_c, to_c, st_c = _run_subprocess_tracked(
                    [javac_bin, "-d", tmp_dir, abs_file], file_dir, compile_timeout, user_id, run_id
                )
                probs = parse_compiler_problems(err_c, rel_file, "java", "javac")
                if rc_c != 0 or to_c or st_c or build_only:
                    _log_entry(logs, "compile", f"Compilation {'succeeded' if rc_c == 0 else 'failed'} (exit={rc_c})", "info" if rc_c == 0 else "error")
                    status_override = "COMPILATION_ERROR" if (rc_c != 0 and not to_c and not st_c) else None
                    return cls._finish_exec_result(
                        run_id, capability, logs, lang_name, javac_bin, build_only, started_at,
                        rc_c, out_c or ("Java compilation succeeded." if rc_c == 0 else ""), err_c, to_c, st_c, probs, status_override=status_override,
                    )
                fqcn = _extract_java_fqcn(abs_file)
                _log_entry(logs, "compile", f"Compiled class {fqcn} successfully.", "info")
                _log_entry(logs, "execute", f"Execution started with {java_bin} ({fqcn})", "info")
                rc_r, out_r, err_r, to_r, st_r = _run_subprocess_tracked(
                    [java_bin, "-cp", tmp_dir, fqcn], project_dir, timeout, user_id, run_id
                )
                return cls._finish_exec_result(run_id, capability, logs, lang_name, f"javac + java ({fqcn})", False, started_at, rc_r, out_r, err_r, to_r, st_r, probs)

            if lang_id in ("typescript", "tsx"):
                tsc_bin = resolve_executable("tsc", project_dir)
                node_bin = resolve_executable("node", project_dir)
                if not tsc_bin:
                    return cls._missing_toolchain(
                        run_id, capability, logs, lang_name, "tsc", build_only, started_at,
                        "TypeScript compiler (tsc) not found. Install TypeScript in this project (`npm install -D typescript`) or globally (`npm install -g typescript`).",
                    )
                if not node_bin and not build_only:
                    return cls._missing_toolchain(
                        run_id, capability, logs, lang_name, "node", build_only, started_at,
                        "Node.js runtime not found to execute compiled TypeScript.",
                    )
                _log_entry(logs, "compile", f"Compilation started with {tsc_bin}", "info")
                tsc_args = [
                    tsc_bin, abs_file, "--outDir", tmp_dir,
                    "--target", "ES2020", "--module", "commonjs",
                    "--esModuleInterop", "--skipLibCheck",
                ]
                rc_c, out_c, err_c, to_c, st_c = _run_subprocess_tracked(tsc_args, project_dir, compile_timeout, user_id, run_id)
                combined_c = "\n".join(x for x in (out_c, err_c) if x).strip()
                probs = parse_compiler_problems(combined_c, rel_file, "typescript", "tsc")
                if rc_c != 0 or to_c or st_c or build_only:
                    _log_entry(logs, "compile", f"TypeScript compilation {'succeeded' if rc_c == 0 else 'failed'} (exit={rc_c})", "info" if rc_c == 0 else "error")
                    status_override = "COMPILATION_ERROR" if (rc_c != 0 and not to_c and not st_c) else None
                    return cls._finish_exec_result(
                        run_id, capability, logs, lang_name, tsc_bin, build_only, started_at,
                        rc_c, combined_c if rc_c == 0 else out_c, combined_c if rc_c != 0 else err_c,
                        to_c, st_c, probs, status_override=status_override,
                    )
                js_name = os.path.splitext(os.path.basename(abs_file))[0] + ".js"
                out_js = os.path.join(tmp_dir, js_name)
                if not os.path.isfile(out_js):
                    # Handle rootDir nested structure if emitted under subdir
                    for root, _, files in os.walk(tmp_dir):
                        if js_name in files:
                            out_js = os.path.join(root, js_name)
                            break
                _log_entry(logs, "compile", f"Emitted {js_name}", "info")
                _log_entry(logs, "execute", f"Execution started with Node.js ({node_bin})", "info")
                rc_r, out_r, err_r, to_r, st_r = _run_subprocess_tracked([node_bin, out_js], project_dir, timeout, user_id, run_id)
                return cls._finish_exec_result(run_id, capability, logs, lang_name, f"tsc + node", False, started_at, rc_r, out_r, err_r, to_r, st_r, probs)

            if lang_id == "go":
                go_bin = resolve_executable("go", project_dir)
                if not go_bin:
                    return cls._missing_toolchain(
                        run_id, capability, logs, lang_name, "go", build_only, started_at,
                        "Go toolchain (go) not found. Install Go and ensure `go` is on PATH.",
                    )
                out_bin = os.path.join(tmp_dir, "go_prog.exe" if os.name == "nt" else "go_prog")
                _log_entry(logs, "compile", f"Compilation started with {go_bin} build", "info")
                rc_c, out_c, err_c, to_c, st_c = _run_subprocess_tracked(
                    [go_bin, "build", "-o", out_bin, abs_file], file_dir, compile_timeout, user_id, run_id
                )
                probs = parse_compiler_problems(err_c, rel_file, "go", "go")
                if rc_c != 0 or to_c or st_c or build_only:
                    _log_entry(logs, "compile", f"Go build {'succeeded' if rc_c == 0 else 'failed'} (exit={rc_c})", "info" if rc_c == 0 else "error")
                    status_override = "COMPILATION_ERROR" if (rc_c != 0 and not to_c and not st_c) else None
                    return cls._finish_exec_result(
                        run_id, capability, logs, lang_name, go_bin, build_only, started_at,
                        rc_c, out_c or ("Go build succeeded." if rc_c == 0 else ""), err_c, to_c, st_c, probs, status_override=status_override,
                    )
                _log_entry(logs, "compile", "Go binary built successfully.", "info")
                _log_entry(logs, "execute", "Execution started", "info")
                rc_r, out_r, err_r, to_r, st_r = _run_subprocess_tracked([out_bin], project_dir, timeout, user_id, run_id)
                return cls._finish_exec_result(run_id, capability, logs, lang_name, go_bin, False, started_at, rc_r, out_r, err_r, to_r, st_r, probs)

            if lang_id == "rust":
                rustc_bin = resolve_executable("rustc", project_dir)
                if not rustc_bin:
                    return cls._missing_toolchain(
                        run_id, capability, logs, lang_name, "rustc", build_only, started_at,
                        "Rust compiler (rustc) not found. Install Rust via rustup and ensure `rustc` is on PATH.",
                    )
                out_bin = os.path.join(tmp_dir, "rust_prog.exe" if os.name == "nt" else "rust_prog")
                _log_entry(logs, "compile", f"Compilation started with {rustc_bin}", "info")
                rc_c, out_c, err_c, to_c, st_c = _run_subprocess_tracked(
                    [rustc_bin, abs_file, "-o", out_bin], file_dir, compile_timeout, user_id, run_id
                )
                probs = parse_compiler_problems(err_c, rel_file, "rust", "rustc")
                if rc_c != 0 or to_c or st_c or build_only:
                    status_override = "COMPILATION_ERROR" if (rc_c != 0 and not to_c and not st_c) else None
                    return cls._finish_exec_result(
                        run_id, capability, logs, lang_name, rustc_bin, build_only, started_at,
                        rc_c, out_c or ("Rust build succeeded." if rc_c == 0 else ""), err_c, to_c, st_c, probs, status_override=status_override,
                    )
                _log_entry(logs, "execute", "Execution started", "info")
                rc_r, out_r, err_r, to_r, st_r = _run_subprocess_tracked([out_bin], project_dir, timeout, user_id, run_id)
                return cls._finish_exec_result(run_id, capability, logs, lang_name, rustc_bin, False, started_at, rc_r, out_r, err_r, to_r, st_r, probs)

            if lang_id == "csharp":
                dotnet_bin = resolve_executable("dotnet", project_dir)
                if not dotnet_bin:
                    return cls._missing_toolchain(
                        run_id, capability, logs, lang_name, "dotnet", build_only, started_at,
                        ".NET SDK (dotnet) not found. Install .NET SDK and ensure `dotnet` is on PATH.",
                    )
                csproj = [f for f in os.listdir(project_dir) if f.lower().endswith(".csproj")]
                if not csproj:
                    return cls._missing_toolchain(
                        run_id, capability, logs, lang_name, dotnet_bin, build_only, started_at,
                        "Standalone C# (.cs) execution requires a .csproj project file in the workspace root (run `dotnet new console` in Terminal).",
                    )
                subcmd = "build" if build_only else "run"
                _log_entry(logs, "compile", f"Running `dotnet {subcmd}` via {dotnet_bin}", "info")
                rc_r, out_r, err_r, to_r, st_r = _run_subprocess_tracked([dotnet_bin, subcmd], project_dir, timeout, user_id, run_id)
                return cls._finish_exec_result(run_id, capability, logs, lang_name, dotnet_bin, build_only, started_at, rc_r, out_r, err_r, to_r, st_r, [])

            return cls._fail_result(
                run_id, capability, logs, lang_name, "none", build_only, started_at,
                f"File type '{lang_name}' ({rel_file}) is not directly executable. Use Validate Syntax or select a runnable entry file.",
            )
        finally:
            shutil.rmtree(tmp_dir, ignore_errors=True)

    @classmethod
    def _run_sql(
        cls,
        run_id: str,
        capability: Dict[str, Any],
        logs: List[Dict[str, str]],
        lang_name: str,
        rel_file: str,
        sql_text: str,
        started_at: float,
    ) -> Dict[str, Any]:
        _log_entry(logs, "execute", "Executing SQL against isolated :memory: SQLite engine", "info")
        con = sqlite3.connect(":memory:")
        out_chunks: List[str] = []
        try:
            # Execute multi-statement scripts and capture SELECT query results
            statements = [s.strip() for s in sql_text.split(";") if s.strip()]
            cur = con.cursor()
            for stmt in statements:
                cur.execute(stmt)
                if cur.description:
                    cols = [d[0] for d in cur.description]
                    rows = cur.fetchall()
                    out_chunks.append(" | ".join(cols))
                    out_chunks.append("-" * max(10, len(out_chunks[-1])))
                    for row in rows[:200]:
                        out_chunks.append(" | ".join(str(v) for v in row))
                    out_chunks.append(f"({len(rows)} row(s))\n")
                else:
                    out_chunks.append(f"OK ({cur.rowcount if cur.rowcount >= 0 else 0} row(s) affected)")
            con.commit()
            return cls._finish_exec_result(
                run_id, capability, logs, lang_name, "sqlite3 (stdlib)", False, started_at,
                0, "\n".join(out_chunks) or "SQL executed cleanly.", "", False, False, [],
            )
        except sqlite3.Error as exc:
            err = f"SQLite Error: {exc}"
            probs = [{"file": rel_file, "line": 1, "column": 1, "severity": "error", "message": err, "source": "sqlite3"}]
            return cls._finish_exec_result(
                run_id, capability, logs, lang_name, "sqlite3 (stdlib)", False, started_at,
                1, "\n".join(out_chunks), err, False, False, probs,
            )
        finally:
            con.close()

    @classmethod
    def run_terminal_command(
        cls,
        user_id: int,
        project_dir: str,
        command: str,
        cwd_rel: str = ".",
        timeout_seconds: int = 20,
    ) -> Dict[str, Any]:
        """Genuine allowlisted terminal execution in trusted local mode with scoped cwd."""
        capability = cls.get_capability()
        run_id = uuid.uuid4().hex[:12]
        timeout = min(max(timeout_seconds, 2), 60)
        started_at = time.time()

        raw_cmd = (command or "").strip()
        if not raw_cmd:
            return {"status": "FAILED", "exit_code": 1, "stdout": "", "stderr": "Empty command.", "cwd": cwd_rel}

        try:
            current_dir = safe_resolve_within(project_dir, cwd_rel or ".")
            if not os.path.isdir(current_dir):
                current_dir = project_dir
        except ValueError as exc:
            return {"status": "FAILED", "exit_code": 1, "stdout": "", "stderr": str(exc), "cwd": "."}

        clean_rel_cwd = os.path.relpath(current_dir, project_dir).replace("\\", "/")
        if clean_rel_cwd == ".":
            clean_rel_cwd = "."

        if not capability["execution_enabled"] or capability["mode"] != "local_trusted":
            return {
                "run_id": run_id,
                "status": "DISABLED",
                "exit_code": None,
                "stdout": "",
                "stderr": (
                    "Interactive terminal execution is disabled outside trusted local development. "
                    + capability["reason"]
                ),
                "cwd": clean_rel_cwd,
                "execution_time_seconds": 0.0,
            }

        for bad in FORBIDDEN_TERMINAL_TOKENS:
            if bad in raw_cmd:
                return {
                    "run_id": run_id,
                    "status": "FAILED",
                    "exit_code": 1,
                    "stdout": "",
                    "stderr": f"Blocked shell operator `{bad.strip()}` for security. Run single commands without shell chaining.",
                    "cwd": clean_rel_cwd,
                    "execution_time_seconds": 0.0,
                }

        try:
            tokens = shlex.split(raw_cmd, posix=True)
        except ValueError as exc:
            return {"status": "FAILED", "exit_code": 1, "stdout": "", "stderr": f"Parse error: {exc}", "cwd": clean_rel_cwd}

        if not tokens:
            return {"status": "FAILED", "exit_code": 1, "stdout": "", "stderr": "Empty command.", "cwd": clean_rel_cwd}

        cmd_name = tokens[0].lower()

        # Built-in safe workspace commands
        if cmd_name == "pwd":
            return {"run_id": run_id, "status": "SUCCESS", "exit_code": 0, "stdout": clean_rel_cwd, "stderr": "", "cwd": clean_rel_cwd, "execution_time_seconds": 0.0}

        if cmd_name == "cd":
            target = tokens[1] if len(tokens) > 1 else "."
            try:
                resolved = safe_resolve_within(project_dir, os.path.join(clean_rel_cwd, target) if target != "/" else ".")
                if not os.path.isdir(resolved):
                    return {"run_id": run_id, "status": "FAILED", "exit_code": 1, "stdout": "", "stderr": f"Directory not found: {target}", "cwd": clean_rel_cwd}
                new_rel = os.path.relpath(resolved, project_dir).replace("\\", "/")
                return {"run_id": run_id, "status": "SUCCESS", "exit_code": 0, "stdout": f"cwd -> {new_rel}", "stderr": "", "cwd": new_rel, "execution_time_seconds": 0.0}
            except ValueError as exc:
                return {"run_id": run_id, "status": "FAILED", "exit_code": 1, "stdout": "", "stderr": str(exc), "cwd": clean_rel_cwd}

        if cmd_name in ("ls", "dir"):
            target = tokens[1] if len(tokens) > 1 else "."
            try:
                list_dir = safe_resolve_within(current_dir if target == "." else project_dir, os.path.join(clean_rel_cwd, target) if target != "." else ".")
                if not os.path.isdir(list_dir):
                    return {"run_id": run_id, "status": "FAILED", "exit_code": 1, "stdout": "", "stderr": f"Not a directory: {target}", "cwd": clean_rel_cwd}
                entries = sorted(os.listdir(list_dir))
                formatted = "\n".join(
                    f"{'[DIR] ' if os.path.isdir(os.path.join(list_dir, e)) else '      '}{e}"
                    for e in entries
                )
                return {"run_id": run_id, "status": "SUCCESS", "exit_code": 0, "stdout": formatted or "(empty directory)", "stderr": "", "cwd": clean_rel_cwd, "execution_time_seconds": 0.0}
            except ValueError as exc:
                return {"run_id": run_id, "status": "FAILED", "exit_code": 1, "stdout": "", "stderr": str(exc), "cwd": clean_rel_cwd}

        if cmd_name == "cat" and len(tokens) >= 2:
            try:
                target_abs = safe_resolve_within(project_dir, os.path.join(clean_rel_cwd, tokens[1]))
                if not os.path.isfile(target_abs):
                    return {"run_id": run_id, "status": "FAILED", "exit_code": 1, "stdout": "", "stderr": f"File not found: {tokens[1]}", "cwd": clean_rel_cwd}
                with open(target_abs, "r", encoding="utf-8", errors="replace") as f:
                    return {"run_id": run_id, "status": "SUCCESS", "exit_code": 0, "stdout": _truncate(f.read()), "stderr": "", "cwd": clean_rel_cwd, "execution_time_seconds": 0.0}
            except ValueError as exc:
                return {"run_id": run_id, "status": "FAILED", "exit_code": 1, "stdout": "", "stderr": str(exc), "cwd": clean_rel_cwd}

        if cmd_name not in ALLOWED_TERMINAL_BINARIES:
            allowed_str = ", ".join(sorted(ALLOWED_TERMINAL_BINARIES))
            return {
                "run_id": run_id,
                "status": "FAILED",
                "exit_code": 1,
                "stdout": "",
                "stderr": f"Executable '{cmd_name}' is not in the Orion developer allowlist.\nAllowed tools: pwd, cd, ls, dir, cat, {allowed_str}",
                "cwd": clean_rel_cwd,
                "execution_time_seconds": 0.0,
            }

        bin_path = resolve_executable(cmd_name, project_dir)
        if not bin_path:
            return {
                "run_id": run_id,
                "status": "MISSING_TOOLCHAIN",
                "exit_code": -1,
                "stdout": "",
                "stderr": f"'{cmd_name}' was not found on this machine. Install it and ensure it is available on PATH.",
                "cwd": clean_rel_cwd,
                "execution_time_seconds": 0.0,
            }

        args = [bin_path] + tokens[1:]
        rc, out, err, timed_out, stopped = _run_subprocess_tracked(
            args, current_dir, timeout, user_id, run_id,
            env={"PYTHONUTF8": "1", "PYTHONIOENCODING": "utf-8"},
        )
        duration_ms = int((time.time() - started_at) * 1000)
        status = "STOPPED" if stopped else ("TIMEOUT" if timed_out else ("SUCCESS" if rc == 0 else "FAILED"))
        return {
            "run_id": run_id,
            "status": status,
            "exit_code": rc,
            "stdout": _truncate(out),
            "stderr": _truncate(err),
            "cwd": clean_rel_cwd,
            "duration_ms": duration_ms,
            "execution_time_seconds": round(duration_ms / 1000, 3),
        }

    @classmethod
    def _missing_toolchain(
        cls,
        run_id: str,
        capability: Dict[str, Any],
        logs: List[Dict[str, str]],
        lang_name: str,
        compiler: str,
        build_only: bool,
        started_at: float,
        message: str,
    ) -> Dict[str, Any]:
        _log_entry(logs, "toolchain", message, "error")
        duration_ms = int((time.time() - started_at) * 1000)
        return {
            "run_id": run_id,
            "status": "MISSING_TOOLCHAIN",
            "execution_state": "missing_toolchain",
            "execution_mode": capability["mode"],
            "language": lang_name,
            "compiler_used": compiler,
            "build_only": build_only,
            "exit_code": -1,
            "stdout": "",
            "stderr": message,
            "duration_ms": duration_ms,
            "execution_time_seconds": round(duration_ms / 1000, 3),
            "compiler_logs": logs,
            "problems": [{"file": "", "line": 1, "column": 1, "severity": "error", "message": message, "source": compiler}],
            "capability": capability,
        }

    @classmethod
    def _fail_result(
        cls,
        run_id: str,
        capability: Dict[str, Any],
        logs: List[Dict[str, str]],
        lang_name: str,
        compiler: str,
        build_only: bool,
        started_at: float,
        message: str,
    ) -> Dict[str, Any]:
        _log_entry(logs, "error", message, "error")
        duration_ms = int((time.time() - started_at) * 1000)
        return {
            "run_id": run_id,
            "status": "FAILED",
            "execution_state": "executed_failed",
            "execution_mode": capability["mode"],
            "language": lang_name,
            "compiler_used": compiler,
            "build_only": build_only,
            "exit_code": -1,
            "stdout": "",
            "stderr": message,
            "duration_ms": duration_ms,
            "execution_time_seconds": round(duration_ms / 1000, 3),
            "compiler_logs": logs,
            "problems": [{"file": "", "line": 1, "column": 1, "severity": "error", "message": message, "source": compiler}],
            "capability": capability,
        }

    @classmethod
    def _finish_exec_result(
        cls,
        run_id: str,
        capability: Dict[str, Any],
        logs: List[Dict[str, str]],
        lang_name: str,
        compiler_used: str,
        build_only: bool,
        started_at: float,
        rc: int,
        stdout: str,
        stderr: str,
        timed_out: bool,
        stopped: bool,
        problems: List[Dict[str, Any]],
        status_override: Optional[str] = None,
    ) -> Dict[str, Any]:
        duration_ms = int((time.time() - started_at) * 1000)
        if stopped:
            status = "STOPPED"
            state = "execution_stopped"
            _log_entry(logs, "finish", "Process stopped by user.", "warning")
        elif timed_out:
            status = "TIMEOUT"
            state = "executed_timeout"
            _log_entry(logs, "finish", f"Execution timed out ({duration_ms} ms).", "error")
        elif status_override:
            status = status_override
            state = "compilation_failed"
            _log_entry(logs, "finish", f"Compilation failed with exit code {rc} ({duration_ms} ms).", "error")
        elif rc == 0:
            status = "SUCCESS"
            state = "executed_success"
            _log_entry(logs, "finish", f"Completed cleanly (exit_code=0, duration={duration_ms} ms).", "info")
        else:
            status = "FAILED"
            state = "executed_failed"
            _log_entry(logs, "finish", f"Completed with errors (exit_code={rc}, duration={duration_ms} ms).", "error")

        return {
            "run_id": run_id,
            "status": status,
            "execution_state": state,
            "execution_mode": capability["mode"],
            "language": lang_name,
            "compiler_used": compiler_used,
            "build_only": build_only,
            "exit_code": rc,
            "stdout": _truncate(stdout),
            "stderr": _truncate(stderr),
            "duration_ms": duration_ms,
            "execution_time_seconds": round(duration_ms / 1000, 3),
            "compiler_logs": logs,
            "problems": problems,
            "capability": capability,
        }
