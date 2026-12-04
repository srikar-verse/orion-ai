import os
from typing import Dict, List, Any, Optional
from sqlalchemy.orm import Session
from app.core.config import settings
from app.models.models import MemoryItem, Project, User
from app.services.project_service import ProjectWorkspaceService, safe_resolve_within

WORKSPACE_ROOT = settings.WORKSPACES_ROOT


def sanitize_path(target_path: str, base_dir: Optional[str] = None) -> str:
    """Resolve target_path strictly within base_dir (defaults to WORKSPACES_ROOT)."""
    return safe_resolve_within(base_dir or WORKSPACE_ROOT, target_path)


class ContextManager:
    """
    Persistent User & Project Memory Manager backed by SQLAlchemy `memories` table.
    Supports structured memories (preferences, decisions, requirements, context)
    as well as pinned workspace files.
    """

    @staticmethod
    def estimate_tokens(text: str) -> int:
        return max(1, len(text or "") // 4)

    @classmethod
    def list_memories(
        cls,
        db: Session,
        user_id: int,
        project_id: Optional[int] = None,
        category: Optional[str] = None,
    ) -> List[MemoryItem]:
        q = db.query(MemoryItem).filter(MemoryItem.user_id == user_id)
        if project_id is not None:
            q = q.filter((MemoryItem.project_id == project_id) | (MemoryItem.project_id.is_(None)))
        if category:
            q = q.filter(MemoryItem.category == category)
        return q.order_by(MemoryItem.updated_at.desc()).all()

    @classmethod
    def create_memory(
        cls,
        db: Session,
        user_id: int,
        title: str,
        content: str,
        category: str = "context",
        project_id: Optional[int] = None,
        source: str = "manual",
    ) -> MemoryItem:
        if project_id is not None:
            proj = db.query(Project).filter(Project.id == project_id, Project.user_id == user_id).first()
            if not proj:
                raise LookupError("Target project not found for this user.")

        # Avoid duplicate pinned_file entries for the same path
        if category == "pinned_file":
            existing = (
                db.query(MemoryItem)
                .filter(
                    MemoryItem.user_id == user_id,
                    MemoryItem.project_id == project_id,
                    MemoryItem.category == "pinned_file",
                    MemoryItem.title == title,
                )
                .first()
            )
            if existing:
                existing.content = content
                db.commit()
                db.refresh(existing)
                return existing

        item = MemoryItem(
            user_id=user_id,
            project_id=project_id,
            category=category,
            title=title.strip(),
            content=content,
            source=source,
        )
        db.add(item)
        db.commit()
        db.refresh(item)
        return item

    @classmethod
    def update_memory(
        cls,
        db: Session,
        user_id: int,
        memory_id: int,
        title: Optional[str] = None,
        content: Optional[str] = None,
        category: Optional[str] = None,
        project_id: Optional[int] = None,
    ) -> MemoryItem:
        item = db.query(MemoryItem).filter(MemoryItem.id == memory_id, MemoryItem.user_id == user_id).first()
        if not item:
            raise LookupError("Memory item not found.")
        if title is not None:
            item.title = title.strip()
        if content is not None:
            item.content = content
        if category is not None:
            item.category = category
        if project_id is not None:
            proj = db.query(Project).filter(Project.id == project_id, Project.user_id == user_id).first()
            if not proj:
                raise LookupError("Target project not found for this user.")
            item.project_id = project_id
        db.commit()
        db.refresh(item)
        return item

    @classmethod
    def delete_memory(cls, db: Session, user_id: int, memory_id: int) -> bool:
        item = db.query(MemoryItem).filter(MemoryItem.id == memory_id, MemoryItem.user_id == user_id).first()
        if not item:
            return False
        db.delete(item)
        db.commit()
        return True

    @classmethod
    def add_file_to_context(
        cls,
        db: Session,
        user: User,
        relative_path: str,
        project_id: Optional[int] = None,
    ) -> Dict[str, Any]:
        project, proj_dir = ProjectWorkspaceService.resolve_user_project(db, user, project_id)
        abs_path = safe_resolve_within(proj_dir, relative_path)
        if not os.path.isfile(abs_path):
            raise FileNotFoundError(f"File '{relative_path}' does not exist in project '{project.name}'.")

        with open(abs_path, "r", encoding="utf-8", errors="replace") as f:
            content = f.read()[:24000]

        norm_path = relative_path.replace("\\", "/").lstrip("/")
        cls.create_memory(
            db=db,
            user_id=user.id,
            title=norm_path,
            content=content,
            category="pinned_file",
            project_id=project.id,
            source="manual",
        )

        pinned = cls.list_memories(db, user.id, project_id=project.id, category="pinned_file")
        return {
            "status": "success",
            "path": norm_path,
            "project_id": project.id,
            "char_count": len(content),
            "estimated_tokens": cls.estimate_tokens(content),
            "total_context_files": len(pinned),
        }

    @classmethod
    def remove_file_from_context(
        cls,
        db: Session,
        user_id: int,
        relative_path: str,
        project_id: Optional[int] = None,
    ) -> Dict[str, Any]:
        norm_path = relative_path.replace("\\", "/").lstrip("/")
        q = db.query(MemoryItem).filter(
            MemoryItem.user_id == user_id,
            MemoryItem.category == "pinned_file",
            MemoryItem.title == norm_path,
        )
        if project_id is not None:
            q = q.filter(MemoryItem.project_id == project_id)
        items = q.all()
        removed = len(items) > 0
        for item in items:
            db.delete(item)
        db.commit()
        remaining = cls.list_memories(db, user_id, project_id=project_id, category="pinned_file")
        return {
            "status": "success" if removed else "not_found",
            "removed_path": norm_path,
            "total_context_files": len(remaining),
        }

    @classmethod
    def clear_context(cls, db: Session, user_id: int, project_id: Optional[int] = None) -> Dict[str, Any]:
        q = db.query(MemoryItem).filter(MemoryItem.user_id == user_id, MemoryItem.category == "pinned_file")
        if project_id is not None:
            q = q.filter(MemoryItem.project_id == project_id)
        for item in q.all():
            db.delete(item)
        db.commit()
        return {"status": "success", "total_context_files": 0}

    @classmethod
    def get_context_summary(
        cls,
        db: Session,
        user_id: int,
        project_id: Optional[int] = None,
    ) -> Dict[str, Any]:
        pinned = cls.list_memories(db, user_id, project_id=project_id, category="pinned_file")
        all_memories = cls.list_memories(db, user_id, project_id=project_id)
        file_list = []
        total_tokens = 0
        for item in pinned:
            tokens = cls.estimate_tokens(item.content)
            total_tokens += tokens
            file_list.append({
                "id": item.id,
                "path": item.title,
                "project_id": item.project_id,
                "size_bytes": len(item.content),
                "estimated_tokens": tokens,
            })

        notes = [m for m in all_memories if m.category != "pinned_file"]
        return {
            "total_files": len(file_list),
            "total_memories": len(notes),
            "total_estimated_tokens": total_tokens,
            "files": file_list,
            "memories": [
                {
                    "id": m.id,
                    "title": m.title,
                    "content": m.content,
                    "category": m.category,
                    "project_id": m.project_id,
                    "source": m.source,
                    "updated_at": m.updated_at.isoformat() if m.updated_at else None,
                }
                for m in notes
            ],
        }

    @classmethod
    def build_context_prompt_block(
        cls,
        db: Session,
        user_id: int,
        project_id: Optional[int] = None,
        query: Optional[str] = None,
    ) -> str:
        """Selectively inject relevant user/project memories & pinned files into LLM context."""
        items = cls.list_memories(db, user_id, project_id=project_id)
        if not items:
            return ""

        q_words = set((query or "").lower().split())
        pinned = [i for i in items if i.category == "pinned_file"]
        notes = [i for i in items if i.category != "pinned_file"]

        # Prioritize project-specific notes & keyword-relevant notes, cap at 8
        def score_note(item: MemoryItem) -> int:
            sc = 2 if (project_id is not None and item.project_id == project_id) else 1
            if q_words:
                text = f"{item.title} {item.content}".lower()
                sc += sum(1 for w in q_words if len(w) > 3 and w in text)
            return sc

        notes.sort(key=score_note, reverse=True)
        selected_notes = notes[:8]
        selected_pinned = pinned[:5]

        parts: List[str] = []
        if selected_notes:
            parts.append("--- PERSISTENT MEMORY CONTEXT ---")
            for n in selected_notes:
                parts.append(f"[{n.category.upper()}] {n.title}: {n.content[:600]}")

        if selected_pinned:
            parts.append("\n--- PINNED PROJECT FILES ---")
            for f in selected_pinned:
                parts.append(f"\nFile: `{f.title}`\n```\n{f.content[:3000]}\n```")

        if not parts:
            return ""
        return "\n" + "\n".join(parts) + "\n---------------------------------\n"
