# Bàn giao Core API v1

[OpenAPI](v1/openapi.yaml) mô tả hợp đồng của bản Android dùng Core HTTPS. Bản bàn giao bỏ hai API Admin, phản hồi bài Lost, gợi ý câu hỏi và mọi thao tác gửi hoặc đọc biên nhận báo cáo. Dữ liệu đã lưu được giữ trong PostgreSQL.

Hủy ghép cặp dùng `PUT /api/v1/conversations/{conversationId}/match-cancellation`. Hủy trao trả song phương dùng `PUT /api/v1/posts/{postId}/return-requests/{requestId}/my-cancellation`. Hai thao tác có quyền và chuyển trạng thái riêng. Xem [phạm vi](../../core-api/scope.md) và [triển khai](../../core-api/render-staging.md).
