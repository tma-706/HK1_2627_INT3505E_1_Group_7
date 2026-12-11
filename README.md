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

## APK Android kết nối Core

Build APK staging bằng `infra/android/build-staging-apk.sh` từ checkout chứa giao diện Android đã duyệt. Script từ chối checkout cũ thiếu commit `13b4fdd0`.

APK gọi Core qua HTTPS. Đặt `EXPO_PUBLIC_GATEWAY_URL` thành origin của Core, bỏ phần `/api/v1`. Android dùng application ID `vn.campus.lostfound.staging`. MapLibre đọc nền OpenFreeMap đóng gói cho cơ sở 144 Xuân Thủy. [Quy trình build và kiểm APK](docs/core-api/render-staging.md#4-diễn-tập-15-phút) · [Nguồn dữ liệu bản đồ](apps/mobile/assets/campus-map/SOURCES.md)

## Chạy kiểm thử UC-01 qua Gateway

Core v1 dùng `compose.yaml` và `compose.core.yaml`. Cấu hình bổ sung `compose.test-mail.yaml` ghi nhận email tổng hợp ngay trong stack kiểm thử. Tạo chứng chỉ với Git Bash (`sh infra/nginx/generate-local-tls.sh`). Trong PowerShell, đặt khóa mã hóa trước khi khởi chạy stack local. Dùng lại cùng khóa khi khởi động lại stack còn công việc chờ gửi.

```powershell
$env:LF_IDENTITY_OUTBOX_KEY = node -p "require('node:crypto').randomBytes(32).toString('hex')"
docker compose -f compose.yaml -f compose.core.yaml -f compose.test-mail.yaml up -d --build --wait
$env:NODE_EXTRA_CA_CERTS = (Resolve-Path '.local/tls/gateway-ca.crt').Path
node tests/integration/cross-uc/core-identity.mjs
```

Dùng Git Bash với `sh tests/integration/uc-11/core-feed.sh` để kiểm hồi quy bảng tin khi stack đã chạy.

Với UC04, cấu hình `LF_PUBLIC_GATEWAY_ORIGIN` và `LF_S3_PUBLIC_ENDPOINT` theo địa chỉ HTTPS của stack thử nghiệm. Chạy `node tests/integration/uc-04/core-profile.mjs` với `COMPOSE_PROJECT_NAME`, `LF_TEST_GATEWAY_URL` và `LF_TEST_MAILBOX_URL` của stack kiểm thử riêng.

Chế độ mặc định dùng phiên Identity cho upload avatar. Đặt `LF_MEDIA_LEGACY_FIXTURES=1` riêng trên stack hồi quy Media cũ. `LF_AVATAR_RETENTION_HOURS` cấu hình thời gian lưu ảnh tạm chưa gắn trong local, mặc định 24 giờ.
