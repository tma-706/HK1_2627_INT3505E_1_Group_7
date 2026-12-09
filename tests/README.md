# Bộ kiểm thử

- `unit/`: Node test cho Core, Mobile, quy tắc chung và ranh giới module. Chạy `npm run test:qa:fast`.
- `contract/`: kiểm OpenAPI bằng `npm run test:contract` và Spectral.
- `integration/`: mỗi UC có thư mục riêng cho Core và SQLite khi áp dụng. Thư mục `shared` chứa fixture và `cross-uc` chứa hành trình nhiều UC. `npm run test:integration:core` chạy Newman trên stack HTTPS; `npm run test:integration:mobile` dùng fixture Mobile.
- `integration/migration/`: kiểm migration PostgreSQL trên stack riêng.
- `e2e/android/`: kiểm bảng tin, tìm kiếm, đăng Lost/Found có ảnh và vị trí, yêu cầu nhận đồ, chat, trao trả và mở nhắc trên APK, emulator và Core thử nghiệm. Job Android lưu kết quả từng ca và ảnh nếu ca lỗi.
- [`deployment/`](deployment/README.md): smoke Render HTTPS, Supabase, Resend, thông báo qua Worker và kết nối APK với môi trường đã triển khai.
- `performance/`: kế hoạch và runner Core API, identity local và Android; giữ điều kiện đo trong tài liệu từng bộ.
- `security/passive-zap/`: passive scan và kiểm verdict. Semgrep hiện cấu hình trong workflow staging.

Workflow `.github/workflows/staging.yml` là nguồn lệnh CI và điều kiện môi trường. Xem [hướng dẫn bộ tích hợp](integration/README.md) để chạy từng UC và đọc báo cáo.

## Chạy E2E Android

CI mặc định chạy UC05, UC06/UC07, UC11 và UC20. Lượt chạy thủ công của workflow Staging có tùy chọn `android_full_suite` để chạy thêm UC10/UC16, UC19 và UC12/UC13/UC15 đang được xác minh.

Chạy riêng nhóm đăng bài trên emulator đã bật, với stack HTTPS theo workflow staging và APK nghiệm thu đã build bằng `tests/e2e/android/support/build-android-uc.sh`.

```sh
LF_ANDROID_TEST_CASES='UC05 UC06' bash tests/e2e/android/support/run-android-uc.sh
```

Bỏ `LF_ANDROID_TEST_CASES` để chạy toàn bộ. Đặt `STAGING_ARTIFACTS` nếu cần lưu JSON kết quả và ảnh lỗi.
