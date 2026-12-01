# UC-06 0.2 · Bằng chứng của ứng viên

Gói 0.1 được duyệt bằng tin nhắn ngày 01/12/2026. [Hồ sơ lượt chạy](run.json) · [Kết quả audit lần đầu](first-pass.json) · [Phiên bản ứng viên](candidate-source.json)

| Kiểm tra | Kết quả và phạm vi |
| --- | --- |
| Core và API | Build TypeScript Core đạt. OpenAPI v1 lint và bundle thành công với các cảnh báo đã có từ đầu vào. Hợp đồng D2 khai báo ảnh WebP công khai. |
| GEO và UC06 cục bộ | 10/10 ca đạt. Kiểm điểm Found, mô phỏng bản đồ, GPS, tạo nháp với dữ liệu mẫu, cảnh báo dựa trên trường công khai, ánh xạ phản hồi phiên qua Fastify và xử lý ảnh bằng sharp. Fastify và Worker sử dụng đối tượng thay thế cho Identity, DB hoặc kho ảnh trong các ca tương ứng. [Bộ kiểm tra UC06](../../../../tests/found-post.test.mjs) |
| Docker Compose | Kiểm cấu hình kết hợp `compose.yaml` và `compose.core.yaml` đạt. Windows từ chối truy cập hai named pipe Docker. Gateway có sẵn trả `200` cho feed và `404` cho route nháp UC06, vì vậy stack hiện chạy chưa phục vụ ứng viên. |
| Migration và đầu cuối | Migration 009, quyền các role PostgreSQL, hai lượt đăng đồng thời, outbox, quyền tác giả, ảnh qua S3 và hồi quy toàn stack còn chờ chạy ứng viên. Bộ kiểm tra Gateway đã có và đạt kiểm cú pháp. [Bộ nghiệm thu Gateway](../../../../tests/core-found-post.mjs) |
| Mobile | Sinh kiểu từ OpenAPI đạt. Sau sửa kiểu điểm Found, TypeScript chỉ còn lỗi trong GEO do thiếu `react-native-maps` và `expo-location`. Kho cache local thiếu hai gói và kết nối registry bị từ chối. Chưa chạy giả lập hoặc thiết bị với ứng viên. |

### Giới hạn tích hợp

- Khi detector ảnh chưa khả dụng, Worker yêu cầu che thủ công và chỉ có thể xác nhận ảnh che toàn bộ khung. Có thể bỏ ảnh và tiếp tục với bài không ảnh. Kiểm cảnh báo hiện dùng quy tắc nội bộ và màu từ ảnh đã xử lý. Chất lượng phát hiện production và các ca cần OCR còn chờ Q4.
- Core ghi sự kiện UC21 khi commit bài mới. Nghiệm thu giao sự kiện tới Matching và kết quả ghép cặp thuộc UC21. Các mốc tải ảnh, xem trước, xuất bản và bàn giao outbox đã định nghĩa tại Prompt B. Ngưỡng tải và p95 tiếp tục theo Q4. [Gói đã duyệt](approval.md)
- Luồng Found mới tự nhận mã `uncategorized`. Hợp đồng tương thích vẫn nhận `categoryId` cũ theo cấu trúc API. Checkout chưa có catalog danh mục hoạt động cho việc xác minh ID khách cũ.
- Cần dựng lại ứng viên bằng cấu hình Compose của dự án trong môi trường có quyền truy cập Docker và chạy bộ nghiệm thu qua Gateway HTTPS tin cậy. Kết quả trên stack đang chạy thuộc bản trước.
