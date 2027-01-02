# Báo cáo Kiến trúc Bảo mật & Đối chiếu OWASP Top 10 — EPU Lab (`v2-secure-web`)

Tài liệu kỹ thuật phục vụ môn **Phát triển phần mềm web an toàn**, mô tả mô hình đe dọa (STRIDE), kiến trúc phòng thủ nhiều lớp (Defense in Depth), bảng đối chiếu **OWASP Top 10 (2021)** và kịch bản Demo **Attack → Defense** thực tế trên hệ thống **EPU Lab**.

---

Xem [kịch bản nghiệm thu và kết quả kiểm thử](NGHIEM_THU_WEB_AN_TOAN.md) cho phiên bản tích hợp bảo mật IoT. Bảng dưới dùng OWASP Top 10 phiên bản 2021 để phân loại rủi ro, chưa phải chứng nhận tuân thủ. Cấu hình biên HTTPS chỉ áp dụng khi triển khai qua đường hầm đã cấu hình. Bản demo chạy trên HTTP tại địa chỉ loopback.

## 1. Kiến trúc Phòng thủ Nhiều lớp (Defense in Depth)

Hệ thống tách biệt rõ 4 vùng tin cậy (Trust Boundaries):
1. **Biên Internet (Cloudflare Zero Trust Tunnel / TLS 1.3)**: Mã hóa toàn bộ lưu lượng HTTPS, ẩn địa chỉ IP thật của máy chủ nội bộ, gắn `CF-Connecting-IP` & `X-Forwarded-Proto: https`.
2. **Tầng Frontend Node.js 24 Express BFF (`frontend/server/app.mjs`)**:
   - Chạy non-root (`USER node`, `uid=1000`), tắt `X-Powered-By`.
   - Áp đặt HTTP Security Headers: `Content-Security-Policy` (CSP), `Strict-Transport-Security` (HSTS trên HTTPS), `Permissions-Policy` (`camera=(self)`), `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`.
   - Rate Limiter cửa sổ trượt chống flood ngay tại biên BFF (`429` + `Retry-After`) và chặn payload upload > 6 MiB (`413`).
3. **Tầng Backend FastAPI REST API (`backend/app/`)**:
   - Xác thực đa lớp: Argon2id, JWT (`HS256` + `jti` + `tv` + `sid`, kiểm tra phiên còn hiệu lực tại mỗi yêu cầu xác thực), Refresh Token Rotation lưu trong cookie `HttpOnly; SameSite=Lax`, chống CSRF (Double-Submit Cookie + kiểm tra `Origin`), 2FA TOTP (RFC 6238, bí mật mã hóa Encrypt-then-MAC trong DB + 8 mã dự phòng), Account Lockout lưu PostgreSQL, chính sách mật khẩu NIST SP 800-63B.
   - Siết CORS theo whitelist tường minh, ẩn Swagger (`/docs`, `/openapi.json`) ngoài `development`, global error handler ẩn stack trace.
4. **Tầng Dữ liệu PostgreSQL & Tệp tin riêng tư**:
   - SQLAlchemy ORM parameterized queries, khóa giao dịch `SELECT ... FOR UPDATE`, lưu ảnh ngoài webroot và chỉ phát qua API có xác thực, bảng `audit_logs` gắn chuỗi băm **SHA-256 Tamper-Evident Hash Chain** (cấp số thứ tự bằng PostgreSQL advisory lock).

---

## 2. Mô hình hóa Mối đe dọa (STRIDE Threat Model)

