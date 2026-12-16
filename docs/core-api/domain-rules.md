# Quy tắc nghiệp vụ bản bàn giao

- Found công khai khi bài mở và hiển thị. Lost thuộc phạm vi riêng của tác giả. Ảnh công khai và nội dung công khai lấy bản đã xử lý.
- Claim gắn với một bài và người gửi. Claim đầu tiên khóa câu hỏi xác minh. Quyết định chấp nhận khóa bài, giới hạn một tương tác thắng và ghi quyền hội thoại cùng giao dịch.
- Chỉ hai bên của tương tác đã được chấp nhận đọc hội thoại. Chat chuyển chỉ đọc khi bài đóng, đã trao trả hoặc khi cặp bị hủy. Ngoại lệ là các cặp hoàn tất qua chat trước migration 031 vẫn có quyền gửi. Hủy cặp giữ lịch sử hội thoại theo thời hạn và giải phóng bài theo trạng thái nghiệp vụ.
- Chat và bài đăng dùng chung post_returns. Xác nhận đầu tiên chuyển bài sang pendingReturnConfirmation và tạm ẩn khỏi bảng tin. Xác nhận hợp lệ của đối tác trong 72 giờ hoàn tất yêu cầu. Hủy yêu cầu trao trả cần đồng ý của cả hai bên. Hủy ghép cặp xử lý yêu cầu trao trả đang chờ trong cùng giao dịch.
- Core xác định chủ thể từ Bearer rồi kiểm quyền theo tài nguyên. Khóa và ràng buộc DB giữ kết quả nhất quán khi nhiều yêu cầu ghi đến đồng thời.

[Nâng cấp và vận hành](workflow-upgrade.md) · [Phạm vi](scope.md) · [OpenAPI](../api/core/v1/openapi.yaml)
