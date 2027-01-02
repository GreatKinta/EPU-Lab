# EPU Lab · Nghiệm thu Phát triển phần mềm web an toàn

**Câu hỏi trình bày** — Khi sinh viên chia sẻ mạch IoT rồi đổi ý, hệ thống làm gì nếu người nhận vẫn đang mở trang cũ? Thao tác này nối ba nội dung của môn học gồm kiểm soát truy cập, quản lý phiên và giám sát sự kiện.

## Chuẩn bị trước buổi demo

- Bật Docker Desktop. Từ thư mục EPU-Lab chạy `docker compose ps`. Nếu các container đã tạo đang dừng, dùng `docker compose start postgres mqtt simulator backend frontend`, rồi chờ backend và frontend báo healthy.
- [Web chính](http://127.0.0.1:5173/lab) dùng dữ liệu hiện tại. [Bản tập thử](http://127.0.0.1:5184/lab) có dữ liệu độc lập. Dùng cùng **một cổng** cho mọi cửa sổ trong một lần demo. Cookie trên cùng hostname có thể dùng chung giữa các cổng, nên đóng cửa sổ thử hoặc tách hồ sơ trình duyệt khi chuyển môi trường.
- Trên bản thử đã khởi tạo, mở Edge thường cho A (`student@labchain.local`), Edge InPrivate cho B (`staff@labchain.local`) và Chrome cho quản trị (`admin@labchain.local`). Chỉ dùng mật khẩu demo của dự án. Đăng nhập trước khi chiếu. Không dùng hai tab chung cookie để đóng hai vai.
- Để khởi động lại các container thử đã có, dùng `docker compose -p epu_iot_test -f docker-compose.yml -f compose.iot-test.yml start postgres mqtt simulator backend frontend`. Nếu chưa khởi tạo, xem [hướng dẫn IoT](IOT_LAB.md). Bản thử tắt OCR và AI. Không chạy seed vào web chính.
- Lưu bản đang làm trước khi tải lại. Phiên được tạo trước bản nâng cấp có thể cần đăng nhập lại một lần.

## Mở Security Lab bằng tài khoản quản trị

Trên [web chính](http://127.0.0.1:5173/security-lab) hoặc [bản thử](http://127.0.0.1:5184/security-lab), chọn **Security Lab** ngay dưới **An ninh & Nhật ký**. Với tab đã mở từ bản cũ, lưu công việc rồi bấm Ctrl+F5. Sinh viên được chuyển về trang tổng quan khi truy cập đường dẫn này.

1. **Tổng quan** — Chọn lần lượt Trình duyệt, Cổng web, Máy chủ API và Dữ liệu. Dùng ví dụ mở lại một dự án đã thu hồi bên dưới để giải thích trách nhiệm của từng tầng.
2. **HTTP Headers** — Mở một dòng để xem giá trị do Express trả về cho trang HTML. Khi chạy localhost bằng HTTP, năm mục được tính và HSTS được ghi riêng là cần HTTPS. Nút **Kiểm tra lại** đọc lại phản hồi cùng nguồn, trạng thái hệ thống và mẫu nhật ký. Không nhập địa chỉ bên ngoài.
3. **Phiên & nhật ký** — Chọn một bước của vòng đời JWT để minh họa. Mở hai bản ghi liền nhau để so sánh mã trước và mã bản ghi. Sơ đồ chỉ minh họa, muốn thu hồi phiên thật cần vào Thông tin cá nhân.
4. **OWASP Top 10** — Mở A01, A07 và A09 để liên hệ quyền trên mạch, xác thực và nhật ký. Mười nhóm theo [OWASP 2021](https://owasp.org/Top10/2021/) dùng để đối chiếu, chưa chứng nhận tuân thủ. Xem [hướng dẫn HTTP Headers của OWASP](https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html).
5. **Kiểm thử** — Xem thời điểm chạy và các bộ kiểm thử. Để cập nhật số liệu, chạy `python -B tools/collect_security_results.py` từ thư mục gốc trên máy Windows đã có Docker, volume epu_iot_node với các gói frontend và mô hình OCR. Sau khi các bộ kiểm thử đạt, build và khởi động lại frontend. Số liệu này được đóng gói cùng bản build, độc lập với kiểm tra trên web.
6. **Xuất PDF** — Chọn **Lưu dưới dạng PDF**, khổ A4, tắt đầu trang và chân trang của trình duyệt. Báo cáo ba trang chỉ chứa số liệu tổng hợp, môi trường, thời điểm và bảng đối chiếu. Dữ liệu khác nhau giữa cổng 5173 và 5184.

Kiểm tra giao diện Security Lab riêng trên bản thử bằng `uv run --no-project --with playwright python tools/check_security_lab.py`. Lệnh dùng Edge và lưu báo cáo demo tại `output/pdf/EPU-Lab-Security.pdf`.

## Thao tác trực quan ngay trong Security Lab

Chọn **Demo phòng thủ** ở đầu trang hoặc tab **Phòng thủ Web**. Các điều khiển minh họa thay đổi trạng thái cục bộ. Bấm **Đặt lại ví dụ** để bắt đầu lại. Nút **Kiểm tra lại** ở đầu trang dùng để cập nhật số liệu thực tế.

| Tình huống | Cách trình diễn | Phạm vi |
| --- | --- | --- |
| SQL Injection | Đổi tên có dấu nháy như O’Brien sang tên thiết bị và theo dõi vùng tham số. | Mẫu SQL cố định và dữ liệu tách rời. Kiểm thử thật trong bộ backend tách biệt. |
| XSS | Quan sát chuỗi có thẻ b hiện nguyên văn. | Áp dụng cho nội dung văn bản của React. |
| CSRF | Bỏ chọn một trong hai điều kiện rồi bật lại. | Minh họa mã 403 trước bước xác thực phiên. |
| Giới hạn tần suất | Chọn **Minh họa vượt hạn mức**. Với ví dụ 8 lượt và ngưỡng 5, có 3 lượt 429. | Đồ thị phía dưới lấy từ cổng Express thật. Bộ đếm trong bộ nhớ, gồm phút hiện tại và 11 phút trước, không tính 429 do backend. Đây chưa phải kiểm thử DDoS. |
| Khóa tài khoản | Bấm **Thêm một lần sai** đến khi thấy 423. | Mô phỏng lấy ngưỡng thật từ cấu hình. Danh sách giờ mở khóa thật đã ẩn danh. |
| Phân quyền | Chuyển qua 4 vai trò và so sánh quyền nộp, chấm bài, hỗ trợ, xem nhật ký. | Không đổi vai trò tài khoản hiện tại. |
| Bảo mật phiên | Chọn **Làm mới B** rồi **Thu hồi B**. | Minh họa phiên A vẫn còn hiệu lực. Dùng Thông tin cá nhân để kiểm tra thật trên tài khoản thử. |
| Giám sát | Đọc số liệu 24 giờ, mở An ninh & Nhật ký. | Các nhóm có thể trùng sự kiện, không cộng tổng để ước lượng số cuộc tấn công. |

## Demo Hộp thư trong hai cửa sổ

1. Mở [Hộp thư hỗ trợ bản thử](http://127.0.0.1:5184/contact) với sinh viên và cán bộ ở hai hồ sơ trình duyệt riêng. Sinh viên chọn **Tạo phiếu hỗ trợ**, ghi tiêu đề, mô tả, chọn **Gửi yêu cầu**. Cuộc trò chuyện mở ngay trong phiếu.
2. Cán bộ chọn đúng tiêu đề trong danh sách, bấm **Tiếp nhận**, nhắn tin. Sinh viên trả lời. Khi cửa sổ đang hoạt động, lịch sử cập nhật sau khoảng 3 giây, danh sách sau khoảng 5 giây. Nhấn Enter để gửi, Shift+Enter để xuống dòng.
3. Cán bộ bấm **Đóng phiếu**. Sinh viên vẫn đọc được lịch sử và không gửi thêm được. Cán bộ có thể **Mở lại phiếu**. Dùng nút mũi tên để trở về danh sách trên điện thoại.
4. Chọn **Tin nhắn riêng · E2EE** để phân biệt hai phạm vi. Nội dung hỗ trợ không mã hóa đầu cuối, người gửi cùng nhóm cán bộ và quản trị được xem. Chat riêng dùng cơ chế mã hóa đầu cuối hiện có, không tự sao chép nội dung phiếu.
5. Kiểm thử giao diện bằng `uv run --no-project --with playwright python tools/check_support_web.py` trên bản 5184. Mỗi lần chạy tạo một phiếu thử. Các bài kiểm tra quyền và lịch sử nằm trong [test_support_thread.py](../backend/tests/test_support_thread.py).

## Kịch bản 5 phút

| Thời gian | Thao tác | Điểm cần giải thích |
| --- | --- | --- |
| 0:00–0:45 | A vào **Phòng Lab IoT**, chọn bài 18 **Nông trại thông minh**, đổi tên để dễ nhận ra. Bấm **Chạy Python**, thử đổi độ ẩm đất, dừng rồi bấm **Lưu** hoặc đợi **Đã lưu**. | Dự án lưu và phiên điều khiển trực tiếp là hai tài nguyên khác nhau. |
| 0:45–1:30 | A vào **Dự án của tôi → Chia sẻ & thu hồi**, nhập email B, chọn 24 giờ, bấm **Chia sẻ**. | Chủ dự án xem được người nhận và thời hạn. Các mức gồm 1 giờ, 24 giờ, 7 ngày hoặc vô thời hạn. Nên dùng mức hữu hạn. |
| 1:30–2:15 | B vào **Dự án của tôi**, chọn **Mở bản sao**. Quay về **Dự án của tôi** và giữ màn hình đó. | B có thể làm việc trên bản sao. Quyền này không cho phép ghi đè bản gốc hoặc gửi lệnh vào phiên của A. |
| 2:15–3:00 | A bấm **Thu hồi** bên cạnh B. Trên màn hình B còn giữ danh sách cũ, bấm ngay **Mở bản sao** lần nữa. | Máy chủ kiểm tra lại và trả HTTP 403, mục chia sẻ biến mất. Nếu danh sách đã tự cập nhật sau 30 giây, mục biến mất trước khi bấm là đúng. Không có yêu cầu bị từ chối thì cũng không có cảnh báo mới. |
| 3:00–4:15 | Quản trị vào **An ninh & Nhật ký → Làm mới → Phòng Lab**. Đọc các dòng theo thời gian từ dưới lên. Mở dấu cộng tại dòng **Từ chối truy cập Lab** đúng thời điểm, xem thao tác `open_shared`. Chọn **Tiếp nhận → Hoàn tất**. | Đối chiếu người thực hiện, mã đối tượng và thời điểm. Mỗi bước xử lý tạo một sự kiện mới. Mục **Tất cả** cho phép xem các bước này. |
| 4:15–5:00 | Bấm **Kiểm chứng chuỗi băm SHA-256**. Đọc số đã kiểm tra, số ngoài phạm vi, thời điểm và mã cuối chuỗi. | Hệ thống tính lại chuỗi để phát hiện sai lệch trong phần có liên kết băm. Trạng thái đã xử lý vẫn giữ sự kiện gốc. |

**Nếu cần minh họa thu hồi phiên** — Sau phần chia sẻ, đăng nhập cùng tài khoản A ở hai trình duyệt khác nhau. Ở cửa sổ đầu mở **Thông tin cá nhân → Phiên đăng nhập đang hoạt động**. Đối chiếu trình duyệt và giờ cấp phiên, chỉ thu hồi phiên thứ hai vừa tạo. Tải lại cửa sổ thứ hai để thấy màn hình đăng nhập. Cửa sổ đầu vẫn hoạt động. Tên trình duyệt chỉ hỗ trợ nhận biết, máy chủ xác minh định danh phiên.

## Câu hỏi giảng viên có thể đặt

- **Tại sao đã ẩn nút mà vẫn kiểm tra lại?** Trang có thể giữ dữ liệu cũ. Chỉ máy chủ biết quyền tại thời điểm mở, nên máy chủ kiểm tra chủ sở hữu, quyền cấp cho tài khoản và hạn chia sẻ. Dữ liệu trả về trong danh sách cho người nhận chỉ đủ để hiển thị mục chia sẻ.
- **Thu hồi có xóa bản sao đã có không?** Quyền mở từ bản gốc chấm dứt. Bản đã sao chép hoặc xuất ra trước đó vẫn tồn tại.
- **401 khác 403 ra sao trong demo?** Thiết bị đã bị thu hồi cần đăng nhập lại (401). Người dùng B vẫn đăng nhập hợp lệ nhưng quyền mở dự án đã hết (403).
- **Làm sao biết phiên đã bị khóa khi JWT còn hạn?** Mã `sid` liên kết access token với nhóm phiên của một lần đăng nhập. API kiểm tra nhóm này còn hoạt động. Làm mới token vẫn giữ nhóm đó. Kiểm thử cũng xác nhận thiết bị khác còn dùng được.
- **Chỉ số trên biểu đồ có ý nghĩa gì?** 12 khoảng hai giờ trong 24 giờ. Phiên đăng nhập còn hạn có thể thuộc cùng một người. Mô phỏng đang chạy được tính khi có tín hiệu trong 6 giây gần nhất và chưa dừng. Trang quản trị tự cập nhật sau 30 giây, nên bấm Làm mới lúc đang trình diễn.
- **Giới hạn của nhật ký?** Bản chính tại lần kiểm tra có 162 bản ghi lịch sử ngoài chuỗi. Bản thử có dữ liệu khác. Không ghi lại lịch sử để tạo cảm giác toàn vẹn. Chưa có mốc xác thực lưu độc lập bên ngoài cơ sở dữ liệu. Không suy diễn kết quả thành chứng nhận bảo mật toàn hệ thống.

## Bằng chứng và mã nguồn

| Nội dung | Nơi đối chiếu | Kết quả đợt nghiệm thu cục bộ |
| --- | --- | --- |
| Phiên, đăng xuất, quyền chia sẻ, hết hạn, sự kiện và phân quyền xử lý cảnh báo | [Kiểm thử bảo mật](../backend/tests/test_lab_security.py), [xác thực](../backend/app/core/security.py), [quản lý phiên](../backend/app/modules/identity/router.py) | 67 kiểm thử backend đạt trong bộ đầy đủ có OCR, 7 cảnh báo |
| Chủ phiên IoT, quyền giảng viên theo lớp và quyền nộp bài | [Luồng nghiệp vụ](../backend/app/lab.py), [kiểm thử liên dịch vụ](../backend/tests/iot_smoke.py) | Đạt, gồm trường hợp từ chối giảng viên ngoài lớp và người khác điều khiển |
| Hiển thị cảnh báo, lọc, kiểm chứng và xử lý | [API báo cáo](../backend/app/modules/reporting/router.py), [trang An ninh](../frontend/src/features/SecurityPage.tsx), [kiểm thử trình duyệt](../tools/check_security_web.py) | Đạt trên Edge với các phiên tách biệt, kiểm tra thêm độ rộng 390 px |
| Hồi quy giao diện và mô phỏng | [Studio](../frontend/src/features/Studio.tsx), [kiểm thử Lab](../tools/check_lab_web.py) | 39 kiểm thử frontend và 5 kiểm thử bộ mô phỏng đạt. Đã mở 47 mẫu 3D và 2 biến thể, chạy 18 bài Python và kiểm tra mạch 2D. |

Các số liệu trên là kết quả chạy cục bộ. Đợt này chưa kiểm thử xâm nhập độc lập, tải lớn hay triển khai Internet. [Tài liệu OWASP](SECURITY_OWASP.md) dùng nhóm rủi ro phiên bản 2021 làm khung đối chiếu.

## Chạy lại từ thư mục gốc bằng PowerShell

Cần Docker Desktop, các image đã build và môi trường thử ở cổng 5184 cho hai bài trình duyệt. Dùng Edge, Python và uv. Lệnh đầu tạo PostgreSQL tạm cô lập, áp dụng migration và tự dừng khi xong. Có thể bỏ `-WithOcr` khi máy thiếu model, khi đó phạm vi kiểm thử khác. Không chạy pytest với dữ liệu của ứng dụng.

```powershell
.\scripts\test_web_security.ps1 -WithOcr
docker compose -p epu_iot_test -f docker-compose.yml -f compose.iot-test.yml exec -T backend python -m tests.iot_smoke
python -B simulator/test_engine.py
uv run --no-project --with playwright python tools/check_security_web.py
uv run --no-project --with playwright python tools/check_lab_web.py
```

Chạy từng lệnh lần lượt. Bài trình duyệt bảo mật tạo một dự án có tên ngẫu nhiên và các sự kiện demo trên bản thử. Ảnh nằm trong `output/security-demo`. Dùng ảnh khi thiếu thời gian chuyển cửa sổ. Trước buổi nghiệm thu một ngày, chạy thử cả kịch bản trên đúng máy và giữ nguyên bộ image đã kiểm tra.
