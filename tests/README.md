# Bộ kiểm thử

- `unit/`: Node test cho Core, Mobile, quy tắc chung và ranh giới module. Chạy `npm run test:qa:fast`.
- `contract/`: kiểm OpenAPI bằng `npm run test:contract` và Spectral.
- `integration/`: mỗi UC có thư mục riêng cho Core. Thư mục `shared` chứa fixture và `cross-uc` chứa hành trình nhiều UC. `npm run test:integration:core` chạy Newman trên stack HTTPS; `npm run test:integration:mobile` kiểm client upload bằng fixture HTTPS.
- `integration/migration/`: kiểm migration PostgreSQL trên stack riêng.
- `e2e/android/`: kiểm bảng tin, tìm kiếm, đăng Lost/Found có ảnh và vị trí, yêu cầu nhận đồ, chat, trao trả và mở nhắc trên APK, emulator và Core thử nghiệm. Job Android lưu kết quả từng ca và ảnh nếu ca lỗi.
- [`deployment/`](deployment/README.md): smoke Render HTTPS, Supabase, Resend, thông báo qua Worker và kết nối APK với môi trường đã triển khai.
- `performance/`: kế hoạch và runner Core API, identity local và Android; giữ điều kiện đo trong tài liệu từng bộ.
- `security/passive-zap/`: passive scan và kiểm verdict. Semgrep hiện cấu hình trong workflow staging.

Workflow `.github/workflows/staging.yml` là nguồn lệnh CI và điều kiện môi trường. Xem [hướng dẫn bộ tích hợp](integration/README.md) để chạy từng UC và đọc báo cáo.

## Thứ tự trên GitHub Actions

1. **Unit, Contract và Semgrep SAST** chạy song song. Unit kiểm kiểu client, hồi quy nhanh và coverage UC10/UC16. Contract lint OpenAPI và biên dịch schema phản hồi. Semgrep xuất báo cáo mã nguồn.
2. **Integration** có hai job. Job Core/Worker chờ Unit và Contract rồi chạy Newman, kiểm phản hồi HTTP theo OpenAPI và chạy nghiệm thu PostgreSQL UC10. Job migration chờ Unit rồi kiểm nâng cấp `019 → 020`, chạy lặp, giữ dữ liệu và kiểm quyền trên DB cô lập.
3. **Android emulator, ZAP passive DAST và Performance** chạy song song sau khi cả hai job Integration đạt. Android dùng APK và Core thử nghiệm qua HTTPS. ZAP quan sát lưu lượng thử nghiệm. Performance chạy từng bộ tải Core API.
4. **Deployment smoke** chạy khi chọn `public` hoặc `full` trong lần chạy thủ công trên `staging/sprint-2`, sau khi bản cần kiểm đã được deploy lên Render và các job chính đạt. [Cấu hình deployment smoke](deployment/README.md)

Job **CI / Test results** tổng hợp trạng thái từng lớp, gồm các job đã bỏ qua. Kết quả chi tiết và APK nằm trong artifacts của lần chạy.

## Chạy E2E Android

CI mặc định chạy UC02, UC03, UC05, UC06/UC07, UC11 và UC20. Lượt chạy thủ công của workflow Staging có tùy chọn `android_full_suite` để chạy thêm UC10/UC16, UC19 và UC12/UC13/UC15 đang được xác minh.

Chạy riêng nhóm đăng bài trên emulator đã bật, với stack HTTPS theo workflow staging và APK nghiệm thu đã build bằng `tests/e2e/android/support/build-android-uc.sh`.

```sh
LF_ANDROID_TEST_CASES='UC05 UC06' bash tests/e2e/android/support/run-android-uc.sh
```

Bỏ `LF_ANDROID_TEST_CASES` để chạy toàn bộ. Đặt `STAGING_ARTIFACTS` nếu cần lưu JSON kết quả và ảnh lỗi.
