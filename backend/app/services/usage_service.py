import datetime
from sqlalchemy.orm import Session
from app.models.models import User, UsageRecord

FREE_CHAT_LIMIT = 20
FREE_UPLOAD_LIMIT = 5

class UsageService:
    @staticmethod
    def get_or_create_usage(db: Session, user_id: int) -> UsageRecord:
        """Fetch the usage record for a user and reset it if a new day has started."""
        record = db.query(UsageRecord).filter(UsageRecord.user_id == user_id).first()
        today = datetime.date.today()
        
        if not record:
            record = UsageRecord(
                user_id=user_id,
                chat_count=0,
                upload_count=0,
                last_reset_date=today
            )
            db.add(record)
            db.commit()
            db.refresh(record)
            return record

        # Dynamic daily reset of metrics
        if record.last_reset_date < today:
            record.chat_count = 0
            record.upload_count = 0
            record.last_reset_date = today
            db.commit()
            db.refresh(record)
            
        return record

    @classmethod
    def can_chat(cls, db: Session, user: User) -> bool:
        """Check if the user is allowed to send another chat message today."""
        if user.tier == "pro":
            return True
            
        usage = cls.get_or_create_usage(db, user.id)
        return usage.chat_count < FREE_CHAT_LIMIT

    @classmethod
    def can_upload(cls, db: Session, user: User) -> bool:
        """Check if the user is allowed to upload another document today."""
        if user.tier == "pro":
            return True
            
        usage = cls.get_or_create_usage(db, user.id)
        return usage.upload_count < FREE_UPLOAD_LIMIT

    @classmethod
    def increment_chat(cls, db: Session, user_id: int):
        """Increment user's daily chat tally."""
        usage = cls.get_or_create_usage(db, user_id)
        usage.chat_count += 1
        db.commit()

    @classmethod
    def increment_upload(cls, db: Session, user_id: int):
        """Increment user's daily file upload tally."""
        usage = cls.get_or_create_usage(db, user_id)
        usage.upload_count += 1
        db.commit()
