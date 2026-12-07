# UC08 – Xem bài của tôi

Bản đối chiếu mã nguồn tại `implementation/core-api@5ebec675`. [Đặc tả UC08](uc-08-spec.md)

## Danh sách bài của tôi

```mermaid
sequenceDiagram
    actor U as Tác giả
    participant M as Mobile
    participant C as Core API
    participant D as PostgreSQL
    U->>M: Mở Bài của tôi
    M->>C: GET /api/v1/me/posts với Bearer, type, limit, cursor tùy chọn
    C->>D: Kiểm phiên và ràng buộc dữ liệu theo accountId
    alt Phiên không hợp lệ hoặc tài khoản bị hạn chế
        C-->>M: 401 hoặc 403
    else Tham số hoặc cursor không hợp lệ
        C-->>M: 400
    else Truy vấn hợp lệ
        C->>D: Đọc bài đã đăng và đếm tương tác pending mà tác giả được xem
        C-->>M: 200 items và nextCursor
        M-->>U: Hiển thị riêng trạng thái xử lý và hiển thị
    end
```

## Chi tiết, vị trí riêng và lịch sử

```mermaid
sequenceDiagram
    actor U as Tác giả
    participant M as Mobile
    participant C as Core API
    participant D as PostgreSQL
    U->>M: Mở một bài của mình
    M->>C: GET /api/v1/me/posts/{postId} với Bearer
    C->>D: Kiểm phiên và đọc theo postId cùng accountId
    alt Bài không tồn tại hoặc thuộc người khác
        C-->>M: 404
    else Bài thuộc tác giả
        C-->>M: 200 MyPost gồm thống kê tương tác và ảnh theo quyền tác giả
        opt Cần hiện vị trí riêng
            M->>C: GET /api/v1/me/posts/{postId}/location
            C->>D: Kiểm lại phiên, chủ sở hữu và vị trí hiện hành
            C-->>M: 200 vị trí riêng hoặc location null nếu thiếu, 404 nếu ngoài phạm vi
        end
        opt Mở lịch sử tương tác
            M->>C: GET /api/v1/me/posts/{postId}/interaction-history
            C->>D: Kiểm phiên, quyền tác giả, cursor và lọc sự kiện được phép
            C-->>M: 200 items và nextCursor, hoặc 400 cho cursor sai
        end
    end
```

Chi tiết, vị trí và lịch sử là ba request riêng, mỗi request tự xác thực. Lịch sử phân trang theo `occurredAt, eventId`, còn danh sách theo `publishedAt, postId`. Cả hai dùng thứ tự giảm dần. Cursor gắn với tài khoản và ngữ cảnh truy vấn. API trả `404` cho bài ngoài phạm vi tác giả, cùng phản hồi với bài không tồn tại.

## Ghi chú đối chiếu ngày 03/12/2026

Chi tiết Lost hiển thị khoảng giờ nếu có mốc cuối. Danh sách giữ mốc đầu. API chính chủ có thể trả nhãn địa điểm đã duyệt cho Found và giữ đường đọc ghim riêng. [Đặc tả UC08](uc-08-spec.md)

## Nguồn

- [Ảnh sơ đồ gốc](uc-08-sequence-original.jpg) · [Tab sequence diagram trong Google Docs](https://docs.google.com/document/d/1sUPLgq-Ugn4T2OmtpGmVfY5bQ2HEt98omAPbA4RPYRU/edit?tab=t.ehymr1wwcdth)
- Mã Core API. [modules/posts/my-posts.ts](../../../../apps/core/src/modules/posts/my-posts.ts), [modules/posts/published-post-location.ts](../../../../apps/core/src/modules/posts/published-post-location.ts), [modules/posts/post-photos.ts](../../../../apps/core/src/modules/posts/post-photos.ts), [modules/identity/service.ts](../../../../apps/core/src/modules/identity/service.ts)
