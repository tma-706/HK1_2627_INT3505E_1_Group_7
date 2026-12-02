# Campus Lost & Found

Campus Lost & Found giúp người mất đồ và người nhặt được đồ trong khuôn viên trường tìm thấy nhau, xác minh và trao trả đồ thuận tiện hơn.

## Bài toán và giá trị

Thông tin đồ thất lạc thường nằm rải rác ở nhiều nơi, khiến người mất khó tìm lại đồ và người nhặt khó tìm đúng chủ. Khi hai bên tìm thấy nhau, họ cũng cần một cách xác minh trước khi trao trả.

Dự án tập trung thông tin mất và nhặt được đồ vào một nơi, hỗ trợ hai bên tìm kiếm, xác minh và liên hệ để hoàn tất việc trao trả.

## Người dùng

- **Người mất đồ:** đăng thông tin đồ bị mất, tìm bài đăng liên quan và xác nhận quyền sở hữu.
- **Người nhặt được đồ:** đăng thông tin đồ nhặt được, tìm người mất và xem xét yêu cầu nhận lại đồ.
- **Quản trị viên:** xử lý báo cáo và hỗ trợ duy trì môi trường sử dụng an toàn.

Một người dùng có thể là người mất hoặc người nhặt tùy từng trường hợp. Khách chưa đăng nhập có thể xem và tìm kiếm bài công khai.

## Cài đặt và chạy Sprint 1

Mã chạy Sprint 1 nằm trên nhánh `acceptance/sprint-1`. Các lệnh dưới đây chạy từ thư mục gốc trên macOS hoặc Linux. Cần Git, Node.js 22.13 trở lên, npm, Docker Compose có hỗ trợ `up --wait`, OpenSSL và curl.

```sh
git clone --branch acceptance/sprint-1 https://github.com/tma-706/HK1_2627_INT3505E_1_Group_7.git
cd HK1_2627_INT3505E_1_Group_7
sh infra/nginx/generate-local-tls.sh
```

### Core tích hợp và Worker

Dùng stack này để thử đăng ký, xác minh email, đăng nhập, hồ sơ và các luồng bài đăng có dữ liệu lưu trong PostgreSQL. Compose chạy migration, nạp dữ liệu mẫu, khởi động Core, Worker, kho ảnh riêng và hộp thư Mailpit.

```sh
export COMPOSE_FILE=compose.yaml:compose.core.yaml
export LF_IDENTITY_OUTBOX_KEY="$(node -p "require('node:crypto').randomBytes(32).toString('hex')")"
docker compose up --build --wait --wait-timeout 120
curl --cacert .local/tls/gateway-ca.crt https://127.0.0.1:8443/api/v1/posts
```

Gateway dùng cổng `8443`, media dùng cổng `8444`, và Mailpit mở tại `http://127.0.0.1:8025`. Lưu và dùng lại cùng `LF_IDENTITY_OUTBOX_KEY` khi khởi động lại với database cũ để Worker đọc được email đang chờ. Chạy `docker compose down` trong cùng cấu hình để dừng stack và giữ dữ liệu.

### Core mô phỏng (mock)

Dùng stack mock để thử định tuyến HTTPS và xem dữ liệu mẫu từ OpenAPI. Stack này trả phản hồi mẫu cho các API được mô phỏng. Các luồng cần database, email hoặc Worker dùng stack Core tích hợp.

```sh
docker compose -f compose.yaml up --build --wait --wait-timeout 60
curl --cacert .local/tls/gateway-ca.crt https://127.0.0.1:8443/api/v1/posts
docker compose -f compose.yaml down
```

Hai stack dùng chung cổng Gateway mặc định. Dừng stack đang chạy trước khi chuyển chế độ.

### Mobile trên Android Emulator

Khởi động Core tích hợp và mở emulator. Cần Android SDK và JDK 21. Android Emulator truy cập máy host qua `10.0.2.2`. Bản debug nạp CA local qua `LF_ANDROID_GATEWAY_CA`.

```sh
npm ci
cp apps/mobile/.env.example apps/mobile/.env.local
LF_ANDROID_GATEWAY_CA="$PWD/.local/tls/gateway-ca.crt" npm run android -w @lost-found/mobile
```

File mẫu đặt `EXPO_PUBLIC_GATEWAY_URL=https://10.0.2.2:8443`. Để mở hộp thư từ Mobile, thêm `EXPO_PUBLIC_MAILBOX_URL=http://10.0.2.2:8025` vào `apps/mobile/.env.local`. Thiết bị thật cần URL Gateway truy cập được từ thiết bị và chứng chỉ có SAN khớp địa chỉ đó.

### Admin trên trình duyệt

Admin Sprint 1 hiển thị bảng tin công khai qua Gateway. Nạp `.local/tls/gateway-ca.crt` vào kho CA tin cậy của trình duyệt hoặc hệ điều hành, rồi chạy:

```sh
npm ci
cp apps/admin/.env.example apps/admin/.env.local
npm run dev -w @lost-found/admin
```

Mở `http://127.0.0.1:5173`. File mẫu đặt `VITE_GATEWAY_URL=https://127.0.0.1:8443`. Nếu đổi origin của Admin, cập nhật `LF_ADMIN_ORIGIN` rồi khởi động lại dịch vụ Nginx qua Compose.

Xem [hướng dẫn chi tiết trên nhánh Sprint 1](https://github.com/tma-706/HK1_2627_INT3505E_1_Group_7/blob/acceptance/sprint-1/README.md), [hướng dẫn kiểm thử](https://github.com/tma-706/HK1_2627_INT3505E_1_Group_7/blob/acceptance/sprint-1/tests/README.md) và [ghi chú Core API](docs/api/core/v1-notes.md).