| Mối đe dọa (STRIDE) | Rủi ro trên EPU Lab | Biện pháp phòng thủ đã triển khai |
|---|---|---|
| **S – Spoofing** (Giả mạo danh tính) | Đoán mật khẩu, trộm JWT/Refresh Token, giả mạo `alg:none` | Argon2id + Timing-attack mitigation (`_dummy_hash`), Account Lockout (5 lần sai khóa 5 phút), 2FA TOTP (Google Authenticator), Refresh Token Rotation + Reuse Detection, JWT strict `algorithms=["HS256"]` + `iss`/`aud`/`tv` |
| **T – Tampering** (Sửa đổi dữ liệu) | Sửa payload gửi lên (Mass Assignment), sửa file XML/XLSX/ảnh, sửa lén nhật ký trong DB | Pydantic `extra="forbid"`, chặn XXE & Formula Injection, xác thực magic-byte + re-encode JPEG, **Audit Log SHA-256 Hash Chain** phát hiện sửa trực tiếp trong SQL |
| **R – Repudiation** (Chối bỏ hành vi) | Người dùng phủ nhận hành vi duyệt mượn, đổi quyền, hoặc tấn công brute-force | Mọi hành động nhạy cảm (`LoginSuccess`, `LoginFailed`, `AccountLocked`, `AccessDenied`, `RefreshTokenReuseDetected`, `PasswordChanged`, `TwoFactorEnabled`, CRUD) đều ghi IP, User-Agent, mức độ và khóa bằng SHA-256 |
| **I – Information Disclosure** (Lộ thông tin) | Lộ `password_hash`, `totp_secret`, stack trace, Swagger nội bộ, rò rỉ dữ liệu người khác | `UserOut` schema tách biệt; TOTP mã hóa Encrypt-then-MAC; global 500 handler ẩn traceback; ẩn `/docs` khi prod; RBAC & lọc IDOR theo `user.id`; 2 lớp guardrail chống Prompt Injection rò rỉ system prompt |
| **D – Denial of Service** (Từ chối dịch vụ) | Flood API đăng nhập/AI, tải ảnh Decompression Bomb cực lớn | Rate Limit 2 tầng (Node.js BFF + FastAPI), `MAX_IMAGE_PIXELS = 16MP`, giới hạn upload 5–6 MB, giới hạn `max_import_rows = 1000` |
| **E – Elevation of Privilege** (Leo thang đặc quyền) | Sinh viên gọi API Admin (`/users`, `/security/overview`), tự sửa `role` thành `admin` | Dependency `Staff` / `Admin` kiểm tra DB trực tiếp (kèm thu hồi token ngay khi đổi quyền), ghi log `AccessDenied (WARNING)`, chặn `SELF_LOCKOUT` |

---

## 3. Ma trận Đối chiếu OWASP Top 10 (2021)

| Mã OWASP | Rủi ro cụ thể | Giải pháp trong EPU Lab | Tệp mã nguồn & Kiểm thử |
|---|---|---|---|
| **A01** Broken Access Control | IDOR, leo thang quyền, Mass Assignment, Path Traversal, CSRF | 3 vai trò tài khoản gốc và quyền bổ sung trong Lab, gồm giảng viên, lọc theo `user_id`, `extra="forbid"`, `Path(name).name != name`, Double-Submit CSRF + `Origin` check | `backend/app/core/security.py`, `backend/app/infrastructure/files/storage.py`, `test_security_owasp.py` |
| **A02** Cryptographic Failures | Băm mật khẩu yếu, lộ bí mật 2FA, lộ token qua XSS | Argon2id, `JWT_SECRET >= 32` ký tự, mã hóa TOTP bằng Encrypt-then-MAC (HKDF-SHA256), Refresh Token băm SHA-256 trong DB & lưu `HttpOnly` Cookie, Access Token chỉ nằm trên RAM | `backend/app/core/security.py`, `backend/app/core/totp.py`, `frontend/src/lib/api.ts` |
| **A03** Injection | SQLi, XSS, XXE, Formula Injection, AI Prompt Injection | SQLAlchemy ORM parameterized, CSP chặn inline script, XML cấm DTD/Entity, XLSX ép kiểu chuỗi, 2 lớp AI guardrail | `backend/app/modules/inventory/transfers.py`, `backend/app/modules/ai/tools.py`, `frontend/server/app.mjs` |
| **A04** Insecure Design | Tranh chấp tồn kho (Race Condition), bỏ qua bước duyệt mượn | `SELECT ... FOR UPDATE`, state machine phiếu mượn, xác nhận thủ công trước khi lưu AI Vision/OCR | `backend/app/modules/borrowing/service.py`, `backend/app/modules/ai/vision.py` |
| **A05** Security Misconfiguration | Thiếu CSP/HSTS, lộ Swagger, CORS `*`, container root | CSP + HSTS + Permissions-Policy ở BFF; CORS whitelist; ẩn `/docs` khi prod; container chạy `USER node` | `frontend/server/app.mjs`, `backend/app/main.py`, `frontend/Dockerfile` |
| **A06** Vulnerable Components | Thư viện chứa CVE | Khóa chặt `requirements.lock` & `package-lock.json`, hỗ trợ quét thủ công bằng `scripts/security_scan.ps1` (`bandit`, `pip-audit`, `npm audit`) | `scripts/security_scan.ps1` |
| **A07** Auth & Session Failures | Brute-force, token cũ không hết hiệu lực, trộm refresh token, thiếu 2FA | Account Lockout (5 lần/5 phút), NIST Password Policy, `token_version` revocation, Refresh Token Rotation + Reuse Detection, 2FA TOTP + 8 Backup Codes | `backend/app/modules/identity/router.py`, `backend/app/core/password_policy.py`, `frontend/src/features/ProfilePage.tsx` |
| **A08** Data & Software Integrity | Upload ảnh độc hại, sửa xóa nhật ký kiểm toán | Pillow verify + flatten + re-encode JPEG; **Audit Log SHA-256 Hash Chain** phát hiện sửa đổi tức thì | `backend/app/modules/audit/service.py`, `frontend/src/features/SecurityPage.tsx` |
| **A09** Logging & Monitoring | Không phát hiện bị tấn công brute-force hoặc truy cập trái phép | Ghi đầy đủ `LoginFailed`, `AccountLocked`, `AccessDenied`, `RefreshTokenReuseDetected` kèm IP/UA + trang Admin **An ninh & Nhật ký (`/security`)** | `backend/app/modules/reporting/router.py`, `frontend/src/features/SecurityPage.tsx` |
| **A10** SSRF | Người dùng ép server gọi URL nội bộ | Mọi endpoint upload chỉ nhận file binary trực tiếp (không nhận URL tải về); AI provider chỉ dùng `AI_BASE_URL` cố định do admin cấu hình trong `.env` | `backend/app/modules/ai/provider.py` |

