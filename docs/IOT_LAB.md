# EPU Lab · Hướng dẫn thực hành IoT

Mở **Phòng Lab IoT** trong thanh bên. Bấm **Tự thiết kế** hoặc chọn một trong 18 bài mẫu. Bản mẫu được mở dưới dạng bản sao. Nút **Lưu** tạo dự án cá nhân. Sau lần sửa, ứng dụng tự lưu khi mạch dừng và không có lỗi.

## Bàn thực hành 3D

[Mở bản chạy thử](http://127.0.0.1:5173/models/lab) để thử ngay trên trình duyệt. Bản này dùng quy tắc cố định cho ba bài, không yêu cầu tài khoản và không lưu thay đổi. [Phòng Lab IoT](http://127.0.0.1:5173/lab) dùng dự án đăng nhập, bộ mô phỏng Python và Blockly của hệ thống.

Cả 18 bài hỗ trợ chuyển giữa **Bàn 3D** và **Mạch 2D**. Mở [Thư viện 3D](http://127.0.0.1:5173/models/catalog) để tìm tên linh kiện, xoay và tải tệp GLB. Có 47 mục, gồm 45 loại trong danh sách thêm linh kiện, điện trở minh họa đi kèm LED và đồng hồ trong bài mẫu. Nút nhấn và breadboard có thêm phiên bản Adafruit. Một số tệp GLB chứa nhiều linh kiện. Trình xem điều chỉnh tỷ lệ theo khung hình.

### Gỡ linh kiện và chạy lại

1. Nhấn **Dừng** nếu đang chạy. Nút **Chạy Python** hoặc **Chạy Blockly** nằm cạnh **Hoàn tác** trên thanh cố định khi cuộn.
2. Nhấp chuột phải vào linh kiện trên bàn 3D hoặc nút tín hiệu và chọn **Xóa linh kiện**. Nhấn **Esc** để đóng menu. Bạn cũng có thể chọn linh kiện rồi nhấn **Delete** hoặc bấm **Xóa linh kiện** cạnh danh sách GPIO. Trên mạch 2D, chọn khối rồi bấm **Xóa** hoặc **Delete**.
3. Với nhiều thiết bị cùng loại, đọc mã bên cạnh tên trước khi xóa. Ví dụ trong bài Nông trại thông minh, giữ DHT22 gốc `temp` trên GPIO 27 và xóa `temp2` nếu thêm nhầm. Xóa linh kiện sẽ gỡ cả dây tương ứng, giữ nguyên mã Python và các khối.
4. Để khôi phục linh kiện cùng chân GPIO, bấm **Hoàn tác** hoặc **Ctrl+Z** khi đang thao tác với mạch. Trong ô nhập văn bản và trình soạn thảo, tổ hợp này dành cho nội dung đang nhập. Lịch sử hoàn tác lưu tối đa 20 thay đổi trong phiên chỉnh sửa.
5. Gán GPIO cho các linh kiện còn lại, kiểm tra tên biến trong mã và bấm **Chạy Python**. Nếu có linh kiện chưa nối, thông báo chỉ rõ mã cần xử lý.

### Kiểm tra tín hiệu

Để thử nhanh bài 01, 03 và 04 trong phòng Lab đã đăng nhập, chọn **Chạy Python** rồi thử các thao tác sau.

| Bài | Thao tác | Kết quả mong đợi |
| --- | --- | --- |
| 01 | Bấm nút trên mô hình hoặc chọn **Nhấn nút**, sau đó **Nhả nút** | LED sáng, sau đó tắt ở nhịp kế tiếp |
| 03 | Kéo khoảng cách xuống 8 cm, sau đó tăng lên 10 cm | LED và còi bật rồi tắt khi không bật chế độ tắt còi. Các vòng cam minh họa âm thanh |
| 04 | Đặt ánh sáng lần lượt ở 29% và 30% | LED bật rồi tắt |

Kéo để xoay và cuộn để thu phóng. Chọn tên tín hiệu, chọn **Cận cảnh** để xem chi tiết. Bấm **Phối cảnh** để trở lại toàn bàn. Để nối dây, dừng mô phỏng, chọn tín hiệu rồi bấm chân ESP32 hoặc dùng danh sách GPIO. Chọn **Ngắt dây** để tháo. Mở **Mạch 2D** để kiểm tra kết nối, di chuyển khối hoặc xóa linh kiện. Bàn 3D tự bố trí linh kiện theo hàng lỗ. Các linh kiện vượt quá chiều rộng của bảng được đặt trên hàng phụ. Arduino Uno và Pi Pico dùng cổng logic chung 0–31. Bản đồ chân chi tiết hiện dành cho ESP32.

Mỗi LED đi cùng một điện trở minh họa. Dây nguồn, mass, điện trở và cách đặt chân không tham gia tính toán điện. Đây là mô hình tín hiệu logic dùng cho học lập trình. Không dùng hình minh họa làm sơ đồ đấu nối phần cứng thật.

Ứng dụng phục vụ mô hình Blender và 20 tệp GLB chuyển từ [Adafruit CAD Parts](https://github.com/adafruit/Adafruit_CAD_Parts/). Xem [danh sách nguồn](../frontend/public/models/adafruit/sources.json) và [giấy phép MIT](../frontend/public/models/adafruit/LICENSE.txt). Mục **Mẫu 3D tham khảo** mở trình xem Sketchfab theo yêu cầu, có ghi tác giả và liên kết đến mẫu Innerscene. Các mẫu bên ngoài cần mạng và độc lập với mạch đang chạy. [Mã dựng bộ linh kiện](../tools/blender/iot_kit.py) và [nguồn Blender](../hardware/iot-kit/epu-iot-kit.blend).

## Khám phá ESP32 trong 3D

Mở [mô hình ESP32](http://127.0.0.1:5173/models/esp32) để tra cứu 38 chân mà không cần đăng nhập. Kéo để xoay, cuộn để phóng to, chọn **Mặt trên** để đọc ký hiệu. Bấm chân trên bo hoặc dùng danh sách **Tra cứu chân**. **Sơ đồ chân** giữ nguyên vị trí đã chọn và tự mở khi máy thiếu WebGL 2 hoặc mất ngữ cảnh đồ họa.

Trong **Phòng Lab IoT**, mở bài 03 và dừng mô phỏng trước khi sửa dây.

1. Chọn **ESP32 3D**. Ở **Tín hiệu của mạch hiện tại**, chọn LED.
2. Chọn **J3 · 09** (GPIO 18) và bấm **Gán chân**. Quay về **Mạch 2D** để kiểm tra LED có nhãn D18.
3. Chạy Python. Chuyển lại **ESP32 3D**, chọn tín hiệu LED và hạ khoảng cách từ 25 xuống 8 cm. Giá trị LED chuyển từ 0 sang 1. Đây là LED ngoài của bài học. Đèn nguồn trên bo là chi tiết minh họa.

Hiện mỗi linh kiện dùng một tín hiệu logic. Cả hai trình chỉnh sửa dùng chung dữ liệu chân. Với ESP32, người dùng chỉ gán được GPIO có trên bo trong khoảng 0–31, trừ nhóm flash 6–11 và chân đã sử dụng. Các chân ngoài phạm vi vẫn tra cứu được. Nếu dự án cũ dùng chân không khả dụng, ứng dụng hiện cảnh báo và giữ nguyên dữ liệu để người dùng tự sửa. Chưa có mô phỏng điện áp, dây nguồn, mass hay đường Trigger và Echo độc lập của HC-SR04.

Xem [tệp nguồn Blender, quy ước tọa độ và cách dựng lại](../hardware/esp32-devkitc-v4/README.md).

## Demo 5 phút

1. Mở bài 03. Xác định ESP32, cảm biến HC-SR04, LED và còi. Chọn từng linh kiện để xem GPIO. Nhấp đúp dây để ngắt, chạy thử để kiểm tra thông báo, rồi hoàn tác.
2. Chạy Python. Kéo distance từ 25 xuống 8 cm. LED và còi chuyển từ 0 sang 1. Tại 10 cm cả hai tắt. So sánh đồ thị và nhật ký.
3. Khi đang chạy, mở **Dự án của tôi** ở tab khác cùng tài khoản. Xác định đúng phiên, nhấn **Tắt còi**. Còi về 0 trong khi LED vẫn sáng ở 8 cm. Đóng tab phụ sau khi quan sát phản hồi.
4. Dừng, sửa ngưỡng Python thành 15, chuyển sang Blockly và chạy bản khối ở 12 cm. Chuyển về Python để so sánh. Chỉ chọn **Chuyển sang Python** khi muốn thay bản viết tay bằng mã sinh từ khối.
5. Lưu, mở lại trong **Dự án của tôi**. Thử nhân bản, khôi phục một mốc cũ, tải JSON. Chọn **In / PDF** và chọn lưu PDF trong hộp thoại in. Khi mượn thiết bị, ứng dụng gợi ý mã nếu chỉ có một tên khớp hoàn toàn. Đối chiếu đặc tính kỹ thuật, từng mã và số lượng trước khi mở phiếu nháp. Chỉ gửi yêu cầu sau khi kiểm tra.

## Tổ chức lớp

- Quản trị viên vào **Lớp học**, tra cứu email, cấp vai trò bổ sung. Vai trò gốc được giữ nguyên. Người dùng tải lại để thấy vai trò mới, chọn không gian làm việc ở thanh trên.
- Giảng viên tạo lớp, thêm sinh viên theo email, chọn bài và hạn nộp theo giờ Việt Nam. Dùng một tài khoản khác làm sinh viên trong lớp.
- Sinh viên mở bài từ **Lớp học** để gắn đúng mã bài tập. Dừng mạch trước khi nộp. Hệ thống lưu bản nộp độc lập và chấm theo 24 tình huống. Bản cuối đúng hạn là bản chính thức. Giảng viên có thể xem lại, nhận xét và điều chỉnh điểm.

## Hợp đồng mô phỏng

Một nhịp tương ứng một lần tính biểu thức trong dịch vụ simulator. Cú pháp hỗ trợ gán, if/else, biểu thức điều kiện, so sánh, and/or/not và phép tính số cơ bản. Giới hạn 4096 ký tự, 256 phần tử cú pháp. Không hỗ trợ import, vòng lặp, gọi hàm, firmware hay mô hình điện áp. Không dùng eval hoặc exec.

Tên biến hiển thị dưới tên linh kiện. clock đếm nhịp, prev là giá trị đầu ra đầu tiên của bài ở nhịp trước, mute và armed nhận lệnh từ Dashboard. Một chân logic dùng cho một linh kiện. Các cổng logic lấy hai đầu vào đầu tiên. Một số phần tử dùng tín hiệu số chung. Dữ liệu hiển thị giữ 60 mẫu gần nhất.

## Chạy và kiểm tra

Với môi trường phát triển đã có .env, Docker Compose mặc định bổ sung simulator và mqtt. Không dùng lệnh xóa volume để cập nhật. Trước khi nâng cấp hệ thống đang dùng, sao lưu PostgreSQL và uploads, thử khôi phục sang dự án Compose khác và đối chiếu số lượng tài khoản, thiết bị, phiếu.

Bản thử tách biệt trên máy phát triển dùng tên dự án epu_iot_test, có sẵn image labchain-backend:dev, mounts backend chỉ đọc, tắt OCR và AI. Chạy từ thư mục gốc bằng PowerShell.

```powershell
docker compose -p epu_iot_test -f docker-compose.yml -f compose.iot-test.yml up --no-build -d backend
docker compose -p epu_iot_test -f docker-compose.yml -f compose.iot-test.yml run --rm --no-deps --entrypoint python migrate -m app.scripts.seed_demo
docker compose -p epu_iot_test -f docker-compose.yml -f compose.iot-test.yml up --no-deps --build -d simulator frontend
docker compose -p epu_iot_test -f docker-compose.yml -f compose.iot-test.yml exec -T backend python -m tests.iot_smoke
python -B simulator/test_engine.py
uv run --no-project --with playwright python tools/check_lab_web.py
```

Bài kiểm thử trình duyệt dùng Microsoft Edge và tài khoản sinh viên mẫu của dự án Docker epu_iot_test. Chạy từ thư mục gốc khi backend thử đã có tài khoản mẫu. Công cụ kiểm tra thêm trùng DHT22, menu chuột phải, xóa và hoàn tác trong cả hai chế độ, bảo vệ mạch đang chạy và thanh công cụ khi cuộn. Công cụ mở 47 mục 3D, hai phiên bản thay thế, kiểm tra tìm kiếm và độ rộng 360 px. Sau đó công cụ chạy một nhịp Python và mở mạch 2D cho từng bài trong 18 bài. Dữ liệu thử ở cổng 5184 tách biệt với web chính ở cổng 5173.

Trên máy mới cần build image simulator trước khi dùng --no-build. Khi sửa backend, khởi động lại dịch vụ backend. Địa chỉ thử là http://127.0.0.1:5184. Dừng bằng lệnh dưới đây. Dữ liệu thử vẫn nằm trong volume riêng.

```powershell
docker compose -p epu_iot_test -f docker-compose.yml -f compose.iot-test.yml stop
```

## Quay lại bản trước

Giữ nguyên volume gốc. Dừng bản thử, dùng lại bộ image và cấu hình Compose đã xác minh của phiên bản trước. Migration h3_lab chỉ bổ sung bảng lab_records và lab_roles. Không hạ migration khi chưa lưu các dự án và bài nộp vì thao tác hạ sẽ xóa hai bảng này.
