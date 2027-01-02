# EPU Lab

[Tài liệu Word cho ba tình huống bảo mật](docs/Demo_3_tinh_nang_Web_an_toan_EPU_Lab.docx) gồm mã nguồn, hướng dẫn trình diễn và log máy chủ. Trên bản thử 5184, chạy `python tools/show_demo_logs.py` sau khi demo để xem các sự kiện đã ẩn định danh.

[Hướng dẫn nghiệm thu Web an toàn](docs/NGHIEM_THU_WEB_AN_TOAN.md) gồm kịch bản demo 5 phút, cách chạy kiểm thử tách biệt và phạm vi kiểm chứng.

Xem [hướng dẫn phòng thực hành IoT](docs/IOT_LAB.md) để chạy 18 bài mẫu, sử dụng Blockly, Python, MQTT và giao bài theo lớp.

Quản lý mượn/trả thiết bị phòng Lab, giao diện tiếng Việt. Kiến trúc **Frontend Node.js 24 (Express BFF) + React/TypeScript/Ant Design ↔ Backend FastAPI REST API** + SQLAlchemy + Alembic + PostgreSQL + EasyOCR CPU + Gemini AI (Chatbot & Vision/QR Scanner).

## Chạy toàn bộ bằng Docker

Máy mới chỉ cần Docker Engine + Compose bản mới (hỗ trợ `up --wait`) hoặc Docker Desktop đang chạy (Linux containers). Không cần Python, Node.js, npm, PostgreSQL hay môi trường OCR trên máy. Các image ứng dụng dùng Linux/amd64; máy ARM cần hỗ trợ giả lập amd64 của Docker. Lần đầu cần Internet để tải image, dependency và model OCR.

Linux/macOS:

```bash
bash ./setup-linux.sh
# Nếu Docker Desktop gặp lỗi DNS khi build:
bash ./setup-linux.sh --dns-workaround
```

Windows PowerShell, tại thư mục dự án:

```powershell
.\setup-windows.bat
# Nếu Docker Desktop gặp lỗi DNS khi build:
.\setup-windows.bat -DnsWorkaround
```

Windows có thể nhấp đúp `setup-windows.bat`. Hai file setup dùng được cả lần đầu và mỗi lần mở lại, tự mở trình duyệt khi dịch vụ sẵn sàng. Script giữ nguyên `.env`, dữ liệu trong volume và mật khẩu tài khoản hiện có.

Script tạo `.env` bằng Python **trong container**, giữ nguyên file nếu đã tồn tại, build image và chờ dịch vụ sẵn sàng. Migration, seed demo và tải/kiểm tra model OCR en/vi đều tự động. Frontend là máy chủ **Node.js 24 + Express BFF** phục vụ bản build React SPA và reverse-proxy streaming toàn bộ REST API qua `/api/` cùng địa chỉ web.

- Giao diện (Node.js Express BFF): http://localhost:5173
- Healthcheck Node.js BFF: http://localhost:5173/healthz · Runtime info: http://localhost:5173/bff/info
- API/OpenAPI trực tiếp (FastAPI REST API): http://localhost:8000/docs
- Health/readiness Backend qua BFF: http://localhost:5173/api/v1/ready
- Tài khoản: `admin@labchain.local`, `staff@labchain.local`, `student@labchain.local`
- Mật khẩu demo: `DEMO_PASSWORD` trong `.env` được tạo riêng cho máy. Seed không đổi mật khẩu tài khoản đã tồn tại.

Có thể chạy trực tiếp bằng Compose trên mọi hệ điều hành:

```bash
# Linux/macOS: đặt UID/GID để .env thuộc người dùng hiện tại.
LOCAL_UID=$(id -u) LOCAL_GID=$(id -g) docker compose -f docker-compose.setup.yml run --rm setup
# Windows PowerShell: docker compose -f docker-compose.setup.yml run --rm setup

docker compose up --build -d --wait --wait-timeout 600
docker compose ps -a
```

Để máy khác trong LAN truy cập, đặt `WEB_BIND_ADDRESS=0.0.0.0` và `WEB_PORT=5173` trong `.env`, chạy lại script rồi mở `http://IP_MAY_CHU:5173`. REST API đi qua Node.js Express BFF cùng origin nên không cần đổi URL trong frontend. DB và API trực tiếp vẫn bind localhost.

### Phiên bản & Rollback kiến trúc

