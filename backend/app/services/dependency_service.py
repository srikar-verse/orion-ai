import json
import os
import re
from typing import Dict, Any, List, Optional
from app.core.config import BACKEND_DIR, REPO_ROOT, settings

PACKAGE_NAME_PATTERN = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9._/@-]{0,99}$")


class DependencyService:
    @classmethod
    def get_python_requirements(cls, project_dir: Optional[str] = None) -> List[str]:
        candidates = []
        if project_dir:
            candidates.append(os.path.join(project_dir, "requirements.txt"))
        candidates.append(os.path.join(BACKEND_DIR, "requirements.txt"))

        target = next((p for p in candidates if os.path.isfile(p)), None)
        packages: List[str] = []
        if target:
            with open(target, "r", encoding="utf-8", errors="ignore") as f:
                for line in f:
                    s = line.strip()
                    if s and not s.startswith("#"):
                        pkg = re.split(r"[=<>~!\[]", s)[0].strip()
                        if pkg:
                            packages.append(pkg.lower())
        return packages

    @classmethod
    def get_node_dependencies(cls, project_dir: Optional[str] = None) -> Dict[str, Any]:
        candidates = []
        if project_dir:
            candidates.append(os.path.join(project_dir, "package.json"))
        candidates.append(os.path.join(REPO_ROOT, "frontend", "package.json"))

        target = next((p for p in candidates if os.path.isfile(p)), None)
        if target:
            try:
                with open(target, "r", encoding="utf-8") as f:
                    data = json.load(f)
                deps = list((data.get("dependencies") or {}).keys())
                dev_deps = list((data.get("devDependencies") or {}).keys())
                return {
                    "dependencies": deps,
                    "devDependencies": dev_deps,
                    "all": [d.lower() for d in deps + dev_deps],
                }
            except Exception:
                pass
        return {"dependencies": [], "devDependencies": [], "all": []}

    @classmethod
    def detect_missing_dependency(cls, error_log: str, project_dir: Optional[str] = None) -> Optional[Dict[str, Any]]:
        py_match = re.search(r"(?:ModuleNotFoundError|ImportError):\s+No module named ['\"]([^'\"]+)['\"]", error_log)
        if py_match:
            missing_module = py_match.group(1).split(".")[0]
            if missing_module.lower() not in cls.get_python_requirements(project_dir):
                return {
                    "ecosystem": "Python",
                    "package_name": missing_module,
                    "target_file": "requirements.txt",
                    "install_command": f"pip install {missing_module}",
                    "safety_verification": f"Confirm `{missing_module}` is a legitimate PyPI dependency before adding to requirements.txt.",
                }

        node_match = (
            re.search(r"Module not found:\s+Can't resolve ['\"]([^'\"]+)['\"]", error_log)
            or re.search(r"Cannot find module ['\"]([^'\"]+)['\"]", error_log)
        )
        if node_match:
            missing_pkg = node_match.group(1)
            if not missing_pkg.startswith(".") and not missing_pkg.startswith("@/"):
                pkg_base = missing_pkg.split("/")[0]
                if missing_pkg.startswith("@"):
                    parts = missing_pkg.split("/")
                    if len(parts) >= 2:
                        pkg_base = f"{parts[0]}/{parts[1]}"
                if pkg_base.lower() not in cls.get_node_dependencies(project_dir).get("all", []):
                    return {
                        "ecosystem": "Node.js",
                        "package_name": pkg_base,
                        "target_file": "package.json",
                        "install_command": f"npm install {pkg_base}",
                        "safety_verification": f"Confirm `{pkg_base}` is required before adding to package.json.",
                    }
        return None

    @classmethod
    def install_missing_dependency(
        cls,
        ecosystem: str,
        package_name: str,
        project_dir: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Safely record dependency in the project's manifest rather than mutating the host server runtime via shell=True.
        """
        clean_pkg = (package_name or "").strip()
        if not PACKAGE_NAME_PATTERN.match(clean_pkg) or ".." in clean_pkg:
            return {"status": "FAILED", "error": "Invalid package name format."}

        eco = (ecosystem or "").strip().lower()
        target_dir = project_dir or settings.WORKSPACES_ROOT

        if eco == "python":
            req_path = os.path.join(target_dir, "requirements.txt")
            existing = set(cls.get_python_requirements(target_dir))
            if clean_pkg.lower() not in existing:
                with open(req_path, "a", encoding="utf-8") as f:
                    f.write(f"\n{clean_pkg}\n")
            return {
                "status": "SUCCESS",
                "message": f"Added `{clean_pkg}` to project requirements.txt (host environment untouched for security).",
                "target_file": "requirements.txt",
            }

        if eco in ("node", "node.js", "npm"):
            pkg_path = os.path.join(target_dir, "package.json")
            data = {"name": "orion-project", "version": "1.0.0", "dependencies": {}}
            if os.path.isfile(pkg_path):
                try:
                    with open(pkg_path, "r", encoding="utf-8") as f:
                        data = json.load(f)
                except Exception:
                    pass
            deps = data.setdefault("dependencies", {})
            deps.setdefault(clean_pkg, "latest")
            with open(pkg_path, "w", encoding="utf-8") as f:
                json.dump(data, f, indent=2)
            return {
                "status": "SUCCESS",
                "message": f"Recorded `{clean_pkg}` in project package.json.",
                "target_file": "package.json",
            }

        return {"status": "FAILED", "error": f"Unsupported ecosystem: {ecosystem}"}
