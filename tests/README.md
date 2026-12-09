# Bộ kiểm thử

- `unit/`: Node test cho Core, Mobile, quy tắc chung và ranh giới module. Chạy `npm run test:qa:fast`.
- `contract/`: kiểm OpenAPI bằng `npm run test:contract` và Spectral.
- `integration/`: mỗi UC có thư mục riêng cho Core và SQLite khi áp dụng. Thư mục `shared` chứa fixture và `cross-uc` chứa hành trình nhiều UC. `npm run test:integration:core` chạy Newman trên stack HTTPS; `npm run test:integration:mobile` dùng fixture Mobile.
- `integration/migration/`: kiểm migration PostgreSQL trên stack riêng.
- `e2e/android/`: kịch bản chi tiết, nhận đồ, duyệt, trao trả và mở nhắc trên APK, emulator và Core thử nghiệm.
- [`deployment/`](deployment/README.md): smoke Render HTTPS, Supabase, Resend, thông báo qua Worker và kết nối APK với môi trường đã triển khai.
- `performance/`: kế hoạch và runner Core API, identity local và Android; giữ điều kiện đo trong tài liệu từng bộ.
- `security/passive-zap/`: passive scan và kiểm verdict. Semgrep hiện cấu hình trong workflow staging.

Workflow `.github/workflows/staging.yml` là nguồn lệnh CI và điều kiện môi trường. Xem [hướng dẫn bộ tích hợp](integration/README.md) để chạy từng UC và đọc báo cáo.
