import asyncio
import json
import logging
from typing import AsyncGenerator, Dict, List, Optional, Tuple
from app.core.config import settings

logger = logging.getLogger("orion.ai")


class AIService:
    """
    Unified AI Provider & Double-Engine Verification Service.
    Provider chain: Google Gemini (google-genai) -> OpenAI -> Honest Deterministic Fallback.
    """

    @staticmethod
    def get_gemini_client(custom_key: Optional[str] = None):
        api_key = (custom_key or settings.GEMINI_API_KEY).strip()
        if not api_key:
            return None
        try:
            from google import genai
            return genai.Client(api_key=api_key)
        except Exception as exc:
            logger.warning("Failed to initialize Gemini client: %s", exc)
            return None

    @staticmethod
    def get_openai_client(custom_key: Optional[str] = None):
        api_key = (custom_key or settings.OPENAI_API_KEY).strip()
        if not api_key:
            return None
        try:
            from openai import OpenAI
            return OpenAI(api_key=api_key)
        except Exception as exc:
            logger.warning("Failed to initialize OpenAI client: %s", exc)
            return None

    @classmethod
    def get_provider_status(cls) -> Dict[str, bool]:
        return {
            "gemini_configured": bool(settings.GEMINI_API_KEY),
            "openai_configured": bool(settings.OPENAI_API_KEY),
            "double_engine_capable": bool(settings.GEMINI_API_KEY and settings.OPENAI_API_KEY),
        }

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
    async def generate_text(
        cls,
        prompt: str,
        system_prompt: str = "You are Orion AI, an accurate software engineering assistant.",
        preferred_provider: str = "auto",
        temperature: float = 0.2,
        timeout_seconds: float = 45.0,
    ) -> Tuple[Optional[str], str, Optional[str]]:
        """
        Non-streaming single generation returning (text, provider_used, error_note).
        """
        providers = ["gemini", "openai"] if preferred_provider != "openai" else ["openai", "gemini"]

        errors = []
        for prov in providers:
            if prov == "gemini":
                gemini = cls.get_gemini_client()
                if not gemini:
                    continue
                from google import genai
                loop = asyncio.get_running_loop()
                full_prompt = f"{system_prompt}\n\n{prompt}"
                gemini_models = list(dict.fromkeys([
                    settings.GEMINI_MODEL,
                    settings.GEMINI_SECONDARY_MODEL,
                    "gemini-3.7-flash",
                    "gemini-3.8-flash",
                    "gemini-3.5-flash",
                ]))
                for g_model in gemini_models:
                    try:
                        def _call_gemini(m=g_model):
                            resp = gemini.models.generate_content(
                                model=m,
                                contents=full_prompt,
                                config=genai.types.GenerateContentConfig(temperature=temperature),
                            )
                            return resp.text

                        text = await asyncio.wait_for(
                            loop.run_in_executor(None, _call_gemini),
                            timeout=timeout_seconds,
                        )
                        if text:
                            return text.strip(), f"gemini:{g_model}", None
                    except Exception as exc:
                        msg = f"Gemini ({g_model}) error: {exc}"
                        logger.warning(msg)
                        errors.append(msg)

            elif prov == "openai":
                openai_client = cls.get_openai_client()
                if not openai_client:
                    continue
                try:
                    loop = asyncio.get_running_loop()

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
                        timeout=timeout_seconds,
                    )
                    if text:
                        return text.strip(), "openai", None
                except Exception as exc:
                    msg = f"OpenAI error: {exc}"
                    logger.warning(msg)
                    errors.append(msg)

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
        if not primary_response or primary_provider not in ("gemini", "openai"):
            return {
                "verified": False,
                "status": "unavailable",
                "secondary_provider": None,
                "notes": "Double-engine verification skipped: primary response was not generated by a configured LLM.",
            }

        secondary_provider = "openai" if primary_provider == "gemini" else "gemini"
        verify_system = (
            "You are an independent technical verifier reviewing an AI response for accuracy, bugs, security issues, and omissions. "
            "Compare the response against the user's request. Be concise (max 6 bullets). "
            "Explicitly state AGREEMENTS, DISAGREEMENTS/RISKS, and UNCERTAINTIES."
        )
        verify_prompt = (
            f"User Request:\n{user_prompt[:2000]}\n\n"
            f"Primary Engine ({primary_provider}) Response:\n{primary_response[:4000]}\n\n"
            "Provide an independent verification critique."
        )

        # Call ONLY the distinct secondary provider (no fallback back to primary!)
        if secondary_provider == "openai":
            client = cls.get_openai_client()
            if not client:
                return {
                    "verified": False,
                    "status": "single_engine_only",
                    "secondary_provider": None,
                    "notes": "Independent verification unavailable: OPENAI_API_KEY is not configured.",
                }
            try:
                loop = asyncio.get_running_loop()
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
                    timeout=30.0,
                )
                return {
                    "verified": True,
                    "status": "verified_dual_engine",
                    "secondary_provider": "openai",
                    "notes": review_text.strip(),
                }
            except Exception as exc:
                logger.warning("Secondary OpenAI verification failed: %s", exc)
                return {
                    "verified": False,
                    "status": "single_engine_only",
                    "secondary_provider": "openai",
                    "notes": f"Independent verification unavailable (OpenAI request failed: {exc}). Primary output came solely from {primary_provider}.",
                }
        else:
            gemini = cls.get_gemini_client()
            if not gemini:
                return {
                    "verified": False,
                    "status": "single_engine_only",
                    "secondary_provider": None,
                    "notes": "Independent verification unavailable: GEMINI_API_KEY is not configured.",
                }
            try:
                from google import genai
                loop = asyncio.get_running_loop()
                review_text = await asyncio.wait_for(
                    loop.run_in_executor(
                        None,
                        lambda: gemini.models.generate_content(
                            model=settings.GEMINI_MODEL,
                            contents=f"{verify_system}\n\n{verify_prompt}",
                            config=genai.types.GenerateContentConfig(temperature=0.1),
                        ).text,
                    ),
                    timeout=30.0,
                )
                return {
                    "verified": True,
                    "status": "verified_dual_engine",
                    "secondary_provider": "gemini",
                    "notes": (review_text or "").strip(),
                }
            except Exception as exc:
                logger.warning("Secondary Gemini verification failed: %s", exc)
                return {
                    "verified": False,
                    "status": "single_engine_only",
                    "secondary_provider": "gemini",
                    "notes": f"Independent verification unavailable (Gemini request failed: {exc}). Primary output came solely from {primary_provider}.",
                }

    @classmethod
    async def _stream_prompt(
        cls,
        system: str,
        user_prompt: str,
        history: Optional[List[Dict[str, str]]] = None,
        temperature: float = 0.2,
    ) -> AsyncGenerator[Tuple[str, str], None]:
        """Yields (chunk_text, provider_name) tuples using configured providers."""
        gemini = cls.get_gemini_client()
        if gemini:
            from google import genai
            history_text = ""
            if history:
                history_text = "Prior Conversation:\n" + "\n".join(
                    f"{m['role'].capitalize()}: {m['content'][:1500]}" for m in history[-8:]
                ) + "\n\n"
            full_prompt = f"{system}\n\n{history_text}User: {user_prompt}"
            loop = asyncio.get_running_loop()
            gemini_models = list(dict.fromkeys([
                settings.GEMINI_MODEL,
                settings.GEMINI_SECONDARY_MODEL,
                "gemini-3.7-flash",
                "gemini-3.8-flash",
                "gemini-3.5-flash",
            ]))
            for g_model in gemini_models:
                try:
                    stream = await asyncio.wait_for(
                        loop.run_in_executor(
                            None,
                            lambda m=g_model: gemini.models.generate_content_stream(
                                model=m,
                                contents=full_prompt,
                                config=genai.types.GenerateContentConfig(temperature=temperature),
                            ),
                        ),
                        timeout=30.0,
                    )
                    yielded = False
                    for chunk in stream:
                        text = getattr(chunk, "text", None)
                        if text:
                            yielded = True
                            yield text, "gemini"
                            await asyncio.sleep(0.005)
                    if yielded:
                        return
                except Exception as exc:
                    logger.warning("Gemini (%s) stream error, trying fallback: %s", g_model, exc)

        openai_client = cls.get_openai_client()
        if openai_client:
            try:
                api_messages = [{"role": "system", "content": system}]
                if history:
                    for m in history[-8:]:
                        api_messages.append({"role": m["role"], "content": m["content"][:1500]})
                api_messages.append({"role": "user", "content": user_prompt})
                loop = asyncio.get_running_loop()
                response = await asyncio.wait_for(
                    loop.run_in_executor(
                        None,
                        lambda: openai_client.chat.completions.create(
                            model=settings.OPENAI_MODEL,
                            messages=api_messages,
                            temperature=temperature,
                            stream=True,
                        ),
                    ),
                    timeout=30.0,
                )
                yielded = False
                for chunk in response:
                    delta = chunk.choices[0].delta.content if chunk.choices else None
                    if delta:
                        yielded = True
                        yield delta, "openai"
                        await asyncio.sleep(0.005)
                if yielded:
                    return
            except Exception as exc:
                logger.warning("OpenAI stream error, falling back: %s", exc)

        fallback_msg = (
            "### AI Provider Unavailable\n\n"
            "No live LLM provider could complete this request right now (check `GEMINI_API_KEY` or `OPENAI_API_KEY` quota/connectivity in `backend/.env`).\n\n"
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
    ) -> AsyncGenerator[str, None]:
        intent = cls._detect_intent(message)
        hints = context_hints or {}
        system = cls._build_system_prompt(
            intent=intent,
            context_page=context_page,
            user_tier=hints.get("tier", user_tier),
            memory_context=memory_context,
        )
        async for text, provider in cls._stream_prompt(system, message):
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
        async for text, provider in cls._stream_prompt(system, user_prompt, history=messages):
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
        async for text, provider in cls._stream_prompt(system, user_msg, temperature=0.15):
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
        async for text, provider in cls._stream_prompt(system, user_msg, temperature=0.35):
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
        async for text, provider in cls._stream_prompt(system, user_prompt, history=history, temperature=0.15):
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
