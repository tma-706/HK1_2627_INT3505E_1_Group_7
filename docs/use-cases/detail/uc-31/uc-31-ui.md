# UI UC31 · Hủy ghép cặp

**Phiên bản 0.1 · Chờ duyệt tài liệu · 12/12/2026**

[Đặc tả UC31](uc-31-spec.md) · [Hướng dẫn UI 0.3, chờ duyệt](../../../design/ui-guidelines.md)

Mockup từ ImageGen minh họa menu tại danh sách, hộp xác nhận và trạng thái sau hủy. Đối chiếu cấu trúc danh sách và màn chat từ nguồn Mobile tại `3fd9a990`. Các trạng thái mới cần kiểm trên Android khi triển khai.

<a name="danh-sach"></a>
## Danh sách Tin nhắn

![Nhấn giữ hội thoại, xác nhận hủy và trạng thái chỉ đọc](ui/huy-tu-danh-sach.png)

M1, SCN-UC31-01. Chạm để mở hội thoại. Nhấn giữ khi có quyền để mở menu **Hủy ghép cặp**. Cung cấp thao tác tương đương qua trình đọc màn hình.

<a name="hoi-thoai"></a>
## Trong hội thoại

A1, SCN-UC31-01. Mở menu thao tác góc phải để thấy cùng lựa chọn **Hủy ghép cặp** khi có quyền. Dùng hộp xác nhận như ảnh giữa. Giữ tên món đồ và lịch sử chat ở màn nguồn.

<a name="xac-nhan"></a>
## Hộp xác nhận

M2 và A2, SCN-UC31-01/02. Hiện **Hủy ghép cặp?** và dòng **Hai bên vẫn đọc được tin nhắn cũ. Bài đăng vẫn mở.** Hai nút **Quay lại** và **Hủy ghép cặp**. Trong lúc gửi, khóa nút xác nhận để tránh bấm lặp.

<a name="chi-doc"></a>
## Sau khi hủy

M4, SCN-UC31-01/04. Tại danh sách, giữ hàng hội thoại và thêm **Chỉ đọc** cùng lý do **Đã hủy ghép cặp** như ảnh phải. Trong chat, giữ lịch sử còn hạn, hiện lý do ở đầu hội thoại, bỏ ô soạn và tùy chọn hủy.

<a name="loi"></a>
## Lỗi và làm mới

E1–E3, SCN-UC31-05/06. Nếu mất quyền, báo hội thoại không còn khả dụng hoặc yêu cầu đăng nhập lại theo phản hồi. Nếu trạng thái thay đổi, tải lại và hiển thị thao tác còn hợp lệ. Nếu lỗi kết nối, giữ màn nguồn và cho tải lại hoặc thử lại.
