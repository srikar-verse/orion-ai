import asyncio
import base64
import datetime
import logging
import os
import re
import threading
import time
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urlparse

import httpx

from app.core.config import settings

logger = logging.getLogger("orion.judge0")

# Normalized Orion language keys mapped to Judge0 language name matchers (checked dynamically via /languages)
_LANGUAGE_MATCHERS: Dict[str, List[Tuple[str, ...]]] = {
    "python": [("python (3.",), ("python (",)],
    "c": [("c (gcc",), ("c (clang",)],
    "cpp": [("c++ (gcc",), ("c++ (clang",)],
    "java": [("java (jdk",), ("java (openjdk",), ("java (",)],
    "javascript": [("javascript (node.js",), ("javascript (",)],
    "jsx": [("javascript (node.js",), ("javascript (",)],
    "typescript": [("typescript (",)],
    "tsx": [("typescript (",)],
    "go": [("go (",)],
    "rust": [("rust (",)],
    "php": [("php (",)],
    "ruby": [("ruby (",)],
    "csharp": [("c# (",)],
    "sql": [("sql (",)],
}

_LANGUAGE_ALIASES: Dict[str, str] = {
    "py": "python",
    "python3": "python",
    "c++": "cpp",
    "cc": "cpp",
    "cxx": "cpp",
    "js": "javascript",
    "node": "javascript",
    "nodejs": "javascript",
    "ts": "typescript",
    "cs": "csharp",
    "c#": "csharp",
}

_EXT_TO_LANG: Dict[str, str] = {
    ".py": "python",
    ".pyw": "python",
    ".c": "c",
    ".h": "c",
    ".cpp": "cpp",
    ".cc": "cpp",
    ".cxx": "cpp",
    ".hpp": "cpp",
    ".java": "java",
    ".js": "javascript",
    ".mjs": "javascript",
    ".cjs": "javascript",
    ".jsx": "javascript",
    ".ts": "typescript",
    ".tsx": "typescript",
    ".go": "go",
    ".rs": "rust",
    ".php": "php",
    ".rb": "ruby",
    ".cs": "csharp",
    ".sql": "sql",
    ".html": "html",
    ".htm": "html",
    ".css": "css",
}


def _b64_encode(text: Optional[str]) -> Optional[str]:
    if text is None:
        return None
    return base64.b64encode(text.encode("utf-8", errors="replace")).decode("ascii")


def _b64_decode(raw: Optional[str]) -> str:
    if not raw:
        return ""
    try:
        return base64.b64decode(raw.strip()).decode("utf-8", errors="replace")
    except Exception:
        return str(raw)


def _version_tuple(name: str) -> Tuple[int, ...]:
    nums = [int(x) for x in re.findall(r"\d+", name)]
    return tuple(nums[:4]) if nums else (0,)


def _pick_best_language(entries: List[Dict[str, Any]], key: str) -> Optional[Dict[str, Any]]:
    patterns = _LANGUAGE_MATCHERS.get(key)
    if not patterns:
        return None
    for pat_group in patterns:
        matches = [
            e for e in entries
            if all(p in (e.get("name") or "").lower() for p in pat_group)
        ]
        if matches:
            if key == "python":
                stable_3 = [
                    m for m in matches
                    if any(v in (m.get("name") or "") for v in ("3.13", "3.12", "3.11"))
                ]
                return max(stable_3 or matches, key=lambda e: _version_tuple(e.get("name") or ""))
            return max(matches, key=lambda e: _version_tuple(e.get("name") or ""))
    return None


