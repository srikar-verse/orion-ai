import os
import shutil
from typing import Dict, Any, Optional
from app.core.config import settings

WORKSPACE_ROOT = settings.WORKSPACES_ROOT

EXTENSION_MAP = {
    ".py": {"language": "Python", "ecosystem": "pip / venv", "compiler": "python"},
    ".c": {"language": "C", "ecosystem": "GCC / Clang", "compiler": "gcc"},
    ".cpp": {"language": "C++", "ecosystem": "GCC / CMake", "compiler": "g++"},
    ".cc": {"language": "C++", "ecosystem": "GCC / CMake", "compiler": "g++"},
    ".h": {"language": "C/C++ Header", "ecosystem": "GCC / CMake", "compiler": "gcc"},
    ".hpp": {"language": "C++ Header", "ecosystem": "GCC / CMake", "compiler": "g++"},
    ".java": {"language": "Java", "ecosystem": "Maven / Gradle", "compiler": "javac"},
    ".js": {"language": "JavaScript", "ecosystem": "Node.js / npm", "compiler": "node"},
    ".jsx": {"language": "JavaScript React", "ecosystem": "Node.js / npm", "compiler": "node"},
    ".ts": {"language": "TypeScript", "ecosystem": "Node.js / tsc", "compiler": "tsc"},
    ".tsx": {"language": "TypeScript React", "ecosystem": "Node.js / Next.js", "compiler": "tsc"},
    ".html": {"language": "HTML", "ecosystem": "Web Standard", "compiler": "browser"},
    ".css": {"language": "CSS", "ecosystem": "Web Standard", "compiler": "browser"},
    ".sql": {"language": "SQL", "ecosystem": "Database Engine", "compiler": "sqlite3"},
    ".json": {"language": "JSON", "ecosystem": "Data Interchange", "compiler": "none"},
    ".md": {"language": "Markdown", "ecosystem": "Documentation", "compiler": "none"},
}

FRAMEWORK_SIGNATURES = {
    "package.json": ["Node.js Ecosystem", "Next.js / React"],
    "requirements.txt": ["Python Ecosystem", "FastAPI / Pytest"],
    "pyproject.toml": ["Python Modern Packaging"],
    "pom.xml": ["Java Maven Build System"],
    "build.gradle": ["Java Gradle Build System"],
    "CMakeLists.txt": ["C/C++ CMake Build System"],
    "Makefile": ["GNU Make System"],
}


class LanguageService:
    @classmethod
    def detect_system_tools(cls) -> Dict[str, bool]:
        tools = ["python", "pip", "pytest", "node", "npm", "gcc", "g++", "javac", "docker", "git"]
        return {tool: shutil.which(tool) is not None for tool in tools}

    @classmethod
    def inspect_file_language(cls, file_path: str) -> Dict[str, Any]:
        ext = os.path.splitext(file_path)[1].lower()
        if ext in EXTENSION_MAP:
            return EXTENSION_MAP[ext]
        return {"language": "Plain Text", "ecosystem": "Generic File", "compiler": "none"}

    @classmethod
    def scan_project_languages(cls, root_dir: Optional[str] = None) -> Dict[str, Any]:
        target_root = root_dir or WORKSPACE_ROOT
        lang_counts: Dict[str, int] = {}
        frameworks_found = []

        if os.path.isdir(target_root):
            for root, dirs, files in os.walk(target_root):
                dirs[:] = [d for d in dirs if d not in (".git", "node_modules", ".next", "venv", "__pycache__", ".orion_backups")]
                for f in files:
                    if f in FRAMEWORK_SIGNATURES:
                        frameworks_found.extend(FRAMEWORK_SIGNATURES[f])
                    lang = cls.inspect_file_language(f)["language"]
                    if lang != "Plain Text":
                        lang_counts[lang] = lang_counts.get(lang, 0) + 1

        return {
            "languages_detected": lang_counts,
            "frameworks_detected": sorted(set(frameworks_found)),
            "system_tools": cls.detect_system_tools(),
        }

    @classmethod
    def determine_execution_command(cls, file_path: str) -> Dict[str, Any]:
        info = cls.inspect_file_language(file_path)
        lang = info["language"]
        clean_path = file_path.replace("\\", "/")

        cmd_map = {
            "Python": f'python "{clean_path}"',
            "JavaScript": f'node "{clean_path}"',
            "TypeScript": f'npx tsx "{clean_path}"',
            "C": f'gcc "{clean_path}" -o /tmp/a.out && /tmp/a.out',
            "C++": f'g++ "{clean_path}" -o /tmp/a.out && /tmp/a.out',
            "Java": f'javac "{clean_path}" && java Main',
            "SQL": f'sqlite3 :memory: < "{clean_path}"',
        }

        if lang in cmd_map:
            return {
                "executable": True,
                "language": lang,
                "command": cmd_map[lang],
                "mode": "sandbox_container",
            }
        return {
            "executable": False,
            "language": lang,
            "command": None,
            "mode": "static_check_only",
        }
