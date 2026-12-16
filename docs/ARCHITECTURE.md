# Architecture

Modular monolith: React SPA → FastAPI `/api/v1` → PostgreSQL. Feature modules: `identity`, `inventory`, `borrowing`, `audit`, `reporting`, `ai`. Services control transactions, repositories do not commit. EasyOCR and local private file storage act as external adapters; uploaded files are accessed only through authenticated API endpoints.

Docker deployment serves the compiled React SPA through Nginx and proxies `/api/` to FastAPI. PostgreSQL, migrations, demo seed, `ocr-init`, FastAPI API (with EasyOCR CPU), and Nginx frontend all run in containers. An `ocr-init` job validates downloaded `en`/`vi` models in a shared named volume before API startup. Host requirements are Docker + Compose only; the separate setup Compose file generates private environment settings without host Python.

Core scope: Product CRUD (all 11 mandatory functions), atomic bulk actions, safe XLSX/JSON/XML import & export, keyboard shortcuts & column visibility, borrow/return state machine with row-level stock locking, RBAC & audit logging, and real EasyOCR label extraction with user confirmation.
