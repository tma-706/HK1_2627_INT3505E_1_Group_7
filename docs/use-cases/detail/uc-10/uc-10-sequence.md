# UC10 – Đóng bài và xác nhận trao trả

Sơ đồ gốc từ [tab sequence diagram](https://docs.google.com/document/d/1sUPLgq-Ugn4T2OmtpGmVfY5bQ2HEt98omAPbA4RPYRU/edit?tab=t.ehymr1wwcdth). Chưa đối chiếu với Core API.

![Sơ đồ trình tự UC10 – Đóng bài và xác nhận trao trả](uc-10-sequence-original.jpg)

## Luồng đề xuất ngày 08/12

```mermaid
flowchart TD
    Select["Tác giả chọn đối tác và mở chat"] --> Hold["Bắt đầu hạn 7 ngày · Giữ các mục khác còn hợp lệ"]
    Hold --> First["Một bên xác nhận sau khi giao nhận"]
    First --> Invite["Báo ngay cho bên còn lại trong chat"]
    Hold --> Reminder["Còn 24 giờ hoặc 12 giờ · Nhắc từng bên chưa xác nhận"]
    Invite --> Both["Hai bên xác nhận trước hạn"]
    Both --> Completed["Bài rời Bảng tin · Mục khác hết hiệu lực · Chat chỉ đọc"]
    Hold --> Cancel["Người mất hoặc người nhặt hủy trước hạn"]
    Invite --> Cancel
    Cancel --> Review["Bài vẫn mở · Mục còn hợp lệ về chờ duyệt · Chat của lượt chỉ đọc"]
    Hold --> Deadline["Đến hạn mà thiếu xác nhận"]
    Invite --> Deadline
    Deadline --> Expired["Bài vẫn mở · Mục giữ chờ hết hiệu lực · Chat của lượt chỉ đọc"]
```

Trong chat, thao tác xác nhận và thao tác hủy mở hai hộp riêng. Hủy thao tác đóng hộp. Tiếp tục mới ghi hành động. Thông báo dẫn đến đúng chat hoặc đúng mục bị ảnh hưởng. [Đặc tả 0.6](uc-10-spec.md) · [Giao diện 0.6](uc-10-ui.md)
