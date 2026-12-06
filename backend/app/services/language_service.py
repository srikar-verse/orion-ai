import json
import os
import re
import shutil
import sys
from typing import Any, Dict, List, Optional

from app.core.config import settings

WORKSPACE_ROOT = settings.WORKSPACES_ROOT

# Canonical Language Registry: extension -> full IDE & execution metadata
EXTENSION_MAP: Dict[str, Dict[str, Any]] = {
    ".html": {
        "id": "html", "language": "HTML", "monaco": "html", "ecosystem": "Web Standard",
        "compiler": "browser", "icon": "html", "compiled": False, "previewable": True,
    },
    ".htm": {
        "id": "html", "language": "HTML", "monaco": "html", "ecosystem": "Web Standard",
        "compiler": "browser", "icon": "html", "compiled": False, "previewable": True,
    },
    ".css": {
        "id": "css", "language": "CSS", "monaco": "css", "ecosystem": "Web Standard",
        "compiler": "browser", "icon": "css", "compiled": False, "previewable": True,
    },
    ".js": {
        "id": "javascript", "language": "JavaScript", "monaco": "javascript", "ecosystem": "Node.js / Browser",
        "compiler": "node", "icon": "js", "compiled": False, "previewable": False,
    },
    ".mjs": {
        "id": "javascript", "language": "JavaScript", "monaco": "javascript", "ecosystem": "Node.js ESM",
        "compiler": "node", "icon": "js", "compiled": False, "previewable": False,
    },
    ".cjs": {
        "id": "javascript", "language": "JavaScript", "monaco": "javascript", "ecosystem": "Node.js CommonJS",
        "compiler": "node", "icon": "js", "compiled": False, "previewable": False,
    },
    ".jsx": {
        "id": "jsx", "language": "JSX", "monaco": "javascript", "ecosystem": "React / JavaScript",
        "compiler": "node", "icon": "react", "compiled": False, "previewable": False,
    },
    ".ts": {
        "id": "typescript", "language": "TypeScript", "monaco": "typescript", "ecosystem": "TypeScript / Node.js",
        "compiler": "tsc", "icon": "ts", "compiled": True, "previewable": False,
    },
    ".tsx": {
        "id": "tsx", "language": "TSX", "monaco": "typescript", "ecosystem": "React / TypeScript",
        "compiler": "tsc", "icon": "react", "compiled": True, "previewable": False,
    },
    ".json": {
        "id": "json", "language": "JSON", "monaco": "json", "ecosystem": "Data Interchange",
        "compiler": "none", "icon": "json", "compiled": False, "previewable": False,
    },
    ".py": {
        "id": "python", "language": "Python", "monaco": "python", "ecosystem": "Python / pip",
        "compiler": "python", "icon": "python", "compiled": False, "previewable": False,
    },
    ".pyw": {
        "id": "python", "language": "Python", "monaco": "python", "ecosystem": "Python / pip",
        "compiler": "python", "icon": "python", "compiled": False, "previewable": False,
    },
    ".c": {
        "id": "c", "language": "C", "monaco": "c", "ecosystem": "GCC / Clang",
        "compiler": "gcc", "icon": "c", "compiled": True, "previewable": False,
    },
    ".h": {
        "id": "c", "language": "C/C++ Header", "monaco": "c", "ecosystem": "GCC / CMake",
        "compiler": "gcc", "icon": "c", "compiled": False, "previewable": False,
    },
    ".cpp": {
        "id": "cpp", "language": "C++", "monaco": "cpp", "ecosystem": "G++ / CMake",
        "compiler": "g++", "icon": "cpp", "compiled": True, "previewable": False,
    },
    ".cc": {
        "id": "cpp", "language": "C++", "monaco": "cpp", "ecosystem": "G++ / CMake",
        "compiler": "g++", "icon": "cpp", "compiled": True, "previewable": False,
    },
    ".cxx": {
        "id": "cpp", "language": "C++", "monaco": "cpp", "ecosystem": "G++ / CMake",
        "compiler": "g++", "icon": "cpp", "compiled": True, "previewable": False,
    },
    ".hpp": {
        "id": "cpp", "language": "C++ Header", "monaco": "cpp", "ecosystem": "G++ / CMake",
        "compiler": "g++", "icon": "cpp", "compiled": False, "previewable": False,
    },
    ".java": {
        "id": "java", "language": "Java", "monaco": "java", "ecosystem": "JDK / javac",
        "compiler": "javac", "icon": "java", "compiled": True, "previewable": False,
    },
    ".cs": {
        "id": "csharp", "language": "C#", "monaco": "csharp", "ecosystem": ".NET SDK",
        "compiler": "dotnet", "icon": "csharp", "compiled": True, "previewable": False,
    },
    ".go": {
        "id": "go", "language": "Go", "monaco": "go", "ecosystem": "Go Toolchain",
        "compiler": "go", "icon": "go", "compiled": True, "previewable": False,
    },
    ".rs": {
        "id": "rust", "language": "Rust", "monaco": "rust", "ecosystem": "rustc / Cargo",
        "compiler": "rustc", "icon": "rust", "compiled": True, "previewable": False,
    },
    ".php": {
        "id": "php", "language": "PHP", "monaco": "php", "ecosystem": "PHP CLI",
        "compiler": "php", "icon": "php", "compiled": False, "previewable": False,
    },
    ".rb": {
        "id": "ruby", "language": "Ruby", "monaco": "ruby", "ecosystem": "Ruby MRI",
        "compiler": "ruby", "icon": "ruby", "compiled": False, "previewable": False,
    },
    ".sql": {
        "id": "sql", "language": "SQL", "monaco": "sql", "ecosystem": "SQLite / Relational DB",
        "compiler": "sqlite", "icon": "sql", "compiled": False, "previewable": False,
    },
    ".md": {
        "id": "markdown", "language": "Markdown", "monaco": "markdown", "ecosystem": "Documentation",
        "compiler": "none", "icon": "md", "compiled": False, "previewable": False,
    },
    ".yml": {
        "id": "yaml", "language": "YAML", "monaco": "yaml", "ecosystem": "Config",
        "compiler": "none", "icon": "config", "compiled": False, "previewable": False,
    },
    ".yaml": {
        "id": "yaml", "language": "YAML", "monaco": "yaml", "ecosystem": "Config",
        "compiler": "none", "icon": "config", "compiled": False, "previewable": False,
    },
    ".sh": {
        "id": "shell", "language": "Shell", "monaco": "shell", "ecosystem": "POSIX Shell",
        "compiler": "none", "icon": "shell", "compiled": False, "previewable": False,
    },
}

