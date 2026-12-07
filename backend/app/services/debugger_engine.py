import difflib
import json
import logging
import os
import re
import shutil
from typing import Dict, Any, Optional
from app.core.config import settings
from app.services.ai_service import AIService
from app.services.dependency_service import DependencyService
from app.services.project_service import safe_resolve_within
from app.services.sandbox_service import SandboxService

logger = logging.getLogger("orion.debugger")


class DebuggerEngine:
    @classmethod
    def _backup_dir(cls, project_dir: str) -> str:
        bdir = os.path.join(os.path.abspath(project_dir), ".orion_backups")
        os.makedirs(bdir, exist_ok=True)
        return bdir

    @classmethod
    def parse_error_location(cls, error_log: str) -> Dict[str, Any]:
        """Extract file path and line number from stack traces across supported languages."""
        if not error_log:
            return {"file": None, "line": None, "type": "unknown"}

        py_match = re.search(r'File "([^"]+)", line (\d+)', error_log)
        if py_match:
            return {"file": py_match.group(1), "line": int(py_match.group(2)), "type": "python"}

        generic_match = re.search(
            r'([a-zA-Z0-9_\-/\.\\]+\.(?:py|tsx?|jsx?|js|c|cpp|java|html|css|sql|json)):(\d+)',
            error_log,
        )
        if generic_match:
            return {"file": generic_match.group(1), "line": int(generic_match.group(2)), "type": "generic"}

        return {"file": None, "line": None, "type": "unknown"}

    @classmethod
    def classify_error(cls, error_text: str) -> Dict[str, Any]:
        """Classify error into standardized ORION diagnostic categories."""
        text = (error_text or "").lower()

        if any(k in text for k in ("syntaxerror", "unexpected token", "invalid syntax", "expected")):
            return {"category": "Syntax Error", "severity": "HIGH", "action": "Fix invalid syntax, missing delimiter, or unclosed bracket/quote."}

        if any(k in text for k in ("modulenotfounderror", "importerror", "cannot find module", "can't resolve")):
            missing_dep = DependencyService.detect_missing_dependency(error_text)
            if missing_dep:
                return {
                    "category": "Dependency Error",
                    "severity": "MEDIUM",
                    "action": f"Add package dependency `{missing_dep['package_name']}` to `{missing_dep['target_file']}`.",
                    "dependency_fix": missing_dep,
                }
            return {"category": "Import / Module Error", "severity": "MEDIUM", "action": "Fix import statement path or module export."}

        if any(k in text for k in ("typeerror", "error ts", "is not a function", "cannot read properties of undefined")):
            return {"category": "Type Error", "severity": "MEDIUM", "action": "Align type signatures and guard nullable values."}

        if any(k in text for k in ("failed to compile", "build failed", "webpack", "next build")):
            return {"category": "Build Error", "severity": "HIGH", "action": "Resolve compiler/bundler errors."}

        if any(k in text for k in ("econnrefused", "port already in use", "environment variable")):
            return {"category": "Configuration Error", "severity": "HIGH", "action": "Verify environment variables and service bindings."}

        if any(k in text for k in ("traceback", "exception", "exit code", "zerodivisionerror", "nameerror", "keyerror")):
            return {"category": "Runtime Error", "severity": "HIGH", "action": "Inspect failing line and handle runtime edge cases."}

        return {"category": "Code / Logic Analysis", "severity": "LOW", "action": "Review control flow, input validation, and edge cases."}

    @classmethod
    def backup_file(cls, project_dir: str, rel_file_path: str) -> Optional[str]:
        try:
            abs_path = safe_resolve_within(project_dir, rel_file_path)
            if not os.path.isfile(abs_path):
                return None
            safe_name = rel_file_path.replace("/", "__").replace("\\", "__")
            backup_path = os.path.join(cls._backup_dir(project_dir), safe_name)
            shutil.copy2(abs_path, backup_path)
            return backup_path
        except Exception as exc:
            logger.warning("Backup failed for %s: %s", rel_file_path, exc)
            return None

    @classmethod
    def restore_file_backup(cls, project_dir: str, rel_file_path: str) -> bool:
        try:
            abs_path = safe_resolve_within(project_dir, rel_file_path)
            safe_name = rel_file_path.replace("/", "__").replace("\\", "__")
            backup_path = os.path.join(cls._backup_dir(project_dir), safe_name)
            if os.path.isfile(backup_path):
                shutil.copy2(backup_path, abs_path)
                return True
            return False
        except Exception as exc:
            logger.warning("Restore failed for %s: %s", rel_file_path, exc)
            return False

    @classmethod
    def execute_debugging_workflow(
        cls,
        project_dir: str,
        task_prompt: str,
        command_output: Optional[str] = None,
        target_file: Optional[str] = None,
        run_command: Optional[str] = None,
    ) -> Dict[str, Any]:
        raw_output = command_output or ""
        loc = cls.parse_error_location(raw_output)
        file_path_found = target_file or loc["file"]
        line_number_found = loc["line"]

        error_classification = cls.classify_error(raw_output or task_prompt)

        inspect_code = ""
        static_check = None
        if file_path_found:
            try:
                abs_p = safe_resolve_within(project_dir, file_path_found)
                if os.path.isfile(abs_p):
                    static_check = SandboxService.static_validate_file(abs_p, file_path_found)
                    with open(abs_p, "r", encoding="utf-8", errors="ignore") as f:
                        lines = f.readlines()
                    if line_number_found and 1 <= line_number_found <= len(lines):
                        start = max(0, line_number_found - 25)
                        end = min(len(lines), line_number_found + 25)
                        inspect_code = "".join(lines[start:end])
                    else:
                        inspect_code = "".join(lines[:140])
            except ValueError as exc:
                return {
                    "status": "FAILED",
                    "error": str(exc),
                    "classification": error_classification,
                }

        proposed_code = None
        proposed_explanation = ""
        provider_used = "deterministic"

        if inspect_code or raw_output:
            prompt = (
                "You are the Orion AI Intelligent Debugging Engine.\n"
                f"Error Category: {error_classification['category']}\n"
                f"User Request / Goal: {task_prompt}\n"
                f"Error Output:\n```\n{raw_output[:2000]}\n```\n\n"
                f"File: {file_path_found or 'N/A'} (line {line_number_found or 'N/A'}):\n"
                f"```\n{inspect_code}\n```\n\n"
                "Return ONLY valid JSON with keys:\n"
                '  "explanation": concise root cause and targeted fix summary,\n'
                '  "fixed_snippet": corrected version of the provided file snippet (or null if no file was provided).\n'
                "Avoid unrelated refactoring."
            )
            txt, ai_prov, ai_err = AIService.generate_text_sync(
                prompt=prompt,
                system_prompt="You are Orion AI Debugger. Return ONLY valid JSON with keys explanation and fixed_snippet.",
                temperature=0.1,
                timeout_seconds=15.0,
            )
            if txt:
                try:
                    clean = txt.strip()
                    if clean.startswith("```json"):
                        clean = clean[7:]
                    elif clean.startswith("```"):
                        clean = clean[3:]
                    if clean.endswith("```"):
                        clean = clean[:-3]
                    data = json.loads(clean.strip())
                    proposed_explanation = data.get("explanation", "")
                    proposed_code = data.get("fixed_snippet")
                    provider_used = ai_prov.split(":")[0]
                except Exception as exc:
                    logger.warning("Debugger JSON parse warning (%s): %s", ai_prov, exc)
                    proposed_explanation = txt
                    provider_used = ai_prov.split(":")[0]
            elif ai_err:
                logger.warning("AI debug proposal unavailable: %s", ai_err)

        if not proposed_explanation:
            detail_extra = f" Static check: {static_check['details']}" if static_check else ""
            proposed_explanation = (
                f"Identified {error_classification['category']} in {file_path_found or 'workspace'} "
                f"(line {line_number_found or 'N/A'}). {error_classification['action']}{detail_extra}"
            )

        diff_text = ""
        if inspect_code and proposed_code and proposed_code != inspect_code:
            diff_lines = difflib.unified_diff(
                inspect_code.splitlines(keepends=True),
                proposed_code.splitlines(keepends=True),
                fromfile=f"a/{file_path_found}",
                tofile=f"b/{file_path_found}",
            )
            diff_text = "".join(diff_lines)

        return {
            "status": "PROPOSED",
            "workflow_step": "Diagnostic Analysis Complete",
            "provider": provider_used,
            "capture": {
                "prompt": task_prompt,
                "raw_output": raw_output[:2000],
                "target_file": file_path_found,
                "line_number": line_number_found,
            },
            "classification": error_classification,
            "static_check": static_check,
            "target_file": file_path_found,
            "line_number": line_number_found,
            "explanation": proposed_explanation,
            "original_code": inspect_code,
            "proposed_code": proposed_code,
            "diff": diff_text,
            "run_command": run_command,
        }

    @classmethod
    def apply_and_verify_fix(
        cls,
        project_dir: str,
        target_file: str,
        fixed_code: str,
        original_code: str,
        run_command: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Backup target file within project sandbox, apply patch, run static check & isolated sandbox verification."""
        try:
            abs_p = safe_resolve_within(project_dir, target_file)
        except ValueError as exc:
            return {"status": "FAILED", "error": str(exc)}

        if not os.path.isfile(abs_p):
            return {"status": "FAILED", "error": f"File '{target_file}' not found in project."}

        backup_res = cls.backup_file(project_dir, target_file)

        try:
            with open(abs_p, "r", encoding="utf-8") as f:
                full_content = f.read()

            if original_code and original_code in full_content:
                new_content = full_content.replace(original_code, fixed_code, 1)
            else:
                new_content = fixed_code

            with open(abs_p, "w", encoding="utf-8") as f:
                f.write(new_content)
        except Exception as exc:
            return {"status": "FAILED", "error": f"Failed to write fix: {exc}"}

        static_check = SandboxService.static_validate_file(abs_p, target_file)
        sandbox_res = None
        if run_command:
            sandbox_res = SandboxService.execute_in_sandbox(
                project_dir=project_dir,
                file_path=target_file,
                command=run_command,
            )

        verified = bool(static_check.get("valid", True)) and (
            sandbox_res is None or sandbox_res.get("status") in ("SUCCESS", "DISABLED")
        )
        return {
            "status": "SUCCESS" if verified else "WARNING",
            "workflow_step": "Patch Applied & Checked",
            "target_file": target_file,
            "backup_saved": backup_res is not None,
            "static_check": static_check,
            "verification": sandbox_res or {
                "status": "STATIC_ONLY",
                "exit_code": 0 if static_check.get("valid") else 1,
                "stdout": static_check.get("details", ""),
                "stderr": "",
                "verified": bool(static_check.get("valid")),
            },
        }
