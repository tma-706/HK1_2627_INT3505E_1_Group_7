# Phạm vi bản bàn giao

- **Tài khoản.** Đăng ký, xác thực email, đăng nhập, đặt lại mật khẩu và hồ sơ cá nhân.
- **Bài đăng và tìm kiếm.** Đăng Lost riêng tư và Found, tải ảnh, che thông tin nhạy cảm, nhập câu hỏi xác minh, đọc bài chính chủ, tìm và chia sẻ bài Found công khai.
- **Nhận đồ.** Trả lời câu hỏi, gửi claim, đọc và duyệt claim theo quyền trên bài.
- **Liên lạc và trao trả.** Chat REST, thông báo, đóng và mở lại bài theo điều kiện, xác nhận trao trả hai bên, hủy ghép cặp và hủy trao trả song phương.

Admin, UC18, UC25 và các thao tác báo cáo nằm ngoài phạm vi bản này. SQL migration có thể nhắc đến dữ liệu lịch sử để nâng cấp cơ sở dữ liệu hiện hữu. `categoryId` được giữ để tương thích v1. Android dùng khu vực GEO để tìm và đăng bài.

[Hợp đồng Core REST](../api/core/v1/openapi.yaml) · [Kiến trúc](../project-overview.md) · [Triển khai](render-staging.md)
