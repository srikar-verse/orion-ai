# Orion AI Deployment Guide

Orion AI separates its Next.js frontend (Netlify) from its Python FastAPI backend (Render / Docker) and PostgreSQL database (Supabase).

---

## 1. Database (Supabase PostgreSQL)

1. Create a Supabase project and copy the **Transaction / Session Pooler or Direct PostgreSQL URI** (`postgresql://postgres:<PASSWORD>@db.<REF>.supabase.co:5432/postgres`).
2. On first FastAPI boot, `init_db()` automatically creates missing tables and runs safe non-destructive column migrations without wiping existing data.

---

## 2. Backend (Render)

1. Connect this repository in Render as a **Blueprint** using `render.yaml`, or create a **Web Service** with:
   - **Root Directory:** `backend`
   - **Build Command:** `pip install -r requirements.txt`
   - **Start Command:** `uvicorn main:app --host 0.0.0.0 --port $PORT`
   - **Health Check Path:** `/health`
2. Configure required Environment Variables in Render:

| Variable | Required | Description |
| :--- | :--- | :--- |
| `ENVIRONMENT` | Yes | `production` |
| `SECRET_KEY` | Yes | Strong 32+ char random string for JWT signing |
| `DATABASE_URL` | Yes | Supabase PostgreSQL connection URI |
| `ALLOWED_ORIGINS` | Yes | Comma-separated frontend URLs, e.g. `https://your-site.netlify.app` |
| `FRONTEND_URL` | Yes | Primary frontend URL, e.g. `https://your-site.netlify.app` |
| `GEMINI_API_KEY` | Yes | Google AI Studio API key |
| `GEMINI_MODEL` | Optional | Default `gemini-3.5-flash-lite` |
| `GEMINI_SECONDARY_MODEL` | Optional | Default `gemini-3.1-flash-lite` |
| `OPENAI_API_KEY` | Optional | Enables OpenAI fallback & Double-Engine Verification |
| `GOOGLE_CLIENT_ID` | Optional | Google OAuth Web Client ID |
| `STRIPE_API_KEY` | Optional | Live/test Stripe secret key (`sk_...`) |
| `STRIPE_WEBHOOK_SECRET` | Optional | Stripe webhook signing secret (`whsec_...`) |
| `STRIPE_PRICE_ID` | Optional | Stripe recurring price ID (`price_...`) |
| `ALLOW_DEV_BILLING` | Yes | Must be `false` in production |
| `RATE_LIMIT_ENABLED` | Optional | Default `true` (`AUTH_RATE_LIMIT_PER_MIN=30`, `CODE_EXEC_RATE_LIMIT_PER_MIN=30`, `API_RATE_LIMIT_PER_MIN=180`) |
| `SANDBOX_MODE` | Optional | `docker` (uses Docker locally if installed; falls back cleanly to isolated `judge0` in cloud production) |
| `JUDGE0_API_URL` | Optional | Isolated Judge0 CE execution API base URL (default `https://ce.judge0.com`) |
| `JUDGE0_API_KEY` | Optional | Optional auth token / RapidAPI key if using a private or RapidAPI Judge0 instance |

---

## 3. Frontend (Netlify)

1. Import the repository in Netlify (`https://app.netlify.com`). `netlify.toml` at the repository root sets `base = "frontend"`, `command = "npm run build"`, `publish = ".next"`, security headers, and `@netlify/plugin-nextjs`.
2. Enable automatic deploys on the `main` branch (`Site configuration -> Build & deploy -> Continuous deployment`).
3. Set Environment Variables in Netlify Site Settings before triggering a build:

| Variable | Required | Description |
| :--- | :--- | :--- |
| `NEXT_PUBLIC_API_URL` | Yes | Deployed Render backend URL (e.g. `https://orion-ai-backend.onrender.com`) |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | Optional | Must match backend `GOOGLE_CLIENT_ID` if enabling Google Sign-In |

---

## 4. Subdomain, Custom Domain & HTTPS/SSL

1. **Free Netlify Subdomain**: In Netlify -> **Domain management**, rename the site to `orion-ai` (giving `https://orion-ai.netlify.app`; if already taken, try `orion-ai-ide` or `orion-workspace`). Automatic HTTPS/TLS is provisioned immediately.
2. **Custom Domain (Optional, after purchasing your own domain such as `orion.com`)**:
   - In Netlify -> **Domain management -> Add a domain**, enter your purchased domain.
   - Add the **CNAME** (`www` -> `<your-site>.netlify.app`) and/or **A** (`@` -> Netlify load balancer IP shown in UI) DNS records at your domain registrar or Cloudflare DNS.
   - Verify DNS and click **Provision certificate** under **HTTPS** for automatic Let's Encrypt SSL.
   - Update `FRONTEND_URL` and `ALLOWED_ORIGINS` on Render to include the custom domain.
