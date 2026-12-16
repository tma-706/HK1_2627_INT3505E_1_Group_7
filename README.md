# Lost & Found

Bản bàn giao Android gọi Core HTTPS trên Render, dùng PostgreSQL và kho ảnh riêng tư trên Supabase. Hành trình sản phẩm gồm đăng bài Lost/Found, tìm bài Found, gửi và duyệt claim, chat, xác nhận trao trả, hủy ghép cặp và hủy trao trả.

- [Kiến trúc và cách đọc mã nguồn](docs/project-overview.md)
- [Triển khai Core và kết nối Supabase hiện tại](docs/core-api/render-staging.md)
- [OpenAPI của bản bàn giao](docs/api/core/v1/openapi.yaml)
- [Phạm vi và use case](docs/core-api/scope.md)
- [Demo matching Run 2 trên Mac](infra/demo/README.md)

## APK staging 1.1.4

[Tải APK Android arm64](output/android/Lost-and-Found-v1.1.4-Staging-arm64.apk) · [SHA-256](output/android/Lost-and-Found-v1.1.4-Staging-arm64.apk.sha256)

## Build

Cài Node.js 22, Android SDK và JDK 21. Đặt `EXPO_PUBLIC_GATEWAY_URL` thành origin HTTPS của Core đang dùng. Khi build Android staging, đặt `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` cùng giá trị với `LF_GOOGLE_WEB_CLIENT_ID` của Core staging.

```sh
npm ci
npm ci --prefix apps/core
npm run check:clients
npm run build --prefix apps/core
sh infra/android/build-staging-apk.sh
```

APK release nằm dưới `apps/mobile/android/app/build/outputs/apk/release/`. Dùng biến môi trường trên dịch vụ Render hiện hữu và kiểm tra migration trên Supabase hiện tại theo runbook trước khi triển khai.
