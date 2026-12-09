# Kiểm thử hợp đồng Core API

`npm run test:contract` đọc danh sách operation trực tiếp từ OpenAPI v1. Redocly gom các file tham chiếu. Ajv biên dịch schema của thông số, request và response cho mọi operation. Bộ test gửi HTTP qua Gateway đến Core, dùng PostgreSQL, Worker, hộp thư kiểm thử Resend và kho đối tượng của stack kiểm thử.

- `VERIFIED` nghĩa là ít nhất một kịch bản thành công của operation đã khớp status, header bắt buộc, kiểu nội dung và schema response. Bộ test cũng kiểm một số phản hồi lỗi và lượt xử lý ảnh WebP.
- `UNIMPLEMENTED` nghĩa là HTTP trả đúng phản hồi route chưa đăng ký của Fastify cho method và path đó. Danh sách tạm thời nằm trong [unimplemented.json](unimplemented.json). Mỗi operation trong danh sách vẫn được kiểm schema và gửi một request để xác nhận trạng thái route.
- Job fail nếu operation thiếu kịch bản HTTP, phản hồi sai hợp đồng, mục trong danh sách không còn trong OpenAPI hoặc route trong danh sách đã xuất hiện. Khi triển khai route, thêm kịch bản vào [scenarios.mjs](scenarios.mjs) và bỏ ID tương ứng khỏi danh sách.

Đây là độ phủ theo `operationId`. Mỗi operation đã triển khai có ít nhất một kịch bản thành công. Các mã lỗi và tổ hợp input khác được bổ sung theo kịch bản nghiệp vụ.

## Chạy ở local

Cài dependencies với `npm ci --prefix infra/mock`. Hai lệnh sau kiểm OpenAPI mà chưa cần khởi động Core. Spectral kiểm các quy tắc lint, còn chế độ `--spec-only` gom và biên dịch các schema.

```sh
sh tests/contract/spectral/run.sh
npm run test:contract -- --spec-only
```

Chạy các bước sau từ thư mục gốc bằng một Compose project riêng có tên bắt đầu bằng `lf-contract-`. Test tạo tài khoản và dữ liệu mẫu, rồi cấp quyền tra cứu admin cho một tài khoản mẫu trong DB của project.

```sh
export COMPOSE_FILE=compose.yaml:compose.core.yaml:compose.test-mail.yaml
export COMPOSE_PROJECT_NAME="lf-contract-$(openssl rand -hex 5)"
export LF_IDENTITY_OUTBOX_KEY="$(openssl rand -hex 32)"
sh infra/nginx/generate-local-tls.sh
docker compose up -d --build --wait --wait-timeout 150 core worker media-edge
docker compose up -d --no-deps --wait --wait-timeout 90 nginx
export NODE_EXTRA_CA_CERTS="$PWD/.local/tls/gateway-ca.crt"
npm run test:contract
docker compose down --volumes --remove-orphans
```

Mặc định, test gọi Gateway tại `https://127.0.0.1:8443`, media tại `https://127.0.0.1:8444` và hộp thư kiểm thử Resend tại `http://127.0.0.1:8025`. Khi đổi cổng Compose, cấu hình cùng địa chỉ qua `LF_TEST_GATEWAY_URL`, `LF_TEST_MEDIA_URL` và `LF_TEST_MAILBOX_URL`.

Chạy `npm run test:contract -- --require-all` trước bước dọn stack nếu cần điều kiện nghiệm thu tất cả operation đều có route thật và qua kịch bản. Chế độ này fail khi còn bất kỳ mục `UNIMPLEMENTED` nào.

Chạy `npm run test:contract -- --all-responses` để yêu cầu kiểm đủ các mã HTTP của những operation đã triển khai. Bộ test chạy thêm các kịch bản lỗi và ghi nhận từng cặp operation–status sau khi kiểm status, header bắt buộc và nội dung phản hồi theo OpenAPI. Báo cáo cuối lượt liệt kê các mã còn thiếu theo operation. Chế độ này tạm dừng Worker và PostgreSQL trong Compose project kiểm thử để kiểm phản hồi `503` do Core trả. Bộ test khởi động lại PostgreSQL và Worker sau ca lỗi. Chạy trên project riêng theo hướng dẫn ở trên.

Job **Core and Worker / HTTPS integration** trong [workflow Staging](../../.github/workflows/staging.yml) chạy chế độ `--all-responses` sau các bài integration theo UC và kiểm migration.
