# UC04 – Quản lý hồ sơ cá nhân

Bản đối chiếu mã nguồn tại `implementation/core-api@5ebec675`. [Đặc tả UC04](uc-04-spec.md)

## Đọc và cập nhật hồ sơ

```mermaid
sequenceDiagram
    actor U as Thành viên
    participant M as Mobile
    participant C as Core API
    participant D as PostgreSQL
    U->>M: Mở hồ sơ
    M->>C: GET /api/v1/me/profile với Bearer
    C->>D: Xác thực phiên và đọc hồ sơ theo accountId của phiên
    alt Phiên không hợp lệ hoặc tài khoản bị hạn chế
        C-->>M: 401 hoặc 403
    else Được phép
        C-->>M: 200 accountId, email, displayName, avatarUrl
    end
    opt Đổi tên, gắn hoặc gỡ ảnh đại diện
        M->>C: PATCH /api/v1/me/profile với displayName hoặc avatarUploadId
        C->>D: Kiểm phiên, tên và quyền sở hữu upload khi gắn ảnh
        alt Tên sai, ảnh ngoài phạm vi hoặc chưa ready
            C-->>M: 400, 404 hoặc 409 tương ứng
        else Dữ liệu hợp lệ
            C->>D: Lưu hồ sơ và audit trong cùng giao dịch
            C-->>M: 200 hồ sơ đã cập nhật
        end
    end
```

## Tải và xử lý ảnh đại diện

```mermaid
sequenceDiagram
    participant M as Mobile
    participant C as Core API
    participant D as PostgreSQL
    participant S as Kho đối tượng riêng
    participant W as Worker
    M->>C: POST /api/v1/me/uploads với purpose=avatar và Idempotency-Key
    C->>D: Kiểm phiên, lưu upload và thông tin cấp quyền có hạn
    C-->>M: 201 uploadId, uploadUrl và formFields
    M->>S: POST multipart theo quyền đã cấp
    M->>C: POST /api/v1/uploads/{uploadId}/confirmations
    C->>D: Kiểm phiên và đọc upload của chủ sở hữu
    alt Đã xác nhận
        C-->>M: 200 trạng thái hiện tại
    else Hết hạn xác nhận
        C-->>M: 409
    else Chờ xác nhận và còn hạn
        C->>S: Kiểm đối tượng và phiên bản tải lên
        alt Đối tượng không khớp
            C-->>M: 422
        else Xác nhận hợp lệ
            C->>D: Lưu phiên bản nguồn và chuyển sang processing
            C-->>M: 202 processing và Location
            W->>D: Lấy ảnh cần xử lý
            W->>S: Đọc bản nguồn và ghi bản WebP đã bỏ metadata
            W->>D: Cập nhật trạng thái xử lý
        end
    end
    M->>C: GET /api/v1/uploads/{uploadId}
    C-->>M: 200 trạng thái upload của chủ sở hữu
    opt Ảnh ready
        M->>C: PATCH /api/v1/me/profile với avatarUploadId
        C-->>M: 200 với avatarUrl
    end
```

## Đổi mật khẩu trong phiên

```mermaid
sequenceDiagram
    participant M as Mobile
    participant C as Core API
    participant D as PostgreSQL
    participant W as Worker
    participant E as Dịch vụ email
    M->>C: PUT /api/v1/me/password với currentPassword và newPassword
    C->>D: Với đầu vào hợp lệ, kiểm phiên, hạn mức và mật khẩu hiện tại
    alt Dữ liệu hoặc phiên không hợp lệ
        C-->>M: 400, 401 hoặc 403
    else Sai mật khẩu hiện tại hoặc mật khẩu mới trùng
        C-->>M: 422 WRONG_PASSWORD hoặc SAME_PASSWORD
    else Đạt hạn mức
        C-->>M: 429 với Retry-After
    else Đổi thành công
        C->>D: Lưu mật khẩu mới, thu hồi các phiên khác, ghi audit và job
        C-->>M: 204 No Content, phiên hiện tại vẫn hiệu lực
        W->>D: Lấy job email bảo mật sau commit
        W->>E: Gửi thông báo đổi mật khẩu
    end
```

Email chỉ có trong hồ sơ riêng qua `GET /me/profile`. Bảng tin và chi tiết công khai dùng hình chiếu tác giả gồm tên và URL ảnh nếu có. URL ảnh công khai trỏ đến ảnh đã xử lý đang gắn với hồ sơ. Luồng quản trị tra cứu tài khoản thuộc UC27.

## Nguồn

- [Ảnh sơ đồ gốc](uc-04-sequence-original.png) · [Tab sequence diagram trong Google Docs](https://docs.google.com/document/d/1sUPLgq-Ugn4T2OmtpGmVfY5bQ2HEt98omAPbA4RPYRU/edit?tab=t.ehymr1wwcdth)
- Mã Core API. [modules/profile/routes.ts](../../../../apps/core/src/modules/profile/routes.ts), [modules/profile/media.ts](../../../../apps/core/src/modules/profile/media.ts), [modules/profile/worker.ts](../../../../apps/core/src/modules/profile/worker.ts), [modules/identity/service.ts](../../../../apps/core/src/modules/identity/service.ts), [modules/posts/feed.ts](../../../../apps/core/src/modules/posts/feed.ts)
