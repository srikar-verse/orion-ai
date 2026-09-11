import os
from fastapi import APIRouter, Depends, HTTPException, Request, Header
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.core.security import get_current_user
from app.models.models import User

router = APIRouter(prefix="/api/stripe", tags=["stripe"])

# Placeholder keys for Stripe
STRIPE_API_KEY = os.getenv("STRIPE_API_KEY", "sk_test_placeholder_orion_key")
STRIPE_WEBHOOK_SECRET = os.getenv("STRIPE_WEBHOOK_SECRET", "whsec_placeholder")

@router.post("/checkout")
def create_checkout_session(
    payload: dict,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Simulates creating a Stripe Checkout Session. Returns a mock URL or redirects."""
    plan = payload.get("plan", "pro")
    
    if plan != "pro":
        raise HTTPException(status_code=400, detail="Invalid plan tier specified")

    # In a real environment, you would call stripe.checkout.Session.create(...)
    # Here, we generate a mock checkout session redirecting to our client's checkout portal
    mock_session_id = f"cs_test_{current_user.id}_orion"
    mock_url = f"/dashboard/upgrade?session_id={mock_session_id}"
    
    # Save a pending customer reference
    if not current_user.stripe_customer_id:
        current_user.stripe_customer_id = f"cus_test_{current_user.id}"
        db.commit()

    return {
        "sessionId": mock_session_id,
        "url": mock_url
    }

@router.post("/upgrade")
def mock_upgrade_user(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Direct testing shortcut to instantly elevate a user's subscription to Orion Pro tier."""
    current_user.tier = "pro"
    current_user.stripe_subscription_id = f"sub_test_{current_user.id}"
    if not current_user.stripe_customer_id:
        current_user.stripe_customer_id = f"cus_test_{current_user.id}"
    db.commit()
    db.refresh(current_user)
    return {"status": "success", "message": "Successfully upgraded to Orion Pro plan!", "user": current_user}

@router.post("/downgrade")
def mock_downgrade_user(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Direct testing shortcut to downgrade to Free tier."""
    current_user.tier = "free"
    current_user.stripe_subscription_id = None
    db.commit()
    db.refresh(current_user)
    return {"status": "success", "message": "Downgraded to Free plan", "user": current_user}

@router.post("/webhook")
async def stripe_webhook(request: Request, db: Session = Depends(get_db), stripe_signature: str = Header(None)):
    """Simulates receiving Stripe billing webhooks (e.g. checkout.session.completed)."""
    # Parse payload
    try:
        payload_bytes = await request.body()
        payload = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid payload body")

    event_type = payload.get("type")
    
    # Simple webhook parsing mock
    if event_type == "checkout.session.completed":
        session_data = payload.get("data", {}).get("object", {})
        customer_email = session_data.get("customer_details", {}).get("email")
        
        if customer_email:
            user = db.query(User).filter(User.email == customer_email).first()
            if user:
                user.tier = "pro"
                user.stripe_subscription_id = session_data.get("subscription", "sub_from_webhook")
                user.stripe_customer_id = session_data.get("customer", "cus_from_webhook")
                db.commit()
                return {"status": "success", "message": f"Webhook processed: user {customer_email} upgraded."}
                
    return {"status": "ignored", "message": "Event type not processed or email missing."}