SPECIAL_FILENAMES: Dict[str, Dict[str, Any]] = {
    "dockerfile": {
        "id": "dockerfile", "language": "Dockerfile", "monaco": "dockerfile", "ecosystem": "Docker",
        "compiler": "docker", "icon": "docker", "compiled": False, "previewable": False,
    },
    "makefile": {
        "id": "makefile", "language": "Makefile", "monaco": "plaintext", "ecosystem": "GNU Make",
        "compiler": "none", "icon": "config", "compiled": False, "previewable": False,
    },
    ".gitignore": {
        "id": "plaintext", "language": "Git Ignore", "monaco": "plaintext", "ecosystem": "Git",
        "compiler": "none", "icon": "config", "compiled": False, "previewable": False,
    },
    ".env": {
        "id": "ini", "language": "Environment", "monaco": "ini", "ecosystem": "Config",
        "compiler": "none", "icon": "config", "compiled": False, "previewable": False,
    },
    ".env.example": {
        "id": "ini", "language": "Environment", "monaco": "ini", "ecosystem": "Config",
        "compiler": "none", "icon": "config", "compiled": False, "previewable": False,
    },
}

LANGUAGE_ID_MAP: Dict[str, Dict[str, Any]] = {
    meta["id"]: meta for meta in EXTENSION_MAP.values()
}

FRAMEWORK_SIGNATURES = {
    "package.json": ["Node.js / npm"],
    "tsconfig.json": ["TypeScript"],
    "requirements.txt": ["Python / pip"],
    "pyproject.toml": ["Python Modern Packaging"],
    "pom.xml": ["Java Maven"],
    "build.gradle": ["Java Gradle"],
    "go.mod": ["Go Modules"],
    "Cargo.toml": ["Rust Cargo"],
    "composer.json": ["PHP Composer"],
    "Gemfile": ["Ruby Bundler"],
    "CMakeLists.txt": ["C/C++ CMake"],
    "Makefile": ["GNU Make"],
}


def resolve_executable(cmd: str, project_dir: Optional[str] = None) -> Optional[str]:
    """Find a real executable path cleanly across project-local bins, active Python venv, and PATH."""
    if cmd == "python":
        # Prefer active Python interpreter (e.g., backend/venv) if Python exists
        if sys.executable and os.path.isfile(sys.executable):
            return sys.executable
        return shutil.which("python") or shutil.which("python3")

    if cmd == "tsc" and project_dir:
        for candidate in (
            os.path.join(project_dir, "node_modules", ".bin", "tsc.cmd"),
            os.path.join(project_dir, "node_modules", ".bin", "tsc"),
        ):
            if os.path.isfile(candidate):
                return candidate

    if os.name == "nt":
        for ext_name in (f"{cmd}.cmd", f"{cmd}.exe", cmd):
            found = shutil.which(ext_name)
            if found:
                return found
    return shutil.which(cmd)