class Judge0Service:
    """
    Isolated code compilation and execution client backed by Judge0 CE API.
    Never executes arbitrary user code on the FastAPI host and never exposes Judge0 credentials.
    """

    _lock = threading.Lock()
    _lang_cache: List[Dict[str, Any]] = []
    _lang_cache_url: str = ""
    _lang_fetched_at: float = 0.0
    _CACHE_TTL_SECONDS = 3600.0

    @classmethod
    def is_configured(cls) -> bool:
        url = (settings.JUDGE0_API_URL or "").strip().lower()
        return bool(url) and url not in ("disabled", "none", "off", "false") and url.startswith(("http://", "https://"))

    @classmethod
    def _headers(cls) -> Dict[str, str]:
        headers: Dict[str, str] = {"Content-Type": "application/json"}
        api_key = (settings.JUDGE0_API_KEY or "").strip()
        if api_key:
            headers["X-Auth-Token"] = api_key
            host = (settings.JUDGE0_API_HOST or "").strip()
            if not host and "rapidapi" in (settings.JUDGE0_API_URL or "").lower():
                host = urlparse(settings.JUDGE0_API_URL).netloc
            if host:
                headers["X-RapidAPI-Key"] = api_key
                headers["X-RapidAPI-Host"] = host
        return headers

    @classmethod
    def normalize_language_key(cls, language: Optional[str], file_path: Optional[str] = None) -> str:
        raw = (language or "").strip().lower()
        if raw in _LANGUAGE_ALIASES:
            raw = _LANGUAGE_ALIASES[raw]
        if raw in _LANGUAGE_MATCHERS or raw in ("html", "css"):
            return raw
        if file_path:
            ext = os.path.splitext(file_path)[1].lower()
            if ext in _EXT_TO_LANG:
                return _EXT_TO_LANG[ext]
        return raw

    @classmethod
    def _get_cached_languages(cls, base_url: str) -> Optional[List[Dict[str, Any]]]:
        now = time.time()
        with cls._lock:
            if cls._lang_cache and cls._lang_cache_url == base_url and (now - cls._lang_fetched_at) < cls._CACHE_TTL_SECONDS:
                return list(cls._lang_cache)
        return None

    @classmethod
    def _set_cached_languages(cls, base_url: str, data: Any) -> List[Dict[str, Any]]:
        if not isinstance(data, list):
            return []
        with cls._lock:
            cls._lang_cache = data
            cls._lang_cache_url = base_url
            cls._lang_fetched_at = time.time()
        return list(data)

    @classmethod
    async def get_languages_async(cls, force_refresh: bool = False) -> List[Dict[str, Any]]:
        if not cls.is_configured():
            return []
        base_url = settings.JUDGE0_API_URL.rstrip("/")
        if not force_refresh:
            cached = cls._get_cached_languages(base_url)
            if cached is not None:
                return cached
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.get(f"{base_url}/languages", headers=cls._headers())
            resp.raise_for_status()
            return cls._set_cached_languages(base_url, resp.json())

    @classmethod
    def get_languages_sync(cls, force_refresh: bool = False) -> List[Dict[str, Any]]:
        if not cls.is_configured():
            return []
        base_url = settings.JUDGE0_API_URL.rstrip("/")
        if not force_refresh:
            cached = cls._get_cached_languages(base_url)
            if cached is not None:
                return cached
        with httpx.Client(timeout=10.0) as client:
            resp = client.get(f"{base_url}/languages", headers=cls._headers())
            resp.raise_for_status()
            return cls._set_cached_languages(base_url, resp.json())

    @classmethod
    def resolve_language_entry_from_list(
        cls,
        entries: List[Dict[str, Any]],
        language: Optional[str] = None,
        file_path: Optional[str] = None,
        explicit_id: Optional[int] = None,
    ) -> Tuple[Optional[int], str, str]:
        """Resolve (judge0_language_id, judge0_language_name, normalized_key) from Judge0 /languages."""
        norm_key = cls.normalize_language_key(language, file_path)
        if explicit_id is not None:
            for e in entries:
                if e.get("id") == explicit_id:
                    return explicit_id, str(e.get("name") or f"Language #{explicit_id}"), norm_key or "custom"
            return explicit_id, f"Language #{explicit_id}", norm_key or "custom"

        picked = _pick_best_language(entries, norm_key)
        if picked:
            return int(picked["id"]), str(picked["name"]), norm_key
        return None, norm_key or "unknown", norm_key

    @classmethod
    def build_mappings_dict(cls, entries: List[Dict[str, Any]]) -> Dict[str, Any]:
        mappings: Dict[str, Dict[str, Any]] = {}
        for key in ("python", "c", "cpp", "java", "javascript", "typescript", "go", "rust", "php", "ruby", "csharp", "sql"):
            picked = _pick_best_language(entries, key)
            if picked:
                mappings[key] = {"id": int(picked["id"]), "name": str(picked["name"])}
        return {"configured": cls.is_configured(), "provider": "judge0", "languages": mappings}

    @classmethod
    def validate_payload(
        cls,
        source_code: Optional[str],
        language: Optional[str],
        file_path: Optional[str] = None,
        stdin: Optional[str] = "",
    ) -> str:
        norm_key = cls.normalize_language_key(language, file_path)
        if norm_key in ("html", "css"):
            raise ValueError("HTML and CSS projects run in browser preview rather than Judge0 compiler execution.")
        if source_code is None or not str(source_code).strip():
            raise ValueError("Source code cannot be empty.")
        src_bytes = len(source_code.encode("utf-8", errors="replace"))
        if src_bytes > settings.JUDGE0_MAX_SOURCE_BYTES:
            raise ValueError(f"Source code size ({src_bytes} bytes) exceeds limit ({settings.JUDGE0_MAX_SOURCE_BYTES} bytes).")
        stdin_bytes = len((stdin or "").encode("utf-8", errors="replace"))
        if stdin_bytes > settings.JUDGE0_MAX_STDIN_BYTES:
            raise ValueError(f"Standard input exceeds limit ({settings.JUDGE0_MAX_STDIN_BYTES} bytes).")
        if not norm_key or norm_key not in _LANGUAGE_MATCHERS:
            raise ValueError(
                f"Unsupported language '{language or file_path or 'unknown'}' for isolated Judge0 execution."
            )
        return norm_key

    @classmethod
    def _prepare_submission(
        cls,
        entries: List[Dict[str, Any]],
        source_code: str,
        language: Optional[str],
        file_path: Optional[str],
        language_id: Optional[int],
        stdin: str,
        cpu_time_limit: Optional[float],
        wall_time_limit: Optional[float],
        memory_limit: Optional[int],
    ) -> Tuple[str, int, str, Dict[str, Any]]:
        norm_key = cls.validate_payload(source_code, language, file_path, stdin)
        resolved_id, compiler_name, norm_key = cls.resolve_language_entry_from_list(
            entries, language=language or norm_key, file_path=file_path, explicit_id=language_id
        )
        if not resolved_id:
            raise ValueError(f"Could not resolve a Judge0 language ID for '{norm_key}'.")

        cpu = min(max(float(cpu_time_limit or settings.JUDGE0_CPU_TIME_LIMIT), 1.0), 10.0)
        wall = min(max(float(wall_time_limit or settings.JUDGE0_WALL_TIME_LIMIT), cpu + 1.0), 15.0)
        mem = min(max(int(memory_limit or settings.JUDGE0_MEMORY_LIMIT_KB), 32768), 256000)

        body = {
            "source_code": _b64_encode(source_code),
            "language_id": int(resolved_id),
            "stdin": _b64_encode(stdin or ""),
            "cpu_time_limit": cpu,
            "wall_time_limit": wall,
            "memory_limit": mem,
            "enable_network": False,
        }
        return norm_key, resolved_id, compiler_name, body

    @classmethod
    def _timeout_result(
        cls,
        token: str,
        status_id: int,
        norm_key: str,
        resolved_id: int,
        compiler_name: str,
        build_only: bool,
        started: float,
        max_wait: float,
    ) -> Dict[str, Any]:
        elapsed_ms = int((time.monotonic() - started) * 1000)
        return {
            "submission_id": token,
            "run_id": token,
            "status": "TIMEOUT",
            "judge0_status_id": status_id,
            "judge0_status": "Polling Timeout",
            "execution_state": "timeout",
            "execution_mode": "judge0_sandbox",
            "language": norm_key,
            "language_id": resolved_id,
            "compiler_used": compiler_name,
            "build_only": build_only,
            "exit_code": -1,
            "stdout": "",
            "stderr": f"Execution polling exceeded {int(max_wait)}s timeout.",
            "compile_output": "",
            "duration_ms": elapsed_ms,
            "execution_time_seconds": round(elapsed_ms / 1000.0, 3),
            "memory_kb": None,
            "compiler_logs": [],
            "problems": [],
        }

    @classmethod
    def normalize_submission_result(
        cls,
        raw: Dict[str, Any],
        norm_key: str,
        compiler_name: str,
        rel_file: str = "",
        build_only: bool = False,
        elapsed_ms: Optional[int] = None,
    ) -> Dict[str, Any]:
        from app.services.execution_engine import parse_compiler_problems

        status_obj = raw.get("status") or {}
        j_id = int(status_obj.get("id") or 0)
        j_desc = str(status_obj.get("description") or "Unknown")

        stdout = _b64_decode(raw.get("stdout"))
        stderr = _b64_decode(raw.get("stderr"))
        compile_output = _b64_decode(raw.get("compile_output"))
        sys_message = _b64_decode(raw.get("message"))

        time_raw = raw.get("time") or raw.get("wall_time")
        try:
            time_sec = float(time_raw) if time_raw is not None else ((elapsed_ms or 0) / 1000.0)
        except Exception:
            time_sec = (elapsed_ms or 0) / 1000.0
        duration_ms = int(round(time_sec * 1000)) if time_raw is not None else int(elapsed_ms or 0)

        mem_kb = raw.get("memory")
        try:
            mem_kb = int(mem_kb) if mem_kb is not None else None
        except Exception:
            mem_kb = None

        token = str(raw.get("token") or "")
        ts_now = datetime.datetime.now(datetime.timezone.utc).strftime("%H:%M:%S.%f")[:-3] + "Z"
        logs: List[Dict[str, str]] = [{
            "timestamp": ts_now,
            "stage": "judge0",
            "level": "info",
            "message": f"{compiler_name} -> {j_desc} (time={duration_ms}ms, memory={mem_kb or 0}KB)",
        }]

        compiled_languages = {"c", "cpp", "java", "typescript", "tsx", "go", "rust", "csharp"}

        if j_id in (1, 2):
            orion_status = "QUEUED" if j_id == 1 else "RUNNING"
            exit_code = None
            combined_err = ""
        elif j_id == 6:
            orion_status = "COMPILATION_ERROR"
            exit_code = 1
            combined_err = compile_output or stderr or sys_message or "Compilation failed."
            stdout = ""
        elif j_id == 5:
            orion_status = "TIMEOUT"
            exit_code = -1
            combined_err = (
                (stderr + "\n" if stderr else "")
                + f"Execution timed out (Time Limit Exceeded) after {raw.get('wall_time') or raw.get('time') or settings.JUDGE0_CPU_TIME_LIMIT}s."
            )
        elif j_id == 3:
            orion_status = "SUCCESS"
            exit_code = raw.get("exit_code") if raw.get("exit_code") is not None else 0
            combined_err = stderr
            if build_only and norm_key in compiled_languages:
                stdout = compile_output or f"Build succeeded cleanly with {compiler_name} (0 errors)."
            elif build_only:
                stdout = f"Syntax/runtime build check succeeded cleanly with {compiler_name}."
        elif j_id in (4, 7, 8, 9, 10, 11, 12):
            orion_status = "RUNTIME_ERROR"
            exit_code = raw.get("exit_code") if raw.get("exit_code") is not None else 1
            combined_err = "\n".join(part for part in (stderr, compile_output, sys_message) if part) or j_desc
            if build_only and norm_key in compiled_languages:
                orion_status = "SUCCESS"
                exit_code = 0
                stdout = f"Compilation succeeded with {compiler_name} (0 compiler errors)."
                combined_err = ""
        else:
            orion_status = "INTERNAL_ERROR"
            exit_code = 1
            combined_err = "\n".join(part for part in (sys_message, stderr, compile_output) if part) or j_desc

        max_chars = settings.EXECUTION_MAX_OUTPUT_CHARS
        if len(stdout) > max_chars:
            stdout = stdout[:max_chars] + f"\n... [truncated {len(stdout) - max_chars} chars]"
        if len(combined_err) > max_chars:
            combined_err = combined_err[:max_chars] + f"\n... [truncated {len(combined_err) - max_chars} chars]"

        problems = []
        if combined_err and orion_status in ("COMPILATION_ERROR", "RUNTIME_ERROR"):
            problems = parse_compiler_problems(combined_err, rel_file or f"main.{norm_key}", norm_key, "judge0")
            logs.append({
                "timestamp": ts_now,
                "stage": "diagnostics",
                "level": "error",
                "message": f"{orion_status}: {j_desc}",
            })

        return {
            "submission_id": token,
            "run_id": token,
            "status": orion_status,
            "judge0_status_id": j_id,
            "judge0_status": j_desc,
            "execution_state": orion_status.lower(),
            "execution_mode": "judge0_sandbox",
            "language": norm_key,
            "language_id": raw.get("language_id"),
            "compiler_used": compiler_name,
            "build_only": build_only,
            "exit_code": exit_code,
            "stdout": stdout,
            "stderr": combined_err,
            "compile_output": compile_output,
            "duration_ms": duration_ms,
            "execution_time_seconds": round(time_sec, 4),
            "memory_kb": mem_kb,
            "compiler_logs": logs,
            "problems": problems,
        }

    @classmethod
    async def submit_async(
        cls,
        source_code: str,
        language: Optional[str] = None,
        file_path: Optional[str] = None,
        language_id: Optional[int] = None,
        stdin: str = "",
        cpu_time_limit: Optional[float] = None,
        wall_time_limit: Optional[float] = None,
        memory_limit: Optional[int] = None,
    ) -> Dict[str, Any]:
        if not cls.is_configured():
            raise RuntimeError("Judge0 execution service is not configured.")
        entries = await cls.get_languages_async()
        norm_key, resolved_id, compiler_name, body = cls._prepare_submission(
            entries, source_code, language, file_path, language_id, stdin, cpu_time_limit, wall_time_limit, memory_limit
        )
        base_url = settings.JUDGE0_API_URL.rstrip("/")
        async with httpx.AsyncClient(timeout=settings.JUDGE0_TIMEOUT_SECONDS) as client:
            resp = await client.post(
                f"{base_url}/submissions?base64_encoded=true&wait=false",
                headers=cls._headers(),
                json=body,
            )
            resp.raise_for_status()
            token = str((resp.json() or {}).get("token") or "")
        if not token:
            raise RuntimeError("Judge0 did not return a submission token.")
        return {
            "submission_id": token,
            "status": "QUEUED",
            "judge0_status_id": 1,
            "judge0_status": "In Queue",
            "language": norm_key,
            "language_id": resolved_id,
            "compiler_used": compiler_name,
            "execution_mode": "judge0_sandbox",
        }

    @classmethod
    async def get_submission_status_async(
        cls,
        submission_id: str,
        language: Optional[str] = None,
        file_path: Optional[str] = None,
        build_only: bool = False,
    ) -> Dict[str, Any]:
        if not cls.is_configured():
            raise RuntimeError("Judge0 execution service is not configured.")
        token = (submission_id or "").strip()
        if not re.fullmatch(r"[A-Za-z0-9_-]{8,128}", token):
            raise ValueError("Invalid submission ID format.")

        base_url = settings.JUDGE0_API_URL.rstrip("/")
        async with httpx.AsyncClient(timeout=settings.JUDGE0_TIMEOUT_SECONDS) as client:
            resp = await client.get(
                f"{base_url}/submissions/{token}?base64_encoded=true",
                headers=cls._headers(),
            )
            resp.raise_for_status()
            raw = resp.json()

        entries = await cls.get_languages_async()
        _, compiler_name, norm_key = cls.resolve_language_entry_from_list(
            entries, language=language, file_path=file_path, explicit_id=raw.get("language_id")
        )
        return cls.normalize_submission_result(
            raw=raw, norm_key=norm_key, compiler_name=compiler_name, rel_file=file_path or "", build_only=build_only
        )

    @classmethod
    async def execute_async(
        cls,
        source_code: str,
        language: Optional[str] = None,
        file_path: Optional[str] = None,
        language_id: Optional[int] = None,
        stdin: str = "",
        build_only: bool = False,
        cpu_time_limit: Optional[float] = None,
        wall_time_limit: Optional[float] = None,
        memory_limit: Optional[int] = None,
    ) -> Dict[str, Any]:
        if not cls.is_configured():
            raise RuntimeError("Judge0 execution service is not configured.")
        started = time.monotonic()
        entries = await cls.get_languages_async()
        norm_key, resolved_id, compiler_name, body = cls._prepare_submission(
            entries, source_code, language, file_path, language_id, stdin, cpu_time_limit, wall_time_limit, memory_limit
        )
        base_url = settings.JUDGE0_API_URL.rstrip("/")
        max_wait = max(float(settings.JUDGE0_TIMEOUT_SECONDS) + 8.0, 22.0)

        async with httpx.AsyncClient(timeout=15.0) as client:
            sub_resp = await client.post(
                f"{base_url}/submissions?base64_encoded=true&wait=false",
                headers=cls._headers(),
                json=body,
            )
            sub_resp.raise_for_status()
            token = str((sub_resp.json() or {}).get("token") or "")
            if not token:
                raise RuntimeError("Judge0 did not return a submission token.")

            raw: Dict[str, Any] = {}
            poll_interval = 0.25
            while True:
                poll_resp = await client.get(
                    f"{base_url}/submissions/{token}?base64_encoded=true",
                    headers=cls._headers(),
                )
                poll_resp.raise_for_status()
                raw = poll_resp.json()
                status_id = int((raw.get("status") or {}).get("id") or 0)
                if status_id not in (1, 2):
                    break
                if (time.monotonic() - started) >= max_wait:
                    return cls._timeout_result(token, status_id, norm_key, resolved_id, compiler_name, build_only, started, max_wait)
                await asyncio.sleep(poll_interval)
                poll_interval = min(poll_interval + 0.15, 0.75)

        elapsed_ms = int((time.monotonic() - started) * 1000)
        raw.setdefault("language_id", resolved_id)
        return cls.normalize_submission_result(
            raw=raw, norm_key=norm_key, compiler_name=compiler_name, rel_file=file_path or "", build_only=build_only, elapsed_ms=elapsed_ms
        )

    @classmethod
    def execute_sync(
        cls,
        source_code: str,
        language: Optional[str] = None,
        file_path: Optional[str] = None,
        language_id: Optional[int] = None,
        stdin: str = "",
        build_only: bool = False,
        cpu_time_limit: Optional[float] = None,
        wall_time_limit: Optional[float] = None,
        memory_limit: Optional[int] = None,
    ) -> Dict[str, Any]:
        if not cls.is_configured():
            raise RuntimeError("Judge0 execution service is not configured.")
        started = time.monotonic()
        entries = cls.get_languages_sync()
        norm_key, resolved_id, compiler_name, body = cls._prepare_submission(
            entries, source_code, language, file_path, language_id, stdin, cpu_time_limit, wall_time_limit, memory_limit
        )
        base_url = settings.JUDGE0_API_URL.rstrip("/")
        max_wait = max(float(settings.JUDGE0_TIMEOUT_SECONDS) + 8.0, 22.0)

        with httpx.Client(timeout=15.0) as client:
            sub_resp = client.post(
                f"{base_url}/submissions?base64_encoded=true&wait=false",
                headers=cls._headers(),
                json=body,
            )
            sub_resp.raise_for_status()
            token = str((sub_resp.json() or {}).get("token") or "")
            if not token:
                raise RuntimeError("Judge0 did not return a submission token.")

            raw: Dict[str, Any] = {}
            poll_interval = 0.25
            while True:
                poll_resp = client.get(
                    f"{base_url}/submissions/{token}?base64_encoded=true",
                    headers=cls._headers(),
                )
                poll_resp.raise_for_status()
                raw = poll_resp.json()
                status_id = int((raw.get("status") or {}).get("id") or 0)
                if status_id not in (1, 2):
                    break
                if (time.monotonic() - started) >= max_wait:
                    return cls._timeout_result(token, status_id, norm_key, resolved_id, compiler_name, build_only, started, max_wait)
                time.sleep(poll_interval)
                poll_interval = min(poll_interval + 0.15, 0.75)

        elapsed_ms = int((time.monotonic() - started) * 1000)
        raw.setdefault("language_id", resolved_id)
        return cls.normalize_submission_result(
            raw=raw, norm_key=norm_key, compiler_name=compiler_name, rel_file=file_path or "", build_only=build_only, elapsed_ms=elapsed_ms
        )
