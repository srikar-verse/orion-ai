import datetime
from sqlalchemy import update
from sqlalchemy.orm import Session
from app.models.models import User, UsageRecord

FREE_CHAT_LIMIT = 20
FREE_UPLOAD_LIMIT = 5


def _utc_today() -> datetime.date:
    return datetime.datetime.now(datetime.timezone.utc).date()


class UsageService:
    @staticmethod
    def get_or_create_usage(db: Session, user_id: int) -> UsageRecord:
        """Fetch usage record for a user and reset counters if UTC date rolled over."""
        record = db.query(UsageRecord).filter(UsageRecord.user_id == user_id).first()
        today = _utc_today()

        if not record:
            record = UsageRecord(
                user_id=user_id,
                chat_count=0,
                upload_count=0,
                last_reset_date=today,
            )
            db.add(record)
            db.commit()
            db.refresh(record)
            return record

        if record.last_reset_date < today:
            record.chat_count = 0
            record.upload_count = 0
            record.last_reset_date = today
            db.commit()
            db.refresh(record)

        return record

    @classmethod
    def can_chat(cls, db: Session, user: User) -> bool:
        if user.tier == "pro":
            return True
        usage = cls.get_or_create_usage(db, user.id)
        return usage.chat_count < FREE_CHAT_LIMIT

    @classmethod
    def can_upload(cls, db: Session, user: User) -> bool:
        if user.tier == "pro":
            return True
        usage = cls.get_or_create_usage(db, user.id)
        return usage.upload_count < FREE_UPLOAD_LIMIT

    @classmethod
    def increment_chat(cls, db: Session, user_id: int) -> None:
        res = db.execute(
            update(UsageRecord)
            .where(UsageRecord.user_id == user_id)
            .values(chat_count=UsageRecord.chat_count + 1)
        )
        if res.rowcount == 0:
            cls.get_or_create_usage(db, user_id)
            db.execute(
                update(UsageRecord)
                .where(UsageRecord.user_id == user_id)
                .values(chat_count=UsageRecord.chat_count + 1)
            )
        db.commit()

    @classmethod
    def increment_upload(cls, db: Session, user_id: int) -> None:
        res = db.execute(
            update(UsageRecord)
            .where(UsageRecord.user_id == user_id)
            .values(upload_count=UsageRecord.upload_count + 1)
        )
        if res.rowcount == 0:
            cls.get_or_create_usage(db, user_id)
            db.execute(
                update(UsageRecord)
                .where(UsageRecord.user_id == user_id)
                .values(upload_count=UsageRecord.upload_count + 1)
            )
        db.commit()
