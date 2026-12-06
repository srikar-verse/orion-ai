import datetime
import io
import os
import re
import shutil
import zipfile
from typing import Dict, Any, List, Optional, Tuple
from sqlalchemy.orm import Session
from app.core.config import settings
from app.models.models import Project, User

STARTER_TEMPLATES = {
    "python": {
        "main.py": (
            'def greet(name: str) -> str:\n'
            '    return f"Hello from {name} on Orion AI!"\n\n'
            'if __name__ == "__main__":\n'
            '    print(greet("Orion Developer"))\n'
        ),
        "test_main.py": (
            'from main import greet\n\n'
            'def test_greet():\n'
            '    assert "Orion" in greet("Orion")\n'
        ),
        "README.md": "# {name}\n\n{description}\n",
    },
    "javascript": {
        "package.json": (
            '{{\n  "name": "orion-node-app",\n  "version": "1.0.0",\n  "main": "index.js",\n'
            '  "scripts": {{\n    "start": "node index.js",\n    "check": "node --check index.js"\n  }}\n}}\n'
        ),
        "index.js": (
            'function greet(name) {{\n'
            '  return `Hello from ${{name}} on Orion AI!`;\n'
            '}}\n\n'
            'console.log(greet("Orion Developer"));\n'
        ),
        "README.md": "# {name}\n\n{description}\n",
    },
    "typescript": {
        "index.ts": (
            'export function greet(name: string): string {{\n'
            '  return `Hello from ${{name}} on Orion AI!`;\n'
            '}}\n\n'
            'console.log(greet("Orion Developer"));\n'
        ),
        "README.md": "# {name}\n\n{description}\n",
    },
    "html": {
        "index.html": (
            '<!DOCTYPE html>\n<html lang="en">\n<head>\n  <meta charset="UTF-8" />\n'
            '  <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n'
            '  <title>{name}</title>\n  <link rel="stylesheet" href="style.css" />\n'
            '</head>\n<body>\n  <main class="card">\n    <h1>{name}</h1>\n    <p>{description}</p>\n'
            '    <button id="ping-btn">Test Interactive JS</button>\n    <p id="status"></p>\n'
            '  </main>\n  <script src="script.js"></script>\n</body>\n</html>\n'
        ),
        "style.css": (
            "body {{ font-family: system-ui, sans-serif; padding: 2rem; background: #0d1117; color: #e6edf3; }}\n"
            ".card {{ max-width: 540px; margin: 2rem auto; padding: 1.5rem; background: #161b22; border: 1px solid #30363d; border-radius: 12px; }}\n"
            "button {{ margin-top: 1rem; padding: 0.5rem 1rem; border-radius: 8px; border: none; background: #2563eb; color: #fff; cursor: pointer; }}\n"
        ),
        "script.js": (
            'document.getElementById("ping-btn")?.addEventListener("click", () => {{\n'
            '  const el = document.getElementById("status");\n'
            '  if (el) el.textContent = "JavaScript executed cleanly at " + new Date().toLocaleTimeString();\n'
            '}});\n'
        ),
    },
    "c": {
        "main.c": (
            '#include <stdio.h>\n\nint main(void) {{\n'
            '    printf("Hello from C in Orion IDE!\\n");\n'
            '    return 0;\n}}\n'
        ),
    },
    "cpp": {
        "main.cpp": (
            '#include <iostream>\n\nint main() {{\n'
            '    std::cout << "Hello from C++ in Orion IDE!" << std::endl;\n'
            '    return 0;\n}}\n'
        ),
    },
    "java": {
        "Main.java": (
            'public class Main {{\n'
            '    public static void main(String[] args) {{\n'
            '        System.out.println("Hello from Java in Orion IDE!");\n'
            '    }}\n}}\n'
        ),
    },
    "go": {
        "main.go": (
            'package main\n\nimport "fmt"\n\nfunc main() {{\n'
            '    fmt.Println("Hello from Go in Orion IDE!")\n'
            '}}\n'
        ),
    },
}


