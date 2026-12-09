# Bàn giao Core API · Campus Lost & Found

Core API thực thi nghiệp vụ và phân quyền theo tài nguyên cho tài khoản, bài đăng, tương tác, trao trả, hội thoại, ảnh, thông báo và các thao tác quản trị đã triển khai.

Bắt đầu với [phạm vi triển khai](scope.md) và [hợp đồng REST v1](../api/core/v1/openapi.yaml). Đặc tả `1.0.0` ghi các operation nghiệp vụ đã triển khai trong Core HTTP dưới `/api/v1`.

- [Tổng quan thiết kế và kiến trúc](../project-overview.md)
- [Phạm vi và ánh xạ use case](scope.md)
- [GEO v1 · Vị trí VNU Xuân Thủy](geo.md)
- [Quy tắc nghiệp vụ và phân quyền](domain-rules.md)
- [Mô hình dữ liệu và dữ liệu mẫu](data-model.md)
- [Giao diện tích hợp và hành vi lỗi](integration-contracts.md)
- [Triển khai Core và kho dữ liệu trên VPS](cloud-deployment.md)
- [Kịch bản nghiệm thu](acceptance-tests.md) và [chiến lược kiểm thử](../testing-and-delivery.md)

## Cách đọc OpenAPI

1. Tìm use case trong [bảng ánh xạ](scope.md#ánh-xạ-uc-sang-operationid) để lấy `operationId`. Ví dụ UC11 dùng `listPublicPosts`.
2. Mở [openapi.yaml](../api/core/v1/openapi.yaml). Ghép tiền tố `servers[0].url` với đường dẫn trong `paths`, rồi xem phương thức HTTP. Với ví dụ trên, `/posts` trỏ qua `$ref` sang [paths/posts.yaml](../api/core/v1/paths/posts.yaml) và operation nằm dưới `get`. URL gọi là `GET /api/v1/posts`.
3. Đọc `security` trước khi gửi. `security: []` cho phép gọi công khai như ở ví dụ này. Nếu operation bỏ mục đó, áp dụng mặc định `CoreSession` của tài liệu và gửi `Authorization: Bearer <token>`.
4. Đọc `parameters` để biết dữ liệu đi trong path, query hay header, rồi xem `requestBody` nếu có. Mở schema tại `$ref` để xem kiểu, trường bắt buộc và giới hạn. Ví dụ, `GET /api/v1/posts?type=found&limit=20` lấy tối đa 20 bài báo nhặt.
5. Đọc `responses` theo mã HTTP, rồi xem header, `content`, schema và ví dụ. Với `200`, [PublicPostPage](../api/core/v1/components/schemas/PublicPostPage.yaml) trả `items` và `nextCursor`. Nếu `nextCursor` có giá trị, giữ nguyên bộ lọc và gửi giá trị đó trong query `cursor` để lấy trang tiếp theo.

## Chạy mock cục bộ

Cần Node.js 22 trở lên. Chạy các lệnh sau từ gốc repo trên macOS/Linux.

```sh
spec="${TMPDIR:-/tmp}/lost-found-core-v1.json"
npx --yes @redocly/cli@2.82.0 bundle docs/api/core/v1/openapi.yaml --output "$spec"
node docs/api/core/v1/mock.mjs "$spec"
```

Mở [Swagger UI](http://127.0.0.1:4010/docs) hoặc thử `curl -i http://127.0.0.1:4010/api/v1/posts`. Với route cần phiên, nhập `demo-core-session` trong **Authorize**. Mock trả ví dụ OpenAPI tĩnh. Nghiệm thu thay đổi trạng thái, phân quyền, truy vấn và xử lý bất đồng bộ trên bản triển khai thực.

## Kiểm tra hợp đồng

```sh
npx --yes @redocly/cli@2.82.0 lint docs/api/core/v1/openapi.yaml
```

## Chạy Core thật

Stack hiện dùng migration 001–016. Cho dịch vụ `migrate` hoàn tất trước khi khởi động bản Core và Worker tương ứng. Khi nâng cấp qua 016, dừng Core và Worker phiên bản cũ trước khi chạy migration. Khi kiểm nâng cấp, giữ volume của DB thử nghiệm, đối chiếu `schema_migrations` và chạy lại một lần để kiểm tính lặp. Dùng stack riêng cho dữ liệu mẫu. [Mô hình dữ liệu](data-model.md#thay-đổi-từ-011-đến-014)

Dùng [hướng dẫn stack HTTPS](../../README.md#chạy-uc-01-với-gateway-và-hộp-thư-local)
để khởi tạo PostgreSQL qua dịch vụ `migrate` và chạy Core, Worker và kho ảnh.
Bộ [kiểm thử tích hợp](../../tests/) gọi các operation qua gateway. Chọn suite theo [kịch bản nghiệm thu](acceptance-tests.md).

### Gửi email Identity qua Resend

Đặt `LF_RESEND_API_KEY` và `LF_RESEND_FROM_EMAIL` trong môi trường của Worker để gửi thư xác thực, đặt lại mật khẩu và thông báo đổi mật khẩu qua Resend. Địa chỉ gửi phải thuộc tên miền đã xác minh, ví dụ `no-reply@hahoangloc.codes`. Giữ API key trong cấu hình bí mật của Worker. Nếu thiếu cả hai biến, Worker tiếp tục xử lý ảnh và thông báo trong ứng dụng, còn các công việc email chờ cấu hình Resend. Bộ test dùng cấu hình riêng trong `compose.test-mail.yaml` để ghi nhận thư tổng hợp tại chỗ.

Đặt `LF_VERIFICATION_LINK_URL` và `LF_PASSWORD_RESET_LINK_URL` theo các điểm mở liên kết của môi trường triển khai. Worker giữ token trong fragment.
