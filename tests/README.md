# Bộ kiểm thử

- `unit/`: Node test cho Core, Mobile, quy tắc chung và ranh giới module. Chạy `npm run test:qa:fast`.
- `contract/`: kiểm OpenAPI bằng `npm run test:contract` và Spectral.
- `integration/`: runner Newman và fixture dùng chung; các script riêng được nhóm theo UC hoặc `cross-uc`, `shared`. `npm run test:integration:core` cần stack HTTPS; `npm run test:integration:mobile` dùng fixture Mobile.
- `integration/migration/`: kiểm migration PostgreSQL trên stack riêng.
- `e2e/android/`: kịch bản UC-10 và UC-16 trên APK, emulator và Core thử nghiệm.
- `deployment/`: smoke APK kết nối môi trường đã triển khai. Kiểm Resend và thông báo chưa được bổ sung.
- `performance/`: kế hoạch và runner Core API, identity local và Android; giữ điều kiện đo trong tài liệu từng bộ.
- `security/passive-zap/`: passive scan và kiểm verdict. Semgrep hiện cấu hình trong workflow staging.

Workflow `.github/workflows/staging.yml` là nguồn lệnh CI và điều kiện môi trường. Một số kịch bản Newman hiện còn nằm chung trong `identity.mjs`, `posts.mjs` và `feed.mjs`; chúng được runner phân nhóm theo UC trong báo cáo.