def slugify(text: str) -> str:
    s = re.sub(r"[^a-zA-Z0-9_-]+", "-", text.strip().lower()).strip("-")
    return s[:60] or "project"


def safe_resolve_within(base_dir: str, target_path: str) -> str:
    """Resolve target_path strictly within base_dir using os.path.commonpath."""
    base_abs = os.path.abspath(base_dir)
    if not target_path or target_path.strip() in (".", "./", "/"):
        return base_abs
    clean_rel = target_path.strip().lstrip("/\\")
    candidate = os.path.abspath(os.path.join(base_abs, clean_rel))
    try:
        common = os.path.commonpath([base_abs, candidate])
    except ValueError as exc:
        raise ValueError(f"Access denied: invalid path '{target_path}'.") from exc
    if common != base_abs:
        raise ValueError(f"Access denied: path '{target_path}' escapes the project workspace.")
    return candidate


class ProjectWorkspaceService:
    IGNORED_DIRS = {
        ".git", "node_modules", ".next", "venv", "__pycache__",
        "dist", "build", ".pytest_cache", ".orion_backups"
    }

    @classmethod
    def get_user_root(cls, user_id: int) -> str:
        root = os.path.join(settings.WORKSPACES_ROOT, f"user_{user_id}")
        os.makedirs(root, exist_ok=True)
        return root

    @classmethod
    def get_project_dir(cls, project: Project) -> str:
        user_root = cls.get_user_root(project.user_id)
        proj_dir = safe_resolve_within(user_root, f"project_{project.id}")
        os.makedirs(proj_dir, exist_ok=True)
        return proj_dir

    @classmethod
    def get_or_create_default_project(cls, db: Session, user: User) -> Project:
        project = (
            db.query(Project)
            .filter(Project.user_id == user.id)
            .order_by(Project.updated_at.desc())
            .first()
        )
        if not project:
            project = cls.create_project(
                db=db,
                user=user,
                name="Default Workspace",
                description="Primary Orion AI development workspace",
                language="python",
                initialize_starter=True,
            )
        else:
            cls.get_project_dir(project)
        return project

    @classmethod
    def resolve_user_project(cls, db: Session, user: User, project_id: Optional[int] = None) -> Tuple[Project, str]:
        if project_id is not None:
            project = db.query(Project).filter(Project.id == project_id, Project.user_id == user.id).first()
            if not project:
                raise LookupError(f"Project {project_id} not found for this user.")
        else:
            project = cls.get_or_create_default_project(db, user)
        proj_dir = cls.get_project_dir(project)
        return project, proj_dir

    @classmethod
    def create_project(
        cls,
        db: Session,
        user: User,
        name: str,
        description: str = "",
        language: str = "python",
        framework: Optional[str] = None,
        initialize_starter: bool = True,
    ) -> Project:
        slug = slugify(name)
        project = Project(
            user_id=user.id,
            name=name.strip(),
            slug=slug,
            path=slug,
            description=description or "",
            language=(language or "python").lower(),
            framework=framework,
            is_active=1,
        )
        db.add(project)
        db.commit()
        db.refresh(project)

        proj_dir = cls.get_project_dir(project)
        if initialize_starter:
            lang_key = (language or "python").lower()
            tpl = STARTER_TEMPLATES.get(lang_key, STARTER_TEMPLATES["python"])
            for rel_name, content in tpl.items():
                fp = safe_resolve_within(proj_dir, rel_name)
                if not os.path.exists(fp):
                    rendered = content.format(
                        name=project.name,
                        description=project.description or "Built with Orion AI",
                    )
                    with open(fp, "w", encoding="utf-8") as f:
                        f.write(rendered)
        return project

    @classmethod
    def delete_project(cls, db: Session, user: User, project_id: int) -> None:
        project = db.query(Project).filter(Project.id == project_id, Project.user_id == user.id).first()
        if not project:
            raise LookupError("Project not found.")
        proj_dir = cls.get_project_dir(project)
        db.delete(project)
        db.commit()
        if os.path.isdir(proj_dir):
            shutil.rmtree(proj_dir, ignore_errors=True)

    @classmethod
    def build_tree(cls, proj_dir: str) -> List[Dict[str, Any]]:
        entries: List[Dict[str, Any]] = []
        for root, dirs, files in os.walk(proj_dir):
            dirs[:] = sorted([d for d in dirs if d not in cls.IGNORED_DIRS])
            rel_dir = os.path.relpath(root, proj_dir).replace("\\", "/")
            if rel_dir != ".":
                entries.append({
                    "path": rel_dir,
                    "name": os.path.basename(root),
                    "is_dir": True,
                    "file_count": len(files),
                })
            for fname in sorted(files):
                full_p = os.path.join(root, fname)
                rel_p = os.path.relpath(full_p, proj_dir).replace("\\", "/")
                try:
                    size = os.path.getsize(full_p)
                    lines = 0
                    if size < 500_000:
                        with open(full_p, "r", encoding="utf-8", errors="ignore") as f:
                            lines = sum(1 for _ in f)
                except Exception:
                    size, lines = 0, 0
                entries.append({
                    "path": rel_p,
                    "name": fname,
                    "ext": os.path.splitext(fname)[1].lower(),
                    "size": size,
                    "lines": lines,
                    "is_dir": False,
                })
        return entries[:500]

    @classmethod
    def search_files(cls, proj_dir: str, query: str) -> List[Dict[str, Any]]:
        q = (query or "").strip().lower()
        if not q:
            return []
        matches: List[Dict[str, Any]] = []
        for root, dirs, files in os.walk(proj_dir):
            dirs[:] = [d for d in dirs if d not in cls.IGNORED_DIRS]
            for fname in files:
                full_p = os.path.join(root, fname)
                rel_p = os.path.relpath(full_p, proj_dir).replace("\\", "/")
                name_hit = q in rel_p.lower()
                line_hits: List[Dict[str, Any]] = []
                try:
                    if os.path.getsize(full_p) < 300_000:
                        with open(full_p, "r", encoding="utf-8", errors="ignore") as f:
                            for idx, line in enumerate(f, start=1):
                                if q in line.lower():
                                    line_hits.append({"line": idx, "text": line.strip()[:160]})
                                    if len(line_hits) >= 5:
                                        break
                except Exception:
                    pass
                if name_hit or line_hits:
                    matches.append({"path": rel_p, "name_match": name_hit, "matches": line_hits})
                if len(matches) >= 50:
                    return matches
        return matches

    @classmethod
    def touch_project(cls, db: Session, project: Project) -> None:
        project.updated_at = datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None)
        db.commit()

    @classmethod
    def import_zip_bytes(cls, proj_dir: str, zip_bytes: bytes, max_files: int = 200) -> List[str]:
        """Safely extract a project ZIP archive into proj_dir preventing ZipSlip traversal."""
        imported: List[str] = []
        with zipfile.ZipFile(io.BytesIO(zip_bytes), "r") as zf:
            members = [m for m in zf.infolist() if not m.is_dir()]
            # Strip common single top-level root folder when archive wraps a directory
            parts_list = [m.filename.replace("\\", "/").strip("/").split("/") for m in members]
            strip_prefix = ""
            if parts_list and all(len(p) > 1 for p in parts_list) and len({p[0] for p in parts_list}) == 1:
                strip_prefix = parts_list[0][0] + "/"

            for info in members:
                if len(imported) >= max_files:
                    break
                if info.file_size > 2 * 1024 * 1024:
                    continue
                rel = info.filename.replace("\\", "/").lstrip("/")
                if strip_prefix and rel.startswith(strip_prefix):
                    rel = rel[len(strip_prefix):]
                if not rel:
                    continue
                segments = [s for s in rel.split("/") if s]
                if any(seg in cls.IGNORED_DIRS or seg in ("..", ".") for seg in segments):
                    continue
                target_abs = safe_resolve_within(proj_dir, rel)
                os.makedirs(os.path.dirname(target_abs), exist_ok=True)
                with zf.open(info, "r") as src, open(target_abs, "wb") as dst:
                    shutil.copyfileobj(src, dst)
                imported.append(rel)
        return imported
