# Campus Lost & Found

Bản bàn giao Android gọi Core HTTPS trên Render, dùng PostgreSQL và kho ảnh riêng tư trên Supabase. Hành trình sản phẩm gồm đăng bài Lost/Found, tìm bài Found, gửi và duyệt claim, chat, xác nhận trao trả, hủy ghép cặp và hủy trao trả.

- [Triển khai Core và kết nối Supabase hiện tại](docs/core-api/render-staging.md)
- [OpenAPI của bản bàn giao](docs/api/core/v1/openapi.yaml)
- [Phạm vi và use case](docs/core-api/scope.md)

## Build

Cài Node.js 22, Android SDK và JDK 21. Đặt `EXPO_PUBLIC_GATEWAY_URL` thành origin HTTPS của Core đang dùng.

```sh
npm ci
npm ci --prefix apps/core
npm run check:clients
npm run build --prefix apps/core
sh infra/android/build-staging-apk.sh
```

APK release nằm dưới `apps/mobile/android/app/build/outputs/apk/release/`. Dùng biến môi trường trên dịch vụ Render hiện hữu và kiểm tra migration trên Supabase hiện tại theo runbook trước khi triển khai.
