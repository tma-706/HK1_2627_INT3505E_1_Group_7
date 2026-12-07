# UC03 – Đặt lại mật khẩu

Bản đối chiếu mã nguồn tại `implementation/core-api@5ebec675`. [Đặc tả UC03](uc-03-spec.md)

## Yêu cầu email đặt lại mật khẩu

```mermaid
sequenceDiagram
    actor U as Khách
    participant M as Mobile
    participant C as Core API
    participant D as PostgreSQL
    participant W as Worker
    participant E as Dịch vụ email
    U->>M: Nhập email ở màn quên mật khẩu
    M->>C: POST /api/v1/password-reset-requests
    alt Email sai định dạng
        C-->>M: 400 INVALID_REQUEST
    else Email hợp lệ
        C->>D: Kiểm cửa sổ 15 phút cho yêu cầu đầu và tối đa 3 lần gửi lại
        alt Vượt hạn mức
            C-->>M: 429 PASSWORD_RESET_RESEND_LIMIT và Retry-After
        else Còn lượt
            opt Tài khoản đã xác thực và đủ điều kiện đăng nhập
                C->>D: Lưu token dùng một lần hạn 30 phút và job
            end
            C->>D: Lưu biên nhận trong cùng giao dịch
            C-->>M: 202 received và Location
        end
    end
    opt Tra cứu biên nhận
        M->>C: GET /api/v1/email-request-status/{requestId}
        C-->>M: 200 received hoặc 404
    end
    opt Có job khả dụng sau commit
        W->>D: Lấy job đặt lại mật khẩu
        W->>E: Gửi link chứa token
        W->>D: Ghi nhận kết quả và lên lịch thử lại khi cần
    end
```

## Gửi mật khẩu mới

```mermaid
sequenceDiagram
    actor U as Khách
    participant M as Mobile
    participant C as Core API
    participant D as PostgreSQL
    U->>M: Mở link, nhập và xác nhận mật khẩu mới
    M->>C: POST /api/v1/password-resets với token và newPassword
    C->>D: Với đầu vào đúng định dạng, tra token và kiểm tài khoản
    alt Dữ liệu sai, token không tồn tại hoặc tài khoản không đủ điều kiện
        C-->>M: 400 INVALID_REQUEST
    else Token hết hạn, đã dùng hoặc bị thu hồi
        C-->>M: 410 LINK_NO_LONGER_VALID
    else Đủ điều kiện
        C->>D: Kiểm lại trong giao dịch, đổi mật khẩu và đánh dấu token đã dùng
        C->>D: Thu hồi token reset còn hiệu lực và các phiên đang hiệu lực
        C-->>M: 204 No Content
        M-->>U: Mời đăng nhập lại theo UC02
    end
```

API kiểm token khi gửi mật khẩu mới. Xác nhận nhập lại mật khẩu thuộc Mobile. Biên nhận giống nhau cho các yêu cầu được chấp nhận, kể cả khi email không có tài khoản hoặc tài khoản chưa đủ điều kiện.

## Nguồn

- [Ảnh sơ đồ gốc](uc-03-sequence-original.png) · [Tab sequence diagram trong Google Docs](https://docs.google.com/document/d/1sUPLgq-Ugn4T2OmtpGmVfY5bQ2HEt98omAPbA4RPYRU/edit?tab=t.ehymr1wwcdth)
- Mã Core API. [modules/identity/routes.ts](../../../../apps/core/src/modules/identity/routes.ts), [modules/identity/service.ts](../../../../apps/core/src/modules/identity/service.ts), [modules/identity/email-jobs.ts](../../../../apps/core/src/modules/identity/email-jobs.ts)
