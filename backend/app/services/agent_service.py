import asyncio
import difflib
import json
import logging
import os
import time
from typing import AsyncGenerator, Dict, Any, List, Optional
from sqlalchemy.orm import Session
from app.core.config import settings
from app.core.database import SessionLocal
from app.models.models import AgentTask, AgentExecutionStep, AgentSettings, User
from app.services.ai_service import AIService
from app.services.context_service import ContextManager
from app.services.debugger_engine import DebuggerEngine
from app.services.project_service import ProjectWorkspaceService, safe_resolve_within
from app.services.sandbox_service import SandboxService

logger = logging.getLogger("orion.agents")

WORKSPACE_ROOT = settings.WORKSPACES_ROOT


def sanitize_path(target_path: str, base_dir: Optional[str] = None) -> str:
    return safe_resolve_within(base_dir or WORKSPACE_ROOT, target_path)


class MultiAgentEngine:
    @staticmethod
    def get_or_create_settings(db: Session, user_id: int) -> AgentSettings:
        cfg = db.query(AgentSettings).filter(AgentSettings.user_id == user_id).first()
        if not cfg:
            cfg = AgentSettings(
                user_id=user_id,
                allow_file_modification=1,
                allow_command_execution=1,
                allow_package_installation=1,
                require_confirmation_changes=1,
                require_confirmation_commands=1,
                preferred_provider="auto",
                double_verify_default=0,
            )
            db.add(cfg)
            db.commit()
            db.refresh(cfg)
        return cfg

    @classmethod
    def _pick_target_file(cls, prompt: str, files: List[Dict[str, Any]]) -> Optional[str]:
        non_dirs = [f["path"] for f in files if not f.get("is_dir")]
        if not non_dirs:
            return None
        p_low = prompt.lower()
        for fp in non_dirs:
            if fp.lower() in p_low or os.path.basename(fp).lower() in p_low:
                return fp
        for preferred in ("main.py", "app.py", "index.ts", "index.js"):
            for fp in non_dirs:
                if os.path.basename(fp) == preferred:
                    return fp
        return non_dirs[0]

    @classmethod
    async def run_planner_agent(
        cls,
        prompt: str,
        project_tree: List[Dict[str, Any]],
        memory_block: str = "",
        preferred_provider: str = "auto",
    ) -> Dict[str, Any]:
        """PLANNER AGENT: Analyzes complexity, dependencies, and selects minimal required agents."""
        file_list = [f["path"] for f in project_tree if not f.get("is_dir")][:40]
        planner_sys = (
            "You are the Orion Planner Agent. Analyze the user's software engineering task and return ONLY valid JSON.\n"
            "Schema:\n"
            "{\n"
            '  "complexity": "simple" | "moderate" | "complex",\n'
            '  "summary": "1-2 sentence plan summary",\n'
            '  "target_file": "best relative file path from project or null",\n'
            '  "dependencies": ["dependency or prerequisite"],\n'
            '  "agents": ["Coder Agent", "Debugging Agent", "Testing Agent", "Review Agent", "Documentation Agent"]\n'
            "}\n"
            "Rules: For simple Q&A/explanation tasks, select ONLY 1-2 needed agents. For bug fixes include Debugging Agent + Coding Agent + Testing Agent. For large builds include Coder, Testing, Review, Documentation."
        )
        planner_prompt = (
            f"Task: {prompt}\n"
            f"Project files: {json.dumps(file_list)}\n"
            f"{memory_block[:1500]}"
        )
        text, provider, err = await AIService.generate_text(
            prompt=planner_prompt,
            system_prompt=planner_sys,
            preferred_provider=preferred_provider,
            temperature=0.1,
            timeout_seconds=20.0,
        )

        valid_agents = {"Coding Agent", "Debugging Agent", "Testing Agent", "Review Agent", "Documentation Agent"}
        default_target = cls._pick_target_file(prompt, project_tree)
        p_low = prompt.lower()

        if text:
            try:
                clean = text.strip()
                if clean.startswith("```json"):
                    clean = clean[7:]
                elif clean.startswith("```"):
                    clean = clean[3:]
                if clean.endswith("```"):
                    clean = clean[:-3]
                parsed = json.loads(clean.strip())
                selected = [a for a in parsed.get("agents", []) if a in valid_agents]
                if not selected:
                    selected = ["Coding Agent"]
                return {
                    "status": "COMPLETED",
                    "provider": provider,
                    "complexity": parsed.get("complexity", "moderate"),
                    "summary": parsed.get("summary", "Execution plan generated."),
                    "target_file": parsed.get("target_file") or default_target,
                    "dependencies": parsed.get("dependencies", []),
                    "agents": selected,
                }
            except Exception as exc:
                logger.warning("Planner JSON parse fallback: %s", exc)

        # Deterministic intent-based planning fallback
        selected = []
        if any(w in p_low for w in ("debug", "error", "bug", "fix", "traceback", "exception", "fail")):
            selected.extend(["Debugging Agent", "Coding Agent", "Testing Agent"])
            complexity = "moderate"
        elif any(w in p_low for w in ("doc", "readme", "explain", "architecture", "guide")):
            selected.extend(["Documentation Agent"])
            complexity = "simple"
        elif any(w in p_low for w in ("test", "pytest", "unit test")):
            selected.extend(["Testing Agent", "Review Agent"])
            complexity = "simple"
        elif len(prompt.split()) > 18 or any(w in p_low for w in ("build", "create", "implement", "refactor", "full")):
            selected.extend(["Coding Agent", "Testing Agent", "Review Agent", "Documentation Agent"])
            complexity = "complex"
        else:
            selected.extend(["Coding Agent", "Review Agent"])
            complexity = "simple"

        return {
            "status": "COMPLETED",
            "provider": provider if text else "deterministic",
            "complexity": complexity,
            "summary": f"Selected {len(selected)} specialized agent(s) based on {complexity} task scope.",
            "target_file": default_target,
            "dependencies": [],
            "agents": selected,
            "fallback_reason": err,
        }

    @classmethod
    async def run_coder_agent(
        cls,
        task_prompt: str,
        project_dir: str,
        target_file: Optional[str],
        memory_block: str = "",
        allow_write: bool = False,
        preferred_provider: str = "auto",
    ) -> Dict[str, Any]:
        """CODING AGENT: Reads real project file and generates real code + unified diff."""
        rel_path = target_file or "main.py"
        existing_code = ""
        file_exists = False
        try:
            abs_path = safe_resolve_within(project_dir, rel_path)
            if os.path.isfile(abs_path):
                file_exists = True
                with open(abs_path, "r", encoding="utf-8", errors="replace") as f:
                    existing_code = f.read()[:6000]
        except ValueError as exc:
            return {"status": "FAILED", "explanation": str(exc), "diff": "", "target_file": rel_path}

        sys_prompt = (
            "You are the Orion Coding Agent. Write clean, production-quality code matching the project structure. "
            "Return ONLY valid JSON with keys:\n"
            '  "explanation": concise summary of changes,\n'
            '  "updated_code": complete updated file content (string).\n'
            "Do not wrap JSON in markdown fences."
        )
        user_prompt = (
            f"Task: {task_prompt}\n"
            f"Target File: {rel_path}\n"
            f"Existing Content:\n```\n{existing_code}\n```\n"
            f"{memory_block[:1500]}"
        )

        text, provider, err = await AIService.generate_text(
            prompt=user_prompt,
            system_prompt=sys_prompt,
            preferred_provider=preferred_provider,
            temperature=0.15,
            timeout_seconds=25.0,
        )
        if not text:
            return {
                "status": "FAILED",
                "provider": "none",
                "target_file": rel_path,
                "explanation": f"Coding Agent failed to obtain LLM output: {err}",
                "diff": "",
            }

        explanation = ""
        updated_code = None
        try:
            clean = text.strip()
            if clean.startswith("```json"):
                clean = clean[7:]
            elif clean.startswith("```"):
                clean = clean[3:]
            if clean.endswith("```"):
                clean = clean[:-3]
            data = json.loads(clean.strip())
            explanation = data.get("explanation", "Generated implementation.")
            updated_code = data.get("updated_code")
        except Exception:
            explanation = text
            updated_code = None

        diff = ""
        if updated_code and updated_code != existing_code:
            diff = "".join(
                difflib.unified_diff(
                    existing_code.splitlines(keepends=True),
                    updated_code.splitlines(keepends=True),
                    fromfile=f"a/{rel_path}" if file_exists else "/dev/null",
                    tofile=f"b/{rel_path}",
                )
            )

        applied = False
        if allow_write and updated_code:
            abs_target = safe_resolve_within(project_dir, rel_path)
            if file_exists:
                DebuggerEngine.backup_file(project_dir, rel_path)
            os.makedirs(os.path.dirname(abs_target), exist_ok=True)
            with open(abs_target, "w", encoding="utf-8") as f:
                f.write(updated_code)
            applied = True

        return {
            "status": "COMPLETED" if (applied or not allow_write) else "REQUIRES_ATTENTION",
            "provider": provider,
            "target_file": rel_path,
            "explanation": explanation,
            "updated_code": updated_code,
            "diff": diff,
            "applied": applied,
        }

    @classmethod
    async def run_debugger_agent(
        cls,
        task_prompt: str,
        project_dir: str,
        target_file: Optional[str],
    ) -> Dict[str, Any]:
        """DEBUGGING AGENT: Performs real root-cause & AST inspection on project files."""
        loop = asyncio.get_running_loop()
        res = await loop.run_in_executor(
            None,
            lambda: DebuggerEngine.execute_debugging_workflow(
                project_dir=project_dir,
                task_prompt=task_prompt,
                command_output=task_prompt,
                target_file=target_file,
            ),
        )
        return {
            "status": "COMPLETED" if res.get("status") != "FAILED" else "FAILED",
            "target_file": res.get("target_file"),
            "explanation": res.get("explanation", ""),
            "diff": res.get("diff", ""),
            "classification": res.get("classification"),
            "static_check": res.get("static_check"),
        }

    @classmethod
    async def run_tester_agent(
        cls,
        task_prompt: str,
        project_dir: str,
        target_file: Optional[str],
        allow_exec: bool = True,
    ) -> Dict[str, Any]:
        """
        TESTING AGENT: Runs non-executing static/AST checks on project files,
        and executes tests in Docker sandbox ONLY if isolated sandbox is available.
        Never fabricates test counts.
        """
        tree = ProjectWorkspaceService.build_tree(project_dir)
        code_files = [f["path"] for f in tree if not f.get("is_dir") and f.get("ext") in (".py", ".js", ".json")][:12]
        static_results = []
        syntax_failures = 0

        for rel in code_files:
            abs_p = safe_resolve_within(project_dir, rel)
            chk = SandboxService.static_validate_file(abs_p, rel)
            static_results.append({"file": rel, **chk})
            if not chk.get("valid", True):
                syntax_failures += 1

        sandbox_status = SandboxService.get_status()
        exec_result = None
        if allow_exec and sandbox_status["execution_enabled"] and target_file:
            exec_result = SandboxService.execute_in_sandbox(project_dir=project_dir, file_path=target_file)

        summary_lines = [
            f"Static validation checked {len(static_results)} file(s): {len(static_results) - syntax_failures} valid, {syntax_failures} syntax error(s)."
        ]
        for sr in static_results[:6]:
            summary_lines.append(f"- `{sr['file']}`: {sr['status']} — {sr['details']}")

        if exec_result:
            summary_lines.append(
                f"\nSandbox Execution ({exec_result['status']}): exit_code={exec_result['exit_code']}\n"
                f"stdout: {exec_result.get('stdout', '')[:500]}"
            )
            step_status = "COMPLETED" if (syntax_failures == 0 and exec_result["status"] == "SUCCESS") else "FAILED"
        elif not allow_exec:
            summary_lines.append("\nRuntime execution skipped: disabled by user Agent Settings.")
            step_status = "REQUIRES_ATTENTION" if syntax_failures > 0 else "COMPLETED"
        else:
            summary_lines.append(f"\nRuntime execution unavailable: {sandbox_status['reason']}")
            step_status = "FAILED" if syntax_failures > 0 else "REQUIRES_ATTENTION"

        return {
            "status": step_status,
            "output": "\n".join(summary_lines),
            "static_results": static_results,
            "sandbox_execution": exec_result,
        }

    @classmethod
    async def run_review_agent(
        cls,
        task_prompt: str,
        generated_context: str,
        preferred_provider: str = "auto",
    ) -> Dict[str, Any]:
        """REVIEW AGENT: Inspects generated code/diffs for correctness, security, and requirements."""
        sys_prompt = (
            "You are the Orion Code Review Agent. Inspect the proposed solution for security vulnerabilities, "
            "edge cases, error handling, and alignment with requirements. Be concise (4-6 bullet points)."
        )
        text, provider, err = await AIService.generate_text(
            prompt=f"Task: {task_prompt}\n\nArtifacts to review:\n{generated_context[:4000]}",
            system_prompt=sys_prompt,
            preferred_provider=preferred_provider,
            temperature=0.1,
            timeout_seconds=20.0,
        )
        if not text:
            return {
                "status": "FAILED",
                "review": f"Code Review Agent could not complete AI inspection: {err}",
            }
        return {"status": "COMPLETED", "provider": provider, "review": text}

    @classmethod
    async def run_docs_agent(
        cls,
        task_prompt: str,
        generated_context: str,
        preferred_provider: str = "auto",
    ) -> Dict[str, Any]:
        """DOCUMENTATION AGENT: Produces accurate technical documentation for implementation decisions."""
        sys_prompt = (
            "You are the Orion Documentation Agent. Produce concise Markdown documentation covering "
            "architecture notes, usage instructions, and key design decisions."
        )
        text, provider, err = await AIService.generate_text(
            prompt=f"Task: {task_prompt}\n\nImplementation Context:\n{generated_context[:4000]}",
            system_prompt=sys_prompt,
            preferred_provider=preferred_provider,
            temperature=0.2,
            timeout_seconds=20.0,
        )
        if not text:
            return {
                "status": "FAILED",
                "docs": f"Documentation Agent could not complete generation: {err}",
            }
        return {"status": "COMPLETED", "provider": provider, "docs": text}

    @classmethod
    async def stream_orchestration(
        cls,
        user_id: int,
        prompt: str,
        project_id: Optional[int] = None,
        double_verify: bool = False,
    ) -> AsyncGenerator[str, None]:
        """
        Central Multi-Agent Orchestrator with own DB session lifecycle, genuine planning,
        status transitions, timings, retries, and honest failure reporting.
        """
        db = SessionLocal()
        task: Optional[AgentTask] = None
        try:
            user = db.query(User).filter(User.id == user_id).first()
            if not user:
                yield f"data: {json.dumps({'event': 'error', 'error': 'Authenticated user not found.'})}\n\n"
                yield "data: [DONE]\n\n"
                return

            project, proj_dir = ProjectWorkspaceService.resolve_user_project(db, user, project_id)
            agent_cfg = cls.get_or_create_settings(db, user.id)
            memory_block = ContextManager.build_context_prompt_block(db, user.id, project_id=project.id, query=prompt)
            project_tree = ProjectWorkspaceService.build_tree(proj_dir)

            task = AgentTask(
                user_id=user.id,
                project_id=project.id,
                title=prompt.strip()[:80],
                prompt=prompt,
                status="PLANNING",
                double_verify_enabled=1 if double_verify else 0,
                orchestrator_summary="Planner Agent analyzing requirements and project structure...",
            )
            db.add(task)
            db.commit()
            db.refresh(task)

            yield f"data: {json.dumps({'event': 'orchestrator_start', 'task_id': task.id, 'project_id': project.id, 'project_name': project.name, 'status': 'PLANNING', 'summary': task.orchestrator_summary})}\n\n"

            # 1. Planner Agent
            t0 = time.time()
            plan_step = AgentExecutionStep(
                task_id=task.id,
                agent_name="Planner Agent",
                status="PLANNING",
                task_description="Analyzing task complexity, project tree, and agent delegation plan",
            )
            db.add(plan_step)
            db.commit()
            yield f"data: {json.dumps({'event': 'agent_step', 'step_id': plan_step.id, 'agent_name': 'Planner Agent', 'status': 'PLANNING', 'desc': plan_step.task_description})}\n\n"

            pref_prov = agent_cfg.preferred_provider or "auto"
            plan = await cls.run_planner_agent(prompt, project_tree, memory_block, preferred_provider=pref_prov)
            plan_step.status = "COMPLETED"
            plan_step.duration_ms = int((time.time() - t0) * 1000)
            plan_step.output_text = (
                f"**Complexity:** {plan['complexity'].upper()}\n"
                f"**Target File:** `{plan.get('target_file') or 'N/A'}`\n"
                f"**Delegated Agents:** {', '.join(plan['agents'])}\n\n"
                f"{plan['summary']}"
            )
            task.complexity = plan["complexity"]
            task.plan_json = json.dumps(plan)
            task.status = "RUNNING"
            db.commit()

            yield f"data: {json.dumps({'event': 'agent_step', 'step_id': plan_step.id, 'agent_name': 'Planner Agent', 'status': 'COMPLETED', 'output': plan_step.output_text, 'duration_ms': plan_step.duration_ms, 'plan': plan})}\n\n"

            # 2. Execute selected agents in order
            target_file = plan.get("target_file")
            collected_artifacts: List[str] = []
            any_failed = False
            needs_attention = False

            for agent_name in plan["agents"]:
                step_t0 = time.time()
                desc_map = {
                    "Debugging Agent": "Inspecting stacktrace, AST syntax, and isolating root cause",
                    "Coding Agent": f"Generating targeted implementation & diff for `{target_file or 'project'}`",
                    "Testing Agent": "Running static syntax checks & sandbox verification",
                    "Review Agent": "Auditing generated changes for security, edge cases & spec compliance",
                    "Documentation Agent": "Writing technical documentation & architectural decision summary",
                }
                step = AgentExecutionStep(
                    task_id=task.id,
                    agent_name=agent_name,
                    status="RUNNING",
                    task_description=desc_map.get(agent_name, f"Executing {agent_name}"),
                )
                db.add(step)
                db.commit()
                yield f"data: {json.dumps({'event': 'agent_step', 'step_id': step.id, 'agent_name': agent_name, 'status': 'RUNNING', 'desc': step.task_description})}\n\n"

                res: Dict[str, Any] = {"status": "FAILED", "output": "Unknown agent"}
                retries = 0
                for attempt in range(2):  # Max 1 retry on transient failure
                    try:
                        if agent_name == "Debugging Agent":
                            res = await cls.run_debugger_agent(prompt, proj_dir, target_file)
                            out = res.get("explanation", "")
                            diff = res.get("diff", "")
                        elif agent_name == "Coding Agent":
                            allow_auto_write = bool(agent_cfg.allow_file_modification) and not bool(agent_cfg.require_confirmation_changes)
                            res = await cls.run_coder_agent(prompt, proj_dir, target_file, memory_block, allow_write=allow_auto_write, preferred_provider=pref_prov)
                            out = res.get("explanation", "")
                            if not res.get("applied") and res.get("diff"):
                                out += "\n\n> *Confirmation required before writing changes to disk (see diff below).*"
                            diff = res.get("diff", "")
                        elif agent_name == "Testing Agent":
                            res = await cls.run_tester_agent(prompt, proj_dir, target_file, allow_exec=bool(agent_cfg.allow_command_execution))
                            out = res.get("output", "")
                            diff = ""
                        elif agent_name == "Review Agent":
                            res = await cls.run_review_agent(prompt, "\n\n".join(collected_artifacts) or prompt, preferred_provider=pref_prov)
                            out = res.get("review", "")
                            diff = ""
                        elif agent_name == "Documentation Agent":
                            res = await cls.run_docs_agent(prompt, "\n\n".join(collected_artifacts) or prompt, preferred_provider=pref_prov)
                            out = res.get("docs", "")
                            diff = ""
                        else:
                            out, diff = "", ""

                        if res.get("status") != "FAILED":
                            break
                        retries += 1
                    except Exception as exc:
                        retries += 1
                        res = {"status": "FAILED"}
                        out = f"Agent execution error: {exc}"
                        diff = ""

                step.status = res.get("status", "COMPLETED")
                step.output_text = out
                step.diff_content = diff or None
                step.retry_count = max(0, retries - 1) if step.status == "FAILED" else retries
                step.duration_ms = int((time.time() - step_t0) * 1000)
                db.commit()

                if step.status == "FAILED":
                    any_failed = True
                elif step.status == "REQUIRES_ATTENTION":
                    needs_attention = True

                if out:
                    collected_artifacts.append(f"### {agent_name}\n{out}")
                if diff:
                    collected_artifacts.append(f"```diff\n{diff[:3000]}\n```")

                yield f"data: {json.dumps({'event': 'agent_step', 'step_id': step.id, 'agent_name': agent_name, 'status': step.status, 'output': out, 'diff': diff, 'duration_ms': step.duration_ms})}\n\n"

            # 3. Optional Double-Engine Verification
            verification_data = None
            if double_verify and collected_artifacts:
                verification_data = await AIService.verify_with_second_engine(
                    user_prompt=prompt,
                    primary_response="\n\n".join(collected_artifacts),
                    primary_provider="gemini" if settings.GEMINI_API_KEY else "openai",
                )
                task.verification_status = str(verification_data.get("status"))
                task.verification_notes = str(verification_data.get("notes"))

            if any_failed:
                task.status = "FAILED"
                task.orchestrator_summary = "Orchestration finished with one or more failed agent steps. Inspect step logs for details."
            elif needs_attention:
                task.status = "REQUIRES_ATTENTION"
                task.orchestrator_summary = "Orchestration completed core analysis; runtime execution or confirmation requires user attention."
            else:
                task.status = "COMPLETED"
                task.orchestrator_summary = f"Multi-agent workflow completed ({len(plan['agents'])} specialized agents executed)."

            db.commit()
            yield f"data: {json.dumps({'event': 'complete', 'task_id': task.id, 'status': task.status, 'summary': task.orchestrator_summary, 'verification': verification_data})}\n\n"
            yield "data: [DONE]\n\n"

        except Exception as exc:
            logger.exception("Orchestrator fatal error: %s", exc)
            if task is not None:
                try:
                    task.status = "FAILED"
                    task.orchestrator_summary = f"Orchestration aborted: {exc}"
                    db.commit()
                except Exception:
                    pass
            yield f"data: {json.dumps({'event': 'error', 'error': str(exc)})}\n\n"
            yield "data: [DONE]\n\n"
        finally:
            db.close()
