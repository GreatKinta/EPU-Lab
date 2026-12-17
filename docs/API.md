# API

OpenAPI tương tác: http://localhost:8000/docs. Mọi route nghiệp vụ dưới `/api/v1`.

1. `POST /auth/login` với JSON `{ "email": "staff@labchain.local", "password": "<DEMO_PASSWORD từ .env>" }`.
   - Sinh viên tự đăng ký qua `POST /auth/register` với JSON `{ "full_name": "...", "student_code": "22810310001", "phone": "0912345678", "email": "...", "password": "<tối thiểu 12 ký tự>" }` (mặc định `role = "student"`, `student_code` duy nhất, mật khẩu băm Argon2id lưu trong PostgreSQL và trả JWT ngay).
   - Hồ sơ cá nhân: `GET /auth/me`, `PATCH /auth/me` (cập nhật `full_name`, `phone`, `student_code`), `POST /auth/me/password` (đổi mật khẩu yêu cầu mật khẩu hiện tại), `POST`/`GET`/`DELETE /auth/me/avatar` (ảnh đại diện riêng tư JPEG tối đa 512×512).
2. Gắn `Authorization: Bearer <access_token>` cho các request sau. Token hết hạn sau 30 phút; token chỉ lưu trong bộ nhớ trình duyệt.
3. `GET /equipment?page=1&page_size=15&search=Arduino&product_type=Vi+điều+khiển&sort=code` → `{items,total,page,page_size}`; chỉ nhận cỡ trang 10/15. `GET /equipment/types` trả về danh sách các `product_type` đang hoạt động để dựng bộ lọc. `sort` cho `name`/`code`/`price`/`created_at`/`quantity_total`, tiền tố `-` để giảm dần. Tìm kiếm không phân biệt hoa thường; `%` và `_` được tìm như ký tự thường.
4. CRUD, duplicate/bulk, import/export/template. Tất cả thao tác ghi thiết bị chỉ dành cho `staff`/`admin`. Export theo bộ lọc `search`/`product_type`; XLSX ghi rõ kiểu text để tránh công thức.
5. Import multipart field `file`; `format=xlsx|json|xml`; `dry_run=true` mặc định chỉ kiểm tra và xem trước tối đa 20 dòng. `dry_run=false` xác nhận nhập nguyên lô; lỗi ở bất kỳ dòng nào không lưu dòng nào. Dòng lỗi đánh số bản ghi dữ liệu từ 1; XLSX dùng sheet đầu, bỏ dòng trống và không tính header. Tối đa 1.000 dòng, 5 MiB; tổng dung lượng ZIP XLSX giải nén tối đa 25 MiB.
6. Xóa và xóa nhiều luôn lưu trữ mềm. ID/mã vẫn giữ để đối chiếu lịch sử; không tái sử dụng mã đã lưu trữ. Lô có bất kỳ thiết bị đang giữ chỗ nào bị từ chối toàn bộ. Nhân bản giữ dữ liệu mô tả, ảnh; ID, mã, timestamp mới và giữ chỗ bằng 0.
7. Ảnh: `POST /equipment/{id}/image`, đọc qua `GET` cùng URL có xác thực. Không chấp nhận `image_path` từ client. Tên file ngẫu nhiên, chuyển JPEG và bỏ metadata, ghép nền trắng cho ảnh PNG/WebP có độ trong suốt, giới hạn pixel và kích thước.

Ví dụ tạo phiếu mượn (thay UUID thiết bị hợp lệ, dùng thời gian tương lai có timezone):

```json
{
  "due_at": "2027-01-15T10:00:00+07:00",
  "items": [{"equipment_id": "<uuid>", "quantity": 2}]
}
```

`POST /loans` hỗ trợ header `Idempotency-Key` tối đa 100 ký tự. Cùng khóa/cùng user/cùng nội dung trả lại phiếu; khác nội dung trả 409. Phiếu chờ duyệt chưa giữ chỗ.

