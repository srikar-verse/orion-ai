import os
import re
from typing import Any, Dict, List, Optional, Set, Tuple

from app.services.language_service import LanguageService
from app.services.project_service import ProjectWorkspaceService, safe_resolve_within

BINARY_EXTENSIONS = {
    ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".pdf", ".zip",
    ".exe", ".dll", ".so", ".dylib", ".bin", ".class", ".pyc", ".woff", ".woff2",
}

SENSITIVE_FILENAMES = {".env", ".env.local", ".env.production", "orion_ai.db"}


class IDEContextManager:
    """
    Selects concise, task-relevant IDE & project context for the AI coding assistant.
    Uses latest unsaved editor buffers when available and never exposes files outside proj_dir.
    """

    @staticmethod
    def classify_intent(
        message: str,
        has_selection: bool,
        has_errors: bool,
        active_file: Optional[str],
    ) -> Dict[str, Any]:
        msg = (message or "").lower()

        line_matches = re.findall(r"\blines?\s+(\d+)(?:\s*[-to]+\s*(\d+))?", msg)
        explicit_lines: List[Tuple[int, int]] = []
        for s, e in line_matches:
            start_ln = int(s)
            end_ln = int(e) if e else start_ln
            explicit_lines.append((min(start_ln, end_ln), max(start_ln, end_ln)))

        asks_error = has_errors and any(
            kw in msg for kw in ("error", "fix", "fail", "bug", "why", "broken", "crash", "debug", "compile", "syntax", "issue")
        )
        asks_debug_keyword = any(
            kw in msg for kw in ("this error", "compiler error", "runtime error", "stacktrace", "traceback", "not working", "fix this")
        )
        asks_selection = has_selection and any(
            kw in msg for kw in ("this line", "selected", "selection", "highlighted", "this block", "this snippet", "this function", "this code", "explain this")
        )
        asks_multi_file = any(
            kw in msg for kw in (
                "project", "website", "entire app", "all files", "across files", "dark mode",
                "create a css", "css file", "stylesheet", "link ", "html and css", "script.js",
                "style.css", "index.html", "package.json", "optimize this project",
            )
        )
        asks_pure_generation = (
            not has_selection
            and not asks_multi_file
            and not asks_error
            and any(kw in msg for kw in ("write a ", "create a ", "build a ", "program to ", "example of "))
            and not any(kw in msg for kw in ("this file", "this program", "this code", "my ", "current"))
        )

        scope = "active_file"
        if asks_debug_keyword or asks_error:
            scope = "debug"
        elif explicit_lines:
            scope = "line_reference"
        elif asks_selection or (has_selection and len(msg.split()) <= 10):
            scope = "selection"
        elif asks_multi_file:
            scope = "project"
        elif asks_pure_generation:
            scope = "generation"

        return {
            "scope": scope,
            "explicit_lines": explicit_lines,
            "include_errors": asks_debug_keyword or asks_error or has_errors,
            "include_project_files": scope == "project" or bool(active_file and active_file.endswith((".html", ".htm")) and "css" in msg),
            "needs_full_editor": scope in ("active_file", "debug", "project", "line_reference") or not has_selection,
        }

    @staticmethod
    def _number_lines(content: str, start_line: int = 1, max_chars: int = 12000) -> str:
        lines = (content or "").splitlines()
        numbered = [f"{start_line + idx:>4} | {ln}" for idx, ln in enumerate(lines)]
        joined = "\n".join(numbered)
        if len(joined) > max_chars:
            return joined[:max_chars] + f"\n... [truncated at {max_chars} chars]"
        return joined

    @classmethod
    def _select_related_files(
        cls,
        proj_dir: str,
        message: str,
        active_file: Optional[str],
        open_tabs: List[str],
        active_content: str,
        max_files: int = 6,
        max_total_chars: int = 12000,
    ) -> List[Dict[str, str]]:
        """Choose relevant workspace files without blindly dumping the whole repository."""
        candidates: List[str] = []
        seen: Set[str] = set()
        msg_lower = (message or "").lower()

        def push(rel: str) -> None:
            clean = (rel or "").replace("\\", "/").lstrip("/")
            if not clean or clean in seen or clean == (active_file or "").replace("\\", "/"):
                return
            base = os.path.basename(clean).lower()
            ext = os.path.splitext(base)[1].lower()
            if base in SENSITIVE_FILENAMES or ext in BINARY_EXTENSIONS or base.startswith(".env"):
                return
            seen.add(clean)
            candidates.append(clean)

        tree = ProjectWorkspaceService.build_tree(proj_dir)
        all_files = [e["path"] for e in tree if not e.get("is_dir")]

        # 1. Any file explicitly named in user prompt
        for fp in all_files:
            if os.path.basename(fp).lower() in msg_lower or fp.lower() in msg_lower:
                push(fp)

        # 2. Linked assets in active HTML/code (href="...", src="...", import ...)
        for link_m in re.findall(r'(?:href|src)=["\']([^"\']+)["\']', active_content or ""):
            if not link_m.startswith(("http://", "https://", "//", "data:")):
                push(link_m)

        # 3. Common project anchor / web sibling files
        for anchor in ("index.html", "style.css", "styles.css", "script.js", "app.js", "package.json", "requirements.txt", "main.py", "Main.java"):
            if anchor in all_files:
                push(anchor)

        # 4. Currently open tabs
        for tab in open_tabs:
            push(tab)

        # 5. Remaining top-level/source workspace files up to cap
        for fp in all_files:
            push(fp)

        selected: List[Dict[str, str]] = []
        used_chars = 0
        for rel in candidates:
            if len(selected) >= max_files or used_chars >= max_total_chars:
                break
            try:
                abs_p = safe_resolve_within(proj_dir, rel)
            except ValueError:
                continue
            if not os.path.isfile(abs_p):
                continue
            try:
                if os.path.getsize(abs_p) > 200_000:
                    continue
                with open(abs_p, "r", encoding="utf-8", errors="replace") as f:
                    text = f.read()
            except Exception:
                continue
            budget = min(3500, max_total_chars - used_chars)
            if budget <= 100:
                break
            snippet = text[:budget] + ("\n... [truncated]" if len(text) > budget else "")
            selected.append({"path": rel, "content": snippet})
            used_chars += len(snippet)

        return selected

    @classmethod
    def build_ide_prompt_context(
        cls,
        proj_dir: str,
        project_name: str,
        message: str,
        active_file: Optional[str] = None,
        language: Optional[str] = None,
        editor_content: Optional[str] = None,
        selected_code: Optional[str] = None,
        selection_range: Optional[Dict[str, int]] = None,
        cursor_line: Optional[int] = None,
        cursor_column: Optional[int] = None,
        open_tabs: Optional[List[str]] = None,
        execution_status: Optional[str] = None,
        compiler_output: Optional[str] = None,
        runtime_errors: Optional[str] = None,
        problems: Optional[List[Dict[str, Any]]] = None,
        mode: Optional[str] = None,
    ) -> Tuple[str, Dict[str, Any]]:
        """Build a structured, grounded IDE context block and metadata summary."""
        live_content = editor_content
        if live_content is None and active_file:
            try:
                abs_p = safe_resolve_within(proj_dir, active_file)
                if os.path.isfile(abs_p):
                    with open(abs_p, "r", encoding="utf-8", errors="replace") as f:
                        live_content = f.read()
            except Exception:
                live_content = ""
        live_content = live_content or ""

        lang_meta = (
            LanguageService.inspect_by_language_id(language)
            if language
            else LanguageService.inspect_file_language(active_file or "", content=live_content)
        ) or {"language": language or "Plain Text", "id": "plaintext"}

        has_sel = bool(selected_code and selected_code.strip())
        has_err = bool((compiler_output and compiler_output.strip()) or (runtime_errors and runtime_errors.strip()) or problems)
        intent = cls.classify_intent(message, has_selection=has_sel, has_errors=has_err, active_file=active_file)
        if mode == "debug":
            intent["scope"] = "debug"
            intent["include_errors"] = True
        elif mode == "project":
            intent["scope"] = "project"
            intent["include_project_files"] = True

        tree = ProjectWorkspaceService.build_tree(proj_dir)
        tree_paths = [e["path"] + ("/" if e.get("is_dir") else "") for e in tree][:80]

        lines = live_content.splitlines()
        ext = os.path.splitext(active_file or "")[1] or "(none)"

        sections: List[str] = [
            "=== ACTIVE IDE WORKSPACE CONTEXT ===",
            f"Project: {project_name}",
            f"Active File: {active_file or '(none open)'} | Extension: {ext} | Language: {lang_meta.get('language')}",
            f"Cursor Position: Line {cursor_line or 1}, Column {cursor_column or 1} | Total Lines in Live Editor: {len(lines)}",
            f"Open Editor Tabs: {', '.join(open_tabs or []) or '(none)'}",
            f"Project Structure:\n" + ("\n".join(f"  - {p}" for p in tree_paths) if tree_paths else "  (empty workspace)"),
        ]

        # Selected code block (always exact when present)
        if has_sel:
            s_ln = (selection_range or {}).get("startLineNumber", cursor_line or 1)
            e_ln = (selection_range or {}).get("endLineNumber", s_ln)
            sections.append(
                f"=== SELECTED CODE IN EDITOR (Lines {s_ln}-{e_ln}) ===\n"
                f"{cls._number_lines(selected_code or '', start_line=s_ln, max_chars=4000)}"
            )

        # Explicit line references (grounded strictly against actual editor lines)
        if intent["explicit_lines"]:
            line_notes: List[str] = []
            for start_ln, end_ln in intent["explicit_lines"]:
                if start_ln < 1 or start_ln > len(lines):
                    line_notes.append(f"Requested line {start_ln} is out of range (active file has {len(lines)} line(s)).")
                else:
                    ctx_start = max(1, start_ln - 3)
                    ctx_end = min(len(lines), end_ln + 3)
                    slice_text = "\n".join(
                        f"{i:>4} | {lines[i - 1]}" + ("   <-- TARGET" if start_ln <= i <= end_ln else "")
                        for i in range(ctx_start, ctx_end + 1)
                    )
                    line_notes.append(f"Requested Line(s) {start_ln}-{min(end_ln, len(lines))}:\n{slice_text}")
            sections.append("=== REQUESTED LINE CONTEXT ===\n" + "\n".join(line_notes))

        # Latest unsaved editor content
        if active_file and (intent["needs_full_editor"] or live_content):
            sections.append(
                f"=== COMPLETE LIVE EDITOR CONTENT ({active_file}, latest unsaved buffer) ===\n"
                f"{cls._number_lines(live_content, start_line=1, max_chars=12000)}"
            )

        # Compiler output / runtime errors / problems
        if intent["include_errors"] or execution_status:
            err_parts: List[str] = []
            if execution_status:
                err_parts.append(f"Execution Status: {execution_status}")
            if compiler_output:
                err_parts.append(f"Compiler / Execution Output:\n{compiler_output[:3000]}")
            if runtime_errors:
                err_parts.append(f"Runtime / Stderr Errors:\n{runtime_errors[:3000]}")
            if problems:
                prob_lines = "\n".join(
                    f"- [{p.get('severity', 'error').upper()}] {p.get('file') or active_file}:{p.get('line', 1)}:{p.get('column', 1)} — {p.get('message')}"
                    for p in problems[:20]
                )
                err_parts.append(f"Structured Problems:\n{prob_lines}")
            if err_parts:
                sections.append("=== COMPILER & EXECUTION DIAGNOSTICS ===\n" + "\n".join(err_parts))

        # Related multi-file project context when needed
        included_files = [active_file] if active_file else []
        if intent["include_project_files"]:
            related = cls._select_related_files(
                proj_dir=proj_dir,
                message=message,
                active_file=active_file,
                open_tabs=open_tabs or [],
                active_content=live_content,
            )
            if related:
                rel_blocks = [
                    f"--- File: {item['path']} ---\n{cls._number_lines(item['content'], start_line=1, max_chars=3500)}"
                    for item in related
                ]
                included_files.extend(item["path"] for item in related)
                sections.append("=== RELATED PROJECT FILES ===\n" + "\n\n".join(rel_blocks))

        meta = {
            "scope": intent["scope"],
            "active_file": active_file,
            "language": lang_meta.get("language"),
            "used_selection": has_sel,
            "line_count": len(lines),
            "included_errors": bool(has_err and intent["include_errors"]),
            "files_included": included_files,
        }
        return "\n\n".join(sections), meta
