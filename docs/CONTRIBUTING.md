# Contributing to Orion AI 🤝

Thank you for your interest in contributing to **Orion AI**! We welcome bug fixes, documentation improvements, feature additions, and performance enhancements.

---

## 📜 Code of Conduct

Please maintain a friendly, respectful, and collaborative environment across all pull requests, discussions, and issue trackers.

---

## 🌲 Git Branching Conventions

Follow semantic naming for your topic branches:

- `feature/` : New capabilities or UI components (e.g. `feature/dark-mode-toggle`)
- `fix/`     : Bug fixes or error resolution (e.g. `fix/sse-stream-timeout`)
- `docs/`    : Documentation updates (e.g. `docs/api-swagger-update`)
- `refactor/`: Code improvements without functionality changes

---

## 🛠️ Development Workflow

1. **Fork the repository** on GitHub.
2. **Clone your fork** locally:
   ```bash
   git clone https://github.com/your-username/orion-ai.git
   cd orion-ai
   ```
3. **Create a topic branch**:
   ```bash
   git checkout -b feature/amazing-feature
   ```
4. **Make your changes** following our coding standards.
5. **Verify locally**:
   - Backend: run `python verify_backend.py` inside `backend/`.
   - Frontend: run `npm run build` inside `frontend/` to verify TypeScript compile status.
6. **Commit your changes**:
   ```bash
   git commit -m "feat(ui): add modern glassmorphism sidebar"
   ```
7. **Push to GitHub** and submit a **Pull Request (PR)** against the `main` branch.

---

## 🎨 Coding Standards

### Backend (Python / FastAPI)
- Follow **PEP 8** style guidelines.
- Use explicit type annotations on FastAPI route handles and Pydantic schemas.
- Ensure all new dependencies are added to `backend/requirements.txt`.

### Frontend (Next.js 14 / TypeScript)
- Use strict TypeScript typing (avoid `any`).
- Use modular components with clear prop interfaces.
- Prefer Tailwind CSS v4 design tokens over hardcoded custom CSS.
