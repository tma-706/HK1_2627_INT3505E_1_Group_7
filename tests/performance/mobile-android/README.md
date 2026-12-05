# Baseline UC04 và UC08 của Android kết nối Core

Workflow tại `56b5b63012ca411464b11695ebff2031059bf866` đã build APK Expo dạng release có JavaScript nhúng, cài lên Android AOSP API 35 x86_64, rồi chạy UI Automator trên cùng máy với Core, Worker, PostgreSQL, kho ảnh và Nginx HTTPS. Emulator dùng cấu hình Pixel 6, 2 vCPU, 4 GiB RAM và màn hình 720 × 1.600 ở 280 dpi. Hộp thoại lỗi của Android được ẩn trên emulator CI. Job vẫn báo lỗi nếu Android ghi nhận ANR của app. APK dùng CA của job để tin cậy HTTPS tại địa chỉ giả lập 10.0.2.2. Native project và CA sinh riêng trong checkout CI. Bản đo dùng mã JavaScript release nhúng trong APK và tắt R8 ở tầng native để APK kiểm thử chạy với các lớp AndroidX cần thiết.

## Phép đo

- UC04 đo từ thao tác chọn **Lưu** tới khi thông báo thành công xuất hiện. Với các lượt đổi ảnh, phép đo còn đợi ảnh đại diện mới tải xong. Ảnh JPEG 1.600 × 1.200 được tạo và lưu vào MediaStore trên emulator, rồi chọn qua bộ chọn ảnh Android. Công việc upload còn lại sau lúc bấm Lưu nằm trong khoảng đo.
- UC08 đo từ thao tác mở **Hồ sơ** ở bảng tin tới khi dòng đầu tiên của trang 20 mục xuất hiện. Setup cấp một tài khoản có 1.000 bài Lost qua API và xác nhận trang đầu có 20 mục và cursor.
- Đồng hồ monotonic chạy trên emulator. UI Automator kiểm tra trạng thái qua cây accessibility khoảng mỗi 25 ms. Thời gian đo bao gồm độ trễ quan sát đó, cùng xử lý Mobile và stack thật. Mặc định mỗi ca có một lượt khởi động và 20 lượt đo. Lượt khởi động nằm trong CSV và được loại khỏi p50/p95.

GitHub Summary hiển thị số mẫu và phân vị cho mỗi ca. Artifact gồm `samples.csv`, `summary.json`, thông tin hệ điều hành emulator, log instrumentation, nhật ký lỗi process Android và trạng thái màn hình cuối. Job yêu cầu hành trình hoàn thành và đủ mẫu. Các mục tiêu nghiệm thu trên thiết bị, mạng đại diện và tải 200 phiên cần được đánh giá với cấu hình tương ứng. [Tiêu chí nghiệm thu](../../../docs/core-api/acceptance-tests.md)

Baseline này thuộc biến thể Android kết nối Core. Để tái lập, chạy workflow và script từ cùng revision lịch sử với báo cáo.

## Đo APK offline sau khi cài trên staging

Workflow chạy ba job theo thứ tự Build → Deploy → Performance. Job Deploy
cài APK release staging trên Pixel 6 API 35 x86_64, bật chế độ máy bay và xác
nhận bảng tin mẫu xuất hiện. Job Performance chỉ bắt đầu sau khi Deploy thành
công. Nó tải artifact theo ID, kiểm SHA-256 của APK đã deploy rồi cài lại đúng
APK đó trên emulator riêng cùng cấu hình để đo hành trình SQLite offline:

- **UC11** từ lúc chạm quay lại ở chi tiết đến khi bảng tin hiện bài mẫu.
- **UC12** từ lúc chạm Tìm đến khi hiện bài khớp từ khóa mới. Bộ đo luân phiên
  hai từ khóa để phân biệt kết quả mới với kết quả cũ.
- **UC13** từ lúc chạm bài mẫu đến khi chi tiết tải xong và hiển thị nút Chia sẻ.

Mỗi case có một lượt khởi động và 20 lượt đo. Mốc thời gian dùng đồng hồ
monotonic trên emulator và phản ánh thời điểm UI Automator quan sát được
trạng thái qua cây accessibility. Phép đo UC13 chưa gồm mốc giải mã/vẽ ảnh.

Giải nén artifact `staging-mobile-performance-<sha>-<attempt>` và mở
`index.html` để đọc HTML/CSV cho từng case. Log instrumentation, JSON, cấu
hình Android và SHA-256 của APK đi kèm. Actions Summary hiện số mẫu, p50/p95
và trạng thái kết quả. Kết quả performance dùng để phân tích, còn bước smoke
vẫn quyết định kết quả xác minh APK. CI chạy phép đo cả trên PR vào staging
và khi cập nhật nhánh staging. Thời gian đo phản ánh emulator và fixture
offline. Các phép đo Mobile qua mạng thuộc biến thể kết nối Core ở trên.