---

## 4. Kịch bản Demo Attack → Defense khi Bảo vệ

1. **Chạy quét tự động DevSecOps & OWASP Suite**:
   ```powershell
   .\scripts\security_scan.ps1
   ```
   Trình chiếu kết quả `bandit` (SAST), `npm audit` (SCA) và toàn bộ 12 bài test tấn công OWASP trong `test_security_owasp.py` đều xanh.
2. **Demo bắn thử trực tiếp SQL Injection & HTTP Flood (DoS 2 tầng)**:
   ```powershell
   .\scripts\demo_sqli_ddos.ps1
   ```
   Trình chiếu trực tiếp 6 kịch bản SQLi / `ORDER BY` / LIKE wildcard (`%%%%`) bị vô hiệu hóa, 30 request HTTP Flood bị chặn lần lượt ở FastAPI (từ req #11, `429`) và Node.js Express BFF (từ req #26, `429` kèm `Retry-After`), và payload bom >6 MiB bị chặn ngay tại BFF (`413`). Kết hợp giới hạn CPU/RAM Docker (`512m`/`2560m`/`512m`) và Uvicorn `--limit-concurrency 100`.
2. **Demo trực tiếp Brute-force → Account Lockout → Mở khóa trên Dashboard**:
   - Đăng nhập sai 5 lần liên tiếp vào tài khoản sinh viên → hệ thống trả `423 Locked` (chặn cả mật khẩu đúng trong thời gian khóa).
   - Đăng nhập Admin → mở mục **An ninh & Nhật ký (`/security`)** → thấy cảnh báo `CRITICAL: AccountLocked`, bấm **Mở khóa** → sinh viên đăng nhập lại bình thường.
3. **Demo 2FA TOTP & Khôi phục phiên an toàn**:
   - Vào **Thông tin cá nhân (`/profile`)** → bấm **Thiết lập 2FA ngay** → quét QR bằng Google Authenticator → nhập mã 6 số → nhận 8 mã dự phòng.
   - Nhấn **F5** tải lại trang → phiên đăng nhập được khôi phục mượt nhờ `HttpOnly` Refresh Cookie + `X-CSRF-Token` (mở DevTools Application → không lưu access token vào Local Storage).
4. **Demo Toàn vẹn Nhật ký SHA-256**:
   - Bấm **Kiểm chứng chuỗi băm SHA-256** trên `/security` → xem số bản ghi đã kiểm tra, thời điểm kiểm chứng, số bản ghi cũ ngoài phạm vi và mã băm cuối chuỗi. Kết quả phản ánh các bản ghi được kiểm tra ở thời điểm đó.
   - Có thể chứng minh bằng test `test_a08_a09_audit_sha256_hash_chain_and_tamper_detection`: ngay khi SQL sửa lén 1 dòng `audit_logs`, API lập tức báo đỏ và chỉ chính xác số `seq` & `id` bị sửa!
