# UC01 – Đăng ký tài khoản

Bản đối chiếu mã nguồn tại `implementation/core-api@5ebec675`. [Đặc tả UC01](uc-01-spec.md)

## Đăng ký và gửi lại email xác thực

```mermaid
sequenceDiagram
    actor U as Khách
    participant M as Mobile
    participant C as Core API
    participant D as PostgreSQL
    participant W as Worker
    participant E as Dịch vụ email
    U->>M: Nhập email và mật khẩu
    M->>C: POST /api/v1/accounts
    alt Dữ liệu không hợp lệ
        C-->>M: 400 INVALID_REQUEST
    else Dữ liệu hợp lệ
        C->>D: Tạo tài khoản chưa xác thực nếu email mới
        opt Tài khoản vừa được tạo
            C->>D: Lưu token xác thực hạn 15 phút và job email
        end
        C->>D: Lưu biên nhận trong cùng giao dịch
        C-->>M: 202 received và Location
    end
    opt Yêu cầu gửi lại
        M->>C: POST /api/v1/email-verification-requests
        C->>D: Kiểm hạn mức 3 lần gửi lại trong 15 phút theo email
        alt Vượt hạn mức
            C-->>M: 429 VERIFICATION_RESEND_LIMIT và Retry-After
        else Còn lượt
            C->>D: Lưu biên nhận, tạo token và job nếu tài khoản chưa xác thực
            C-->>M: 202 received và Location
        end
    end
    opt Tra cứu biên nhận
        M->>C: GET /api/v1/email-request-status/{requestId}
        C-->>M: 200 received hoặc 404
    end
    opt Có job khả dụng sau commit
        W->>D: Lấy job email
        W->>E: Gửi link chứa token
        W->>D: Ghi nhận kết quả và lên lịch thử lại khi cần
    end
```

## Xác thực qua liên kết

```mermaid
sequenceDiagram
    actor U as Khách
    participant M as Mobile
    participant C as Core API
    participant D as PostgreSQL
    U->>M: Mở liên kết xác thực
    M->>C: POST /api/v1/email-verifications với token
    C->>D: Tra token đúng định dạng và kiểm trạng thái tài khoản
    alt Token sai định dạng hoặc không tồn tại
        C-->>M: 400 INVALID_REQUEST
    else Token hết hạn, đã dùng hoặc tài khoản đã xác thực
        C-->>M: 410 LINK_NO_LONGER_VALID
    else Token hợp lệ
        C->>D: Đánh dấu đã dùng và ghi verified_at
        C-->>M: 204 No Content
        M-->>U: Mời đăng nhập theo UC02
    end
```

Bản gốc mô tả thông báo email đã tồn tại và link hiệu lực 24 giờ. Core dùng cùng phản hồi `202` cho email mới hoặc đã tồn tại, link hiệu lực 15 phút và Worker gửi email bất đồng bộ. `received` là trạng thái tiếp nhận yêu cầu.

## Nguồn

- [Ảnh sơ đồ gốc](uc-01-sequence-original.png) · [Tab sequence diagram trong Google Docs](https://docs.google.com/document/d/1sUPLgq-Ugn4T2OmtpGmVfY5bQ2HEt98omAPbA4RPYRU/edit?tab=t.ehymr1wwcdth)
- Mã Core API. [modules/identity/routes.ts](../../../../apps/core/src/modules/identity/routes.ts), [modules/identity/service.ts](../../../../apps/core/src/modules/identity/service.ts), [modules/identity/email-jobs.ts](../../../../apps/core/src/modules/identity/email-jobs.ts)
