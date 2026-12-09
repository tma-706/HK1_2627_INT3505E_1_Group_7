# Kiểm thử tích hợp theo use case

Runner Newman đối chiếu danh sách UC với [phạm vi triển khai](../../docs/core-api/scope.md). Mỗi UC trong phạm vi Core có một thư mục `uc-NN/` và ít nhất một kịch bản Newman qua HTTPS.

- **`uc-NN/core.test.mjs`** là điểm kiểm Core qua HTTPS. Mỗi UC tạo dữ liệu tổng hợp riêng, kiểm hành vi qua route công khai và có thể chạy một mình. Bên trong có thể có nhiều bước để kiểm cả luồng chính, trường hợp lỗi và quyền theo vai trò.
- **`cross-uc/mobile-upload.test.mjs`** kiểm client gửi ảnh bài và avatar qua grant với phản hồi Core và kho ảnh giả lập.
- **`shared/`** chứa fixture và bước HTTP dùng chung. Kịch bản Core dùng `cases`, có thể khai báo `setup` cho các request chuẩn bị hoặc `seed` cho dữ liệu ban đầu. Newman thực thi các request và assertion qua HTTPS. Các script chẩn đoán độc lập và kiểm migration không được gọi từ runner.
- **Thiết bị Android** chạy ở [E2E](../e2e/android/support/) và job Android của [staging CI](../../.github/workflows/staging.yml). Kịch bản thiết bị kiểm điểm vào, điều hướng và thao tác trên màn với Core HTTPS.

## Chạy Core

Dùng bộ Compose dành riêng cho kiểm thử. Những ca có đồng hồ, quyền Admin, phản hồi Lost có sẵn và trạng thái hiếm dùng dữ liệu tổng hợp trong PostgreSQL. Dữ liệu còn lại đi qua Core, Worker, kho ảnh và hộp thư kiểm thử Resend như trong stack tích hợp.

```sh
npm ci --no-audit --no-fund
export COMPOSE_FILE=compose.yaml:compose.core.yaml:compose.test-mail.yaml
export COMPOSE_PROJECT_NAME="lf-uc-local-$(date +%s)"
export LF_IDENTITY_OUTBOX_KEY="$(openssl rand -hex 32)"
export NODE_EXTRA_CA_CERTS="$PWD/.local/tls/gateway-ca.crt"
sh infra/nginx/generate-local-tls.sh
docker compose up -d --build --wait --wait-timeout 180 core worker media-edge
docker compose up -d --no-deps --wait --wait-timeout 90 nginx
npm run test:integration:core
```

Liệt kê UC hoặc chạy riêng một nhóm mà không chạy các UC khác trước đó.

```sh
npm run test:integration:core -- --list
npm run test:integration:core -- UC10 UC18 UC20
```

Nếu đổi cổng Compose, đặt `LF_TEST_GATEWAY_URL`, `LF_TEST_MEDIA_URL` và `LF_TEST_MAILBOX_URL` tương ứng. Báo cáo nằm ở `.local/uc-integration` hoặc `LF_UC_REPORT_DIR`. Hai tệp `newman-summary.json` và `newman-summary.md` ghi kết quả từng UC và từng kịch bản, gồm các bước Newman đạt, lỗi và chưa chạy do một bước trước đó lỗi. Lượt chạy toàn bộ ghi thêm các UC ngoài phạm vi hiện tại. `collection.json` chứa các kịch bản Newman, dùng biến môi trường cho dữ liệu chạy. Khi cần dọn, dùng `docker compose down --volumes --remove-orphans` trên chính project thử nghiệm.

## Chạy Mobile

```sh
npm run test:integration:mobile
```

## Tiêu chí kết quả

Một UC đạt khi mọi request và assertion Newman đã khai báo đều đạt. SQL chỉ chuẩn bị trạng thái đầu vào. Kiểm kết quả qua API và các dịch vụ tích hợp như hộp thư kiểm thử Resend hoặc kho ảnh. Lỗi ở một UC vẫn cho phép runner chạy các UC còn lại. CI kiểm chứng migration 020 trong một bước riêng. [Danh mục phạm vi](scope.mjs) ghi các luồng cần kiểm thêm trên thiết bị hoặc môi trường khác.


## Truy vết luồng và nhánh

Đọc đặc tả hoặc sơ đồ trong `docs/use-cases/detail/uc-NN/` cùng module test của UC. Giữ mỗi UC là một kết quả báo cáo. Thêm ca bên trong file của UC với tên mô tả điều kiện, thao tác và kết quả. Nếu đặc tả đã cấp mã SCN, ghi mã đó trong tên ca khi có thể. Với mỗi tiêu chí, kiểm giá trị trả về và trạng thái sau thao tác. Với thao tác ghi, kiểm cả kết quả khi lặp hoặc cạnh tranh nếu đặc tả có nhánh tương ứng.

- **UC01–04** kiểm HTTP, PostgreSQL và thư. UC01/03 kiểm thư thực sự đến hộp thư kiểm thử Resend, token đúng mục đích và chỉ dùng được một lần. Khi nghiệm thu Mobile, dùng APK cho điểm vào và điều hướng xác thực. UC03 hiện có REST và Worker, phần biểu mẫu Mobile thuộc thiết kế.
- **UC05–08, UC11–14, UC23, UC25** chạy qua Core. Ca Core gồm dữ liệu thiếu hoặc sai, quyền theo tài nguyên, trạng thái thay đổi giữa các trang, revision bản che và bản công khai. Kiểm Android riêng cho GPS, trình chọn ảnh và phục hồi màn hình.
- **UC10, UC15–16, UC18–20, UC27** chạy Core thật với nhiều vai trò và dữ liệu tổng hợp. Mốc thời gian và phản hồi Lost có sẵn được tạo từ fixture. Android E2E đi qua chi tiết bài, đăng nhập, đọc câu hỏi, đối chiếu claim sau lỗi phản hồi, duyệt claim, hoàn tất trao trả và mở nhắc. Phần tra cứu của UC27 hiện có API.
- Một ca chỉ được tính đạt ở lớp chạy thực tế. Giới hạn backend được ghi trong `coreGaps` và hiện trong báo cáo Newman. Các khoảng trống thiết bị nằm trong `gaps` của danh mục phạm vi. Gửi liên kết từ APK HTTPS, quản trị trên APK và đánh dấu thông báo đã đọc còn thuộc thiết kế. Các phép đo p95 theo kịch bản chạy trong [bộ hiệu năng](../performance/) với thiết bị và tải được ghi riêng.
