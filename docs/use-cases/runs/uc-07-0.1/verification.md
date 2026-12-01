# UC-07 0.1 · Kiểm chứng ứng viên

**02/12/2026 · Nghiệm thu Gateway và Mobile còn chờ** · [Gói đã duyệt](approval.md) · [Hồ sơ run](run.json)

| Kiểm tra | Kết quả |
| --- | --- |
| Core TypeScript | Biên dịch thành công. |
| Node regression | 18/18 ca đạt với `node --test --test-isolation=none tests/verification-suggestions.test.mjs tests/found-post.test.mjs tests/geo.test.mjs`. Có fallback khi adapter không phản hồi, đầu vào ảnh đã che và loại kết quả lỗi thời sau đổi quyền, revision hoặc khóa. |
| OpenAPI Core v1 | Bundle thành công. Lint 0 lỗi, 3 cảnh báo đã ghi nhận ở đầu vào. |
| PostgreSQL nhúng | PGlite 0.5.10 chạy các migration 001–010, gieo lịch sử tổng hợp, rồi áp dụng 011. Fastify inject chạy route thật với Identity và quyền DB theo vai trò. Ca kiểm đạt cho lịch sử xác nhận và chưa xác nhận, biên Unicode ở cả hai PUT, quyền tác giả/người gửi, nội dung công khai trong feed/tìm kiếm/chi tiết, bản che thủ công qua lần đổi câu, rollback giao dịch, hai thứ tự ghi tuần tự, hạn mức và khóa còn hiệu lực sau khi đổi trạng thái claim. [Kịch bản kiểm](check-embedded-postgres.mjs) |
| HTTPS Gateway và concurrency | Docker CLI bị từ chối quyền truy cập named pipe của Docker Desktop Linux Engine. Dịch vụ đang nghe ở `8443` trả `404` cho route câu hỏi mới khi probe không gửi phiên. Cần chạy đúng ứng viên có migration 011 và [bộ kiểm Gateway](../../../../tests/core-verification-questions.mjs) với Compose project thử nghiệm. PostgreSQL nhúng dùng một kết nối được tuần tự hóa và Fastify inject. |
| Mobile | TypeScript không báo lỗi trong các tệp UC07 sau sửa ref. Kiểm toàn workspace vẫn dừng ở GEO vì thiếu `react-native-maps` và `expo-location` trong môi trường này. Nghiệm thu trên thiết bị hoặc giả lập chưa chạy. |

**Dữ liệu cũ.** Migration 011 chỉ gắn mốc khóa từ sự kiện gửi claim đã lưu. Bài có bản chiếu claim nhưng thiếu sự kiện xác nhận chặn thao tác sửa cho đến khi lịch sử được đối chiếu. Bài Found cũ chưa có câu hỏi trả `404` ở GET chính chủ theo giới hạn schema hiện hành. Mobile cần một tín hiệu hợp đồng được duyệt nếu nhóm muốn mở trình soạn để thiết lập câu hỏi lần đầu trên các bài cũ đó.
