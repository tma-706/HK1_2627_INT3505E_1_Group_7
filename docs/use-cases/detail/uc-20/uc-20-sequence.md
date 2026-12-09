# UC20 · Xem thông báo

**Mô tả vận hành · Chờ duyệt · 08/12/2026**

## Luồng chính trên Mobile staging

1. Thành viên đăng nhập trên APK HTTPS và mở **Tin nhắn → Thông báo trao trả**.
2. Mobile gọi `GET /api/v1/me/notifications`. Core trả trang thông báo của chính người nhận. Khi cuộn tới cuối, Mobile dùng cursor để tải thêm. Vuốt xuống để làm mới hoặc thử lại sau lỗi đọc.
3. Màn này hiển thị mục **Nhắc xác nhận trao trả** có `postId`. Chạm mục để mở đúng yêu cầu và đọc trạng thái hiện hành. Thành viên cũng có thể mở yêu cầu trực tiếp từ hội thoại. [UC10](../uc-10/uc-10-spec.md#luồng-chính) · [Màn Mobile](../../../../apps/mobile/src/features/claims/ClaimChatFlow.tsx#L523)

## Tạo và đọc thông báo trong Core

- Worker xử lý tin nhắn mới và nhắc trao trả. Nhắc đủ điều kiện từ mốc 24 hoặc 48 giờ nếu yêu cầu còn chờ tại mốc đó. Thời điểm xuất hiện phụ thuộc lúc Worker xử lý. Core giữ tối đa một nhắc cho mỗi yêu cầu và mốc. [Worker](../../../../apps/core/src/worker.ts#L45) · [Migration 020](../../../../db/migrations/020_post_returns.sql#L54)
- Tin nhắn mới có trong phản hồi API khi Worker đã xử lý. Nội dung tin đọc trong hội thoại. Core hiện trả `read: false`. Đánh dấu đã đọc, tùy chọn gửi và giao thông báo cho sự kiện tạo hoặc duyệt claim còn thiếu. Người gửi xem kết quả duyệt bằng cách làm mới **Yêu cầu của tôi**. [API](../../../api/core/v1/paths/communication.yaml) · [Xử lý thông báo Core](../../../../apps/core/src/modules/conversations/message-notifications.ts)
- Với Render, kiểm riêng Worker trước khi nghiệm thu giao thông báo. [Runbook](../../../core-api/render-staging.md#kiểm-tra-luồng-vận-hành)

## Nghiệm thu

- Với hai bên của một yêu cầu và một tài khoản ngoài, kiểm mỗi mốc tạo tối đa một nhắc và chỉ người nhận thấy mục đó. Kiểm nhắc mở đúng bài cùng yêu cầu, kể cả khi trạng thái đổi trước khi chạm.
- Dừng Worker trong môi trường thử nghiệm cô lập, giữ yêu cầu còn chờ tại mốc rồi cho Worker chạy lại. Kiểm bước đọc trực tiếp từ hội thoại vẫn dùng được và ghi riêng thời gian nhắc xuất hiện sau khi Worker phục hồi.

## Sơ đồ nguồn

Sơ đồ gốc từ [tab sequence diagram](https://docs.google.com/document/d/1sUPLgq-Ugn4T2OmtpGmVfY5bQ2HEt98omAPbA4RPYRU/edit?tab=t.ehymr1wwcdth).

![Sơ đồ trình tự UC20 – Xem thông báo](uc-20-sequence-original.jpg)
