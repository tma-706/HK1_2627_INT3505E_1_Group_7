# UC10 0.2 · Kết quả triển khai

Gói A–F được duyệt qua tin nhắn `approve`. Tham chiếu bản mã ứng viên và phạm vi kiểm chứng trong [hồ sơ chạy](run.json).

| Lớp | Kết quả |
| --- | --- |
| Core và Worker | Build TypeScript đạt. Smoke dùng route Fastify, phiên thật trong dữ liệu tổng hợp và PostgreSQL nhúng đã qua các ca Found/Lost, đóng và mở lại, xác nhận trước và sau hạn, hủy song phương, nhắc không trùng, truy cập danh sách Admin, biên nhận tranh chấp theo người gửi và chat chỉ đọc. [Kịch bản](check-embedded-postgres.mjs) |
| Hợp đồng | Bundle và schema của 100 operation đạt. Đã nối kịch bản HTTP UC10 trong suite hợp đồng của repo. Suite qua gateway chờ stack Compose. |
| Hồi quy | 180 test nhanh đạt khi chạy không tạo tiến trình test con và chạy riêng test provisioning để tránh chia sẻ mock. Lệnh mặc định gặp `spawn EPERM`. |
| Mobile | Kiểm tra kiểu client và 16 ca tích hợp Mobile của repo đạt. Cần thiết bị Android để chạy luồng UC10 hai phiên, mất phản hồi ghi và xác minh cử chỉ. |
| Stack | Docker Desktop từ chối truy cập pipe `dockerDesktopLinuxEngine`. Suite tích hợp Core báo thiếu stack Compose cô lập. Chưa xác minh giao dịch cạnh tranh trên nhiều kết nối PostgreSQL, biên thời gian chính xác và HTTP qua gateway. |

Migration 020 cấp quyền đọc hàng đợi theo cả vai trò Admin và quyền trên từng tài khoản. Phần xử lý tranh chấp của UC10 có route thực thi. Báo cáo bài công khai thuộc UC22 và hiện trả 503 cho bài Found công khai với yêu cầu hợp lệ.

[Đánh giá lượt đầu](first-pass.json) · [Đánh giá bản ứng viên và phần còn thiếu bằng chứng](candidate-assessment.json)
