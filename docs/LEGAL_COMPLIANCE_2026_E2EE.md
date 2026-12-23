# Tài liệu Bảo vệ Đồ án: Mã hóa Đầu-Cuối (E2EE) & Tuân thủ Luật Bảo vệ Dữ liệu Cá nhân 2026 — EPU Lab

Tài liệu ngắn gọn phục vụ **bảo vệ đồ án môn Phát triển phần mềm web an toàn**, tập trung đúng vào 1 vấn đề trọng tâm: **ngăn chặn quản trị viên/người cầm DB đọc lén tin nhắn, hình ảnh, video riêng tư của người dùng** theo khung pháp lý mới của Việt Nam (**Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15**, hiệu lực **01/01/2026**).

---

## 1. Vấn đề thực tế cần giải quyết

Ở các web thông thường, tin nhắn và ảnh/video giữa người dùng A và B chỉ được mã hóa khi truyền qua HTTPS, còn khi vào máy chủ thì **lưu dạng văn bản rõ (plaintext)** trong Database và lưu nguyên file `.jpg`/`.mp4` trên ổ đĩa.

**Rủi ro:**
- Admin hoặc người có quyền truy cập Database chỉ cần chạy `SELECT * FROM ...` hoặc mở thư mục `uploads/` là đọc và lấy được hết tin nhắn, ảnh, video riêng tư của người dùng để phát tán.
- Nếu lộ bản sao lưu DB (DB Leak), toàn bộ lịch sử trò chuyện của hàng trăm người dùng bị lộ ngay lập tức.

---

## 2. Cơ sở pháp lý (Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15 — hiệu lực 01/01/2026)

Khi trình bày chỉ cần nhớ gọn **3 điều khoản chính** đã được ánh xạ thẳng vào tính năng của EPU Lab:

| Điều khoản | Nội dung ngắn gọn | Cách EPU Lab đáp ứng |
|---|---|---|
| **Khoản 3 Điều 2** | Đời sống riêng tư, nội dung trao đổi cá nhân và thông tin tài khoản số là **dữ liệu cá nhân nhạy cảm**. | Tách riêng tính năng **Nhắn tin bảo mật (`/messages`)** có mã hóa đầu-cuối cho text, ảnh, video; danh bạ tìm kiếm ẩn số điện thoại cá nhân. |
| **Điều 12** | **Mã hóa dữ liệu cá nhân** giúp người không có khóa không đọc được; đồng thời luật nêu rõ *"dữ liệu đã mã hóa vẫn là dữ liệu cá nhân"* nên vẫn phải kiểm soát truy cập chặt. | Bảo vệ **2 lớp**:<br>1. **Client (trình duyệt)** mã hóa trước khi gửi bằng Web Crypto API (**ECDH P-256 + AES-256-GCM**).<br>2. **Server** chặn luôn quyền đọc chéo: Admin không thuộc hội thoại gọi API nhận **`403 Forbidden`**. |
| **Điều 23** | Phải phát hiện và **thông báo vi phạm dữ liệu cá nhân trong 72 giờ** kèm biên bản sự cố. | Trang **An ninh & Nhật ký (`/security`)** ghi nhận tức thì mọi hành vi truy cập trái phép (`E2eeAccessDenied`, `AccountLocked`...) và khóa bằng **chuỗi băm SHA-256** chống sửa xóa log. |

---

## 3. Luồng hoạt động ngắn gọn (Dễ giải thích trong 1 phút)

1. **Tạo khóa tại trình duyệt:** Mỗi người dùng có 1 cặp khóa **ECDH P-256** (khóa công khai lưu ở Server để người khác tìm thấy; khóa bí mật được mã hóa bằng **khẩu lệnh E2EE riêng** của người dùng trước khi sao lưu nên Server không bao giờ biết khóa bí mật).
2. **Mã hóa trước khi gửi:** Khi A gửi text, ảnh hoặc video cho B, trình duyệt của A dùng khóa công khai của B để tính ra khóa chung và mã hóa toàn bộ nội dung (kể cả tên file gốc và dữ liệu ảnh/video) bằng **AES-256-GCM**.
3. **Server chỉ lưu bản mã:** PostgreSQL chỉ lưu chuỗi ký tự mã hóa (`ciphertext_b64`), ổ đĩa chỉ lưu file `.enc` vô danh (không còn định dạng JPG/MP4).
4. **Giải mã tại đầu cuối:** Trình duyệt của B tải bản mã về, dùng khóa bí mật trên RAM để giải mã rồi hiển thị text, ảnh và phát video bình thường.

