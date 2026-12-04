# UC02 – Đăng nhập

Bản đối chiếu mã nguồn tại `implementation/core-api@5ebec675`. [Đặc tả UC02](uc-02-spec.md)

## Đăng nhập và vòng đời phiên

```mermaid
sequenceDiagram
    actor U as Khách hoặc quản trị viên
    participant M as Ứng dụng
    participant C as Core API
    participant D as PostgreSQL
    U->>M: Nhập email và mật khẩu
    M->>C: POST /api/v1/auth/sessions
    alt Dữ liệu không hợp lệ
        C-->>M: 400 INVALID_REQUEST
    else Dữ liệu hợp lệ
        C->>D: Đọc trạng thái khóa tạm và tra tài khoản theo email chuẩn hóa
        alt Đang khóa đăng nhập tạm thời
            C-->>M: 429 LOGIN_TEMPORARILY_LOCKED và Retry-After
        else Sai mật khẩu hoặc email không có tài khoản
            C->>D: Ghi lần thất bại theo email chuẩn hóa
            alt Đủ 5 lần sai trong 15 phút
                C->>D: Khóa đăng nhập trong 15 phút
                C-->>M: 429 LOGIN_TEMPORARILY_LOCKED và Retry-After
            else Còn lượt
                C-->>M: 401 INVALID_CREDENTIALS
            end
        else Đúng mật khẩu, tài khoản chưa xác thực hoặc đang bị hạn chế
            C-->>M: 403 FORBIDDEN
        else Đủ điều kiện đăng nhập
            C->>D: Đặt lại bộ đếm và lưu phiên hiệu lực 8 giờ
            C-->>M: 200 accessToken, tokenType Bearer, role, accountId, expiresAt
            M-->>U: Điều hướng theo vai trò và ngữ cảnh
        end
    end
    opt Kiểm tra phiên đã lưu
        M->>C: GET /api/v1/auth/sessions/current với Bearer
        C->>D: Kiểm đồng thời phiên và điều kiện tài khoản
        C-->>M: 200 thông tin phiên, 401 hoặc 403
    end
    opt Đăng xuất
        M->>C: DELETE /api/v1/auth/sessions/current với Bearer
        C->>D: Thu hồi phiên hiện tại nếu yêu cầu hợp lệ
        C-->>M: 204, 401 hoặc 403
    end
```

Core dùng cùng lỗi `403` cho tài khoản chưa xác thực hoặc đang bị hạn chế khi mật khẩu đúng. Email không có tài khoản vẫn được áp dụng cửa sổ giới hạn đăng nhập. Mỗi thao tác kiểm phiên đều đọc lại điều kiện của tài khoản.

## Nguồn

- [Ảnh sơ đồ gốc](uc-02-sequence-original.png) · [Tab sequence diagram trong Google Docs](https://docs.google.com/document/d/1sUPLgq-Ugn4T2OmtpGmVfY5bQ2HEt98omAPbA4RPYRU/edit?tab=t.ehymr1wwcdth)
- Mã Core API. [modules/identity/routes.ts](../../../../apps/core/src/modules/identity/routes.ts), [modules/identity/service.ts](../../../../apps/core/src/modules/identity/service.ts)
