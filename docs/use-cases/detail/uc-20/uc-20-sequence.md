# UC20 · Xem thông báo

**Mô tả vận hành · Chờ duyệt · 11/12/2026**

[UI UC20 0.1 · Chờ duyệt](uc-20-ui.md) mô tả đường mở yêu cầu từ từng mục thông báo và đường quay lại danh sách.

## Luồng chính trên Mobile staging

1. Thành viên đăng nhập trên APK HTTPS và mở **Tin nhắn → Thông báo**.
2. Mobile gọi `GET /api/v1/me/notifications`. Core trả trang thông báo của chính người nhận. Khi cuộn tới cuối, Mobile dùng cursor để tải thêm. Vuốt xuống để làm mới hoặc thử lại sau lỗi đọc.
3. Tác giả chạm **Yêu cầu nhận đồ mới** để mở chi tiết UC16. Mobile gọi `getClaim` bằng `postId` và `resourceId` của mục đã chọn. Với **Nhắc xác nhận trao trả**, bên nhận nhắc mở đúng yêu cầu và đọc trạng thái hiện hành. [Danh sách thông báo](uc-20-ui.md#danh-sach-thong-bao) · [Yêu cầu trao trả](../uc-10/uc-10-spec.md#luồng-chính)

## Tạo và đọc thông báo trong Core

- Worker xử lý yêu cầu nhận đồ mới và nhắc trao trả. Nhắc đủ điều kiện từ mốc 24 hoặc 48 giờ nếu yêu cầu còn chờ tại mốc đó. Thời điểm xuất hiện phụ thuộc lúc Worker xử lý. Core giữ tối đa một nhắc cho mỗi yêu cầu và mốc. [Worker](../../../../apps/core/src/worker.ts#L45) · [Migration 020](../../../../db/migrations/020_post_returns.sql#L54)
- Worker dựa vào ràng buộc duy nhất theo yêu cầu và người nhận để tránh giao trùng `newClaim` khi xử lý lại. [Migration 021](../../../../db/migrations/021_claim_notifications.sql) · [Xử lý thông báo Core](../../../../apps/core/src/modules/conversations/message-notifications.ts)
- Tin nhắn mới xuất hiện trong hội thoại và tăng số tin chưa đọc ở tab Tin nhắn. Chuông đếm yêu cầu mới và nhắc trao trả chưa xem. Android lưu vị trí đã đọc và ID đã xem theo tài khoản trên thiết bị. Core hiện trả `read: false`. Người gửi xem kết quả duyệt bằng cách làm mới **Yêu cầu của tôi**. [API](../../../api/core/v1/paths/communication.yaml)
- Với Render, kiểm riêng Worker trước khi nghiệm thu giao thông báo. [Runbook](../../../core-api/render-staging.md#kiểm-tra-luồng-vận-hành)

## Nghiệm thu

<a name="scn-uc20-01"></a>
### SCN-UC20-01 · Hai yêu cầu trên cùng bài Found

1. Dùng một bài Found đang mở, một tác giả và hai thành viên khác đã xác thực. Mỗi thành viên gửi một yêu cầu qua UC15 với câu trả lời phân biệt được. Giữ cả hai yêu cầu ở trạng thái chờ để kiểm thao tác mở. [UC15](../uc-15/uc-15-spec.md)
2. Khi Worker đã xử lý, tác giả mở **Tin nhắn → Thông báo**. Đạt khi `listMyNotifications` trả mỗi `newClaim` đúng một lần, cùng `postId` và hai `resourceId` khác nhau. Kiểm các tài khoản gửi yêu cầu hoặc ngoài cuộc không nhận hai thông báo dành cho tác giả. [OpenAPI](../../../api/core/v1/paths/communication.yaml#L406)
3. Chạm mục thứ nhất, đối chiếu câu trả lời trong **Chi tiết yêu cầu**, quay lại **Thông báo** rồi mở mục thứ hai. Đạt khi mỗi lần `getClaim` đọc đúng ID và hiện đúng câu trả lời. Kiểm tài khoản ngoài cuộc không đọc được chi tiết khi dùng cùng ID. [Chi tiết UC16](../uc-16/uc-16-ui.md#dang-cho)

Đã kiểm đối chiếu dữ liệu, quyền và giao trùng trên Core với PostgreSQL nhúng, cùng thao tác chạm và Back trên Mobile mô phỏng. Ca Staging đã có trong bộ thử nhưng chưa xác nhận trên APK trong lượt này. [Ca Core](../../../../tests/integration/uc-20/core.test.mjs#L30) · [Ca Android](../../../../tests/e2e/android/support/android-uc.py#L351)

### Nhắc xác nhận trao trả

- Với hai bên của một yêu cầu và một tài khoản ngoài, kiểm mỗi mốc tạo tối đa một nhắc và chỉ người nhận thấy mục đó. Kiểm nhắc mở đúng bài cùng yêu cầu, kể cả khi trạng thái đổi trước khi chạm.
- Dừng Worker trong môi trường thử nghiệm cô lập, giữ yêu cầu còn chờ tại mốc rồi cho Worker chạy lại. Kiểm bước đọc trực tiếp từ hội thoại vẫn dùng được và ghi riêng thời gian nhắc xuất hiện sau khi Worker phục hồi.

## Sơ đồ nguồn

Sơ đồ gốc từ [tab sequence diagram](https://docs.google.com/document/d/1sUPLgq-Ugn4T2OmtpGmVfY5bQ2HEt98omAPbA4RPYRU/edit?tab=t.ehymr1wwcdth).

![Sơ đồ trình tự UC20 – Xem thông báo](uc-20-sequence-original.jpg)
