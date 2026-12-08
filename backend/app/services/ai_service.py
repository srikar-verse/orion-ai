import asyncio
import datetime
import json
import logging
import threading
import time
from typing import Any, AsyncGenerator, Dict, List, Optional, Tuple
from app.core.config import settings

logger = logging.getLogger("orion.ai")

_DIAG_LOCK = threading.Lock()
_PROVIDER_DIAGNOSTICS: Dict[str, Dict[str, Any]] = {
    "gemini": {"status": "unknown", "http_status": None, "category": None, "model": settings.GEMINI_MODEL, "message": "", "checked_at": None},
    "openai": {"status": "unknown", "http_status": None, "category": None, "model": settings.OPENAI_MODEL, "message": "", "checked_at": None},
}


def mask_api_key(value: Optional[str]) -> str:
    raw = (value or "").strip()
    if not raw:
        return ""
    if len(raw) <= 8:
        return "*" * len(raw)
    return f"{raw[:6]}...{raw[-4:]} (len={len(raw)})"


def _classify_provider_error(provider: str, model: str, exc: Exception) -> Dict[str, Any]:
    """
    Normalize HTTP / SDK / network exceptions into a consistent diagnostic classification.
    Determines whether retrying the same model or remaining models on the same provider makes sense.
    """
    msg = str(exc) or type(exc).__name__
    low = msg.lower()
    http_status: Optional[int] = getattr(exc, "status_code", None) or getattr(exc, "code", None)
    if not isinstance(http_status, int):
        for code in (400, 401, 403, 404, 408, 409, 429, 500, 502, 503, 504):
            if f" {code} " in f" {msg} " or f"code: {code}" in low or f"'code': {code}" in low:
                http_status = code
                break

    category = "provider_error"
    retry_same = False
    skip_provider = False

    if http_status in (401, 403) or "api_key_invalid" in low or "invalid api key" in low or "unauthenticated" in low or "permission_denied" in low:
        category = "auth_error"
        http_status = http_status or 401
        skip_provider = True
    elif http_status == 429 or "ratelimit" in low or "rate limit" in low or "resource_exhausted" in low:
        if any(k in low for k in ("no credits", "insufficient_quota", "billing", "exceeded your current quota", "quota exceeded for metric")):
            category = "quota_exhausted"
            http_status = 429
            skip_provider = True
        else:
            category = "rate_limit"
            http_status = 429
            retry_same = True
    elif http_status == 404 or "not_found" in low or "no longer available" in low:
        category = "model_not_found"
        http_status = 404
    elif http_status == 400 or "invalid_argument" in low or "bad request" in low:
        category = "bad_request"
        http_status = 400
    elif http_status in (408, 504) or isinstance(exc, (TimeoutError, asyncio.TimeoutError)) or any(
        k in low for k in ("readtimeout", "timed out", "timeout", "deadline_exceeded")
    ):
        category = "timeout"
        http_status = http_status or 504
    elif http_status in (500, 502, 503) or any(k in low for k in ("unavailable", "bad gateway", "service unavailable", "high demand", "overloaded")):
        category = "upstream_unavailable"
        http_status = http_status or 503
    elif any(k in low for k in ("connecterror", "getaddrinfo", "name or service not known", "dns", "connection refused", "network")):
        category = "network_error"
        http_status = 502
        skip_provider = True

    return {
        "provider": provider,
        "model": model,
        "category": category,
        "http_status": http_status,
        "retry_same": retry_same,
        "skip_provider": skip_provider,
        "message": msg[:360],
    }


