import logging
from fastapi import APIRouter, Depends, HTTPException, Request, Header
from sqlalchemy.orm import Session
from app.core.config import settings
from app.core.database import get_db
from app.core.security import get_current_user
from app.models.models import User

logger = logging.getLogger("orion.stripe")
router = APIRouter(prefix="/api/stripe", tags=["stripe"])


@router.get("/status")
def get_billing_status(current_user: User = Depends(get_current_user)):
    stripe_ready = settings.is_stripe_configured()
    webhook_ready = settings.is_stripe_webhook_configured()
    dev_sim = settings.ALLOW_DEV_BILLING and not settings.IS_PRODUCTION and not stripe_ready
    return {
        "billing_configured": stripe_ready,
        "webhook_configured": webhook_ready,
        "mode": "stripe" if stripe_ready else ("development_simulation" if dev_sim else "unavailable"),
        "current_tier": current_user.tier,
        "stripe_customer_id": current_user.stripe_customer_id,
    }


@router.post("/checkout")
def create_checkout_session(
    payload: dict,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    plan = payload.get("plan", "pro")
    if plan != "pro":
        raise HTTPException(status_code=400, detail="Invalid plan tier specified")

    if settings.is_stripe_configured():
        try:
            import stripe
            stripe.api_key = settings.STRIPE_API_KEY
            if not settings.STRIPE_PRICE_ID:
                raise HTTPException(
                    status_code=503,
                    detail="STRIPE_PRICE_ID is not configured on the server.",
                )
            session = stripe.checkout.Session.create(
                mode="subscription",
                payment_method_types=["card"],
                customer_email=current_user.email,
                line_items=[{"price": settings.STRIPE_PRICE_ID, "quantity": 1}],
                success_url=f"{settings.FRONTEND_URL}/dashboard/upgrade?session_id={{CHECKOUT_SESSION_ID}}",
                cancel_url=f"{settings.FRONTEND_URL}/dashboard/upgrade?canceled=true",
                metadata={"user_id": str(current_user.id)},
            )
            return {"sessionId": session.id, "url": session.url, "mode": "stripe"}
        except HTTPException:
            raise
        except Exception as exc:
            logger.error("Stripe Checkout Session creation failed: %s", exc)
            raise HTTPException(status_code=502, detail=f"Stripe checkout error: {exc}")

    if settings.ALLOW_DEV_BILLING and not settings.IS_PRODUCTION:
        mock_session_id = f"cs_dev_{current_user.id}_orion"
        return {
            "sessionId": mock_session_id,
            "url": f"/dashboard/upgrade?session_id={mock_session_id}",
            "mode": "development_simulation",
            "message": "Stripe is not configured; returning development-only simulation session.",
        }

    raise HTTPException(
        status_code=503,
        detail="Billing is unavailable because Stripe is not configured on this server.",
    )


@router.post("/upgrade")
def dev_upgrade_user(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Explicitly gated development-only upgrade shortcut (disabled in production or when Stripe is active)."""
    if settings.IS_PRODUCTION or not settings.ALLOW_DEV_BILLING or settings.is_stripe_configured():
        raise HTTPException(
            status_code=403,
            detail="Direct self-upgrade is disabled. Use verified Stripe checkout to upgrade.",
        )

    current_user.tier = "pro"
    current_user.stripe_subscription_id = f"sub_dev_{current_user.id}"
    if not current_user.stripe_customer_id:
        current_user.stripe_customer_id = f"cus_dev_{current_user.id}"
    db.commit()
    db.refresh(current_user)
    return {
        "status": "success",
        "mode": "development_simulation",
        "message": "Development simulation: upgraded account to Pro.",
        "user": current_user,
    }


@router.post("/downgrade")
def downgrade_user(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if settings.IS_PRODUCTION or not settings.ALLOW_DEV_BILLING or settings.is_stripe_configured():
        raise HTTPException(
            status_code=403,
            detail="Direct self-downgrade is disabled when real Stripe billing is active. Manage your subscription via Stripe.",
        )

    current_user.tier = "free"
    current_user.stripe_subscription_id = None
    db.commit()
    db.refresh(current_user)
    return {"status": "success", "message": "Downgraded to Free plan.", "user": current_user}


@router.post("/webhook")
async def stripe_webhook(
    request: Request,
    db: Session = Depends(get_db),
    stripe_signature: str = Header(None, alias="stripe-signature"),
):
    if not settings.is_stripe_configured() or not settings.is_stripe_webhook_configured():
        raise HTTPException(
            status_code=503,
            detail="Stripe webhook verification is not configured on this server.",
        )

    if not stripe_signature:
        raise HTTPException(status_code=400, detail="Missing Stripe-Signature header.")

    payload_bytes = await request.body()
    try:
        import stripe
        stripe.api_key = settings.STRIPE_API_KEY
        event = stripe.Webhook.construct_event(
            payload_bytes,
            stripe_signature,
            settings.STRIPE_WEBHOOK_SECRET,
        )
    except Exception as exc:
        logger.warning("Invalid Stripe webhook signature: %s", exc)
        raise HTTPException(status_code=400, detail="Invalid Stripe webhook signature.")

    event_type = event.get("type")
    if event_type == "checkout.session.completed":
        session_data = event.get("data", {}).get("object", {})
        customer_email = (session_data.get("customer_details") or {}).get("email")
        if customer_email:
            user = db.query(User).filter(User.email == customer_email.lower()).first()
            if user:
                user.tier = "pro"
                user.stripe_subscription_id = session_data.get("subscription")
                user.stripe_customer_id = session_data.get("customer")
                db.commit()
                return {"status": "success", "message": f"User {customer_email} upgraded via verified webhook."}

    elif event_type == "customer.subscription.deleted":
        sub_obj = event.get("data", {}).get("object", {})
        sub_id = sub_obj.get("id")
        if sub_id:
            user = db.query(User).filter(User.stripe_subscription_id == sub_id).first()
            if user:
                user.tier = "free"
                user.stripe_subscription_id = None
                db.commit()
                return {"status": "success", "message": "Subscription canceled; user reverted to free."}

    return {"status": "ignored", "event_type": event_type}