- **v2 (hiện tại — nhánh `v2-nodejs-frontend`)**: Frontend chạy trên **Node.js 24 + Express BFF** kết nối **Backend FastAPI REST API**.
- **v1 (phiên bản cũ — tag `v1-react-nginx` / nhánh `archive/v1`)**: Frontend phục vụ bằng Nginx tĩnh.
- Cả 2 phiên bản dùng chung volume dữ liệu (`postgres_data`, `uploads`, `ocr_models`), có thể quay lại v1 bất cứ lúc nào mà không mất dữ liệu:

```powershell
git checkout archive/v1
docker compose build frontend
docker compose up --pull never -d --wait
```

Dữ liệu DB, ảnh tải lên và model OCR nằm trong named volumes. Chuyển **mã nguồn** sang máy mới tạo môi trường độc lập; muốn chuyển dữ liệu đang dùng, xem [hướng dẫn triển khai và sao lưu](docs/OPERATIONS.md). Không chép `node_modules`, `.venv` hoặc `runtime/compose.build-dns.yml` sang máy khác.

## Chức năng

- Đăng nhập Argon2id/JWT; phân quyền `student`/`staff`/`admin`, quản trị tài khoản.
- Đủ 11 chức năng Product: bảng phân trang 10/15; thêm/sửa/chi tiết; lưu trữ (xóa mềm) một/nhiều; tìm kiếm; nhân bản một/nhiều; XLSX/JSON/XML import/export + mẫu; ẩn/hiện cột lưu `localStorage`; phím tắt `Alt+N`/`Alt+S`/`Alt+F`.
- Import xem trước (`dry_run`) rồi xác nhận, kiểm tra nguyên lô, báo lỗi theo dòng. Ảnh có xác thực, kiểm tra MIME/nội dung, giới hạn dung lượng/pixel, ghép nền trắng cho ảnh PNG/WebP trong suốt. XML cấm DTD/entity (XXE); XLSX xuất text an toàn chống Formula Injection.
- Phiếu mượn nhiều loại thiết bị; duyệt/giữ chỗ, từ chối, bàn giao, trả toàn bộ và hủy đúng state machine. Khóa transaction bảo vệ tồn kho, nhật ký audit và dashboard thống kê.
- OCR (EasyOCR CPU) đề xuất tên/mã/mô tả từ ảnh nhãn thiết bị, có bước người dùng chỉnh sửa và xác nhận trước khi lưu.

## Kiểm tra

Các dependency được pin trong `backend/requirements.lock` và `frontend/package-lock.json`. Các test ghi dữ liệu chỉ chạy trên DB tên kết thúc `_test`.

```bash
# Backend trên host, sau khi cài venv và tạo PostgreSQL labchain_test:
python3 scripts/backend.py --test-db alembic upgrade head
python3 scripts/backend.py --test-db pytest -q
backend/.venv/bin/ruff check backend
# Frontend:
npm --prefix frontend ci
npm --prefix frontend test
npm --prefix frontend run build
```

Backend local: `python3 -m venv backend/.venv`, `backend/.venv/bin/pip install -r backend/requirements.lock`, `python3 scripts/backend.py`. Frontend local `npm --prefix frontend run dev`. Không chạy host server trùng cổng container.

## OCR trong Docker

EasyOCR + PyTorch CPU được cài sẵn trong image `labchain-backend-ocr:dev`. Service `ocr-init` tải và nạp thử model trước khi API khởi động. Cache nằm trong volume `ocr_models`, dùng chung với backend. Backend Docker luôn bật OCR, kể cả `.env` cũ có `OCR_ENABLED=false`.

```bash
docker compose logs ocr-init
docker compose logs --tail=100 backend
# Kiểm tra lại cache nếu lần tải đầu bị gián đoạn:
docker compose run --rm ocr-init
```

Model mặc định đọc `en`/`vi`; sửa `OCR_LANGUAGES` trong `.env` rồi chạy lại script nếu cần ngôn ngữ khác. Ảnh mẫu: [equipment-label.png](docs/samples/equipment-label.png).

## Tài liệu

[API](docs/API.md) · [ERD](docs/ERD.md) · [Kiến trúc](docs/ARCHITECTURE.md) · [Kịch bản demo](docs/DEMO_SCRIPT.md) · [Backup/restore và vận hành](docs/OPERATIONS.md).
