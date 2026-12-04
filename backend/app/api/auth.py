import datetime
import hashlib
import logging
import secrets
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from app.core.config import settings
from app.core.database import get_db
from app.core.security import hash_password, verify_password, create_access_token
from app.models.models import User, UsageRecord, PasswordResetToken
from app.schemas.schemas import (
    UserRegister,
    UserLogin,
    GoogleLoginRequest,
    ForgotPasswordRequest,
    ResetPasswordRequest,
    Token,
)

logger = logging.getLogger("orion.auth")
router = APIRouter(prefix="/api/auth", tags=["auth"])


def _ensure_usage_record(db: Session, user_id: int) -> None:
    existing = db.query(UsageRecord).filter(UsageRecord.user_id == user_id).first()
    if not existing:
        db.add(
            UsageRecord(
                user_id=user_id,
                chat_count=0,
                upload_count=0,
                last_reset_date=datetime.datetime.now(datetime.timezone.utc).date(),
            )
        )


@router.post("/register", response_model=Token)
def register(user_data: UserRegister, db: Session = Depends(get_db)):
    existing_user = db.query(User).filter(User.email == user_data.email.lower()).first()
    if existing_user:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A user with this email already exists",
        )

    try:
        hashed = hash_password(user_data.password)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    new_user = User(
        email=user_data.email.lower(),
        username=user_data.username.strip(),
        hashed_password=hashed,
        tier="free",
    )
    db.add(new_user)
    db.flush()
    _ensure_usage_record(db, new_user.id)
    db.commit()
    db.refresh(new_user)

    access_token = create_access_token(data={"sub": new_user.email})
    return {"access_token": access_token, "token_type": "bearer", "user": new_user}


@router.post("/login", response_model=Token)
def login(user_data: UserLogin, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == user_data.email.lower()).first()
    if not user or not verify_password(user_data.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    access_token = create_access_token(data={"sub": user.email})
    return {"access_token": access_token, "token_type": "bearer", "user": user}


@router.post("/forgot-password")
def forgot_password(payload: ForgotPasswordRequest, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == payload.email.lower()).first()
    if not user:
        # Avoid leaking account existence while being honest about dispatch capability
        return {
            "status": "accepted",
            "email_dispatched": False,
            "message": "If an account exists for that email, a password reset token has been generated. SMTP email delivery is not configured in this environment.",
        }

    raw_token = secrets.token_urlsafe(24)
    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    expires = datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None) + datetime.timedelta(minutes=30)

    db.add(
        PasswordResetToken(
            user_id=user.id,
            token_hash=token_hash,
            expires_at=expires,
            used=0,
        )
    )
    db.commit()

    resp = {
        "status": "accepted",
        "email_dispatched": False,
        "message": "Reset token generated (valid 30 minutes). Configure an SMTP provider for automatic email delivery.",
    }
    if not settings.IS_PRODUCTION:
        resp["dev_reset_token"] = raw_token
    return resp


@router.post("/reset-password")
def reset_password(payload: ResetPasswordRequest, db: Session = Depends(get_db)):
    token_hash = hashlib.sha256(payload.token.encode("utf-8")).hexdigest()
    now = datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None)
    record = (
        db.query(PasswordResetToken)
        .filter(
            PasswordResetToken.token_hash == token_hash,
            PasswordResetToken.used == 0,
            PasswordResetToken.expires_at > now,
        )
        .first()
    )
    if not record:
        raise HTTPException(status_code=400, detail="Invalid or expired password reset token.")

    user = db.query(User).filter(User.id == record.user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")

    try:
        user.hashed_password = hash_password(payload.new_password)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    record.used = 1
    db.commit()
    return {"status": "success", "message": "Password has been reset successfully."}


@router.get("/google/status")
def google_auth_status():
    return {
        "configured": bool(settings.GOOGLE_CLIENT_ID),
        "client_id_present": bool(settings.GOOGLE_CLIENT_ID),
        "demo_auth_enabled": settings.ALLOW_DEMO_AUTH and not settings.IS_PRODUCTION,
    }


@router.post("/google", response_model=Token)
def google_login(payload: GoogleLoginRequest, db: Session = Depends(get_db)):
    """
    Verify a real Google OAuth ID token against GOOGLE_CLIENT_ID.
    Unsigned JSON/JWT bypasses are rejected in all environments unless explicit ALLOW_DEMO_AUTH=true in dev.
    """
    credential = (payload.credential or "").strip()
    if not credential:
        raise HTTPException(status_code=400, detail="Google credential token is required.")

    email = None
    name = None
    picture = None

    if settings.GOOGLE_CLIENT_ID:
        try:
            from google.oauth2 import id_token as google_id_token
            from google.auth.transport import requests as google_requests

            idinfo = google_id_token.verify_oauth2_token(
                credential,
                google_requests.Request(),
                settings.GOOGLE_CLIENT_ID,
            )
            if not idinfo.get("email_verified"):
                raise HTTPException(status_code=401, detail="Google account email is not verified.")
            email = idinfo.get("email", "").lower()
            name = idinfo.get("name") or email.split("@")[0]
            picture = idinfo.get("picture")
        except HTTPException:
            raise
        except Exception as exc:
            logger.warning("Google ID token verification failed: %s", exc)
            raise HTTPException(status_code=401, detail="Invalid Google ID token.")
    elif settings.ALLOW_DEMO_AUTH and not settings.IS_PRODUCTION and credential == "ORION_DEV_DEMO_GOOGLE":
        # Strictly scoped dev-only fixed sandbox account — cannot impersonate arbitrary emails
        email = "demo.google@orionai.local"
        name = "Orion Demo User"
    else:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Google Sign-In is not configured on this server (GOOGLE_CLIENT_ID missing). Sign in with email and password instead.",
        )

    if not email:
        raise HTTPException(status_code=400, detail="Google token did not include an email address.")

    user = db.query(User).filter(User.email == email).first()
    if not user:
        random_pw = secrets.token_urlsafe(24)
        user = User(
            email=email,
            username=name or email.split("@")[0],
            hashed_password=hash_password(random_pw),
            avatar_url=picture,
            tier="free",
        )
        db.add(user)
        db.flush()
        _ensure_usage_record(db, user.id)
        db.commit()
        db.refresh(user)
    elif picture and user.avatar_url != picture:
        user.avatar_url = picture
        db.commit()
        db.refresh(user)

    access_token = create_access_token(data={"sub": user.email})
    return {"access_token": access_token, "token_type": "bearer", "user": user}
