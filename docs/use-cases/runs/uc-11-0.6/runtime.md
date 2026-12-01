# UC-11 0.6 · Kiểm chứng và thiết kế phép đo

## Core qua HTTPS Gateway

- Stack Compose riêng `lost-found-uc11` dùng Core Node.js 22, PostgreSQL 17, Nginx, Worker, Mailpit và kho ảnh. Build Core và OpenAPI lint/bundle hoàn thành. Lint có cảnh báo `info.license` sẵn có. Dùng hai subnet local riêng vì các dải mạng mặc định của Docker đã hết.
- `sh tests/core-feed.sh` kiểm TLS, phản hồi phù hợp schema, dữ liệu PostgreSQL, bộ lọc, phân trang, cursor và origin của Admin. `node tests/core-uc11.mjs` kiểm cả trạng thái loại trừ, buộc `type=found` ở luồng UC-11, thứ tự phụ khi trùng thời điểm, trang rỗng, chi tiết bị ẩn, `no-store` và truy vấn `lost` hoặc bỏ `type` cho UC-12. Dữ liệu riêng của bài kiểm được dọn ở cuối bài kiểm.
- `node tests/core-profile.mjs` đạt hồi quy UC-04, gồm projection của tác giả và ảnh đại diện công khai. `node tests/core-found-post.mjs` đạt kiểm bản ảnh WebP đã xử lý, phản hồi `no-store` và quyền đọc ảnh sau khi bài bị ẩn.
- Đối chiếu cấu hình và log của 166 lượt GET danh sách/chi tiết: trường log Gateway gồm phương thức, đường dẫn, mã trạng thái và độ trễ. Lượt quan sát không ghi query hoặc header xác thực. [Hồ sơ revision ứng viên](candidate-source.json)

## Mobile với phản hồi kiểm soát

`npm run check:clients` và [check-mobile.cjs](check-mobile.cjs) đạt trên mã ứng viên. Test renderer dùng React 19.3.0 và cùng mã nguồn màn Feed, PostDetail và client HTTP, với thành phần native và phản hồi fetch tổng hợp. Các ca gồm ảnh đầu tiên, bài thiếu ảnh, mã khu vực hiện hành/lịch sử/chưa ánh xạ, giờ từ `occurredAt`, điều hướng khách, thông báo tạm cho thành viên, gộp yêu cầu, cursor `400`, `503`, lỗi mạng, giữ dữ liệu/cursor, bỏ phản hồi cũ và hủy khi rời màn. Kết quả kiểu React không đo việc nhận cử chỉ hoặc độ tương phản của hệ điều hành.

## SCN-UC11-09 · Thiết kế phép đo

1. Chạy bản phát hành thử trên các thiết bị thật đại diện với dữ liệu ổn định. Chia lượt theo khách/thành viên, mở mới/chạm làm mới/kéo làm mới, danh sách có bài/danh sách trống; ghi riêng chạy nóng và chạy lạnh.
2. Dùng đồng hồ đơn điệu của Mobile cho ba mốc: bắt đầu thao tác, bắt đầu/kết thúc HTTP trang đầu và lần hiển thị danh sách hoặc trạng thái trống. Xác nhận mốc hiển thị bằng tín hiệu layout hoặc quan sát khung hình. Báo thời gian thao tác đến hiển thị, phần HTTP và phần còn lại trên thiết bị. Đối chiếu độ trễ Gateway theo mẫu đường dẫn và mã trạng thái. Ghi số lượt lỗi riêng với phân vị của lượt thành công.
3. Ghi phiên bản APK, cấu hình thiết bị, hệ điều hành, mạng, mức tải đồng thời, cửa sổ, số lượt hợp lệ và tình trạng dữ liệu. Chốt các điều kiện cùng ngưỡng với nhóm nghiệm thu trước khi đánh giá đạt PERF. Các thao tác emulator hiện dùng để kiểm chức năng.

## Android qua Core thật

Build và cài APK debug arm64-v8a với bundle nhúng. Kiểm trên Android API 36 emulator qua HTTPS Gateway với ảnh WebP tổng hợp đã xử lý và hơn 20 bài nhặt. Đã quan sát bảng tin khách/thành viên, bốn mục cố định, trang hai và trạng thái cuối. Chạm Bảng tin đưa về đầu và lấy dữ liệu mới. Vuốt ngắn giữ dữ liệu và vuốt đủ ngưỡng nhận kết quả cập nhật.

Mở hai thẻ khác nhau và chuyển đúng chi tiết qua Core. Sau khi đăng nhập theo luồng chuẩn từ chi tiết, người dùng trở lại đúng bài. Chi tiết mở từ Bảng tin ẩn mô tả và tác giả. Mũi tên ở thanh tiêu đề đưa về Bảng tin và đọc lại trang đầu. Kiểm React thêm rằng biểu tượng khả dụng khi đang tải, bài không khả dụng và khi gặp lỗi. Android dùng chỉ báo kéo làm mới của hệ điều hành. Chưa có lượt kiểm riêng cho trình đọc màn hình và cỡ chữ động. [Kết quả audit và hàm băm bằng chứng](candidate-assessment.json)
