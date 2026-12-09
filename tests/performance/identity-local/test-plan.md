# Baseline local cho đăng ký, xác thực email và đăng nhập

## Phạm vi

Nguồn nghiệp vụ gồm [UC-01 0.3](../../../docs/use-cases/detail/uc-01/uc-01-spec.md), [UC-02 0.2](../../../docs/use-cases/detail/uc-02/uc-02-spec.md) và [Core REST v1 1.0.0](../../../docs/api/core/v1/paths/accounts.yaml). Bản Core được đo lấy từ `c5822ea72dd9420a475fea77d663f4ec5581c3e2`.

- **SCN-UC01-02, bước 1–2.** `POST /api/v1/accounts` qua Nginx. Đo từ lúc client bắt đầu gửi đến lúc đọc hết phản hồi `202`. Kiểm tra biên nhận `received` và `Location` khớp ID biên nhận.
- **SCN-UC01-02, bước 3.** Đo từ cùng mốc gửi đăng ký đến lúc client đọc danh sách hộp thư kiểm thử Resend lần đầu có thư gửi đúng địa chỉ. Ghi thêm khoảng thời gian từ khi đọc hết `202` đến lúc thấy thư. Sau `202`, runner hỏi hộp thư kiểm thử Resend ngay rồi chờ 50 ms giữa các lần chưa thấy thư. Mốc đến là thời điểm quan sát, bao gồm độ trễ lấy mẫu và HTTP hộp thư kiểm thử Resend. Đọc chi tiết thư để lấy token nằm ngoài thời gian này.
- **SCN-UC01-03, bước 4–5.** `POST /api/v1/email-verifications` qua Nginx, kỳ vọng `204` khi token còn hiệu lực. Xác thực là bước bắt buộc của mỗi lượt đo.
- **SCN-UC02-01, bước 1–3.** `POST /api/v1/auth/sessions` qua Nginx. Đo từ lúc client bắt đầu gửi đến khi đọc hết phản hồi `200` và kiểm tra phiên `member` với Bearer token, ID tài khoản và hạn còn hiệu lực. Đồng hồ đo dừng trước khi phân tích JSON. Phạm vi đo ở client Node, chưa bao gồm thời gian Mobile áp dụng kết quả và chuyển màn.

## Tải và cách tính

Profile `baseline` là một luồng tuần tự, bắt đầu lượt tiếp theo khi lượt trước kết thúc. Một lượt gồm đúng một đăng ký, một xác thực, một đăng nhập và các lần gọi hộp thư kiểm thử Resend cần thiết. Dùng một tài khoản tổng hợp `@example.test` mới cho mỗi lượt, mật khẩu test tạo theo lần chạy và hộp thư local. Stack Compose có cơ sở dữ liệu riêng cho baseline. Smoke gồm một lượt đi hết luồng. Baseline có 5 lượt làm nóng rồi đo 60 lượt, không có thời gian suy nghĩ giả lập. Lưu cả mẫu làm nóng, loại khỏi phân vị và tốc độ đo. Số lượt được chọn để mô tả phân bố độ trễ ở tải thấp, vì hiện chưa có dữ liệu nhu cầu để đặt tải đại diện.

Độ trễ dùng đồng hồ đơn điệu `performance.now()`, đơn vị ms. p95 dùng nearest rank `ceil(0.95 × n)` trên các mẫu hợp lệ của mỗi chỉ số đã sắp tăng dần. Giá trị hợp lệ ở bước đã hoàn thành vẫn được ghi nếu bước sau lỗi. Tỷ lệ lỗi luồng là số lượt lỗi chia cho số lượt đo đã bắt đầu. Ghi HTTP bất ngờ, lỗi dữ liệu phản hồi, lỗi kết nối và timeout theo từng lượt. Timeout HTTP 20 giây và timeout đợi hộp thư kiểm thử Resend 30 giây là giới hạn vận hành của runner. Dừng nếu một lượt làm nóng lỗi hoặc ba lượt liên tiếp lỗi, và giữ mẫu đã thu được để chẩn đoán.

Tải thực tế được ghi bằng số lượt bắt đầu và số lần gọi API chia thời gian đo. Kiểm tra thêm trạng thái jobs trong PostgreSQL và log Worker để ghi nhận tồn đọng cuối lượt chạy, số job gửi lại và `DEAD`. UC-01 và UC-02 chưa đặt ngưỡng PERF định lượng, nên kết quả là mốc so sánh local.

## Chạy lại

Từ thư mục gốc với PowerShell, dùng chứng chỉ local theo [README](../../../README.md). Dùng một project Compose riêng, giữ nguyên khóa outbox khi tái sử dụng dữ liệu đang có việc chờ gửi.

```powershell
$env:LF_IDENTITY_OUTBOX_KEY = node -p "require('node:crypto').randomBytes(32).toString('hex')"
docker compose -f compose.yaml -f compose.core.yaml -f compose.test-mail.yaml -p lf-perf-local up -d --build --wait --wait-timeout 120
$env:NODE_EXTRA_CA_CERTS = (Resolve-Path '.local/tls/gateway-ca.crt').Path
$result = '.local/performance/' + (git rev-parse --short HEAD) + '/' + (Get-Date -Format 'yyyyMMdd-HHmmss')
node tests/performance/identity-local/baseline.mjs smoke "$result/smoke"
# Sau khi smoke thành công
node tests/performance/identity-local/baseline.mjs baseline "$result/baseline"
```

Mặc định runner dùng HTTPS Gateway `127.0.0.1:8443` và hộp thư kiểm thử Resend `127.0.0.1:8025`. Khi ánh xạ cổng khác, đặt `LF_TEST_GATEWAY_URL` và `LF_TEST_MAILBOX_URL` tương ứng. Dùng thư mục kết quả mới cho từng lần chạy. `samples.csv` giữ mẫu gốc, `summary.json` giữ cấu hình hiệu lực và phân vị, `report.html` dùng để xem kết quả. Artifact nằm trong `.local/`, ngoài Git.

Trên Windows, nếu object store báo `set: line 2: illegal option` vì CRLF, dùng bản LF của `infra/media/start.sh` và bind mount vào `/usr/local/bin/start-media` qua Compose override trong `.local/`. Có thể tái tạo override như sau, rồi thêm `-f .local/perf-media-lf.yaml` vào lệnh Compose trước `-p`.

```powershell
$mediaScript = Get-Content -Raw infra/media/start.sh
Set-Content .local/perf-start-media.sh ($mediaScript -replace "`r`n", "`n") -Encoding utf8NoBOM -NoNewline
@'
services:
  object-store:
    volumes:
      - ./.local/perf-start-media.sh:/usr/local/bin/start-media:ro
'@ | Set-Content .local/perf-media-lf.yaml -Encoding utf8NoBOM
```