Các lệnh `/loans/{id}/approve|reject|handover|return|cancel` dùng POST. Reject yêu cầu `{reason:"..."}`; approve cho phép `{due_at:"..."}` để chỉnh hạn trả, được ghi audit. Sai trạng thái trả 409; thiếu quyền 403. Student chỉ xem phiếu của mình và hủy khi `PENDING`. Staff có thể hủy `APPROVED`, giải phóng giữ chỗ. Tất cả trả cùng lúc. Chi tiết phiếu trả kèm thông tin `student` (`full_name`, `student_code`, `phone`, `email`), `approved_by_name` và `unit_price` của từng thiết bị phục vụ in phiếu mượn. Staff/Admin có thể xuất danh sách phiếu qua `GET /loans/export?format=xlsx|json&status=...`.

Liên hệ & báo hỏng thiết bị (`/contact`):
- `POST /contact` (mọi người dùng đăng nhập): gửi yêu cầu hỗ trợ hoặc báo hỏng thiết bị (`category`: `GENERAL|EQUIPMENT_ISSUE|LOAN_SUPPORT|OTHER`, `subject`, `message`, tùy chọn `equipment_code`).
- `GET /contact`: sinh viên xem yêu cầu của chính mình; `staff`/`admin` xem tất cả kèm lọc `status` (`OPEN|IN_PROGRESS|RESOLVED`) và `category`.
- `PATCH /contact/{id}` (`staff`/`admin`): cập nhật trạng thái xử lý và gửi phản hồi (`staff_reply`).

`POST /ai/ocr/equipment`: multipart file ảnh, `staff`/`admin`; trả `raw_text`, `confidence`, `suggestions`, `requires_confirmation`. Không ghi thiết bị. OCR chưa bật/model chưa cài trả 503 có mã cụ thể.

`POST /ai/scan/equipment?mode=auto|vision|barcode|ocr`: multipart file ảnh (mọi người dùng đăng nhập, giới hạn 15 lượt/phút/người dùng). Kết hợp giải mã QR Code / Barcode 1D bằng OpenCV 5.0, tra cứu thiết bị trùng trong PostgreSQL (`existing_match`), nhận diện ảnh sản phẩm thật ra đầy đủ thông số kỹ thuật (`name`, `code_candidate`, `product_type`, `unit`, `description`) bằng AI Vision (Gemini / OpenAI-compatible) và tự động fallback sang EasyOCR cục bộ khi mất mạng/thiếu API key. Luôn trả `requires_confirmation: true` và không tự ghi DB.

Trợ lý AI Chatbot (Hybrid Gemini / OpenAI-compatible + Trợ lý DB nội bộ):
- `GET /ai/chat/status` (mọi người dùng đăng nhập): kiểm tra trạng thái bật/tắt, model đang cấu hình (`llm_configured` không bao giờ lộ `AI_API_KEY`) và danh sách `quick_prompts` theo vai trò.
- `POST /ai/chat` (mọi người dùng đăng nhập, giới hạn 20 lượt/phút/người dùng): nhận `{ "message": "...", "history": [...] }`, truy vấn dữ liệu thật từ PostgreSQL đúng phạm vi RBAC của người dùng, tổng hợp bằng LLM (hỗ trợ đa khóa `AI_API_KEY` + `AI_FALLBACK_API_KEYS` tự động chuyển tức thì kèm cooldown 60 giây khi gặp 429/503/timeout, và chuỗi model dự phòng `AI_FALLBACK_MODELS`) hoặc tự động chuyển sang Trợ lý DB nội bộ khi thiếu key/lỗi mạng; trả `reply`, `engine`, `mode`, `cards` (kèm nút điều hướng điền sẵn biểu mẫu), `suggestions` và `requires_confirmation: true` (không tự ghi DB).

`/dashboard/summary` và `/audit/events` lọc quyền; `admin` có `/users` GET/POST và `/users/{id}` PATCH. Người dùng không thể tự khóa/hạ quyền tài khoản admin đang dùng.

Lỗi nghiệp vụ: `{code,message,details?}`; validation 422, authentication 401, authorization 403, missing 404, conflict 409, file size 413, service unavailable 503.
