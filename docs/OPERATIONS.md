# Triển khai và vận hành bằng Docker

## Máy mới

Cài Docker Engine + Compose bản mới (hỗ trợ `up --wait`) hoặc Docker Desktop (Linux containers), mở Docker rồi chép/clone mã nguồn dự án. Máy không cần Python, Node.js, npm, PostgreSQL hoặc EasyOCR. Image ứng dụng cố định `linux/amd64` vì dependency native được pin theo kiến trúc này.

Linux/macOS: `./scripts/start.sh`. Windows PowerShell: `powershell -ExecutionPolicy Bypass -File .\scripts\start.ps1`. Nếu không muốn chạy script, tại thư mục dự án:

```bash
# Linux/macOS:
LOCAL_UID=$(id -u) LOCAL_GID=$(id -g) docker compose -f docker-compose.setup.yml run --rm setup
# Windows PowerShell:
# docker compose -f docker-compose.setup.yml run --rm setup

docker compose up --build -d --wait --wait-timeout 600
docker compose ps -a
```

Container setup sinh `.env` và secrets riêng nếu chưa có. `migrate`, `seed`, `ocr-init` là các tác vụ một lần: trạng thái `Exited (0)` là bình thường. API chờ migration, seed và model OCR. Seed chỉ chạy khi `APP_ENV=development` và có `DEMO_PASSWORD`, giữ nguyên tài khoản/thiết bị đã tồn tại.

Model OCR cần mạng lần đầu và được cache vào volume `ocr_models`; lần sau không phải tải lại.

Mặc định mở `http://localhost:5173`. Để truy cập từ máy khác trong LAN, sửa `.env`:

```dotenv
WEB_BIND_ADDRESS=0.0.0.0
WEB_PORT=5173
```

Chạy lại script, truy cập `http://IP_MAY_CHU:5173` và cho phép cổng web trong firewall nếu cần. Nginx phục vụ frontend build và proxy `/api/` tới backend; không cần sửa URL API trong frontend. Cổng DB 5432 và API trực tiếp 8000 chỉ mở localhost.

## Lệnh thường dùng

```bash
docker compose ps -a
docker compose logs --tail=100 backend ocr-init
docker compose exec backend alembic upgrade head
docker compose exec backend python -m app.scripts.seed_demo
docker compose run --rm ocr-init
# Dừng và giữ named volumes:
docker compose down
# Khởi động lại và chờ sẵn sàng:
docker compose up -d --wait --wait-timeout 600
```

Không dùng `down -v` khi cần giữ dữ liệu: lệnh đó xóa DB, ảnh tải lên và model OCR.

## Chuyển dự án và dữ liệu

Chép mã nguồn cùng Dockerfile, Compose, lockfiles và scripts. Không chép `.venv`, `node_modules`, cache build hoặc `runtime/compose.build-dns.yml`. Nếu muốn chuyển dữ liệu đang dùng, cần chuyển cùng bộ: DB, volume `uploads` và `.env` tương ứng.

Backup SQL (Bash, tại thư mục dự án):

```bash
mkdir -p backups
chmod 700 backups
docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' > backups/labchain.sql
chmod 600 backups/labchain.sql
```

Restore vào DB **trống**:

```bash
docker compose exec -T postgres sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" "$POSTGRES_DB"' < backups/labchain.sql
```

## Lỗi mạng Docker Desktop

Nếu build báo `EAI_AGAIN` khi tải npm/pip, chạy `./scripts/start.sh --dns-workaround` (hoặc `.\setup-windows.bat -DnsWorkaround` trên Windows).
