import datetime
import os
import queue
import shutil
import tempfile
import threading
import time
import uuid
from typing import Any, Dict, Generator, List, Optional

from app.core.config import settings
from app.services.execution_engine import (
    ExecutionEngine,
    _extract_java_fqcn,
    _kill_proc_tree,
    _log_entry,
    _truncate,
    parse_compiler_problems,
)
from app.services.language_service import LanguageService, resolve_executable
from app.services.project_service import safe_resolve_within

MAX_INTERACTIVE_SESSION_SECONDS = int(os.getenv("ORION_INTERACTIVE_TIMEOUT_SECONDS", "300"))


class InteractiveSession:
    def __init__(
        self,
        session_id: str,
        user_id: int,
        project_id: int,
        file_path: str,
        language: str,
        compiler_used: str,
        proc: Any,
        tmp_dir: Optional[str],
        compiler_logs: List[Dict[str, str]],
        problems: List[Dict[str, Any]],
    ):
        self.session_id = session_id
        self.user_id = user_id
        self.project_id = project_id
        self.file_path = file_path
        self.language = language
        self.compiler_used = compiler_used
        self.proc = proc
        self.tmp_dir = tmp_dir
        self.compiler_logs = compiler_logs
        self.problems = problems

        self.started_at = time.time()
        self.finished_at: Optional[float] = None
        self.status = "RUNNING"
        self.exit_code: Optional[int] = None
        self.stopped_by_user = False
        self.timed_out = False

        self.stdout_acc = ""
        self.stderr_acc = ""
        self.events: List[Dict[str, Any]] = []
        self._cond = threading.Condition()
        self._closed = False

    def append_event(self, event_type: str, stream: str, text: str = "", extra: Optional[Dict[str, Any]] = None) -> None:
        with self._cond:
            seq = len(self.events)
            evt: Dict[str, Any] = {
                "seq": seq,
                "type": event_type,
                "stream": stream,
                "text": text,
                "timestamp": datetime.datetime.now(datetime.timezone.utc).strftime("%H:%M:%S.%f")[:-3] + "Z",
            }
            if extra:
                evt.update(extra)
            self.events.append(evt)
            if stream == "stdout" and text:
                self.stdout_acc = _truncate(self.stdout_acc + text)
            elif stream == "stderr" and text:
                self.stderr_acc = _truncate(self.stderr_acc + text)
            self._cond.notify_all()

    def get_events_since(self, since: int = 0) -> Dict[str, Any]:
        with self._cond:
            sliced = self.events[max(0, since):]
            next_seq = len(self.events)
            duration_ms = int(((self.finished_at or time.time()) - self.started_at) * 1000)
            return {
                "session_id": self.session_id,
                "status": self.status,
                "exit_code": self.exit_code,
                "language": self.language,
                "compiler_used": self.compiler_used,
                "file_path": self.file_path,
                "duration_ms": duration_ms,
                "events": sliced,
                "next_seq": next_seq,
                "stdout": self.stdout_acc,
                "stderr": self.stderr_acc,
                "compiler_logs": self.compiler_logs,
                "problems": self.problems,
            }

    def snapshot(self) -> Dict[str, Any]:
        return self.get_events_since(0)


_SESSIONS_LOCK = threading.Lock()
_SESSIONS: Dict[str, InteractiveSession] = {}


def _prune_old_sessions() -> None:
    """Keep memory bounded by pruning finished sessions older than 30 minutes."""
    cutoff = time.time() - 1800
    with _SESSIONS_LOCK:
        stale = [
            sid for sid, s in _SESSIONS.items()
            if s.finished_at is not None and s.finished_at < cutoff
        ]
        for sid in stale:
            _SESSIONS.pop(sid, None)


def _stream_pipe_reader(session: InteractiveSession, pipe_obj: Any, stream_name: str) -> None:
    try:
        fd = pipe_obj.fileno()
        while True:
            raw = os.read(fd, 4096)
            if not raw:
                break
            text = raw.decode("utf-8", errors="replace")
            if text:
                session.append_event("chunk", stream_name, text)
    except OSError:
        pass
    except Exception:
        pass