---

## 4. Kịch bản Demo 4–5 phút khi Bảo vệ (Gọn — Đánh đúng trọng tâm)

1. **Cho thầy xem quy mô thật (30 giây):**
   - Đăng nhập `admin@epu.vn` → mở **Tài khoản (`/users`)** cho thấy hệ thống đã giả lập **377 tài khoản** (sinh viên, cán bộ, quản trị), tìm kiếm/lọc mượt.
2. **Demo người dùng đầu-cuối xem bình thường (1 phút 30 giây):**
   - Đăng nhập `user@epu.vn` → mở **Nhắn tin bảo mật (`/messages`)** → nhập khẩu lệnh demo `EpuE2ee@2026`.
   - Mở hội thoại với **Nguyễn Minh Anh** (`staff@labchain.local`): chỉ cho thầy thấy đọc được đủ **văn bản, 2 ảnh thiết bị thật và bấm phát video MP4 `0:04`**.
   - Bấm **"Soi bản mã DB"** trên 1 tin nhắn để thầy thấy ngay đối chiếu 2 phần (*Người dùng thấy bản rõ* vs *PostgreSQL chỉ lưu bản mã*).
3. **Demo Admin đọc lén đều thất bại (1 phút 30 giây):**
   - Mở PowerShell chạy đúng 1 lệnh:
     ```powershell
     powershell -ExecutionPolicy Bypass -File .\scripts\demo_e2ee_insider_threat.ps1
     ```
   - Chỉ 3 kết quả xanh trên màn hình:
     - Admin chạy `SELECT * FROM e2ee_messages` chỉ thấy chuỗi mã hóa, tìm `ILIKE '%ESP32%'` ra **0 kết quả**.
     - Admin mở thẳng file video `.enc` trên ổ đĩa → `JPEG=False | PNG=False | MP4(ftyp)=False` (không mở được bằng VLC/Photo Viewer).
     - Admin dùng JWT Admin gọi API đọc hội thoại người khác → bị chặn **`HTTP 403`** và tự ghi cảnh báo vào Nhật ký.
4. **Chốt bài trên Dashboard An ninh (30 giây):**
   - Mở **An ninh & Nhật ký (`/security`)** chỉ vào thẻ **Phủ sóng E2EE (`372/377`)** và thanh xanh **Chuỗi băm SHA-256 toàn vẹn 100%** → kết thúc ngắn gọn.

---

## 5. Một vài câu Giảng viên hay hỏi & Cách trả lời ngắn gọn

- **Hỏi: "Nếu người dùng đổi máy tính hoặc F5 trang thì có xem lại được tin nhắn cũ không?"**
  - *Trả lời:* Có ạ. Khóa bí mật của người dùng được mã hóa tại trình duyệt bằng khẩu lệnh E2EE riêng (PBKDF2 310.000 vòng + AES-256-GCM) trước khi lưu bản mã lên server. Đổi máy chỉ cần nhập lại khẩu lệnh E2EE để giải mã khóa vào RAM trình duyệt; máy chủ không biết khẩu lệnh nên vẫn không đọc được.
- **Hỏi: "Admin sửa dữ liệu trong bảng `e2ee_messages` hoặc `audit_logs` thì hệ thống có biết không?"**
  - *Trả lời:* Có ạ. Nếu sửa dù chỉ 1 byte bản mã tin nhắn/video, thẻ xác thực **GCM Auth Tag** và mã băm **SHA-256** sẽ báo lỗi ngay khi giải mã. Còn nếu sửa trực tiếp bảng `audit_logs`, chức năng **Kiểm chứng chuỗi băm SHA-256** trên `/security` sẽ phát hiện và chỉ rõ đúng dòng bị sửa.
- **Hỏi: "Vì sao phải chặn thêm `HTTP 403` ở API dù dữ liệu đã mã hóa rồi?"**
  - *Trả lời:* Theo **Điều 12 Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15**, dữ liệu cá nhân sau khi mã hóa vẫn là dữ liệu cá nhân. Do đó hệ thống áp dụng phòng thủ 2 lớp: vừa mã hóa đầu-cuối, vừa chặn truy cập trái phép ở tầng API và ghi log cảnh báo để đáp ứng quy định kiểm soát nội bộ.
