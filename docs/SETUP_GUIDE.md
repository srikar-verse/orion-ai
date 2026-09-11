# Orion AI — Complete Setup & Deployment Guide 🛠️

This document covers prerequisites, local development setup, environment variable configuration, Docker deployment, and common troubleshooting steps for **Orion AI**.

---

## 📋 Prerequisites

Before starting, ensure you have the following installed on your machine:

- **Node.js**: `v18.0.0` or higher ([Download Node.js](https://nodejs.org/))
- **Python**: `v3.10` or higher ([Download Python](https://www.python.org/))
- **Docker & Docker Compose** *(Optional, for containerized run)*: ([Download Docker](https://www.docker.com/))
- **Git** *(For version control)*: ([Download Git](https://git-scm.com/))

---

## ⚡ Option 1: Docker Compose Setup (Recommended)

Docker Compose boots up the Next.js client, FastAPI server, and PostgreSQL database simultaneously.

### Steps:

1. **Clone the repository**:
   ```bash
   git clone https://github.com/your-username/orion-ai.git
   cd orion-ai
   ```

2. **Configure Environment Variables**:
   Create `.env` inside the root or backend/frontend folders using provided `.env.example` templates:
   ```bash
   cp backend/.env.example backend/.env
   cp frontend/.env.example frontend/.env
   ```

3. **Start container services**:
   ```bash
   docker-compose up --build
   ```

4. **Access the applications**:
   - **Frontend App**: [http://localhost:3000](http://localhost:3000)
   - **FastAPI OpenAPI Swagger Docs**: [http://localhost:8000/docs](http://localhost:8000/docs)
   - **PostgreSQL Database**: `localhost:5432`

---

## 🛠️ Option 2: Manual Local Development Setup

### Part 1: Backend Setup (FastAPI)

1. Navigate to the backend directory:
   ```bash
   cd backend
   ```

2. Create and activate a Python virtual environment:
   - **On macOS / Linux**:
     ```bash
     python3 -m venv venv
     source venv/bin/activate
     ```
   - **On Windows**:
     ```powershell
     python -m venv venv
     .\venv\Scripts\activate
     ```

3. Install required Python packages:
   ```bash
   pip install -r requirements.txt
   ```

4. Run verification and initialize the SQLite database:
   ```bash
   python verify_backend.py
   ```

5. Start the FastAPI development server:
   ```bash
   uvicorn main:app --reload --port 8000
   ```

The backend server will run on [http://localhost:8000](http://localhost:8000).

---

### Part 2: Frontend Setup (Next.js 14)

1. Open a new terminal and navigate to the frontend directory:
   ```bash
   cd frontend
   ```

2. Install Node package dependencies:
   ```bash
   npm install
   ```

3. Start the Next.js hot-reloading development server:
   ```bash
   npm run dev
   ```

4. Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## 🔑 Environment Variables Reference

### Backend (`backend/.env`)
```env
SECRET_KEY=your_super_secret_jwt_key_here
ALGORITHM=HS256
ACCESS_TOKEN_EXPIRE_MINUTES=1440
DATABASE_URL=sqlite:///./orion_ai.db
# For PostgreSQL: postgresql://user:password@localhost:5432/orion_db
```

### Frontend (`frontend/.env`)
```env
NEXT_PUBLIC_API_URL=http://localhost:8000
```

---

## ❓ Troubleshooting

### Issue 1: `ModuleNotFoundError` when running backend
- **Solution**: Ensure your virtual environment is active (`.\venv\Scripts\activate`) and run `pip install -r requirements.txt`.

### Issue 2: CORS origin errors on client fetches
- **Solution**: Check `backend/main.py` CORS middleware settings to verify `http://localhost:3000` is listed in allowed origins.

### Issue 3: Port 8000 or 3000 already in use
- **Solution**: Kill the process utilizing the port or specify an alternative port:
  - Backend: `uvicorn main:app --port 8001`
  - Frontend: `npm run dev -- -p 3001`
