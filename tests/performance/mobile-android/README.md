# Đo UC04 và UC08 trên Android Emulator

Workflow [Android Mobile performance](../../../.github/workflows/performance-mobile-android.yml) build APK Expo dạng release có JavaScript nhúng, cài lên Android AOSP API 35 x86_64, rồi chạy UI Automator trên cùng máy với Core, Worker, PostgreSQL, kho ảnh và Nginx HTTPS. Emulator dùng cấu hình Pixel 6, 2 vCPU, 4 GiB RAM và màn hình 720 × 1.600 ở 280 dpi. Hộp thoại lỗi của Android được ẩn trên emulator CI. Job vẫn báo lỗi nếu Android ghi nhận ANR của app. APK dùng CA của job để tin cậy HTTPS tại địa chỉ giả lập 10.0.2.2. Native project và CA sinh riêng trong checkout CI. Bản đo dùng mã JavaScript release nhúng trong APK và tắt R8 ở tầng native để APK kiểm thử chạy với các lớp AndroidX cần thiết.

## Phép đo

- UC04 đo từ thao tác chọn **Lưu** tới khi thông báo thành công xuất hiện. Với các lượt đổi ảnh, phép đo còn đợi ảnh đại diện mới tải xong. Ảnh JPEG 1.600 × 1.200 được tạo và lưu vào MediaStore trên emulator, rồi chọn qua bộ chọn ảnh Android. Công việc upload còn lại sau lúc bấm Lưu nằm trong khoảng đo.
- UC08 đo từ thao tác mở **Bài viết của tôi** tới khi dòng đầu tiên của trang 20 mục xuất hiện. Setup cấp một tài khoản có 1.000 bài Lost qua API và xác nhận trang đầu có 20 mục và cursor.
- Đồng hồ monotonic chạy trên emulator. UI Automator kiểm tra trạng thái qua cây accessibility khoảng mỗi 25 ms. Thời gian đo bao gồm độ trễ quan sát đó, cùng xử lý Mobile và stack thật. Mặc định mỗi ca có một lượt khởi động và 20 lượt đo. Lượt khởi động nằm trong CSV và được loại khỏi p50/p95.

GitHub Summary hiển thị số mẫu và phân vị cho mỗi ca. Artifact gồm `samples.csv`, `summary.json`, thông tin hệ điều hành emulator, log instrumentation, nhật ký lỗi process Android và trạng thái màn hình cuối. Job yêu cầu hành trình hoàn thành và đủ mẫu. Các mục tiêu nghiệm thu trên thiết bị, mạng đại diện và tải 200 phiên cần được đánh giá với cấu hình tương ứng. [Tiêu chí nghiệm thu](../../../docs/core-api/acceptance-tests.md)

Workflow tự chạy khi push thay đổi liên quan lên `implementation/core-api` hoặc mở PR có thay đổi trong phạm vi. Khi workflow có mặt trên nhánh mặc định, mục Run workflow cho phép chọn số lượt từ 1 đến 100.
