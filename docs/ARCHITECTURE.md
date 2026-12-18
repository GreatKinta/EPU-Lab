# Architecture

## v2 Architecture (Node.js Frontend BFF ↔ FastAPI REST API)

Modular monolith split cleanly into a **Node.js 24 + Express BFF frontend runtime** and a **FastAPI REST API backend**:

- **Frontend (`frontend/`, Node.js 24 + Express 5 BFF)**:
  - Serves the compiled React + TypeScript + Ant Design + TanStack Query SPA (`dist/`) with immutable `/assets/*` caching, `no-cache` SPA fallback, gzip compression, and baseline security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`).
  - Exposes Node.js runtime endpoints `GET /healthz` (probes backend `/api/v1/ready`) and `GET /bff/info`.
  - Streams all `/api/*` REST traffic (JSON, multipart image/XLSX uploads up to 6 MiB, binary equipment photos, XLSX/JSON/XML exports, 180s timeout for EasyOCR/Gemini Vision) to the FastAPI REST API via `http-proxy-middleware`, forwarding `CF-Connecting-IP` / `X-Real-IP` for rate limiting.
  - Runs as non-root `USER node` (`uid=1000`) on port `80` inside Docker for direct compatibility with Docker Compose (`127.0.0.1:5173 -> 80`) and Cloudflare Tunnel (`http://frontend:80`).
- **Backend (`backend/`, FastAPI REST API + PostgreSQL)**:
  - Feature modules: `identity`, `inventory`, `borrowing`, `audit`, `reporting`, `contact`, `ai`.
  - Services control transactions; repositories do not commit. EasyOCR, OpenCV QR/Barcode, Gemini AI (with multi-key failover), and local private file storage act as external adapters; uploaded files are accessed only through authenticated REST endpoints.
  - PostgreSQL, migrations (`alembic`), demo seed, `ocr-init`, FastAPI REST API (with EasyOCR CPU), and Node.js Express BFF frontend all run in Docker containers. Host requirements are Docker + Compose only.

Core scope: Product CRUD (all 11 mandatory functions), atomic bulk actions, safe XLSX/JSON/XML import & export, keyboard shortcuts & column visibility, borrow/return state machine with row-level stock locking, printable A4 loan slip & loan export, Contact/Issue reporting, RBAC & audit logging, AI Chatbot with 2-layer scope guardrails, and AI Vision + QR/Barcode + EasyOCR scanner with user confirmation.

## Version History & Rollback

- **v1 (Legacy React + Nginx frontend)**: Frozen at Git tag `v1-react-nginx` and branch `archive/v1`.
- **v2 (Current Node.js Express BFF ↔ FastAPI REST API)**: Developed on branch `v2-nodejs-frontend`.
- Both versions share the exact same PostgreSQL schema and Docker named volumes (`postgres_data`, `uploads`, `ocr_models`), allowing zero-data-loss rollback:
  ```bash
  git checkout archive/v1   # or: git checkout v1-react-nginx
  docker compose build frontend
  docker compose up --pull never -d --wait
  ```