def _record_diag(provider: str, status_str: str, model: str, http_status: Optional[int] = None, category: Optional[str] = None, message: str = "") -> None:
    with _DIAG_LOCK:
        _PROVIDER_DIAGNOSTICS[provider] = {
            "status": status_str,
            "http_status": http_status,
            "category": category,
            "model": model,
            "message": message[:320],
            "checked_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        }


class AIService:
    """
    Unified AI Provider & Double-Engine Verification Service.
    Provider chain: Google Gemini (google-genai) -> OpenAI -> Honest Deterministic Fallback.
    """

    @staticmethod
    def _gemini_model_candidates() -> List[str]:
        raw = [
            settings.GEMINI_MODEL,
            settings.GEMINI_SECONDARY_MODEL,
            *settings.GEMINI_FALLBACK_MODELS,
        ]
        seen = set()
        ordered: List[str] = []
        for m in raw:
            name = (m or "").strip()
            if name and name not in seen:
                seen.add(name)
                ordered.append(name)
        return ordered

    @staticmethod
    def _provider_order(preferred_provider: str = "auto") -> List[str]:
        pref = (preferred_provider or "auto").strip().lower()
        if pref == "openai":
            return ["openai", "gemini"]
        return ["gemini", "openai"]

    @staticmethod
    def get_gemini_client(custom_key: Optional[str] = None, timeout_seconds: Optional[float] = None):
        api_key = (custom_key or settings.GEMINI_API_KEY).strip()
        if not api_key:
            return None
        try:
            from google import genai
            from google.genai import types

            timeout_ms = int(min(max((timeout_seconds or settings.AI_REQUEST_TIMEOUT_SECONDS) * 1000, 3000), 60000))
            return genai.Client(api_key=api_key, http_options=types.HttpOptions(timeout=timeout_ms, api_version="v1beta"))
        except Exception as exc:
            logger.warning("Failed to initialize Gemini client: %s", exc)
            return None

    @staticmethod
    def get_openai_client(custom_key: Optional[str] = None, timeout_seconds: Optional[float] = None):
        api_key = (custom_key or settings.OPENAI_API_KEY).strip()
        if not api_key:
            return None
        try:
            from openai import OpenAI

            timeout_val = min(max(float(timeout_seconds or settings.AI_REQUEST_TIMEOUT_SECONDS), 3.0), 60.0)
            return OpenAI(api_key=api_key, timeout=timeout_val, max_retries=0)
        except Exception as exc:
            logger.warning("Failed to initialize OpenAI client: %s", exc)
            return None

    @classmethod
    def get_provider_status(cls) -> Dict[str, Any]:
        with _DIAG_LOCK:
            diag_copy = {k: dict(v) for k, v in _PROVIDER_DIAGNOSTICS.items()}
        gemini_ready = bool(settings.GEMINI_API_KEY)
        openai_ready = bool(settings.OPENAI_API_KEY)
        # If OpenAI has already been observed as quota-exhausted or auth-invalid, surface honestly
        openai_diag = diag_copy.get("openai", {})
        if openai_diag.get("category") in ("quota_exhausted", "auth_error"):
            openai_usable = False
        else:
            openai_usable = openai_ready
        return {
            "gemini_configured": gemini_ready,
            "openai_configured": openai_ready,
            "double_engine_capable": bool(gemini_ready and openai_usable),
            "primary_gemini_model": settings.GEMINI_MODEL,
            "secondary_gemini_model": settings.GEMINI_SECONDARY_MODEL,
            "openai_model": settings.OPENAI_MODEL,
            "diagnostics": diag_copy,
        }

    @classmethod
    def get_masked_key_summary(cls) -> Dict[str, Any]:
        with _DIAG_LOCK:
            diag_copy = {k: dict(v) for k, v in _PROVIDER_DIAGNOSTICS.items()}
        return {
            "gemini": {
                "configured": bool(settings.GEMINI_API_KEY),
                "key_hint": mask_api_key(settings.GEMINI_API_KEY),
                "primary_model": settings.GEMINI_MODEL,
                "secondary_model": settings.GEMINI_SECONDARY_MODEL,
                "fallback_models": settings.GEMINI_FALLBACK_MODELS,
                "diagnostic": diag_copy.get("gemini"),
            },
            "openai": {
                "configured": bool(settings.OPENAI_API_KEY),
                "key_hint": mask_api_key(settings.OPENAI_API_KEY),
                "model": settings.OPENAI_MODEL,
                "diagnostic": diag_copy.get("openai"),
            },
            "timeout_seconds": settings.AI_REQUEST_TIMEOUT_SECONDS,
        }

    @classmethod
    async def test_provider_connectivity(
        cls,
        provider: str = "all",
        custom_gemini_key: Optional[str] = None,
        custom_openai_key: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Verify real connectivity, API key validity, and model availability without persisting plaintext override keys.
        """
        target = (provider or "all").strip().lower()
        results: Dict[str, Any] = {}
        loop = asyncio.get_running_loop()

        if target in ("all", "gemini"):
            t0 = time.perf_counter()
            client = cls.get_gemini_client(custom_key=custom_gemini_key, timeout_seconds=10.0)
            if not client:
                results["gemini"] = {"ok": False, "status": "not_configured", "http_status": None, "message": "GEMINI_API_KEY is not configured."}
            else:
                from google.genai import types
                g_err: Optional[Dict[str, Any]] = None
                working_model: Optional[str] = None
                for g_model in cls._gemini_model_candidates():
                    try:
                        def _ping(m=g_model):
                            return client.models.generate_content(
                                model=m,
                                contents="Reply with OK",
                                config=types.GenerateContentConfig(
                                    max_output_tokens=8,
                                    automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True),
                                ),
                            ).text

                        txt = await asyncio.wait_for(loop.run_in_executor(None, _ping), timeout=12.0)
                        if txt is not None:
                            working_model = g_model
                            break
                    except Exception as exc:
                        g_err = _classify_provider_error("gemini", g_model, exc)
                        if g_err["skip_provider"]:
                            break

                latency_ms = int((time.perf_counter() - t0) * 1000)
                if working_model:
                    if not custom_gemini_key:
                        _record_diag("gemini", "healthy", working_model, 200, None, "Verified OK")
                    results["gemini"] = {
                        "ok": True,
                        "status": "healthy",
                        "http_status": 200,
                        "model": working_model,
                        "latency_ms": latency_ms,
                        "message": f"Connected successfully using {working_model}.",
                    }
                else:
                    err_info = g_err or {"category": "unknown", "http_status": 503, "message": "Gemini call returned empty response."}
                    if not custom_gemini_key:
                        _record_diag("gemini", "error", settings.GEMINI_MODEL, err_info["http_status"], err_info["category"], err_info["message"])
                    results["gemini"] = {
                        "ok": False,
                        "status": err_info["category"],
                        "http_status": err_info["http_status"],
                        "model": err_info.get("model"),
                        "latency_ms": latency_ms,
                        "message": err_info["message"],
                    }

        if target in ("all", "openai"):
            t0 = time.perf_counter()
            oc = cls.get_openai_client(custom_key=custom_openai_key, timeout_seconds=10.0)
            if not oc:
                results["openai"] = {"ok": False, "status": "not_configured", "http_status": None, "message": "OPENAI_API_KEY is not configured."}
            else:
                try:
                    def _ping_oa():
                        return oc.chat.completions.create(
                            model=settings.OPENAI_MODEL,
                            messages=[{"role": "user", "content": "Say OK"}],
                            max_tokens=5,
                        ).choices[0].message.content

                    await asyncio.wait_for(loop.run_in_executor(None, _ping_oa), timeout=16.0)
                    latency_ms = int((time.perf_counter() - t0) * 1000)
                    if not custom_openai_key:
                        _record_diag("openai", "healthy", settings.OPENAI_MODEL, 200, None, "Verified OK")
                    results["openai"] = {
                        "ok": True,
                        "status": "healthy",
                        "http_status": 200,
                        "model": settings.OPENAI_MODEL,
                        "latency_ms": latency_ms,
                        "message": f"Connected successfully using {settings.OPENAI_MODEL}.",
                    }
                except Exception as exc:
                    latency_ms = int((time.perf_counter() - t0) * 1000)
                    err_info = _classify_provider_error("openai", settings.OPENAI_MODEL, exc)
                    if not custom_openai_key:
                        _record_diag("openai", "error", settings.OPENAI_MODEL, err_info["http_status"], err_info["category"], err_info["message"])
                    results["openai"] = {
                        "ok": False,
                        "status": err_info["category"],
                        "http_status": err_info["http_status"],
                        "model": settings.OPENAI_MODEL,
                        "latency_ms": latency_ms,
                        "message": err_info["message"],
                    }

        return results

    @staticmethod
    def _build_system_prompt(
        intent: str,
        context_page: Optional[str] = None,
        user_tier: Optional[str] = "free",
        document_context: Optional[str] = None,
        memory_context: Optional[str] = None,
    ) -> str:
        base = (
            "You are Orion AI, a precise software engineering and development assistant. "
            "Follow these rules strictly:\n"
            "1. Answer directly and accurately using structured Markdown and fenced code blocks.\n"
            "2. Never fabricate execution results, test passes, or file modifications you did not perform.\n"
            "3. State uncertainty explicitly when context is missing.\n"
        )
        intent_prompts = {
            "coding": "Role: Senior Software Architect. Provide clean, secure, idiomatic, runnable code and pinpoint root causes accurately.",
            "document": "Role: Technical Document Analyst. Answer grounded strictly in the provided document context.",
            "analytics": "Role: Systems Analyst. Provide clear, factual breakdowns.",
            "assistant": "Role: Engineering Assistant. Provide concise, actionable technical guidance.",
        }
        system = base + intent_prompts.get(intent, intent_prompts["assistant"])

        if context_page:
            system += f"\nCurrent Orion workspace view: {context_page}."
        if memory_context:
            system += f"\n\n{memory_context[:4000]}"
        if document_context:
            system += f"\n\nReference Document Context:\n---\n{document_context[:4000]}\n---"
        return system

    @staticmethod
    def _detect_intent(prompt: str) -> str:
        p = (prompt or "").lower()
        code_keywords = (
            "code", "function", "bug", "debug", "refactor", "class", "script",
            "error", "syntax", "compile", "algorithm", "python", "javascript",
            "typescript", "api", "endpoint", "sql", "c++", "java", "test", "html", "css",
        )
        if any(k in p for k in code_keywords):
            return "coding"
        return "assistant"

    @classmethod
    def extract_image_text(cls, file_content: bytes, mime_type: str) -> Optional[str]:
        """Synchronously extract image OCR text via Gemini Vision with bounded timeout and model fallback."""
        timeout_s = min(settings.AI_REQUEST_TIMEOUT_SECONDS, 15.0)
        gemini = cls.get_gemini_client(timeout_seconds=timeout_s)
        if not gemini:
            return None
        from google.genai import types

        for g_model in cls._gemini_model_candidates():
            try:
                resp = gemini.models.generate_content(
                    model=g_model,
                    contents=[
                        types.Part.from_bytes(data=file_content, mime_type=mime_type),
                        "Extract all readable text and summarize key technical details from this image faithfully.",
                    ],
                    config=types.GenerateContentConfig(
                        automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True),
                    ),
                )
                if resp and resp.text:
                    _record_diag("gemini", "healthy", g_model, 200, None, "Vision OCR OK")
                    return resp.text.strip()
            except Exception as exc:
                err_info = _classify_provider_error("gemini", g_model, exc)
                logger.warning("Gemini image OCR (%s) failed [%s]: %s", g_model, err_info["category"], err_info["message"])
                _record_diag("gemini", "error", g_model, err_info["http_status"], err_info["category"], err_info["message"])
                if err_info["skip_provider"]:
                    break
        return None

    @classmethod
    def generate_text_sync(
        cls,
        prompt: str,
        system_prompt: str = "You are Orion AI, an accurate software engineering assistant.",
        preferred_provider: str = "auto",
        temperature: float = 0.2,
        timeout_seconds: Optional[float] = None,
    ) -> Tuple[Optional[str], str, Optional[str]]:
        """Synchronous generation for worker threads (e.g., DebuggerEngine) with timeout + multi-model fallback."""
        req_timeout = min(max(float(timeout_seconds or settings.AI_REQUEST_TIMEOUT_SECONDS), 4.0), 45.0)
        errors: List[str] = []

        for prov in cls._provider_order(preferred_provider):
            if prov == "gemini":
                gemini = cls.get_gemini_client(timeout_seconds=req_timeout)
                if not gemini:
                    continue
                from google.genai import types

                full_prompt = f"{system_prompt}\n\n{prompt}" if system_prompt else prompt
                for g_model in cls._gemini_model_candidates():
                    for attempt in range(2):
                        try:
                            resp = gemini.models.generate_content(
                                model=g_model,
                                contents=full_prompt,
                                config=types.GenerateContentConfig(
                                    temperature=temperature,
                                    automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True),
                                ),
                            )
                            text = (getattr(resp, "text", None) or "").strip()
                            if text:
                                _record_diag("gemini", "healthy", g_model, 200, None, "OK")
                                return text, f"gemini:{g_model}", None
                        except Exception as exc:
                            err_info = _classify_provider_error("gemini", g_model, exc)
                            logger.warning("Gemini sync (%s) [%s]: %s", g_model, err_info["category"], err_info["message"])
                            _record_diag("gemini", "error", g_model, err_info["http_status"], err_info["category"], err_info["message"])
                            errors.append(f"Gemini ({g_model}) [{err_info['category']}]: {err_info['message']}")
                            if err_info["retry_same"] and attempt == 0:
                                time.sleep(0.8)
                                continue
                            break
                    if errors and "auth_error" in errors[-1] or (errors and "quota_exhausted" in errors[-1]):
                        break

            elif prov == "openai":
                openai_client = cls.get_openai_client(timeout_seconds=req_timeout)
                if not openai_client:
                    continue
                for attempt in range(2):
                    try:
                        resp = openai_client.chat.completions.create(
                            model=settings.OPENAI_MODEL,
                            messages=[
                                {"role": "system", "content": system_prompt},
                                {"role": "user", "content": prompt},
                            ],
                            temperature=temperature,
                        )
                        text = (resp.choices[0].message.content or "").strip()
                        if text:
                            _record_diag("openai", "healthy", settings.OPENAI_MODEL, 200, None, "OK")
                            return text, "openai", None
                    except Exception as exc:
                        err_info = _classify_provider_error("openai", settings.OPENAI_MODEL, exc)
                        logger.warning("OpenAI sync [%s]: %s", err_info["category"], err_info["message"])
                        _record_diag("openai", "error", settings.OPENAI_MODEL, err_info["http_status"], err_info["category"], err_info["message"])
                        errors.append(f"OpenAI [{err_info['category']}]: {err_info['message']}")
                        if err_info["retry_same"] and attempt == 0:
                            time.sleep(0.8)
                            continue
                        break

        return None, "none", "; ".join(errors) if errors else "No AI provider keys configured."

    @classmethod
    async def generate_text(
        cls,
        prompt: str,
        system_prompt: str = "You are Orion AI, an accurate software engineering assistant.",
        preferred_provider: str = "auto",
        temperature: float = 0.2,
        timeout_seconds: Optional[float] = None,
    ) -> Tuple[Optional[str], str, Optional[str]]:
        """Non-streaming async generation with HTTP timeouts, error classification, and provider failover."""
        req_timeout = min(max(float(timeout_seconds or settings.AI_REQUEST_TIMEOUT_SECONDS), 4.0), 45.0)
        loop = asyncio.get_running_loop()
        errors: List[str] = []

        for prov in cls._provider_order(preferred_provider):
            if prov == "gemini":
                gemini = cls.get_gemini_client(timeout_seconds=req_timeout)
                if not gemini:
                    continue
                from google.genai import types

                full_prompt = f"{system_prompt}\n\n{prompt}"
                skip_provider = False
                for g_model in cls._gemini_model_candidates():
                    for attempt in range(2):
                        try:
                            def _call_gemini(m=g_model):
                                resp = gemini.models.generate_content(
                                    model=m,
                                    contents=full_prompt,
                                    config=types.GenerateContentConfig(
                                        temperature=temperature,
                                        automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True),
                                    ),
                                )
                                return resp.text

                            text = await asyncio.wait_for(
                                loop.run_in_executor(None, _call_gemini),
                                timeout=req_timeout + 2.0,
                            )
                            if text:
                                _record_diag("gemini", "healthy", g_model, 200, None, "OK")
                                return text.strip(), f"gemini:{g_model}", None
                        except Exception as exc:
                            err_info = _classify_provider_error("gemini", g_model, exc)
                            logger.warning("Gemini (%s) error [%s]: %s", g_model, err_info["category"], err_info["message"])
                            _record_diag("gemini", "error", g_model, err_info["http_status"], err_info["category"], err_info["message"])
                            errors.append(f"Gemini ({g_model}) [{err_info['category']}]: {err_info['message']}")
                            if err_info["skip_provider"]:
                                skip_provider = True
                                break
                            if err_info["retry_same"] and attempt == 0:
                                await asyncio.sleep(0.8)
                                continue
                            break
                    if skip_provider:
                        break

            elif prov == "openai":
                openai_client = cls.get_openai_client(timeout_seconds=req_timeout)
                if not openai_client:
                    continue
                for attempt in range(2):
                    try:
                        def _call_openai():
                            resp = openai_client.chat.completions.create(
                                model=settings.OPENAI_MODEL,
                                messages=[
                                    {"role": "system", "content": system_prompt},
                                    {"role": "user", "content": prompt},
                                ],
                                temperature=temperature,
                            )
                            return resp.choices[0].message.content

                        text = await asyncio.wait_for(
                            loop.run_in_executor(None, _call_openai),
                            timeout=req_timeout + 2.0,
                        )
                        if text:
                            _record_diag("openai", "healthy", settings.OPENAI_MODEL, 200, None, "OK")
                            return text.strip(), "openai", None
                    except Exception as exc:
                        err_info = _classify_provider_error("openai", settings.OPENAI_MODEL, exc)
                        logger.warning("OpenAI error [%s]: %s", err_info["category"], err_info["message"])
                        _record_diag("openai", "error", settings.OPENAI_MODEL, err_info["http_status"], err_info["category"], err_info["message"])
                        errors.append(f"OpenAI [{err_info['category']}]: {err_info['message']}")
                        if err_info["retry_same"] and attempt == 0:
                            await asyncio.sleep(0.8)
                            continue
                        break

        return None, "none", "; ".join(errors) if errors else "No AI provider keys configured."

    @classmethod
    async def verify_with_second_engine(
        cls,
        user_prompt: str,
        primary_response: str,
        primary_provider: str,
    ) -> Dict[str, object]:
        """
        Independent Double-Engine Verification.
        Only reports `verified=True` if a genuinely distinct second AI provider reviews the output.
        """
        primary_base = (primary_provider or "").split(":")[0]
        if not primary_response or primary_base not in ("gemini", "openai"):
            return {
                "verified": False,
                "status": "unavailable",
                "secondary_provider": None,
                "notes": "Double-engine verification skipped: primary response was not generated by a configured LLM.",
            }

        secondary_provider = "openai" if primary_base == "gemini" else "gemini"
        verify_system = (
            "You are an independent technical verifier reviewing an AI response for accuracy, bugs, security issues, and omissions. "
            "Compare the response against the user's request. Be concise (max 6 bullets). "
            "Explicitly state AGREEMENTS, DISAGREEMENTS/RISKS, and UNCERTAINTIES."
        )
        verify_prompt = (
            f"User Request:\n{user_prompt[:2000]}\n\n"
            f"Primary Engine ({primary_base}) Response:\n{primary_response[:4000]}\n\n"
            "Provide an independent verification critique."
        )

        loop = asyncio.get_running_loop()
        req_timeout = min(settings.AI_REQUEST_TIMEOUT_SECONDS, 18.0)

        if secondary_provider == "openai":
            client = cls.get_openai_client(timeout_seconds=req_timeout)
            if not client:
                return {
                    "verified": False,
                    "status": "single_engine_only",
                    "secondary_provider": None,
                    "notes": "Independent verification unavailable: OPENAI_API_KEY is not configured.",
                }
            try:
                review_text = await asyncio.wait_for(
                    loop.run_in_executor(
                        None,
                        lambda: client.chat.completions.create(
                            model=settings.OPENAI_MODEL,
                            messages=[
                                {"role": "system", "content": verify_system},
                                {"role": "user", "content": verify_prompt},
                            ],
                            temperature=0.1,
                        ).choices[0].message.content,
                    ),
                    timeout=req_timeout + 2.0,
                )
                _record_diag("openai", "healthy", settings.OPENAI_MODEL, 200, None, "OK")
                return {
                    "verified": True,
                    "status": "verified_dual_engine",
                    "secondary_provider": "openai",
                    "notes": (review_text or "").strip(),
                }
            except Exception as exc:
                err_info = _classify_provider_error("openai", settings.OPENAI_MODEL, exc)
                logger.warning("Secondary OpenAI verification failed [%s]: %s", err_info["category"], err_info["message"])
                _record_diag("openai", "error", settings.OPENAI_MODEL, err_info["http_status"], err_info["category"], err_info["message"])
                return {
                    "verified": False,
                    "status": "single_engine_only",
                    "secondary_provider": "openai",
                    "notes": f"Independent verification unavailable ({err_info['category']}: {err_info['message']}). Primary output came solely from {primary_base}.",
                }
        else:
            gemini = cls.get_gemini_client(timeout_seconds=req_timeout)
            if not gemini:
                return {
                    "verified": False,
                    "status": "single_engine_only",
                    "secondary_provider": None,
                    "notes": "Independent verification unavailable: GEMINI_API_KEY is not configured.",
                }
            from google.genai import types

            last_err: Optional[Dict[str, Any]] = None
            for g_model in cls._gemini_model_candidates():
                try:
                    review_text = await asyncio.wait_for(
                        loop.run_in_executor(
                            None,
                            lambda m=g_model: gemini.models.generate_content(
                                model=m,
                                contents=f"{verify_system}\n\n{verify_prompt}",
                                config=types.GenerateContentConfig(
                                    temperature=0.1,
                                    automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True),
                                ),
                            ).text,
                        ),
                        timeout=req_timeout + 2.0,
                    )
                    if review_text:
                        _record_diag("gemini", "healthy", g_model, 200, None, "OK")
                        return {
                            "verified": True,
                            "status": "verified_dual_engine",
                            "secondary_provider": f"gemini:{g_model}",
                            "notes": review_text.strip(),
                        }
                except Exception as exc:
                    last_err = _classify_provider_error("gemini", g_model, exc)
                    logger.warning("Secondary Gemini (%s) verification failed [%s]: %s", g_model, last_err["category"], last_err["message"])
                    _record_diag("gemini", "error", g_model, last_err["http_status"], last_err["category"], last_err["message"])
                    if last_err["skip_provider"]:
                        break
            err_msg = last_err["message"] if last_err else "No Gemini model succeeded"
            return {
                "verified": False,
                "status": "single_engine_only",
                "secondary_provider": "gemini",
                "notes": f"Independent verification unavailable (Gemini request failed: {err_msg}). Primary output came solely from {primary_base}.",
            }

    @classmethod
    async def _pump_sync_stream(
        cls,
        loop: asyncio.AbstractEventLoop,
        sync_factory,
        extract_text,
        timeout_seconds: float,
    ) -> AsyncGenerator[str, None]:
        """
        Safely iterate a synchronous streaming SDK response off the event loop via an asyncio.Queue.
        Prevents uvicorn event-loop blocking and enforces per-chunk idle timeouts.
        """
        queue: asyncio.Queue = asyncio.Queue()
        cancel_flag = threading.Event()

        def _worker():
            try:
                stream = sync_factory()
                for item in stream:
                    if cancel_flag.is_set():
                        break
                    txt = extract_text(item)
                    if txt:
                        loop.call_soon_threadsafe(queue.put_nowait, ("chunk", txt))
                loop.call_soon_threadsafe(queue.put_nowait, ("eof", None))
            except Exception as exc:
                loop.call_soon_threadsafe(queue.put_nowait, ("err", exc))

        fut = loop.run_in_executor(None, _worker)
        try:
            while True:
                kind, payload = await asyncio.wait_for(queue.get(), timeout=timeout_seconds)
                if kind == "chunk":
                    yield payload
                elif kind == "eof":
                    break
                elif kind == "err":
                    raise payload
        finally:
            cancel_flag.set()
            # Avoid unawaited exception warnings if the worker finishes later
            if fut.done():
                try:
                    fut.exception()
                except Exception:
                    pass

    @classmethod
    async def _stream_prompt(
        cls,
        system: str,
        user_prompt: str,
        history: Optional[List[Dict[str, str]]] = None,
        temperature: float = 0.2,
        preferred_provider: str = "auto",
    ) -> AsyncGenerator[Tuple[str, str], None]:
        """Yields (chunk_text, provider_name) tuples using configured providers without blocking the event loop."""
        req_timeout = settings.AI_REQUEST_TIMEOUT_SECONDS
        loop = asyncio.get_running_loop()
        errors: List[str] = []

        for prov in cls._provider_order(preferred_provider):
            if prov == "gemini":
                gemini = cls.get_gemini_client(timeout_seconds=req_timeout)
                if not gemini:
                    continue
                from google.genai import types

                history_text = ""
                if history:
                    history_text = "Prior Conversation:\n" + "\n".join(
                        f"{m['role'].capitalize()}: {m['content'][:1500]}" for m in history[-8:]
                    ) + "\n\n"
                full_prompt = f"{system}\n\n{history_text}User: {user_prompt}"

                skip_provider = False
                for g_model in cls._gemini_model_candidates():
                    yielded = False
                    try:
                        async for chunk_txt in cls._pump_sync_stream(
                            loop=loop,
                            sync_factory=lambda m=g_model: gemini.models.generate_content_stream(
                                model=m,
                                contents=full_prompt,
                                config=types.GenerateContentConfig(
                                    temperature=temperature,
                                    automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True),
                                ),
                            ),
                            extract_text=lambda chunk: getattr(chunk, "text", None),
                            timeout_seconds=req_timeout + 2.0,
                        ):
                            yielded = True
                            yield chunk_txt, "gemini"
                        if yielded:
                            _record_diag("gemini", "healthy", g_model, 200, None, "Stream OK")
                            return
                    except Exception as exc:
                        err_info = _classify_provider_error("gemini", g_model, exc)
                        logger.warning("Gemini (%s) stream error [%s]: %s", g_model, err_info["category"], err_info["message"])
                        _record_diag("gemini", "error", g_model, err_info["http_status"], err_info["category"], err_info["message"])
                        errors.append(f"Gemini ({g_model}): {err_info['category']}")
                        if yielded:
                            # Partial stream already sent to caller; stop instead of mixing answers mid-sentence
                            return
                        if err_info["skip_provider"]:
                            skip_provider = True
                            break
                if skip_provider:
                    continue

            elif prov == "openai":
                openai_client = cls.get_openai_client(timeout_seconds=req_timeout)
                if not openai_client:
                    continue
                api_messages = [{"role": "system", "content": system}]
                if history:
                    for m in history[-8:]:
                        api_messages.append({"role": m["role"], "content": m["content"][:1500]})
                api_messages.append({"role": "user", "content": user_prompt})
                yielded = False
                try:
                    async for chunk_txt in cls._pump_sync_stream(
                        loop=loop,
                        sync_factory=lambda: openai_client.chat.completions.create(
                            model=settings.OPENAI_MODEL,
                            messages=api_messages,
                            temperature=temperature,
                            stream=True,
                        ),
                        extract_text=lambda chunk: chunk.choices[0].delta.content if chunk.choices else None,
                        timeout_seconds=req_timeout + 2.0,
                    ):
                        yielded = True
                        yield chunk_txt, "openai"
                    if yielded:
                        _record_diag("openai", "healthy", settings.OPENAI_MODEL, 200, None, "Stream OK")
                        return
                except Exception as exc:
                    err_info = _classify_provider_error("openai", settings.OPENAI_MODEL, exc)
                    logger.warning("OpenAI stream error [%s]: %s", err_info["category"], err_info["message"])
                    _record_diag("openai", "error", settings.OPENAI_MODEL, err_info["http_status"], err_info["category"], err_info["message"])
                    errors.append(f"OpenAI: {err_info['category']} ({err_info['message'][:120]})")
                    if yielded:
                        return

        err_summary = "; ".join(errors) if errors else "No AI provider keys configured in backend/.env."
        fallback_msg = (
            "### AI Provider Unavailable\n\n"
            f"No live LLM provider could complete this request right now ({err_summary}).\n\n"
            "Check `/api/user/providers` or Settings -> Account & Agent Settings to test API keys.\n\n"
            f"**Your prompt:** {user_prompt[:300]}"
        )
        for i in range(0, len(fallback_msg), 24):
            yield fallback_msg[i:i + 24], "unavailable"
            await asyncio.sleep(0.005)

    @classmethod
    async def stream_assistant(
        cls,
        message: str,
        context_page: Optional[str] = None,
        context_hints: Optional[Dict] = None,
        user_tier: str = "free",
        memory_context: Optional[str] = None,
        preferred_provider: str = "auto",
    ) -> AsyncGenerator[str, None]:
        intent = cls._detect_intent(message)
        hints = context_hints or {}
        system = cls._build_system_prompt(
            intent=intent,
            context_page=context_page,
            user_tier=hints.get("tier", user_tier),
            memory_context=memory_context,
        )
        async for text, provider in cls._stream_prompt(system, message, preferred_provider=preferred_provider):
            yield f"data: {json.dumps({'content': text, 'provider': provider})}\n\n"
        yield "data: [DONE]\n\n"

    @classmethod
    async def stream_chat(
        cls,
        messages: List[Dict[str, str]],
        user_prompt: str,
        document_context: Optional[str] = None,
        memory_context: Optional[str] = None,
        context_page: Optional[str] = None,
        user_tier: str = "free",
        double_verify: bool = False,
        preferred_provider: str = "auto",
    ) -> AsyncGenerator[str, None]:
        intent = cls._detect_intent(user_prompt)
        system = cls._build_system_prompt(
            intent=intent,
            context_page=context_page,
            user_tier=user_tier,
            document_context=document_context,
            memory_context=memory_context,
        )
        collected: List[str] = []
        provider_used = "unavailable"
        async for text, provider in cls._stream_prompt(
            system,
            user_prompt,
            history=messages,
            preferred_provider=preferred_provider,
        ):
            provider_used = provider
            collected.append(text)
            yield f"data: {json.dumps({'content': text, 'provider': provider})}\n\n"

        if double_verify and collected and provider_used in ("gemini", "openai"):
            ver = await cls.verify_with_second_engine(
                user_prompt=user_prompt,
                primary_response="".join(collected),
                primary_provider=provider_used,
            )
            yield f"data: {json.dumps({'verification': ver})}\n\n"

        yield "data: [DONE]\n\n"

    @classmethod
    async def stream_code_action(
        cls,
        language: str,
        action: str,
        code: str,
        target_language: Optional[str] = None,
        instructions: Optional[str] = None,
        double_verify: bool = False,
        memory_context: Optional[str] = None,
        preferred_provider: str = "auto",
    ) -> AsyncGenerator[str, None]:
        action_norm = (action or "Explain").strip()
        system = (
            f"You are an expert senior software engineer specializing in {language}. "
            "Respond in concise, well-structured Markdown with syntax-highlighted fenced code blocks. "
            "Never fabricate runtime execution output."
        )
        if memory_context:
            system += f"\n\n{memory_context[:2500]}"

        extra = f"\nAdditional instructions: {instructions}" if instructions else ""
        if action_norm.lower().startswith("convert") and target_language:
            user_msg = (
                f"Convert the following {language} code into clean, idiomatic {target_language}.\n"
                f"Preserve behavior and note any library differences.{extra}\n\n"
                f"```{language.lower()}\n{code}\n```"
            )
        elif action_norm.lower() == "generate":
            user_msg = (
                f"Generate production-quality {language} code for the following specification.{extra}\n\n"
                f"{code}"
            )
        elif action_norm.lower() in ("explain error", "explain errors"):
            user_msg = (
                f"Analyze this {language} error or stacktrace, explain the root cause, and provide the corrected code.{extra}\n\n"
                f"```\n{code}\n```"
            )
        else:
            user_msg = (
                f"Perform '{action_norm}' on the following {language} code.{extra}\n\n"
                f"```{language.lower()}\n{code}\n```"
            )

        collected: List[str] = []
        provider_used = "unavailable"
        async for text, provider in cls._stream_prompt(
            system,
            user_msg,
            temperature=0.15,
            preferred_provider=preferred_provider,
        ):
            provider_used = provider
            collected.append(text)
            yield f"data: {json.dumps({'content': text, 'provider': provider})}\n\n"

        if double_verify and collected and provider_used in ("gemini", "openai"):
            ver = await cls.verify_with_second_engine(
                user_prompt=user_msg,
                primary_response="".join(collected),
                primary_provider=provider_used,
            )
            yield f"data: {json.dumps({'verification': ver})}\n\n"

        yield "data: [DONE]\n\n"

    @classmethod
    async def stream_workspace_document(
        cls,
        template_type: str,
        inputs: Dict[str, str],
        preferred_provider: str = "auto",
    ) -> AsyncGenerator[str, None]:
        tpl = (template_type or "report").strip().lower()
        topic = inputs.get("topic") or inputs.get("title") or "Technical Workspace Document"
        audience = inputs.get("audience") or "Engineering Team"
        tone = inputs.get("tone") or "Professional"
        details = inputs.get("details") or inputs.get("notes") or ""

        system = (
            "You are Orion AI Workspace Writer. Generate crisp, well-structured Markdown documents "
            "tailored to the requested template without filler."
        )
        user_msg = (
            f"Template Type: {tpl}\n"
            f"Title / Topic: {topic}\n"
            f"Audience: {audience}\n"
            f"Tone: {tone}\n"
            f"Context / Details: {details}\n\n"
            "Produce the complete document in clean Markdown."
        )
        async for text, provider in cls._stream_prompt(
            system,
            user_msg,
            temperature=0.35,
            preferred_provider=preferred_provider,
        ):
            yield f"data: {json.dumps({'content': text, 'provider': provider})}\n\n"
        yield "data: [DONE]\n\n"

    @classmethod
    async def stream_ide_chat(
        cls,
        message: str,
        ide_context_block: str,
        ide_meta: Dict,
        history: Optional[List[Dict[str, str]]] = None,
        memory_context: Optional[str] = None,
        double_verify: bool = False,
        preferred_provider: str = "auto",
    ) -> AsyncGenerator[str, None]:
        """Context-aware IDE coding assistant stream connected to live editor, selection, compiler errors, and workspace files."""
        yield f"data: {json.dumps({'ide_context': ide_meta})}\n\n"

        system = (
            "You are Orion AI Coding Assistant embedded directly inside the Orion IDE.\n"
            "Rules you MUST follow:\n"
            "1. Use ONLY the real code, line numbers, project structure, and compiler/runtime diagnostics provided below. "
            "If a requested line number is out of range, state the actual line count of the file clearly.\n"
            "2. If SELECTED CODE is present and the user asks about 'this line', 'this block', or 'selected code', explain that exact selection accurately.\n"
            "3. When generating new files or modifying existing files, precede each fenced code block with `**File: `path/to/file.ext`**` "
            "and use proper language tags (e.g., ```python, ```c, ```cpp, ```java, ```html, ```css, ```javascript, ```typescript).\n"
            "4. For multi-file requests (e.g., updating HTML + CSS + JS together, or creating CSS linked to existing HTML), examine the existing project files provided and produce compatible edits for each affected file.\n"
            "5. Never fabricate compilation output, execution passes, or filesystem edits. Changes are only applied after user review/approval.\n"
            "6. Separate explanation clearly from code blocks.\n"
        )
        if memory_context:
            system += f"\n\n{memory_context[:2000]}"

        user_prompt = f"{ide_context_block}\n\n=== DEVELOPER REQUEST ===\n{message}"

        collected: List[str] = []
        provider_used = "unavailable"
        async for text, provider in cls._stream_prompt(
            system,
            user_prompt,
            history=history,
            temperature=0.15,
            preferred_provider=preferred_provider,
        ):
            provider_used = provider
            collected.append(text)
            yield f"data: {json.dumps({'content': text, 'provider': provider})}\n\n"

        if double_verify and collected and provider_used in ("gemini", "openai"):
            ver = await cls.verify_with_second_engine(
                user_prompt=message,
                primary_response="".join(collected),
                primary_provider=provider_used,
            )
            yield f"data: {json.dumps({'verification': ver})}\n\n"

        yield "data: [DONE]\n\n"
