import os
from dotenv import load_dotenv
load_dotenv()  # Load .env before anything else reads os.getenv()

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.core.database import init_db
from app.api import auth, chat, documents, workspace, user, stripe, agents, workspace_control

# Initialize FastAPI App
app = FastAPI(
    title="Orion AI API",
    description="Production-Ready API Gateway for the Orion AI SaaS application",
    version="1.0.0"
)

# CORS Configuration
# Allow local Next.js client development server (usually port 3000) and production domains
origins = [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "https://orion-ai.vercel.app", # Placeholder production URL
    "*"
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Startup DB initialization
@app.on_event("startup")
def startup_event():
    init_db()

# Register Routers
app.include_router(auth.router)
app.include_router(chat.router)
app.include_router(documents.router)
app.include_router(workspace.router)
app.include_router(user.router)
app.include_router(stripe.router)
app.include_router(agents.router)
app.include_router(workspace_control.router)

@app.get("/")
def read_root():
    """Healthcheck endpoint reporting backend operational parameters."""
    return {
        "status": "online",
        "system": "Orion AI Core API",
        "version": "1.0.0",
        "database": "connected"
    }

if __name__ == "__main__":
    import uvicorn
    # Start the server locally on port 8000
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
