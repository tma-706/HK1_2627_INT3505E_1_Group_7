# UC-19 · Kiểm tra ứng viên sau sửa chữa

**06/12/2026.** Phạm vi được duyệt theo gói 1, phương án 1. Ứng viên nằm trên `implementation/cloud`. [Mã băm, phê duyệt và các lượt sửa](run.json)

## Kiểm tra đã chạy

- **Mobile.** `npm run check:clients` đạt sau sửa chữa 009. ADB trả danh sách thiết bị rỗng. Cần kiểm vuốt, cuộn, TalkBack, bàn phím và chuyển màn trên Android staging.
- **Core.** `npm run test:qa:fast` đạt 147/147 khi Node được phép tạo tiến trình test riêng. Lượt chạy trong sandbox gặp `spawn EPERM`. Lượt thử bỏ cách ly test đạt 146/147 vì hai test Media cùng tiến trình dùng chung đối tượng kiểm thử.
- **PostgreSQL, gateway và Worker.** Stack `campus-claim-chat` chạy đến migration 018. Khởi tạo object store gặp lỗi DNS `EAI_AGAIN`, nên lượt xác minh dùng cấu hình tạm tắt endpoint Media cho Core/Worker trên cùng stack thử. Core, Worker và Nginx đạt kiểm tra sức khỏe. `tests/core-claim-chat.mjs` chạy qua gateway HTTPS với CA cục bộ và thoát mã 0. Dữ liệu tổng hợp kiểm duyệt claim cạnh tranh, hai bên đọc cặp xác minh, phiên bị khóa, cursor, báo cáo và biên nhận, chuyển chỉ đọc, hết hạn quyền đọc, phản hồi Lost có sẵn ở trạng thái chờ và thông báo của tin gửi cho đúng người nhận.
- **Hợp đồng.** Đã sinh lại kiểu client. Redocly lint và bundle chạy khi dựng image mock. Lint có cảnh báo `info-license`.

## Phần còn mở

- **SCN-UC19-08.** Lượt đọc hết hạn đã được kiểm qua HTTP bằng cách đặt mốc cũ hơn 12 tháng. Thiếu kiểm ngay biên và bằng chứng xóa vật lý. [Vấn đề cần quyết định](retention-design.md)
- **SCN-UC19-09/12.** Nhánh Lost trực tiếp dùng phản hồi chờ được chuẩn bị trong DB thử rồi gọi quyết định UC18 qua HTTP. Luồng tạo phản hồi Lost thuộc UC17. Luồng từ gợi ý UC21 đến bài Found và điểm vào trên Android chưa có kiểm đầu-cuối.
- **Khoảng trống tích hợp.** Chưa kiểm migration trên một DB đã lưu hội thoại thật từ 017, rollback giữa các bước ghi, hai Worker chạy cạnh tranh, lịch sử mở lại và Android hai vai trò.
- **Trạng thái bàn giao.** Ứng viên phục vụ kiểm thử. Chưa phát hành lên môi trường dùng dữ liệu thật trong khi thiết kế xóa tin, ghi chú báo cáo và biên nhận đúng hạn còn mở.
