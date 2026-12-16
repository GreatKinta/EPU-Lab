# Kịch bản trình diễn

Chạy `./setup-linux.sh` hoặc `.\setup-windows.bat`. Mở http://localhost:5173. Tài khoản `{admin,staff,student}@labchain.local`; mật khẩu trong dòng `DEMO_PASSWORD` của `.env`. Không dùng tài khoản demo cho môi trường thật.

## Quản lý thiết bị (11 chức năng Product) & AI OCR

1. Login `staff`. Mở **Thiết bị**, đổi 10/15 mỗi trang, sắp xếp cột Đơn giá, tìm `Arduino` hoặc `EQ-0001`.
2. Nhấn `Alt+N` mở biểu mẫu, tạo thiết bị `DEMO-001`. Nhấn `Alt+S` lưu. Mở chi tiết xem đủ field Product và timestamps; sửa tên/ảnh.
3. Nhân bản một mục, chọn hai checkbox và nhân bản nhiều. Chọn các bản sao và lưu trữ nguyên lô.
4. Tắt cột đơn giá trong **Cột hiển thị**, reload/login lại để kiểm tra lựa chọn vẫn còn (`localStorage`). Nhấn `Alt+F` đưa focus vào tìm kiếm.
5. Tải mẫu XLSX/JSON/XML, đổi mã để không trùng. Kiểm tra xem trước (`dry_run`), rồi xác nhận nhập. Thử số lượng âm/trùng mã để thấy lỗi theo dòng và không lưu dở dang. Xuất dữ liệu theo từ khóa đang tìm.
6. Mở **Thêm thiết bị** → **Quét ảnh nhãn thiết bị** → dùng `docs/samples/equipment-label.png` → đọc bằng EasyOCR → sửa gợi ý → áp dụng → nhập phân loại/số lượng/giá → Lưu. Trước khi Lưu, không có thiết bị mới trong DB.
7. Login `student` để thấy chức năng thêm/sửa/xóa/nhập/xuất thiết bị bị ẩn và API vẫn từ chối thao tác ghi (`403`).

## Quy trình Mượn / Trả & Thống kê

1. Login `student`, tạo phiếu mượn có hai loại thiết bị với hạn trả tương lai. Student chỉ thấy phiếu của mình.
2. Login `staff`, duyệt phiếu → tồn kho khả dụng giảm ngay. Bàn giao thiết bị → Nhận trả toàn bộ → tồn kho khôi phục và thống kê Dashboard cập nhật số phiếu đã hoàn trả.
3. Login `admin`, mở **Tài khoản** để tạo/cập nhật phân quyền tài khoản và kiểm tra cơ chế chống tự khóa tài khoản admin đang dùng.