class LanguageService:
    @classmethod
    def detect_language_from_content(cls, content: str) -> Optional[Dict[str, Any]]:
        """Heuristic content-based language detector used when a file has no extension."""
        sample = (content or "").strip()
        if not sample:
            return None

        first_line = sample.splitlines()[0].strip().lower()
        # Shebang check
        if first_line.startswith("#!"):
            if "python" in first_line:
                return {**EXTENSION_MAP[".py"], "detected_by": "content_shebang"}
            if "node" in first_line:
                return {**EXTENSION_MAP[".js"], "detected_by": "content_shebang"}
            if "php" in first_line:
                return {**EXTENSION_MAP[".php"], "detected_by": "content_shebang"}
            if "ruby" in first_line:
                return {**EXTENSION_MAP[".rb"], "detected_by": "content_shebang"}
            if "bash" in first_line or "/sh" in first_line:
                return {**EXTENSION_MAP[".sh"], "detected_by": "content_shebang"}

        # JSON
        if (sample.startswith("{") and sample.endswith("}")) or (sample.startswith("[") and sample.endswith("]")):
            try:
                json.loads(sample)
                return {**EXTENSION_MAP[".json"], "detected_by": "content_json"}
            except Exception:
                pass

        # HTML
        if re.search(r"<!doctype\s+html|<html[\s>]|<head[\s>]|<body[\s>]", sample, re.IGNORECASE):
            return {**EXTENSION_MAP[".html"], "detected_by": "content_heuristic"}

        # PHP
        if "<?php" in sample:
            return {**EXTENSION_MAP[".php"], "detected_by": "content_heuristic"}

        # Rust
        if re.search(r"\bfn\s+main\s*\(|\blet\s+mut\b|\bprintln!\s*\(", sample):
            return {**EXTENSION_MAP[".rs"], "detected_by": "content_heuristic"}

        # Go
        if re.search(r"^package\s+\w+", sample, re.MULTILINE) and re.search(r"\bfunc\s+main\s*\(|\bfmt\.\w+", sample):
            return {**EXTENSION_MAP[".go"], "detected_by": "content_heuristic"}

        # Java
        if re.search(r"\bpublic\s+class\s+\w+|public\s+static\s+void\s+main\s*\(|System\.out\.println", sample):
            return {**EXTENSION_MAP[".java"], "detected_by": "content_heuristic"}

        # C#
        if re.search(r"\busing\s+System\s*;|Console\.WriteLine\s*\(|\bnamespace\s+\w+", sample):
            return {**EXTENSION_MAP[".cs"], "detected_by": "content_heuristic"}

        # C++ vs C
        if re.search(r"#include\s*<(iostream|vector|string|algorithm|bits/stdc\+\+\.h)>|std::cout|using\s+namespace\s+std", sample):
            return {**EXTENSION_MAP[".cpp"], "detected_by": "content_heuristic"}
        if re.search(r"#include\s*<stdio\.h>|#include\s*<stdlib\.h>|\bprintf\s*\(", sample):
            return {**EXTENSION_MAP[".c"], "detected_by": "content_heuristic"}

        # SQL
        if re.search(r"^\s*(SELECT|CREATE\s+TABLE|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM)\b", sample, re.IGNORECASE | re.MULTILINE):
            return {**EXTENSION_MAP[".sql"], "detected_by": "content_heuristic"}

        # Python
        if re.search(r"^\s*def\s+\w+\s*\(.*\)\s*:|^\s*class\s+\w+.*:\s*$|if\s+__name__\s*==\s*['\"]__main__['\"]", sample, re.MULTILINE):
            return {**EXTENSION_MAP[".py"], "detected_by": "content_heuristic"}

        # TypeScript / TSX
        if re.search(r"\b(interface|type)\s+\w+\s*[={]|:\s*(string|number|boolean|unknown|any)\b", sample):
            if re.search(r"<\w+[^>]*>", sample) and "React" in sample:
                return {**EXTENSION_MAP[".tsx"], "detected_by": "content_heuristic"}
            return {**EXTENSION_MAP[".ts"], "detected_by": "content_heuristic"}

        # JavaScript
        if re.search(r"\b(console\.log|module\.exports|document\.querySelector|const\s+\w+\s*=|let\s+\w+\s*=|=>)", sample):
            return {**EXTENSION_MAP[".js"], "detected_by": "content_heuristic"}

        # Ruby
        if re.search(r"^\s*puts\s+|\bdef\s+\w+.*\n[\s\S]*\bend\b", sample, re.MULTILINE):
            return {**EXTENSION_MAP[".rb"], "detected_by": "content_heuristic"}

        # CSS
        if re.search(r"^[.#@]?[a-zA-Z0-9_-]+\s*\{[^}]*:[^}]*\}", sample, re.MULTILINE):
            return {**EXTENSION_MAP[".css"], "detected_by": "content_heuristic"}

        return None

    @classmethod
    def inspect_file_language(cls, file_path: str, content: Optional[str] = None) -> Dict[str, Any]:
        """Resolve full language metadata by filename, extension, or content fallback."""
        base_name = os.path.basename(file_path or "").lower()
        if base_name in SPECIAL_FILENAMES:
            return {**SPECIAL_FILENAMES[base_name], "detected_by": "filename"}

        ext = os.path.splitext(base_name)[1].lower()
        if ext in EXTENSION_MAP:
            return {**EXTENSION_MAP[ext], "detected_by": "extension"}

        if content:
            detected = cls.detect_language_from_content(content)
            if detected:
                return detected

        return {
            "id": "plaintext", "language": "Plain Text", "monaco": "plaintext", "ecosystem": "Generic File",
            "compiler": "none", "icon": "text", "compiled": False, "previewable": False, "detected_by": "fallback",
        }

    @classmethod
    def inspect_by_language_id(cls, lang_id_or_name: str) -> Optional[Dict[str, Any]]:
        key = (lang_id_or_name or "").strip().lower()
        if key in LANGUAGE_ID_MAP:
            return {**LANGUAGE_ID_MAP[key], "detected_by": "explicit"}
        for meta in EXTENSION_MAP.values():
            if meta["language"].lower() == key or meta["id"] == key:
                return {**meta, "detected_by": "explicit"}
        aliases = {"c++": "cpp", "c#": "csharp", "py": "python", "js": "javascript", "ts": "typescript"}
        mapped = aliases.get(key)
        if mapped and mapped in LANGUAGE_ID_MAP:
            return {**LANGUAGE_ID_MAP[mapped], "detected_by": "explicit"}
        return None

    @classmethod
    def detect_system_tools(cls, project_dir: Optional[str] = None) -> Dict[str, Any]:
        """Detect real compiler/runtime paths on this machine (never fabricates availability)."""
        tools_to_check = [
            "python", "node", "npm", "npx", "tsc", "gcc", "g++",
            "javac", "java", "go", "rustc", "cargo", "php", "ruby",
            "dotnet", "sqlite3", "docker", "git",
        ]
        paths: Dict[str, Optional[str]] = {}
        booleans: Dict[str, bool] = {}
        for tool in tools_to_check:
            resolved = resolve_executable(tool, project_dir=project_dir)
            paths[tool] = resolved
            booleans[tool] = resolved is not None

        # Python's stdlib sqlite3 works even without standalone sqlite3 binary
        booleans["sqlite_stdlib"] = True
        return {
            "available": booleans,
            "paths": paths,
        }

    @classmethod
    def read_package_json_scripts(cls, project_dir: str) -> Dict[str, str]:
        pkg_path = os.path.join(project_dir, "package.json")
        if not os.path.isfile(pkg_path):
            return {}
        try:
            with open(pkg_path, "r", encoding="utf-8", errors="replace") as f:
                data = json.load(f)
            scripts = data.get("scripts")
            if isinstance(scripts, dict):
                return {str(k): str(v) for k, v in scripts.items()}
        except Exception:
            pass
        return {}

    @classmethod
    def find_html_entry(cls, project_dir: str, active_file: Optional[str] = None) -> Optional[str]:
        if active_file and os.path.splitext(active_file)[1].lower() in (".html", ".htm"):
            return active_file.replace("\\", "/")

        candidates = ["index.html", "public/index.html", "src/index.html"]
        for c in candidates:
            if os.path.isfile(os.path.join(project_dir, c)):
                return c

        # Fallback: first html file in tree
        if os.path.isdir(project_dir):
            for root, dirs, files in os.walk(project_dir):
                dirs[:] = [d for d in dirs if d not in (".git", "node_modules", ".next", "venv", ".orion_backups")]
                for fname in sorted(files):
                    if fname.lower().endswith((".html", ".htm")):
                        rel = os.path.relpath(os.path.join(root, fname), project_dir).replace("\\", "/")
                        return rel
        return None

    @classmethod
    def analyze_project_run_config(cls, project_dir: str, active_file: Optional[str] = None) -> Dict[str, Any]:
        """Determine project structure, package scripts, entry points, and smart Run behavior."""
        tools_info = cls.detect_system_tools(project_dir=project_dir)
        tools = tools_info["available"]
        pkg_scripts = cls.read_package_json_scripts(project_dir)
        html_entry = cls.find_html_entry(project_dir, active_file)

        active_lang = cls.inspect_file_language(active_file or "") if active_file else None
        recommended_action = "none"
        recommended_label = "Select runnable file"
        supports_build = False

        if active_lang:
            lid = active_lang["id"]
            if lid == "html":
                recommended_action = "preview_html"
                recommended_label = f"Preview {os.path.basename(active_file)}"
            elif lid == "css":
                if html_entry:
                    recommended_action = "preview_html"
                    recommended_label = f"Preview via {html_entry}"
                else:
                    recommended_action = "info_only"
                    recommended_label = "No HTML entry found"
            elif lid in ("c", "cpp", "java", "go", "rust", "typescript", "tsx", "csharp"):
                recommended_action = "compile_and_run"
                recommended_label = f"Build & Run ({active_lang['language']})"
                supports_build = True
            elif lid in ("python", "javascript", "jsx", "php", "ruby", "sql"):
                recommended_action = "interpret"
                recommended_label = f"Run ({active_lang['language']})"
            elif active_file and os.path.basename(active_file) == "package.json" and pkg_scripts:
                recommended_action = "npm_script"
                first_script = next(iter(pkg_scripts.keys()))
                recommended_label = f"npm run {first_script}"
                supports_build = "build" in pkg_scripts

        return {
            "active_file": active_file,
            "active_language": active_lang,
            "html_entry": html_entry,
            "package_scripts": pkg_scripts,
            "recommended_action": recommended_action,
            "recommended_label": recommended_label,
            "supports_build": supports_build,
            "toolchain": tools,
            "toolchain_paths": tools_info["paths"],
        }

    @classmethod
    def scan_project_languages(cls, root_dir: Optional[str] = None) -> Dict[str, Any]:
        target_root = root_dir or WORKSPACE_ROOT
        lang_counts: Dict[str, int] = {}
        frameworks_found: List[str] = []

        if os.path.isdir(target_root):
            for root, dirs, files in os.walk(target_root):
                dirs[:] = [d for d in dirs if d not in (".git", "node_modules", ".next", "venv", "__pycache__", ".orion_backups")]
                for f in files:
                    if f in FRAMEWORK_SIGNATURES:
                        frameworks_found.extend(FRAMEWORK_SIGNATURES[f])
                    lang = cls.inspect_file_language(f)["language"]
                    if lang != "Plain Text":
                        lang_counts[lang] = lang_counts.get(lang, 0) + 1

        tools_info = cls.detect_system_tools(project_dir=target_root)
        return {
            "languages_detected": lang_counts,
            "frameworks_detected": sorted(set(frameworks_found)),
            "system_tools": tools_info["available"],
            "toolchain_paths": tools_info["paths"],
        }

    @classmethod
    def determine_execution_command(cls, file_path: str, content: Optional[str] = None) -> Dict[str, Any]:
        info = cls.inspect_file_language(file_path, content=content)
        lid = info["id"]
        clean_path = file_path.replace("\\", "/")

        cmd_map = {
            "python": f'python "{clean_path}"',
            "javascript": f'node "{clean_path}"',
            "jsx": f'node "{clean_path}"',
            "typescript": f'tsc "{clean_path}" && node ...',
            "tsx": f'tsc "{clean_path}" && node ...',
            "c": f'gcc "{clean_path}" -o <tmp>/program && <tmp>/program',
            "cpp": f'g++ "{clean_path}" -o <tmp>/program && <tmp>/program',
            "java": f'javac -d <tmp> "{clean_path}" && java -cp <tmp> <MainClass>',
            "go": f'go run "{clean_path}"',
            "rust": f'rustc "{clean_path}" -o <tmp>/program && <tmp>/program',
            "php": f'php "{clean_path}"',
            "ruby": f'ruby "{clean_path}"',
            "csharp": f'dotnet build / run',
            "sql": f'sqlite3 :memory: < "{clean_path}"',
        }

        if lid in cmd_map:
            return {
                "executable": True,
                "language": info["language"],
                "command": cmd_map[lid],
                "mode": "local_or_sandbox",
            }
        if info.get("previewable"):
            return {
                "executable": True,
                "language": info["language"],
                "command": "browser-preview",
                "mode": "html_preview",
            }
        return {
            "executable": False,
            "language": info["language"],
            "command": None,
            "mode": "static_check_only",
        }
