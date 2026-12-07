# UC06 – Đăng bài nhặt

Bản đối chiếu mã nguồn tại `implementation/core-api@5ebec675`. [Đặc tả UC06](uc-06-spec.md)

## Tạo nháp và chuẩn bị nội dung công khai

```mermaid
sequenceDiagram
    actor U as Thành viên
    participant M as Mobile
    participant C as Core API
    participant D as PostgreSQL
    U->>M: Nhập bài báo nhặt, cách bảo quản và ghi chú riêng nếu có
    M->>C: POST /api/v1/post-drafts với type=found
    C->>D: Xác thực phiên và lưu nháp của tác giả
    C-->>M: 201 PostDraft và Location
    opt Đọc hoặc cập nhật nháp, điểm nhặt hoặc danh sách ảnh
        M->>C: GET hoặc PATCH /api/v1/post-drafts/{draftId}
        C-->>M: 200 PostDraft khi hợp lệ
    end
    M->>C: PUT /api/v1/post-drafts/{draftId}/verification-questions
    C->>D: Lưu 1–3 câu hỏi và tăng revision theo UC07
    C-->>M: 200 questions
    M->>C: POST /api/v1/post-drafts/{draftId}/text-redaction-reviews
    C->>D: So với nội dung nháp và lưu bản xem trước cho revision hiện tại
    alt Nội dung gửi lên đã lệch nháp
        C-->>M: 409
    else Tạo bản rà soát
        C-->>M: 201 reviewId, mode, publishable và Location
    end
    opt Tác giả cần sửa bản che
        M->>C: PUT /api/v1/post-drafts/{draftId}/text-redaction-reviews/{reviewId}/manual-redaction
        C-->>M: 200 với reviewId mới hoặc 422 nếu bản che chưa đạt
    end
    opt Đọc bản xem trước hoặc cảnh báo câu hỏi
        M->>C: GET /api/v1/post-drafts/{draftId}/text-redaction-reviews/{reviewId}
        C-->>M: 200 review và cảnh báo nếu đủ dữ liệu, 404 nếu review không còn hiện hành
    end
    opt Tác giả cần xem lại văn bản gốc
        M->>C: GET /api/v1/post-drafts/{draftId}/text-redaction-reviews/{reviewId}/original-text
        C-->>M: 200 tiêu đề và mô tả gốc với review hiện hành
    end
```

## Xử lý ảnh trước khi đăng

```mermaid
sequenceDiagram
    participant M as Mobile
    participant C as Core API
    participant D as PostgreSQL
    participant S as Kho đối tượng riêng
    participant W as Worker ảnh
    M->>C: POST /api/v1/post-drafts/{draftId}/uploads với Idempotency-Key
    C-->>M: 201 uploadId, uploadUrl, formFields
    M->>S: POST multipart theo quyền đã cấp
    M->>C: POST /api/v1/uploads/{uploadId}/confirmations
    C->>S: Kiểm phiên bản đối tượng
    C->>D: Lưu phiên bản nguồn và ghi processing
    C-->>M: 202 processing khi xác nhận lần đầu
    W->>S: Kiểm nguồn, tạo WebP và bỏ metadata
    W->>D: Ghi ready hoặc trạng thái lỗi
    M->>C: GET /api/v1/uploads/{uploadId}
    C-->>M: 200 trạng thái và previewUrl phù hợp cho tác giả
    M->>C: PATCH /api/v1/post-drafts/{draftId} với photoUploadIds đã chọn
    C-->>M: 200 PostDraft và bản nháp có revision mới
```

## Đăng bài nhặt

```mermaid
sequenceDiagram
    participant M as Mobile
    participant C as Core API
    participant D as PostgreSQL
    M->>C: POST /api/v1/post-drafts/{draftId}/publications với textReviewId hiện hành
    C->>D: Khóa nháp và kiểm điểm nhặt, bộ câu hỏi, bản che chữ và ảnh
    alt Nháp đã đăng hoặc review thuộc revision cũ
        C-->>M: 409
    else Thiếu vị trí, câu hỏi, bản che đạt yêu cầu hoặc ảnh chưa ready
        C-->>M: 422 với lỗi theo trường
    else Đủ điều kiện
        C->>D: Ghi nhận số cảnh báo câu hỏi nếu có
        C->>D: Lưu bài found open và visible từ bản che, cùng vị trí riêng và ghi chú riêng
        C->>D: Lưu câu hỏi, ảnh đã xử lý, sự kiện đối sánh và đánh dấu nháp đã đăng
        C-->>M: 201 MyPost và Location /api/v1/me/posts/{postId}
    end
```

- Core yêu cầu `kind=point` trong khuôn viên khi đăng. Dữ liệu công khai dùng `areaId`. Vị trí chính xác thuộc phạm vi của tác giả. Ghi chú riêng và câu hỏi tách khỏi payload công khai.
- Rà soát chữ chạy ngay trong Core bằng quy tắc cục bộ. Cảnh báo câu hỏi dễ đoán được tính từ nội dung công khai và không chặn đăng. Khi lưu câu hỏi, Core sao chép review hiện có sang revision mới với ID mới. Sau khi chỉnh dữ liệu nháp hoặc danh sách ảnh, có thể phải gọi lại `POST /text-redaction-reviews` cho revision hiện hành trước khi đăng.
- **Xem trước** tải toàn bộ ảnh đã xử lý theo thứ tự nháp. Điểm kích hoạt che tự động sau này theo [UC24](../uc-24/uc-24-sequence.md). Core ghi sự kiện đối sánh trong giao dịch đăng bài. Checkout này chưa chạy consumer đối sánh.
- Luồng sản phẩm đã bỏ danh mục, trong khi `categoryId` vẫn là trường tùy chọn của nháp và dùng `uncategorized` mặc định.

## Ghi chú đối chiếu ngày 03/12/2026

Tạo review chỉ gửi tiêu đề và mô tả. Core lấy nhãn địa điểm từ nháp, che theo revision và công bố bản đã duyệt. Ghim tác giả và mã tiểu khu tìm kiếm có vai trò riêng. [SCN-UC06-13](uc-06-spec.md#scn-uc06-13)

## Nguồn

- [Ảnh sơ đồ gốc](uc-06-sequence-original.jpg) · [Tab sequence diagram trong Google Docs](https://docs.google.com/document/d/1sUPLgq-Ugn4T2OmtpGmVfY5bQ2HEt98omAPbA4RPYRU/edit?tab=t.ehymr1wwcdth)
- Mã Core API. [modules/posts/drafts.ts](../../../../apps/core/src/modules/posts/drafts.ts), [modules/posts/publish-post.ts](../../../../apps/core/src/modules/posts/publish-post.ts), [modules/posts/draft-policy.ts](../../../../apps/core/src/modules/posts/draft-policy.ts), [modules/posts/draft-images.ts](../../../../apps/core/src/modules/posts/draft-images.ts), [modules/posts/draft-image-worker.ts](../../../../apps/core/src/modules/posts/draft-image-worker.ts), [Quy tắc vị trí dùng chung](../../../../packages/post-rules/campus-geo.ts), [modules/posts/feed.ts](../../../../apps/core/src/modules/posts/feed.ts), [worker.ts](../../../../apps/core/src/worker.ts)
