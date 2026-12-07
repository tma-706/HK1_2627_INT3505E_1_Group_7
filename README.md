# Campus Lost & Found

Campus Lost & Found giúp người mất và người nhặt được đồ tại VNU Xuân Thủy tìm thấy nhau, xác minh quyền sở hữu và xác nhận trao trả. Bảng tin và tìm kiếm công khai hiển thị bài Found đủ điều kiện. Bài Lost thuộc không gian riêng tư của tác giả và cung cấp dữ liệu đã xử lý cho luồng đối sánh.

- [Hướng dẫn làm việc cho agent](AGENTS.md) và [quy ước tổ chức codebase](docs/project-overview.md#tổ-chức-codebase)
- [Tổng quan sản phẩm, sơ đồ UC, thiết kế tài nguyên và kiến trúc](docs/project-overview.md)
- [Đặc tả REST v1](docs/api/core/v1/openapi.yaml) và [ánh xạ use case](docs/core-api/scope.md)
- [Ngôn ngữ thiết kế và nguyên tắc tối giản Mobile](docs/design/ui-guidelines.md)
- [Quy tắc nghiệp vụ và phân quyền](docs/core-api/domain-rules.md)
- [Mô hình dữ liệu và ERD](docs/core-api/data-model.md)
- [Mô hình SigLIP 2 và các feature hỗ trợ AI](docs/ai/siglip2.md)
- [Chiến lược kiểm thử và quy trình CI/CD](docs/testing-and-delivery.md)
- [Chạy Core và mock cục bộ](docs/core-api/README.md)

## APK Android

Android dùng mã ứng dụng `vn.campus.lostfound`. Tài khoản, bài đăng và ảnh lấy từ Core qua Gateway HTTPS. Nền bản đồ Xuân Thủy nằm trong APK và có thể mở khi mất mạng. [Nguồn và phạm vi nền](apps/mobile/assets/campus-map/SOURCES.md)

Chạy `npm ci` ở gốc repo. Sao lưu phần native chỉnh tay trước khi dùng `--clean`.

```sh
cd apps/mobile
export EXPO_PUBLIC_GATEWAY_URL=https://api.example.org
export EXPO_PUBLIC_VERIFICATION_LINK_URL=https://api.example.org/verify-email
npx expo prebuild --clean --platform android --no-install
cd android
./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a,armeabi-v7a
```

APK nằm ở `apps/mobile/android/app/build/outputs/apk/release/app-release.apk`. Thay URL ví dụ bằng Gateway HTTPS mà thiết bị truy cập được. Với App Links, cấu hình trang xác thực và `.well-known/assetlinks.json` theo khóa ký APK. Worker dùng cùng URL trong `LF_VERIFICATION_LINK_URL`. APK cũng có mục **Nhập liên kết xác thực** để xử lý liên kết đầy đủ được sao chép từ thư. Giữ key Resend trong Worker. [Cấu hình Core và Resend](docs/core-api/README.md#gửi-email-identity-qua-resend)

Để kiểm trên emulator cục bộ, dùng `https://10.0.2.2:8443` làm Gateway. Đặt `LF_PUBLIC_GATEWAY_ORIGIN=https://10.0.2.2:8443` cho liên kết và ảnh qua Gateway, cùng `LF_S3_PUBLIC_ENDPOINT=https://10.0.2.2:8444` cho tải ảnh từ emulator. Để cả APK lẫn Worker dùng mặc định `campus-lost-found://verify-email`. Đặt `LF_ANDROID_GATEWAY_CA` thành đường dẫn tuyệt đối tới `.local/tls/gateway-ca.crt` khi prebuild, dùng `:app:assembleDebug`, rồi chạy Metro với cùng biến `EXPO_PUBLIC_*` và cài APK debug trên emulator. Mailpit chạy ở `http://127.0.0.1:8025` trên máy phát triển. Kiểm từ APK bằng cách đăng ký tài khoản thử, lấy liên kết trong Mailpit, mở liên kết trên emulator, xác thực, đăng nhập và đăng xuất.

Để kiểm trên điện thoại thật qua Wi-Fi, dùng IP LAN của máy chạy Core trong `EXPO_PUBLIC_GATEWAY_URL`, `LF_PUBLIC_GATEWAY_ORIGIN` và `LF_S3_PUBLIC_ENDPOINT`. Với stack Compose, đặt `LF_HTTPS_BIND_IP` thành IP LAN và tạo chứng chỉ thử nghiệm có IP đó trong SAN bằng `LF_TLS_LAN_IP=<ip-lan> sh infra/nginx/generate-local-tls.sh`. Đặt `LF_ANDROID_GATEWAY_CA` khi prebuild bản debug để Android tin cậy CA thử nghiệm. Giữ Gateway, Core và Worker chạy trong lúc kiểm và kết nối điện thoại vào cùng mạng. Nếu IP của máy chạy Core thay đổi, cập nhật cấu hình và build APK thử mới.

## Chạy UC-01 với Gateway và hộp thư local

Core v1 dùng `compose.yaml` và `compose.core.yaml`. Tạo chứng chỉ với Git Bash (`sh infra/nginx/generate-local-tls.sh`). Trong PowerShell, đặt khóa mã hóa trước khi khởi chạy stack local. Dùng lại cùng khóa khi khởi động lại stack còn công việc chờ gửi.

```powershell
$env:LF_IDENTITY_OUTBOX_KEY = node -p "require('node:crypto').randomBytes(32).toString('hex')"
docker compose -f compose.yaml -f compose.core.yaml up -d --build --wait
$env:NODE_EXTRA_CA_CERTS = (Resolve-Path '.local/tls/gateway-ca.crt').Path
node tests/core-identity.mjs
```

Mở [hộp thư local](http://127.0.0.1:8025) để xem thư thử nghiệm. Dùng Git Bash với `sh tests/core-feed.sh` để kiểm hồi quy bảng tin khi stack đã chạy.

Với UC04, cấu hình `LF_PUBLIC_GATEWAY_ORIGIN` và `LF_S3_PUBLIC_ENDPOINT` theo địa chỉ HTTPS của stack thử nghiệm. Chạy `node tests/core-profile.mjs` với `COMPOSE_PROJECT_NAME`, `LF_TEST_GATEWAY_URL` và `LF_TEST_MAILBOX_URL` của stack kiểm thử riêng.

Chế độ mặc định dùng phiên Identity cho upload avatar. Đặt `LF_MEDIA_LEGACY_FIXTURES=1` riêng trên stack hồi quy Media cũ. `LF_AVATAR_RETENTION_HOURS` cấu hình thời gian lưu ảnh tạm chưa gắn trong local, mặc định 24 giờ.