def _process_waiter(session: InteractiveSession, reader_threads: List[threading.Thread], max_seconds: int) -> None:
    try:
        rc = session.proc.wait(timeout=max_seconds)
    except Exception:
        session.timed_out = True
        _kill_proc_tree(session.proc)
        try:
            rc = session.proc.wait(timeout=4)
        except Exception:
            rc = -1

    for t in reader_threads:
        t.join(timeout=2.0)

    session.finished_at = time.time()
    duration_ms = int((session.finished_at - session.started_at) * 1000)
    session.exit_code = rc

    if session.stopped_by_user:
        session.status = "STOPPED"
        _log_entry(session.compiler_logs, "finish", f"Process stopped by user ({duration_ms} ms).", "warning")
    elif session.timed_out:
        session.status = "TIMEOUT"
        _log_entry(session.compiler_logs, "finish", f"Interactive session exceeded {max_seconds}s timeout.", "error")
        session.append_event("chunk", "stderr", f"\n[Process terminated after {max_seconds}s timeout]\n")
    elif rc == 0:
        session.status = "SUCCESS"
        _log_entry(session.compiler_logs, "finish", f"Execution completed (exit_code=0, duration={duration_ms} ms).", "info")
    else:
        session.status = "FAILED"
        _log_entry(session.compiler_logs, "finish", f"Execution exited with code {rc} ({duration_ms} ms).", "error")
        lang_meta = LanguageService.inspect_file_language(session.file_path)
        parsed = parse_compiler_problems(session.stderr_acc, session.file_path, lang_meta["id"], session.compiler_used)
        if parsed:
            session.problems.extend(parsed)

    session.append_event(
        "exit",
        "system",
        "",
        extra={
            "status": session.status,
            "exit_code": session.exit_code,
            "duration_ms": duration_ms,
            "problems": session.problems,
            "compiler_logs": session.compiler_logs,
        },
    )

    if session.tmp_dir:
        shutil.rmtree(session.tmp_dir, ignore_errors=True)
        session.tmp_dir = None


