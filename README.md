# Lost & Found

Bản bàn giao Android gọi Core HTTPS trên Render, dùng PostgreSQL và kho ảnh riêng tư trên Supabase. Hành trình sản phẩm gồm đăng bài Lost/Found, tìm bài Found, gửi và duyệt claim, chat, xác nhận trao trả, hủy ghép cặp và hủy trao trả.

- [Kiến trúc và cách đọc mã nguồn](docs/project-overview.md)
- [Triển khai Core và kết nối Supabase hiện tại](docs/core-api/render-staging.md)
- [OpenAPI của bản bàn giao](docs/api/core/v1/openapi.yaml)
- [Phạm vi và use case](docs/core-api/scope.md)
- [Demo matching Run 2 trên Mac](infra/demo/README.md)

## APK staging 1.1.3

[Tải APK Android arm64](output/android/Lost-and-Found-v1.1.3-Staging-arm64.apk) · [SHA-256](output/android/Lost-and-Found-v1.1.3-Staging-arm64.apk.sha256)

Bản staging dùng package `vn.campus.lostfound.staging`, version code `23` và cùng chứng chỉ ký với bản 1.1.0. Có thể cài đè lên bản 1.1.2. Khi build lại, `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` phải khớp chính xác với `LF_GOOGLE_WEB_CLIENT_ID` trên Core staging.

## Nâng cấp database

[ERD 038](docs/erd/README.md) có 41 bảng ứng dụng trong `public`, gồm cả bảng phiên bản. Hai schema phụ đã được gỡ. Khi nâng từ 035 có dữ liệu, cần sao lưu ra ngoài và kiểm chứng bản phục hồi trước khi chạy 036.

Phiên bản schema của checkout này là `038_conversation_handover`. Chạy `npm run test:workflow` để kiểm thử trên PostgreSQL tạm. Đọc [quy trình nâng cấp và khôi phục](docs/core-api/workflow-upgrade.md) trước khi triển khai. Mốc 028 bên dưới là bản nghiệm thu cũ.

## Mốc nghiệm thu 1.0.0

Bắt đầu thay đổi mới từ nhánh `codex/lost-found-v1.0.0`. Lấy hành vi hiện hành từ mã Mobile và Core, hợp đồng OpenAPI và các migration trên nhánh này. Khi cần tra phiên bản cũ, dùng lịch sử Git để đối chiếu quyết định và nguồn gốc thay đổi.

- APK nghiệm thu Android là `Lost-and-Found-v1.0.0-Staging-arm64.apk`, package `vn.campus.lostfound.staging`, version code `10`.
- SHA-256 của APK nghiệm thu là `a8dca5a8a6e09a541371142d645e0f8d7b97934ec6505ab58f58733a78e25f20`.
- Core của bản nghiệm thu staging chạy từ commit `cb95b244`, với các migration tới `028` theo [hướng dẫn triển khai](docs/core-api/render-staging.md).

## Build

Cài Node.js 22, Android SDK và JDK 21. Đặt `EXPO_PUBLIC_GATEWAY_URL` thành origin HTTPS của Core đang dùng. Khi build Android staging, đặt `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` cùng giá trị với `LF_GOOGLE_WEB_CLIENT_ID` của Core staging.

```sh
npm ci
npm ci --prefix apps/core
npm run check:clients
npm run test:unit
sh infra/android/build-staging-apk.sh
```

APK release nằm dưới `apps/mobile/android/app/build/outputs/apk/release/`. Dùng biến môi trường trên dịch vụ Render hiện hữu và kiểm tra migration trên Supabase hiện tại theo runbook trước khi triển khai.
