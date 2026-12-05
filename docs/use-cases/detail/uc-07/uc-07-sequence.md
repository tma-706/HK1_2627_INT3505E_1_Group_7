# UC07 – Đặt câu hỏi xác minh

Bản đối chiếu mã nguồn tại `implementation/core-api@5ebec675`. [Đặc tả UC07](uc-07-spec.md)

## Gợi ý và lưu câu hỏi trên nháp

```mermaid
sequenceDiagram
    actor U as Tác giả bài nhặt
    participant M as Mobile
    participant C as Core API
    participant D as PostgreSQL
    U->>M: Mở phần câu hỏi xác minh
    M->>C: GET /api/v1/post-drafts/{draftId}
    C-->>M: 200 PostDraft với verificationQuestions
    opt Tác giả yêu cầu gợi ý
        M->>C: POST /api/v1/post-drafts/{draftId}/verification-question-suggestions
        C->>D: Đọc revision và bản xem trước rồi kiểm lại phiên, chủ sở hữu và revision
        alt Nháp đã đăng hoặc ngữ cảnh đã đổi
            C-->>M: 409
        else Ngữ cảnh còn hợp lệ
            C-->>M: 200 source=categoryTemplate và 3 câu mẫu chung
        end
    end
    U->>M: Chọn, chỉnh hoặc nhập 1–3 câu hỏi
    M->>C: PUT /api/v1/post-drafts/{draftId}/verification-questions
    alt Số lượng hoặc độ dài không hợp lệ
        C-->>M: 400
    else Đủ 1–3 câu, mỗi câu tối đa 200 ký tự
        C->>D: Thay bộ câu hỏi, cấp ID, tăng revision và sao chép review hiện có
        C-->>M: 200 questions
    end
```

## Sửa bộ câu hỏi sau khi đăng

```mermaid
sequenceDiagram
    participant M as Mobile của tác giả
    participant N as Mobile của người nhận
    participant C as Core API
    participant D as PostgreSQL
    M->>C: GET /api/v1/posts/{postId}/verification-questions
    C->>D: Đọc bộ câu hỏi của bài nhặt thuộc tác giả
    C-->>M: 200 questions hoặc 404
    opt Tác giả muốn xem gợi ý
        M->>C: POST /api/v1/posts/{postId}/verification-question-suggestions
        C-->>M: 200 câu mẫu nếu còn được sửa, 409 nếu bị khóa hoặc revision đổi
    end
    opt Claim hợp lệ đầu tiên
        N->>C: GET /api/v1/posts/{postId}/claim-questions
        C-->>N: 200 questions khi đủ điều kiện
        N->>C: POST /api/v1/posts/{postId}/claims
        C->>D: Khóa bài, ghi claim và first_claim_at trong cùng giao dịch
        C-->>N: 201 và Location
    end
    M->>C: PUT /api/v1/posts/{postId}/verification-questions
    C->>D: Khóa bài và kiểm khả năng sửa trong giao dịch
    alt Đã có first_claim_at hoặc lịch sử xác minh chưa đối soát
        C-->>M: 409
    else Còn được sửa và dữ liệu hợp lệ
        C->>D: Thay bộ câu hỏi nếu đổi, giữ ID cho câu có nội dung giống
        C-->>M: 200 questions
    end
```

- Core khóa chỉnh sửa bằng dấu mốc claim đầu tiên hoặc cờ lịch sử chưa đối soát. Kiểm quyền tác giả bằng phiên hiện hành. Khách công khai không nhận bộ câu hỏi trong dữ liệu bài.
- Điểm khởi động Core chưa truyền provider AI cho hai route gợi ý. `categoryTemplate` là tên giá trị trả về tương thích, nội dung hiện gồm ba câu mẫu chung và không tra danh mục. Lấy gợi ý không tự lưu câu hỏi. Core không nhận đáp án đúng từ tác giả.

## Ghi chú đối chiếu ngày 03/12/2026

Core dùng nhãn địa điểm đã che làm một nguồn kiểm câu hỏi quá dễ. Route sửa câu hỏi của bài đã đăng có sẵn cho tác giả trước claim đầu tiên. [Đặc tả UC07](uc-07-spec.md)

## Nguồn

- [Ảnh sơ đồ gốc](uc-07-sequence-original.jpg) · [Tab sequence diagram trong Google Docs](https://docs.google.com/document/d/1sUPLgq-Ugn4T2OmtpGmVfY5bQ2HEt98omAPbA4RPYRU/edit?tab=t.ehymr1wwcdth)
- Mã Core API. [modules/posts/drafts.ts](../../../../apps/core/src/modules/posts/drafts.ts), [modules/posts/verification-routes.ts](../../../../apps/core/src/modules/posts/verification-routes.ts), [modules/posts/published-questions.ts](../../../../apps/core/src/modules/posts/published-questions.ts), [modules/posts/verification-suggestions.ts](../../../../apps/core/src/modules/posts/verification-suggestions.ts), [modules/claims/verification-claims.ts](../../../../apps/core/src/modules/claims/verification-claims.ts), [api.ts](../../../../apps/core/src/api.ts)
