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

## APK Android chạy offline

Android có một bản chạy offline. MapLibre đọc nền OpenFreeMap đã đóng gói cho cơ sở 144 Xuân Thủy. SQLite lưu tài khoản, bài và ảnh trên thiết bị, đồng thời nạp tám bài nhặt mẫu có ảnh ở lần mở đầu tiên. Ứng dụng mở lại tài khoản đang dùng khi khởi động và kết thúc phiên khi người dùng chọn **Đăng xuất**. Bộ mẫu có bài một, hai và ba ảnh để thử bảng tin, tìm kiếm và chia sẻ. Từ chi tiết bài, ứng dụng chia sẻ văn bản, từng ảnh kèm chữ hoặc một ảnh tổng hợp qua Android. Các luồng xác thực email, đặt lại mật khẩu qua email và trao trả giữa các thiết bị thuộc Core API. [Nguồn và phạm vi nền](apps/mobile/assets/campus-map/SOURCES.md)

Chạy `npm ci` ở gốc repo. Từ `apps/mobile`, tạo dự án Android rồi build APK. Sao lưu phần native chỉnh tay trước khi tạo lại. Gói dùng mã ứng dụng `vn.campus.lostfound.offline`. Dùng cùng khóa ký khi cài đè bản có cùng mã ứng dụng để giữ dữ liệu trên thiết bị.

```sh
export EXPO_NO_DOTENV=1
npx expo prebuild --clean --platform android --no-install
cd android
./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a,armeabi-v7a -Pandroid.enableMinifyInReleaseBuilds=false
```

APK nằm ở `android/app/build/outputs/apk/release/app-release.apk` tính từ `apps/mobile`.

## Chạy UC-01 với Gateway và hộp thư local

Core v1 dùng `compose.yaml` và `compose.core.yaml`. Tạo chứng chỉ với Git Bash (`sh infra/nginx/generate-local-tls.sh`). Trong PowerShell, đặt khóa mã hóa trước khi khởi chạy stack local. Dùng lại cùng khóa khi khởi động lại stack còn công việc chờ gửi.

```powershell
$env:LF_IDENTITY_OUTBOX_KEY = node -p "require('node:crypto').randomBytes(32).toString('hex')"
docker compose -f compose.yaml -f compose.core.yaml up -d --build --wait
$env:NODE_EXTRA_CA_CERTS = (Resolve-Path '.local/tls/gateway-ca.crt').Path
node tests/integration/cross-uc/core-identity.mjs
```

Mở [hộp thư local](http://127.0.0.1:8025) để xem thư thử nghiệm. Dùng Git Bash với `sh tests/integration/uc-11/core-feed.sh` để kiểm hồi quy bảng tin khi stack đã chạy.

Với UC04, cấu hình `LF_PUBLIC_GATEWAY_ORIGIN` và `LF_S3_PUBLIC_ENDPOINT` theo địa chỉ HTTPS của stack thử nghiệm. Chạy `node tests/integration/uc-04/core-profile.mjs` với `COMPOSE_PROJECT_NAME`, `LF_TEST_GATEWAY_URL` và `LF_TEST_MAILBOX_URL` của stack kiểm thử riêng.

Chế độ mặc định dùng phiên Identity cho upload avatar. Đặt `LF_MEDIA_LEGACY_FIXTURES=1` riêng trên stack hồi quy Media cũ. `LF_AVATAR_RETENTION_HOURS` cấu hình thời gian lưu ảnh tạm chưa gắn trong local, mặc định 24 giờ.
