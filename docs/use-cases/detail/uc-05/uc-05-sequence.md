# UC05 – Đăng bài mất

Bản đối chiếu mã nguồn tại `implementation/core-api@5ebec675`. [Đặc tả UC05](uc-05-spec.md)

## Tạo nháp và đăng bài mất riêng tư

```mermaid
sequenceDiagram
    actor U as Thành viên
    participant M as Mobile
    participant C as Core API
    participant D as PostgreSQL
    participant S as Kho đối tượng riêng
    participant W as Worker ảnh
    U->>M: Nhập tiêu đề, mô tả, thời điểm mất và vùng tìm kiếm
    M->>C: POST /api/v1/post-drafts với type=lost
    C->>D: Kiểm phiên và lưu nháp của tài khoản hiện tại
    C-->>M: 201 PostDraft và Location
    opt Mở lại nháp
        M->>C: GET /api/v1/post-drafts/{draftId}
        C-->>M: 200 PostDraft của chủ sở hữu
    end
    opt Thêm ảnh
        M->>C: POST /api/v1/post-drafts/{draftId}/uploads với Idempotency-Key
        C-->>M: 201 uploadId, uploadUrl, formFields
        M->>S: POST multipart theo quyền đã cấp
        M->>C: POST /api/v1/uploads/{uploadId}/confirmations
        C->>S: Kiểm phiên bản đối tượng
        C->>D: Ghi processing
        C-->>M: 202 processing khi xác nhận lần đầu
        W->>D: Lấy ảnh cần xử lý
        W->>S: Đọc nguồn, chuẩn hóa WebP và bỏ metadata
        W->>D: Ghi ready hoặc trạng thái lỗi
        M->>C: GET /api/v1/uploads/{uploadId}
        C-->>M: 200 trạng thái và previewUrl riêng nếu có
    end
    opt Cập nhật dữ liệu hoặc gắn uploadId vào nháp
        M->>C: PATCH /api/v1/post-drafts/{draftId}
        C->>D: Kiểm quyền sở hữu nháp và upload, tăng revision
        C-->>M: 200 PostDraft
    end
    U->>M: Xác nhận đăng
    M->>C: POST /api/v1/post-drafts/{draftId}/publications với {}
    C->>D: Khóa nháp, kiểm vùng và bản xử lý của ảnh đã gắn
    alt Thiếu vùng hợp lệ hoặc ảnh chưa ready
        C-->>M: 422 LOCATION_REQUIRED hoặc PHOTOS_NOT_READY
    else Nháp đã xuất bản
        C-->>M: 409
    else Đủ điều kiện
        C->>D: Lưu bài lost, vùng riêng, ảnh và sự kiện đối sánh trong cùng giao dịch
        C->>D: Đánh dấu nháp đã xuất bản
        C-->>M: 201 MyPost và Location /api/v1/me/posts/{postId}
    end
```

- Nháp có thể thiếu vị trí. Khi đăng, Core yêu cầu `kind=circle`, tâm trong khuôn viên và bán kính hợp lệ. Cấu hình GEO phát triển hiện đặt tối đa 200 m.
- Bài Lost nằm trong phạm vi đọc của tác giả qua UC08. Luồng này dùng ảnh đã bỏ metadata, giữ tiêu đề và mô tả từ nháp, với nội dung và ảnh trong phạm vi chính chủ. Core ghi sự kiện vào `post_match_outbox` khi commit. Worker trong checkout này xử lý ảnh và email, chưa tiêu thụ sự kiện đối sánh.
- API vẫn nhận `categoryId` tùy chọn để tương thích và mặc định `uncategorized` khi tạo nháp. Luồng sản phẩm đã bỏ bước chọn danh mục.

## Ghi chú đối chiếu ngày 03/12/2026

Mobile hiện gửi `occurredAt` và `occurredUntil` trong luồng đăng Lost. API chấp nhận mốc cuối vắng hoặc bằng mốc đầu. Bản cũ vẫn đọc được. [SCN-UC05-13](uc-05-spec.md#scn-uc05-13)

## Nguồn

- [Ảnh sơ đồ gốc](uc-05-sequence-original.png) · [Tab sequence diagram trong Google Docs](https://docs.google.com/document/d/1sUPLgq-Ugn4T2OmtpGmVfY5bQ2HEt98omAPbA4RPYRU/edit?tab=t.ehymr1wwcdth)
- Mã Core API. [modules/posts/drafts.ts](../../../../apps/core/src/modules/posts/drafts.ts), [modules/posts/publish-post.ts](../../../../apps/core/src/modules/posts/publish-post.ts), [modules/posts/draft-policy.ts](../../../../apps/core/src/modules/posts/draft-policy.ts), [modules/posts/draft-images.ts](../../../../apps/core/src/modules/posts/draft-images.ts), [modules/posts/draft-image-worker.ts](../../../../apps/core/src/modules/posts/draft-image-worker.ts), [Quy tắc vị trí dùng chung](../../../../packages/post-rules/campus-geo.ts), [modules/posts/post-photos.ts](../../../../apps/core/src/modules/posts/post-photos.ts), [modules/posts/feed.ts](../../../../apps/core/src/modules/posts/feed.ts), [worker.ts](../../../../apps/core/src/worker.ts)
