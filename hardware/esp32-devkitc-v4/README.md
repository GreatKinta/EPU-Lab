# EPU Lab · ESP32-DevKitC V4

Mô hình học tập dùng mô-đun ESP32-WROOM-32E và hai hàng chân J2, J3. Mở **esp32-devkitc-v4.blend** bằng Blender 5.3. Bấm F12 để dựng ảnh bằng camera có sẵn. Trong Outliner, mở bộ sưu tập ESP32 để chọn các nhóm chi tiết. Bật Overlays để xem các điểm neo.

## Tệp trong gói

| Đường dẫn từ thư mục gốc | Mục đích |
| --- | --- |
| hardware/esp32-devkitc-v4/esp32-devkitc-v4.blend | Mô hình, vật liệu, camera và đèn |
| hardware/esp32-devkitc-v4/preview.png | Ảnh phối cảnh |
| frontend/public/models/esp32-devkitc-v4.glb | Mô hình glTF 2.0 cho web |
| frontend/public/models/esp32-devkitc-v4-top.png | Ảnh trong suốt cho sơ đồ 2D |
| frontend/src/features/esp32Pins.json | Mã vật lý, nhãn, GPIO và chức năng của từng chân |
| tools/blender/ | Mã Python dựng mô hình và kiểm tra đầu ra |

## Kích thước và định danh

PCB chính rộng 27,94 mm, dài 48,26 mm. Hai hàng chân cách nhau 25,4 mm, bước chân 2,54 mm. Kích thước trên chưa tính phần ăng-ten nhô ra. Tham khảo [bản vẽ kích thước](https://dl.espressif.com/dl/schematics/esp32_devkitc_v4_dimensions.pdf), [bố trí bo](https://dl.espressif.com/dl/schematics/esp32_devkitc_v4_pcb_layout.pdf) và [bảng chân J2, J3 của Espressif](https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32/esp32-devkitc/user_guide.html). Đường đồng, ký hiệu in, cổng USB và một số chi tiết được giản lược cho hiển thị. Không dùng mô hình để chế tạo PCB.

Trong Blender, gốc nằm ở tâm mặt trên PCB, cổng USB hướng −Y. Mã dựng hình tính bằng mm rồi ghi tọa độ theo mét. Trong GLB, trục Y hướng lên. Khi nhìn từ trên với USB phía dưới, J2 nằm bên trái, J3 bên phải. Mỗi hàng đánh số từ 01 đến 19 từ phía ăng-ten. Tên điểm neo bắt đầu bằng PIN_, ví dụ PIN_J3_09 tương ứng GPIO 18. Dùng mã vật lý để phân biệt ba chân GND. Khi sửa bố trí camera mặt trên cần cập nhật hàm topPosition trong frontend/src/features/esp32.ts.

## Dựng lại bằng PowerShell

Chạy từ thư mục gốc của dự án hoặc gói giải nén. Sao lưu các chỉnh sửa thủ công trước vì lệnh sẽ tạo lại tệp Blender, GLB, JSON và hai ảnh từ mã Python. Bỏ phần cuối **-- --render** để bỏ qua bước tạo ảnh.

~~~powershell
& 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe' -b --factory-startup --disable-autoexec --python-exit-code 1 -P tools/blender/esp32_devkitc.py -- --render
python -B tools/blender/check_esp32.py
~~~

Phép kiểm tra dùng Python tiêu chuẩn, đối chiếu 38 điểm neo, thứ tự GPIO, kích thước PCB và dữ liệu nhúng của GLB. Bản web hiện có 32.545 tam giác. Để dùng trong EPU Lab, giữ nguyên cấu trúc thư mục và build lại frontend.
