# UC24 · Tự động che vùng ảnh nhạy cảm

**Hành vi đợt sau · Chờ triển khai** · 03/12/2026

Tác giả chọn ảnh và nhấn **Xem trước**. Khi UC24 được triển khai, hệ thống tự phát hiện vùng nhạy cảm trên từng ảnh hiện hành và tạo bản dẫn xuất. Tác giả xem kết quả cho toàn bộ ảnh theo thứ tự đã chọn. Bản ảnh dùng khi đăng phải khớp danh sách ảnh hiện hành đã xem trước. Bản gốc thuộc kho riêng.

Hiện **Xem trước** tải tất cả ảnh đã xử lý theo luồng [UC06](../uc-06/uc-06-spec.md). Worker kiểm loại tệp, checksum và kích thước rồi tạo WebP đã bỏ EXIF/GPS. Ảnh hợp lệ đi từ `processing` đến `ready` để xem trước và xuất bản. [Hợp đồng media](../../../api/core/v1/paths/media.yaml)

~~~mermaid
sequenceDiagram
    actor A as Tác giả
    participant M as Mobile
    participant C as Core
    participant W as Worker
    A->>M: Nhấn Xem trước sau khi chọn ảnh
    M->>C: Yêu cầu xem trước cho bản nháp hiện hành
    C->>W: Xử lý tự động từng ảnh của bản nháp
    W-->>C: Hoàn thành bản dẫn xuất theo phiên bản ảnh
    C-->>M: Trả bản xem trước cho đúng danh sách ảnh
    M-->>A: Hiển thị các ảnh theo thứ tự đã chọn
~~~

Sơ đồ mô tả đích UC24. Tiêu chí phát hiện vùng nhạy cảm và xử lý lỗi còn chờ đặc tả triển khai.
