# UC11 – Xem bảng tin

Bản đối chiếu mã nguồn tại `implementation/core-api@5ebec675`. [Đặc tả UC11](uc-11-spec.md)

## Xem và tải thêm bảng tin

```mermaid
sequenceDiagram
    actor U as Khách hoặc thành viên
    participant M as Mobile
    participant C as Core API
    participant D as PostgreSQL
    U->>M: Mở hoặc làm mới Bảng tin
    M->>C: GET /api/v1/posts?type=found
    C->>D: Đọc bài found, open và visible, xếp publishedAt và postId giảm dần
    C->>D: Đọc danh sách ảnh công khai đã xử lý cho trang
    alt Đọc được dữ liệu
        C-->>M: 200 items và nextCursor
        M-->>U: Hiển thị thẻ hoặc trạng thái bảng tin trống
    else Phụ thuộc tạm không khả dụng
        C-->>M: 503, có thể thử lại
    end
    loop Có nextCursor và cần tải thêm
        M->>C: GET /api/v1/posts với type=found và cursor cùng tham số
        alt Cursor hợp lệ cho truy vấn
            C->>D: Áp dụng lại điều kiện công khai và đọc tiếp sau cặp khóa của cursor
            C-->>M: 200 items và nextCursor
        else Cursor sai hoặc khác truy vấn
            C-->>M: 400 INVALID_REQUEST
            M-->>U: Cho tải lại trang đầu
        end
    end
    opt Mở bài theo UC13
        U->>M: Chạm vào thẻ bài
        M->>C: GET /api/v1/posts/{postId}
        C->>D: Kiểm lại điều kiện công khai
        C-->>M: 200 chi tiết công khai hoặc 404 khi không còn khả dụng
    end
```

- Khách và thành viên dùng cùng phạm vi công khai. Bài Lost, bài đã đóng hoặc bài bị ẩn nằm ngoài kết quả. Payload có `items` và `nextCursor`. Khi cursor là `null`, ứng dụng dừng tải tiếp.
- Theo đặc tả Mobile, thẻ dùng tiêu đề, các ảnh công khai theo thứ tự nếu có, nhãn khu vực theo `areaId` và thời điểm tìm thấy `occurredAt`. Core dùng `publishedAt` cho thứ tự. Phần kiểm chứng ở đây dựa trên handler Core.

## Ghi chú đối chiếu ngày 03/12/2026

Thẻ Mobile hiện dùng nhãn Found đã duyệt nếu có và dùng hình thay thế khi thiếu ảnh. Hai điểm vào Bảng tin và Tìm bài đăng đều mở chi tiết rút gọn. [Đặc tả UC11](uc-11-spec.md) · [UC13](../uc-13/uc-13-spec.md)

## Nguồn

- [Ảnh sơ đồ gốc](uc-11-sequence-original.jpg) · [Tab sequence diagram trong Google Docs](https://docs.google.com/document/d/1sUPLgq-Ugn4T2OmtpGmVfY5bQ2HEt98omAPbA4RPYRU/edit?tab=t.ehymr1wwcdth)
- Mã Core API. [modules/posts/feed.ts](../../../../apps/core/src/modules/posts/feed.ts), [modules/posts/post-photos.ts](../../../../apps/core/src/modules/posts/post-photos.ts)
