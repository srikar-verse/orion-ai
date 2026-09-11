from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.core.security import get_current_user, hash_password, verify_password
from app.models.models import User
from app.schemas.schemas import UserResponse, ProfileUpdate, PasswordUpdate, UsageRecordResponse
from app.services.usage_service import UsageService, FREE_CHAT_LIMIT, FREE_UPLOAD_LIMIT

router = APIRouter(prefix="/api/user", tags=["user"])

@router.get("/me", response_model=UserResponse)
def get_me(current_user: User = Depends(get_current_user)):
    """Retrieve the current logged-in user profile."""
    return current_user

@router.put("/profile", response_model=UserResponse)
def update_profile(
    profile_data: ProfileUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Update profile credentials like username or avatar URL."""
    current_user.username = profile_data.username
    if profile_data.avatar_url is not None:
        current_user.avatar_url = profile_data.avatar_url
    
    db.commit()
    db.refresh(current_user)
    return current_user

@router.put("/password")
def update_password(
    password_data: PasswordUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Verify old password and update to new password."""
    if not verify_password(password_data.old_password, current_user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Incorrect old password"
        )
    
    current_user.hashed_password = hash_password(password_data.new_password)
    db.commit()
    return {"status": "success", "message": "Password changed successfully"}

@router.get("/usage", response_model=UsageRecordResponse)
def get_usage(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Retrieve usage logs and display correct limitations based on plan tier."""
    usage = UsageService.get_or_create_usage(db, current_user.id)
    
    chat_limit = 999999 if current_user.tier == "pro" else FREE_CHAT_LIMIT
    upload_limit = 999999 if current_user.tier == "pro" else FREE_UPLOAD_LIMIT
    
    return {
        "chat_count": usage.chat_count,
        "upload_count": usage.upload_count,
        "chat_limit": chat_limit,
        "upload_limit": upload_limit,
        "tier": current_user.tier
    }
