# UC20 · Giao diện thông báo

**UI 0.1 · Chờ duyệt · 11/12/2026**

Minh họa cắt phần đầu màn **Thông báo**, dùng dữ liệu mẫu và các thành phần `Screen`, `Header`, `Button` của Mobile. Nội dung và điều hướng đối chiếu theo mã ở `3fd9a99` cùng thay đổi cục bộ. Màn chưa có SCR ID. Các thao tác chạm, cuộn, Back và TalkBack cần xác nhận trên APK. [Mô tả UC20](uc-20-sequence.md) · [Hướng dẫn Lost & Found 0.3 · Chờ duyệt](../../../design/ui-guidelines.md) · [Màn Mobile](../../../../apps/mobile/src/features/claims/ClaimChatFlow.tsx#L524)

## Kịch bản UX

- **Yêu cầu nhận đồ mới.** Tác giả mở **Tin nhắn → Thông báo**. Mỗi mục **Yêu cầu nhận đồ mới** kèm thời điểm gửi. Chạm một mục để xem **Chi tiết yêu cầu** và câu trả lời của chính mục đó. Bấm **Quay lại** để về màn Thông báo, sau đó có thể mở yêu cầu khác trên cùng bài. [Chi tiết yêu cầu UC16](../uc-16/uc-16-ui.md#dang-cho) · [SCN-UC20-01](uc-20-sequence.md#scn-uc20-01)
- **Nhắc xác nhận trao trả.** Người nhận chạm **Nhắc xác nhận trao trả** để mở đúng yêu cầu trao trả và đọc trạng thái mới nhất. [UC10](../uc-10/uc-10-ui.md#cho-xac-nhan)
- **Đọc lại.** Cuộn gần cuối để tải thêm. Vuốt xuống để làm mới hoặc thử lại khi màn báo lỗi tải. Khi phản hồi `401`, chọn **Đăng nhập lại**. Nếu yêu cầu đã chọn trả `404`, chi tiết báo **Mục này không còn khả dụng** và người dùng có thể quay lại Thông báo. [Hợp đồng danh sách thông báo](../../../api/core/v1/paths/communication.yaml#L406) · [Lỗi đọc chi tiết UC16](../uc-16/uc-16-ui.md#khong-kha-dung)

<a name="danh-sach-thong-bao"></a>
## Danh sách thông báo

![Màn Thông báo với hai yêu cầu nhận đồ lúc khác nhau và một nhắc xác nhận trao trả](ui/danh-sach-thong-bao.svg)

**SCR ID chưa được cấp.** Hai mục đầu dùng cùng nhãn hành động và khác thời điểm. Khi chạm, Mobile lấy `postId` và `resourceId` của đúng hàng để đọc chi tiết bằng `getClaim`. Trong ca kiểm hai yêu cầu thuộc cùng bài, dùng hai câu trả lời khác nhau để nhận biết chính xác yêu cầu đang mở. [SCN-UC20-01](uc-20-sequence.md#scn-uc20-01)
