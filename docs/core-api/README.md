# Bàn giao Core API · Campus Lost & Found

Core API thực thi nghiệp vụ, phân quyền theo tài nguyên và quản lý trạng thái của tài khoản, bài đăng, tương tác, trao trả, hội thoại, ảnh, thông báo, kiểm duyệt và danh mục.

Bắt đầu với [phạm vi triển khai](scope.md) và [hợp đồng REST v1](../api/core/v1/openapi.yaml). Chốt use case và phiên bản hợp đồng cho từng đợt trước khi triển khai. Đặc tả hiện là baseline thiết kế `1.0.0` cho `/api/v1`.

- [Tổng quan thiết kế và kiến trúc](../project-overview.md)
- [Phạm vi và ánh xạ use case](scope.md)
- [GEO v1 · Vị trí VNU Xuân Thủy](geo.md)
- [Quy tắc nghiệp vụ và phân quyền](domain-rules.md)
- [Mô hình dữ liệu và dữ liệu mẫu](data-model.md)
- [Giao diện tích hợp và hành vi lỗi](integration-contracts.md)
- [Kịch bản nghiệm thu](acceptance-tests.md) và [chiến lược kiểm thử](../testing-and-delivery.md)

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
để khởi tạo PostgreSQL qua dịch vụ `migrate` và chạy Core, Worker, kho ảnh cùng Mailpit.
Bộ [kiểm thử tích hợp](../../tests/) gọi các operation qua gateway. Chọn suite theo [kịch bản nghiệm thu](acceptance-tests.md).

Khi chạy Core trực tiếp trên máy phát triển với HTTPS gateway riêng, đặt `LF_CORE_BIND_HOST=127.0.0.1` để chỉ Gateway nhận kết nối từ Wi-Fi. Compose dùng địa chỉ mặc định của Core trong mạng container.

### Gửi email Identity qua Resend

Đặt `LF_RESEND_API_KEY` và `LF_RESEND_FROM_EMAIL` trong môi trường của Worker để gửi thư xác thực và đặt lại mật khẩu qua Resend. Địa chỉ gửi phải thuộc tên miền đã xác minh, ví dụ `no-reply@hahoangloc.codes`. Giữ API key trong cấu hình bí mật của Worker. Để trống cả hai biến khi chạy bộ kiểm thử Mailpit.

Đặt `LF_VERIFICATION_LINK_URL` và `LF_PASSWORD_RESET_LINK_URL` theo các điểm mở liên kết của môi trường triển khai. Worker giữ token trong fragment. Worker tiếp tục dùng `LF_TEST_MAIL_API_URL` cho thông báo đổi mật khẩu của Profile, kể cả khi Resend được bật cho Identity.
