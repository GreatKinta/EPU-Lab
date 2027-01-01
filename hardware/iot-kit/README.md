# Bàn thực hành EPU Lab

![Bài 03](preview.png)

Mở **epu-iot-kit.blend** bằng Blender 5.3. Mô hình gồm breadboard, nút nhấn, LED, điện trở, còi, HC-SR04 và mô-đun cảm biến ánh sáng. Nắp nút và vỏ LED là hai đối tượng riêng để điều khiển theo tín hiệu. Tệp GLB xuất về cùng gốc tọa độ cho từng nhóm. Bản Blender dàn các chi tiết ra để tiện chỉnh sửa.

Mở **epu-modules.blend** để chỉnh 21 mô hình bổ sung. Các mô hình Blender được dựng bằng Python tại chỗ. Thư viện web cũng có 20 mô hình STEP từ [Adafruit CAD Parts](https://github.com/adafruit/Adafruit_CAD_Parts/), gồm hai phiên bản thay thế cho nút nhấn và breadboard. Xem [nguồn và mã Git từng tệp](../../frontend/public/models/adafruit/sources.json) và [giấy phép MIT](../../frontend/public/models/adafruit/LICENSE.txt). Không đóng gói tệp từ Sketchfab hoặc Innerscene. Trình xem tham khảo trong ứng dụng hiển thị mẫu trực tuyến độc lập với mô phỏng.

## Dựng lại

Chạy từ thư mục gốc. Sao lưu chỉnh sửa thủ công trước vì lệnh ghi lại tệp Blender và GLB.

~~~powershell
& 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe' -b --factory-startup --disable-autoexec --python-exit-code 1 -P tools/blender/iot_kit.py
& 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe' -b --factory-startup --disable-autoexec --python-exit-code 1 -P tools/blender/lab_modules.py
uv run --no-project --with cadquery-ocp-novtk==8.0.1.2 python tools/convert_adafruit.py
~~~

- Công cụ chuyển đổi tải các tệp STEP còn thiếu vào output/iot3d/ada và kiểm tra mã Git của từng tệp trước khi chuyển sang GLB. Web dùng trực tiếp GLB đã dựng.
- Mã hình học chung nằm trong **tools/blender/kit_geometry.py**. Mỗi lần dựng chạy trong một tiến trình Blender riêng.
- Tệp web **frontend/public/models/epu-iot-kit.glb** chứa 9 nhóm, 19.267 tam giác. ESP32 tải từ GLB riêng.
- Mặt bàn là mặt phẳng XZ trong Three.js, Y hướng lên. Tệp glTF dùng mét. Bàn thực hành dùng mm và hệ số 1.000. Hàng chân ESP32 đặt song song cạnh dài, cổng USB hướng trái.
- Lỗ cắm dùng hình học minh họa. Bàn gồm 630 lỗ tín hiệu và 200 lỗ trên bốn thanh nguồn. Mã đặt linh kiện ở **frontend/src/features/benchLayout.ts**. Dây minh họa theo GPIO do **BenchScene.tsx** tạo khi chạy.
- Khi thay mô hình, giữ nguyên gốc, đơn vị, tên nhóm và khoảng cách chân hoặc cập nhật vị trí tương ứng trong mã. Đèn và nút có vị trí tương đối với thân. Các chân điện độc lập, đường cấp nguồn và mô hình điện áp chưa được mô phỏng.

Xem [hướng dẫn chạy và kiểm tra](../../docs/IOT_LAB.md).
