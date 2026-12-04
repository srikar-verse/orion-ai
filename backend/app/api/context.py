from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.core.security import get_current_user
from app.models.models import User
from app.schemas.schemas import MemoryItemCreate, MemoryItemResponse, MemoryItemUpdate
from app.services.context_service import ContextManager

router = APIRouter(prefix="/api/context", tags=["memory_context"])


class ContextFileRequest(BaseModel):
    path: str
    project_id: Optional[int] = None


@router.get("/")
@router.get("", include_in_schema=False)
def get_memory_context(
    project_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return ContextManager.get_context_summary(db, current_user.id, project_id=project_id)


@router.post("/add")
def add_file_to_memory_context(
    payload: ContextFileRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        return ContextManager.add_file_to_context(
            db=db,
            user=current_user,
            relative_path=payload.path,
            project_id=payload.project_id,
        )
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=403, detail=str(exc))


@router.post("/remove")
def remove_file_from_memory_context(
    payload: ContextFileRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return ContextManager.remove_file_from_context(
        db=db,
        user_id=current_user.id,
        relative_path=payload.path,
        project_id=payload.project_id,
    )


@router.delete("/clear")
def clear_memory_context(
    project_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return ContextManager.clear_context(db, current_user.id, project_id=project_id)


@router.get("/memories", response_model=List[MemoryItemResponse])
def list_memories(
    project_id: Optional[int] = Query(None),
    category: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return ContextManager.list_memories(db, current_user.id, project_id=project_id, category=category)


@router.post("/memories", response_model=MemoryItemResponse)
def create_memory(
    payload: MemoryItemCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        return ContextManager.create_memory(
            db=db,
            user_id=current_user.id,
            title=payload.title,
            content=payload.content,
            category=payload.category,
            project_id=payload.project_id,
            source=payload.source,
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.put("/memories/{memory_id}", response_model=MemoryItemResponse)
def update_memory(
    memory_id: int,
    payload: MemoryItemUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        return ContextManager.update_memory(
            db=db,
            user_id=current_user.id,
            memory_id=memory_id,
            title=payload.title,
            content=payload.content,
            category=payload.category,
            project_id=payload.project_id,
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.delete("/memories/{memory_id}")
def delete_memory(
    memory_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    deleted = ContextManager.delete_memory(db, current_user.id, memory_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Memory item not found")
    return {"status": "success", "message": "Memory deleted"}
