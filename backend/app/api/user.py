from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.core.security import get_current_user, hash_password, verify_password
from app.models.models import (
    User,
    Project,
    ChatSession,
    ChatMessage,
    AgentTask,
    Document,
    SavedDocument,
    MemoryItem,
)
from app.schemas.schemas import UserResponse, ProfileUpdate, PasswordUpdate, UsageRecordResponse
from app.services.usage_service import UsageService, FREE_CHAT_LIMIT, FREE_UPLOAD_LIMIT

router = APIRouter(prefix="/api/user", tags=["user"])


@router.get("/me", response_model=UserResponse)
def get_me(current_user: User = Depends(get_current_user)):
    return current_user


@router.put("/profile", response_model=UserResponse)
def update_profile(
    profile_data: ProfileUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    current_user.username = profile_data.username.strip()
    if profile_data.avatar_url is not None:
        current_user.avatar_url = profile_data.avatar_url

    db.commit()
    db.refresh(current_user)
    return current_user


@router.put("/password")
def update_password(
    password_data: PasswordUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if not verify_password(password_data.old_password, current_user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Incorrect old password",
        )

    try:
        current_user.hashed_password = hash_password(password_data.new_password)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    db.commit()
    return {"status": "success", "message": "Password changed successfully"}


@router.get("/usage", response_model=UsageRecordResponse)
def get_usage(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    usage = UsageService.get_or_create_usage(db, current_user.id)
    chat_limit = 999999 if current_user.tier == "pro" else FREE_CHAT_LIMIT
    upload_limit = 999999 if current_user.tier == "pro" else FREE_UPLOAD_LIMIT
    return {
        "chat_count": usage.chat_count,
        "upload_count": usage.upload_count,
        "chat_limit": chat_limit,
        "upload_limit": upload_limit,
        "tier": current_user.tier,
    }


@router.get("/analytics")
def get_user_analytics(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Real database-backed analytics & summary metrics for Dashboard and Analytics views."""
    usage = UsageService.get_or_create_usage(db, current_user.id)
    projects_count = db.query(Project).filter(Project.user_id == current_user.id).count()
    sessions_count = db.query(ChatSession).filter(ChatSession.user_id == current_user.id).count()
    messages_count = (
        db.query(ChatMessage)
        .join(ChatSession, ChatMessage.session_id == ChatSession.id)
        .filter(ChatSession.user_id == current_user.id)
        .count()
    )
    tasks = db.query(AgentTask).filter(AgentTask.user_id == current_user.id).all()
    docs_count = db.query(Document).filter(Document.user_id == current_user.id).count()
    saved_docs_count = db.query(SavedDocument).filter(SavedDocument.user_id == current_user.id).count()
    memories_count = db.query(MemoryItem).filter(MemoryItem.user_id == current_user.id).count()

    completed_tasks = sum(1 for t in tasks if t.status in ("COMPLETED", "SUCCESS"))
    failed_tasks = sum(1 for t in tasks if t.status == "FAILED")

    return {
        "usage": {
            "chat_count": usage.chat_count,
            "upload_count": usage.upload_count,
            "chat_limit": 999999 if current_user.tier == "pro" else FREE_CHAT_LIMIT,
            "upload_limit": 999999 if current_user.tier == "pro" else FREE_UPLOAD_LIMIT,
            "tier": current_user.tier,
        },
        "counts": {
            "projects": projects_count,
            "chat_sessions": sessions_count,
            "chat_messages": messages_count,
            "agent_tasks": len(tasks),
            "completed_tasks": completed_tasks,
            "failed_tasks": failed_tasks,
            "uploaded_documents": docs_count,
            "saved_documents": saved_docs_count,
            "memories": memories_count,
        },
    }
