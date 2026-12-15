# Chạy kiểm thử hồi quy bảo mật

Dùng Node 24, Docker, Semgrep 1.176.0 và các lệnh sau từ gốc repo.

```sh
npm ci --ignore-scripts
npm ci --prefix apps/core
npm run test:security
```

Workflow `Security regression` chạy trên GitHub-hosted Ubuntu khi push vào `staging/sprint-3`, mở PR hoặc chạy thủ công. Docker khởi tạo PostgreSQL tạm và sao chép DB sau migration cho suite giấy tờ. Core dùng Fastify inject, Storage trong bộ nhớ và phản hồi mẫu cho OCR, RapidFuzz, SigLIP và email. Kiểm thử Google dùng khóa tạo tại chỗ. Không cần secret triển khai.

## Đọc báo cáo

Mở Summary hoặc tải artifact `security-<commit>`. Tệp `report.json` chứa commit, môi trường, trạng thái từng bước, danh sách ca và số liệu theo SEC, luồng và bề mặt. `evidence.jsonl` chỉ ghi ID và trạng thái. Tìm theo ID trong test để xem assertion. Với ma trận sinh tự động, xem `integration/routes.mjs` và `integration/adapters.mjs`.

- `passed` và `failed` là ca có kết quả. Bước bị dừng trước khi ghi bằng chứng khiến các ca chưa có kết quả giữ trạng thái `not-run`. Xem thêm `summary.steps` và log job khi CI lỗi.
- `not-run` vẫn thuộc mẫu số, gồm các mục `planned`, `staging` và `android`. Các mục đó cần thêm kiểm thử hoặc bằng chứng riêng. `na` có lý do và được loại khỏi mẫu số.
- CI yêu cầu toàn bộ ca tự động có kết quả đạt và các bước chạy thành công. Dùng `npm run test:security -- --strict` để yêu cầu mọi ca áp dụng đạt. Còn thiếu bằng chứng thì lệnh này trả mã khác 0.
- SEC-09 đối chiếu OpenAPI, danh mục và đăng ký Fastify, bỏ qua HEAD tự sinh và chuẩn hóa tên tham số. Bảy route Python được kiểm qua khai báo trong mã. Việc đối chiếu cấu hình triển khai thực tế là ca riêng. Ảnh chụp trạng thái trong tài liệu inventory thuộc phiên bản ghi trong tài liệu.

Khi thêm operation, cập nhật `scope/surfaces.yaml` và danh mục. Mỗi số trong `sec` trỏ tới tiêu chí trong `criteria.yaml`. Khai báo các biến thể nghiệp vụ riêng trong `cases.yaml`. Với cặp tiêu chí và bề mặt chưa có ca cụ thể, `check-scope.mjs` giữ một mục dự kiến. Chỉ gọi `record` sau assertion hoặc bọc ca trong `verify`. Không đánh dấu cả luồng đạt dựa trên mã thoát của suite.