class InteractiveRunner:
    """
    Manages persistent interactive subprocess sessions (stdin/stdout/stderr)
    supporting live keyboard input for Python, C, C++, Java, JavaScript, TypeScript, Go, Rust, PHP, Ruby.
    """

    @classmethod
    def start_session(
        cls,
        user_id: int,
        project_id: int,
        project_dir: str,
        file_path: Optional[str] = None,
        language: Optional[str] = None,
        npm_script: Optional[str] = None,
        timeout_seconds: Optional[int] = None,
    ) -> Dict[str, Any]:
        _prune_old_sessions()
        capability = ExecutionEngine.get_capability()
        session_id = f"exec_{uuid.uuid4().hex[:12]}"
        logs: List[Dict[str, str]] = []

        if not capability["execution_enabled"]:
            _log_entry(logs, "policy", capability["reason"], "warning")
            return {
                "session_id": session_id,
                "status": "DISABLED",
                "execution_mode": capability["mode"],
                "language": language or "unknown",
                "compiler_used": "none",
                "exit_code": None,
                "stdout": "",
                "stderr": capability["reason"],
                "compiler_logs": logs,
                "problems": [],
            }

        # Public Docker fallback keeps isolated non-interactive batch execution if local runner is disabled
        if capability["mode"] != "local_trusted":
            res = ExecutionEngine.execute(
                user_id=user_id,
                project_dir=project_dir,
                file_path=file_path,
                language=language,
                npm_script=npm_script,
                timeout_seconds=timeout_seconds,
            )
            res["session_id"] = res.get("run_id", session_id)
            return res

        # Handle npm scripts
        if npm_script:
            scripts = LanguageService.read_package_json_scripts(project_dir)
            if script_name_missing := (npm_script not in scripts):
                _ = script_name_missing
                return {
                    "session_id": session_id, "status": "FAILED", "execution_mode": "local_trusted",
                    "language": "JavaScript", "compiler_used": "npm", "exit_code": -1,
                    "stdout": "", "stderr": f"Script '{npm_script}' not found in package.json.",
                    "compiler_logs": logs, "problems": [],
                }
            npm_bin = resolve_executable("npm", project_dir)
            if not npm_bin:
                msg = "npm executable not found. Install Node.js and ensure npm is on PATH."
                _log_entry(logs, "toolchain", msg, "error")
                return {
                    "session_id": session_id, "status": "MISSING_TOOLCHAIN", "execution_mode": "local_trusted",
                    "language": "JavaScript", "compiler_used": "npm", "exit_code": -1,
                    "stdout": "", "stderr": msg, "compiler_logs": logs, "problems": [],
                }
            return cls._spawn_live(
                session_id=session_id, user_id=user_id, project_id=project_id,
                file_path="package.json", language="Node.js Script", compiler_used=f"npm run {npm_script}",
                cmd_args=[npm_bin, "run", npm_script], cwd=project_dir, tmp_dir=None,
                logs=logs, problems=[], timeout_seconds=timeout_seconds,
            )

        if not file_path:
            return {
                "session_id": session_id, "status": "FAILED", "execution_mode": "local_trusted",
                "language": "unknown", "compiler_used": "none", "exit_code": -1,
                "stdout": "", "stderr": "No file selected for execution.", "compiler_logs": logs, "problems": [],
            }

        abs_file = safe_resolve_within(project_dir, file_path)
        if not os.path.isfile(abs_file):
            return {
                "session_id": session_id, "status": "FAILED", "execution_mode": "local_trusted",
                "language": language or "unknown", "compiler_used": "none", "exit_code": -1,
                "stdout": "", "stderr": f"File not found: {file_path}", "compiler_logs": logs, "problems": [],
            }

        with open(abs_file, "r", encoding="utf-8", errors="replace") as f:
            file_content = f.read()

        lang_meta = (
            LanguageService.inspect_by_language_id(language)
            if language
            else None
        ) or LanguageService.inspect_file_language(file_path, content=file_content)
        lang_id = lang_meta["id"]
        lang_name = lang_meta["language"]
        rel_file = file_path.replace("\\", "/")

        # HTML/CSS -> Preview, SQL -> synchronous SQLite :memory:
        if lang_id in ("html", "css", "sql"):
            res = ExecutionEngine.execute(
                user_id=user_id, project_dir=project_dir, file_path=file_path,
                language=language, timeout_seconds=timeout_seconds,
            )
            res["session_id"] = res.get("run_id", session_id)
            return res

        # Build / Prepare runnable command array + temp build dir
        file_dir = os.path.dirname(abs_file) or project_dir
        compile_timeout = 35
        env_extra: Dict[str, str] = {"PYTHONUTF8": "1", "PYTHONIOENCODING": "utf-8", "PYTHONUNBUFFERED": "1"}

        if lang_id == "python":
            py_bin = resolve_executable("python", project_dir)
            if not py_bin:
                return cls._missing(session_id, lang_name, "python", logs, "Python interpreter not found. Install Python and configure its executable path.")
            return cls._spawn_live(
                session_id, user_id, project_id, rel_file, lang_name, py_bin,
                [py_bin, "-u", abs_file], project_dir, None, logs, [], timeout_seconds, env_extra,
            )

        if lang_id in ("javascript", "jsx"):
            node_bin = resolve_executable("node", project_dir)
            if not node_bin:
                return cls._missing(session_id, lang_name, "node", logs, "Node.js runtime not found. Install Node.js and ensure `node` is on PATH.")
            return cls._spawn_live(
                session_id, user_id, project_id, rel_file, lang_name, node_bin,
                [node_bin, abs_file], project_dir, None, logs, [], timeout_seconds, env_extra,
            )

        if lang_id in ("php", "ruby"):
            exe = resolve_executable(lang_id, project_dir)
            if not exe:
                return cls._missing(session_id, lang_name, lang_id, logs, f"{lang_name} ({lang_id}) not found on PATH.")
            return cls._spawn_live(
                session_id, user_id, project_id, rel_file, lang_name, exe,
                [exe, abs_file], project_dir, None, logs, [], timeout_seconds, env_extra,
            )

        tmp_dir = tempfile.mkdtemp(prefix="orion_live_")
        try:
            if lang_id in ("c", "cpp"):
                compiler = "gcc" if lang_id == "c" else "g++"
                comp_bin = resolve_executable(compiler, project_dir)
                if not comp_bin:
                    shutil.rmtree(tmp_dir, ignore_errors=True)
                    return cls._missing(session_id, lang_name, compiler, logs, f"{compiler.upper()} compiler ({compiler}) not found. Install MinGW-w64 / GCC and add to PATH.")
                out_bin = os.path.join(tmp_dir, "program.exe" if os.name == "nt" else "program")
                rc, out_c, err_c, probs = cls._compile_step(comp_bin, [comp_bin, abs_file, "-o", out_bin], file_dir, rel_file, lang_id, compile_timeout, logs)
                if rc != 0:
                    shutil.rmtree(tmp_dir, ignore_errors=True)
                    return cls._compile_fail(session_id, lang_name, comp_bin, rc, out_c, err_c, logs, probs)
                return cls._spawn_live(session_id, user_id, project_id, rel_file, lang_name, comp_bin, [out_bin], project_dir, tmp_dir, logs, probs, timeout_seconds, env_extra)

            if lang_id == "java":
                javac_bin = resolve_executable("javac", project_dir)
                java_bin = resolve_executable("java", project_dir)
                if not javac_bin or not java_bin:
                    shutil.rmtree(tmp_dir, ignore_errors=True)
                    return cls._missing(session_id, lang_name, "javac", logs, "Java JDK (javac / java) not found. Install JDK 17+ and configure PATH.")
                rc, out_c, err_c, probs = cls._compile_step(javac_bin, [javac_bin, "-d", tmp_dir, abs_file], file_dir, rel_file, "java", compile_timeout, logs)
                if rc != 0:
                    shutil.rmtree(tmp_dir, ignore_errors=True)
                    return cls._compile_fail(session_id, lang_name, javac_bin, rc, out_c, err_c, logs, probs)
                fqcn = _extract_java_fqcn(abs_file)
                return cls._spawn_live(session_id, user_id, project_id, rel_file, lang_name, f"javac + java ({fqcn})", [java_bin, "-cp", tmp_dir, fqcn], project_dir, tmp_dir, logs, probs, timeout_seconds, env_extra)

            if lang_id in ("typescript", "tsx"):
                tsc_bin = resolve_executable("tsc", project_dir)
                node_bin = resolve_executable("node", project_dir)
                if not tsc_bin:
                    shutil.rmtree(tmp_dir, ignore_errors=True)
                    return cls._missing(session_id, lang_name, "tsc", logs, "TypeScript compiler (tsc) not found. Install TypeScript (`npm i -D typescript` or global).")
                if not node_bin:
                    shutil.rmtree(tmp_dir, ignore_errors=True)
                    return cls._missing(session_id, lang_name, "node", logs, "Node.js runtime not found.")
                tsc_args = [tsc_bin, abs_file, "--outDir", tmp_dir, "--target", "ES2020", "--module", "commonjs", "--esModuleInterop", "--skipLibCheck"]
                rc, out_c, err_c, probs = cls._compile_step(tsc_bin, tsc_args, project_dir, rel_file, "typescript", compile_timeout, logs)
                if rc != 0:
                    shutil.rmtree(tmp_dir, ignore_errors=True)
                    return cls._compile_fail(session_id, lang_name, tsc_bin, rc, out_c, err_c, logs, probs)
                js_name = os.path.splitext(os.path.basename(abs_file))[0] + ".js"
                out_js = os.path.join(tmp_dir, js_name)
                if not os.path.isfile(out_js):
                    for r_dir, _, files in os.walk(tmp_dir):
                        if js_name in files:
                            out_js = os.path.join(r_dir, js_name)
                            break
                return cls._spawn_live(session_id, user_id, project_id, rel_file, lang_name, "tsc + node", [node_bin, out_js], project_dir, tmp_dir, logs, probs, timeout_seconds, env_extra)

            if lang_id == "go":
                go_bin = resolve_executable("go", project_dir)
                if not go_bin:
                    shutil.rmtree(tmp_dir, ignore_errors=True)
                    return cls._missing(session_id, lang_name, "go", logs, "Go toolchain (go) not found on PATH.")
                out_bin = os.path.join(tmp_dir, "go_prog.exe" if os.name == "nt" else "go_prog")
                rc, out_c, err_c, probs = cls._compile_step(go_bin, [go_bin, "build", "-o", out_bin, abs_file], file_dir, rel_file, "go", compile_timeout, logs)
                if rc != 0:
                    shutil.rmtree(tmp_dir, ignore_errors=True)
                    return cls._compile_fail(session_id, lang_name, go_bin, rc, out_c, err_c, logs, probs)
                return cls._spawn_live(session_id, user_id, project_id, rel_file, lang_name, go_bin, [out_bin], project_dir, tmp_dir, logs, probs, timeout_seconds, env_extra)

            if lang_id == "rust":
                rustc_bin = resolve_executable("rustc", project_dir)
                if not rustc_bin:
                    shutil.rmtree(tmp_dir, ignore_errors=True)
                    return cls._missing(session_id, lang_name, "rustc", logs, "Rust compiler (rustc) not found on PATH.")
                out_bin = os.path.join(tmp_dir, "rust_prog.exe" if os.name == "nt" else "rust_prog")
                rc, out_c, err_c, probs = cls._compile_step(rustc_bin, [rustc_bin, abs_file, "-o", out_bin], file_dir, rel_file, "rust", compile_timeout, logs)
                if rc != 0:
                    shutil.rmtree(tmp_dir, ignore_errors=True)
                    return cls._compile_fail(session_id, lang_name, rustc_bin, rc, out_c, err_c, logs, probs)
                return cls._spawn_live(session_id, user_id, project_id, rel_file, lang_name, rustc_bin, [out_bin], project_dir, tmp_dir, logs, probs, timeout_seconds, env_extra)

            shutil.rmtree(tmp_dir, ignore_errors=True)
            return {
                "session_id": session_id, "status": "FAILED", "execution_mode": "local_trusted",
                "language": lang_name, "compiler_used": "none", "exit_code": -1,
                "stdout": "", "stderr": f"File type '{lang_name}' ({rel_file}) is not directly executable.",
                "compiler_logs": logs, "problems": [],
            }
        except Exception:
            shutil.rmtree(tmp_dir, ignore_errors=True)
            raise

    @classmethod
    def _compile_step(
        cls,
        comp_bin: str,
        args: List[str],
        cwd: str,
        rel_file: str,
        lang_id: str,
        timeout: int,
        logs: List[Dict[str, str]],
    ):
        import subprocess
        _log_entry(logs, "compile", f"Compilation started with {comp_bin}", "info")
        proc = subprocess.run(args, cwd=cwd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout)
        combined = "\n".join(x for x in (proc.stdout, proc.stderr) if x).strip()
        probs = parse_compiler_problems(combined if proc.returncode != 0 else proc.stderr, rel_file, lang_id, os.path.basename(comp_bin))
        if proc.returncode == 0:
            _log_entry(logs, "compile", "Compilation completed successfully.", "info")
        else:
            _log_entry(logs, "compile", f"Compilation failed (exit_code={proc.returncode}).", "error")
        return proc.returncode, proc.stdout or "", proc.stderr or "", probs

    @classmethod
    def _missing(cls, session_id: str, lang_name: str, compiler: str, logs: List[Dict[str, str]], message: str) -> Dict[str, Any]:
        _log_entry(logs, "toolchain", message, "error")
        return {
            "session_id": session_id,
            "status": "MISSING_TOOLCHAIN",
            "execution_mode": "local_trusted",
            "language": lang_name,
            "compiler_used": compiler,
            "exit_code": -1,
            "stdout": "",
            "stderr": message,
            "compiler_logs": logs,
            "problems": [{"file": "", "line": 1, "column": 1, "severity": "error", "message": message, "source": compiler}],
        }

    @classmethod
    def _compile_fail(cls, session_id: str, lang_name: str, compiler: str, rc: int, stdout: str, stderr: str, logs: List[Dict[str, str]], problems: List[Dict[str, Any]]) -> Dict[str, Any]:
        return {
            "session_id": session_id,
            "status": "COMPILATION_ERROR",
            "execution_mode": "local_trusted",
            "language": lang_name,
            "compiler_used": compiler,
            "exit_code": rc,
            "stdout": _truncate(stdout),
            "stderr": _truncate(stderr),
            "compiler_logs": logs,
            "problems": problems,
        }

    @classmethod
    def _spawn_live(
        cls,
        session_id: str,
        user_id: int,
        project_id: int,
        file_path: str,
        language: str,
        compiler_used: str,
        cmd_args: List[str],
        cwd: str,
        tmp_dir: Optional[str],
        logs: List[Dict[str, str]],
        problems: List[Dict[str, Any]],
        timeout_seconds: Optional[int],
        env_extra: Optional[Dict[str, str]] = None,
    ) -> Dict[str, Any]:
        import subprocess
        _log_entry(logs, "execute", f"Interactive execution started: {' '.join(cmd_args)}", "info")
        merged_env = os.environ.copy()
        if env_extra:
            merged_env.update(env_extra)

        proc = subprocess.Popen(
            cmd_args,
            cwd=cwd,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            bufsize=0,
            env=merged_env,
            shell=False,
        )

        session = InteractiveSession(
            session_id=session_id,
            user_id=user_id,
            project_id=project_id,
            file_path=file_path,
            language=language,
            compiler_used=compiler_used,
            proc=proc,
            tmp_dir=tmp_dir,
            compiler_logs=logs,
            problems=problems,
        )
        with _SESSIONS_LOCK:
            _SESSIONS[session_id] = session

        t_out = threading.Thread(target=_stream_pipe_reader, args=(session, proc.stdout, "stdout"), daemon=True)
        t_err = threading.Thread(target=_stream_pipe_reader, args=(session, proc.stderr, "stderr"), daemon=True)
        t_out.start()
        t_err.start()

        max_secs = min(max(timeout_seconds or MAX_INTERACTIVE_SESSION_SECONDS, 5), 600)
        t_wait = threading.Thread(target=_process_waiter, args=(session, [t_out, t_err], max_secs), daemon=True)
        t_wait.start()

        return {
            "session_id": session_id,
            "status": "RUNNING",
            "execution_mode": "local_trusted",
            "language": language,
            "compiler_used": compiler_used,
            "file_path": file_path,
            "exit_code": None,
            "compiler_logs": logs,
            "problems": problems,
        }

    @classmethod
    def get_session(cls, user_id: int, session_id: str) -> InteractiveSession:
        with _SESSIONS_LOCK:
            session = _SESSIONS.get(session_id)
        if not session or session.user_id != user_id:
            raise LookupError("Execution session not found.")
        return session

    @classmethod
    def send_input(cls, user_id: int, session_id: str, data: str = "", append_newline: bool = True, eof: bool = False) -> Dict[str, Any]:
        session = cls.get_session(user_id, session_id)
        if session.status != "RUNNING":
            raise ValueError(f"Process is not running (status={session.status}).")
        if not session.proc.stdin:
            raise ValueError("Process stdin is closed.")

        try:
            if data:
                payload = data + ("\n" if append_newline and not data.endswith("\n") else "")
            elif append_newline and not eof:
                payload = "\n"
            else:
                payload = ""

            if payload:
                session.proc.stdin.write(payload.encode("utf-8"))
                session.proc.stdin.flush()
                session.append_event("chunk", "stdin", payload)
            if eof:
                session.proc.stdin.close()
                session.append_event("chunk", "system", "[EOF sent to stdin]\n")
        except BrokenPipeError:
            raise ValueError("Process stdin closed before input could be delivered.")

        return {"status": "SENT", "session_id": session_id, "bytes": len(payload.encode("utf-8"))}

    @classmethod
    def stop_session(cls, user_id: int, session_id: str) -> Dict[str, Any]:
        session = cls.get_session(user_id, session_id)
        if session.status == "RUNNING":
            session.stopped_by_user = True
            _kill_proc_tree(session.proc)
            return {"status": "STOPPED", "session_id": session_id}
        return {"status": session.status, "session_id": session_id}

    @classmethod
    def stream_events_sse(cls, user_id: int, session_id: str, since: int = 0) -> Generator[str, None, None]:
        import json
        session = cls.get_session(user_id, session_id)
        cursor = max(0, since)

        while True:
            with session._cond:
                while cursor >= len(session.events) and session.status == "RUNNING":
                    session._cond.wait(timeout=1.0)
                    # Emit heartbeat / wake to detect client disconnect
                batch = session.events[cursor:]
                cursor = len(session.events)
                finished = session.status != "RUNNING"

            for evt in batch:
                yield f"data: {json.dumps(evt)}\n\n"

            if finished and cursor >= len(session.events):
                yield "data: [DONE]\n\n"
                break

