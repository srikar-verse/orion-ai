import os
import sys
import datetime

print("=== Starting Orion AI Backend Smoke Test ===")

try:
    import fastapi
    import uvicorn
    import sqlalchemy
    import pydantic
    import jwt
    import bcrypt
    print("[SUCCESS] Core packages imported successfully.")
except ImportError as e:
    print(f"[ERROR] Package import failed: {str(e)}")
    print("Please install requirements first using: pip install -r requirements.txt")
    sys.exit(1)

# Set python path to allow importing app module
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

try:
    from app.core.database import init_db, engine, SessionLocal
    from app.models.models import User, UsageRecord, ChatSession, ChatMessage, Document, SavedDocument
    from app.core.security import hash_password, verify_password
    print("[SUCCESS] App modules and models loaded successfully.")
except Exception as e:
    print(f"[ERROR] App imports failed: {str(e)}")
    sys.exit(1)

# Initialize Database Schema
try:
    init_db()
    print("[SUCCESS] Database schema initialized and tables created.")
    if os.path.exists("orion_ai.db"):
        print("[SUCCESS] SQLite database file 'orion_ai.db' detected.")
    else:
        print("[WARNING] SQLite file not found, check engine configurations.")
except Exception as e:
    print(f"[ERROR] Database initialization failed: {str(e)}")
    sys.exit(1)

# Perform CRUD Operations Test
db = SessionLocal()
try:
    # Cleanup previous run user if any
    test_email = "tester@orionai.com"
    existing = db.query(User).filter(User.email == test_email).first()
    if existing:
        db.delete(existing)
        db.commit()
        print("[INFO] Cleaned up existing test user.")

    # Create test user
    hp = hash_password("testpassword123")
    user = User(
        email=test_email,
        username="Test User",
        hashed_password=hp,
        tier="free"
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    print(f"[SUCCESS] User record created. ID: {user.id}")

    # Create usage telemetry
    usage = UsageRecord(
        user_id=user.id,
        chat_count=0,
        upload_count=0,
        last_reset_date=datetime.date.today()
    )
    db.add(usage)
    
    # Create chat session
    session = ChatSession(
        user_id=user.id,
        title="Test Conversation"
    )
    db.add(session)
    db.commit()
    db.refresh(session)
    print(f"[SUCCESS] Chat Session created. Session ID: {session.id}")

    # Verify password hashing
    assert verify_password("testpassword123", hp) == True
    assert verify_password("wrongpassword", hp) == False
    print("[SUCCESS] Password hash verification succeeded.")

    # Clean up test records
    db.delete(usage)
    db.delete(session)
    db.delete(user)
    db.commit()
    print("[SUCCESS] Database transaction and cleanup completed.")
except Exception as e:
    print(f"[ERROR] CRUD operations failed: {str(e)}")
    db.rollback()
    sys.exit(1)
finally:
    db.close()

print("\n=== [ALL BACKEND SMOKE TESTS PASSED SUCCESSFULLY] ===")
sys.exit(0)
