# Chạy kiểm thử hồi quy bảo mật

Dùng Node 24, Python 3.12 hoặc 3.13, Docker, Semgrep 1.176.0 và các lệnh sau từ gốc repo.

```sh
python3 -m venv /tmp/lf-security-venv
. /tmp/lf-security-venv/bin/activate
python -m pip install -r tests/security/requirements.txt
npm ci --ignore-scripts
npm ci --prefix apps/core
npm run test:security
```

Workflow `Security regression` chạy trên GitHub-hosted Ubuntu khi push vào `staging/sprint-3`, mở PR hoặc chạy thủ công. Docker khởi tạo PostgreSQL tạm và sao chép DB sau migration cho suite giấy tờ. Core dùng Fastify inject, Storage trong bộ nhớ và phản hồi mẫu cho OCR, RapidFuzz, SigLIP và email. Kiểm thử Google dùng khóa tạo tại chỗ. Không cần secret triển khai.

## Phạm vi của fixture

- `integration/services.py` chạy handler OCR và RapidFuzz qua ASGI trong bộ nhớ, SigLIP qua loopback. RapidFuzz xử lý dữ liệu mẫu. OCR và SigLIP thay mô hình bằng đối tượng giả để kiểm tra HTTP, giới hạn và cách báo lỗi. Không đánh giá độ chính xác của mô hình.
- `scope/responses.yaml` ánh xạ HTTP thành công trong từng suite vào kiểm tra trường và cache. Ajv đối chiếu cấu trúc JSON với OpenAPI, gồm trường bắt buộc, trường thừa theo schema, kiểu và giới hạn. Không kiểm định dạng chuỗi. Mọi biến thể thành công quan sát được của cùng một ca phải đạt.
- `integration/deployment.mjs` kiểm tra cấu hình TLS và vai trò trên các pool chưa kết nối, cùng phản hồi của `/ready` khi phụ thuộc báo lỗi. Kiểm tra quyền đọc cột của `core_image_worker` và quyền gắn avatar chạy trên PostgreSQL tạm trong `integration/workers.mjs`. Quyền trên staging vẫn cần kiểm tra riêng.
- `integration/storage.mjs` dùng phản hồi Supabase mô phỏng để kiểm tra thời hạn và phạm vi grant, giới hạn kích thước, tính toàn vẹn dữ liệu và phạm vi xóa. Các kiểm tra này không gọi bucket thật.
- `integration/workers.mjs` dùng Sharp và PostgreSQL tạm với quyền từ `infra/render/grant-image-worker.sql`. Bộ test kiểm tra tranh chấp xử lý cùng một ảnh, từ chối dữ liệu sai, giới hạn số lần thử, dọn ảnh và gợi ý màu. Worker gửi thông báo đổi mật khẩu dùng `identity_worker`. Storage và email đều được mô phỏng.
- `integration/media.mjs` kiểm tra grant, ảnh và preview với Storage trong bộ nhớ. `integration/share.mjs` chạy script chia sẻ đã build với DOM giả. Không thay thế kiểm thử trình duyệt hoặc APK trên bản triển khai.
- Google dùng khóa tổng hợp và thay thế transport của SDK. CI kiểm URL ban đầu dùng để lấy chứng chỉ. Việc kiểm chuyển hướng thực tế của SDK vẫn cần bằng chứng riêng.

## Đọc báo cáo

Mở Summary hoặc tải artifact `security-<commit>`. Tệp `report.json` chứa commit, môi trường, trạng thái từng bước, danh sách ca và số liệu theo SEC, luồng và bề mặt. `evidence.jsonl` chỉ ghi ID và trạng thái. Tìm theo ID trong test để xem assertion. Với ma trận sinh tự động, xem `integration/routes.mjs` và `integration/adapters.mjs`.

- `passed` và `failed` là ca có kết quả. Bước bị dừng trước khi ghi bằng chứng khiến các ca chưa có kết quả giữ trạng thái `not-run`. Xem thêm `summary.steps` và log job khi CI lỗi.
- `not-run` vẫn thuộc mẫu số, gồm các mục `planned`, `staging` và `android`. Các mục đó cần thêm kiểm thử hoặc bằng chứng riêng. `na` có lý do và được loại khỏi mẫu số.
- CI yêu cầu toàn bộ ca tự động có kết quả đạt và các bước chạy thành công. Dùng `npm run test:security -- --strict` để yêu cầu mọi ca áp dụng đạt. Còn thiếu bằng chứng thì lệnh này trả mã khác 0.
- SEC-09 đối chiếu OpenAPI, danh mục và đăng ký Fastify, bỏ qua HEAD tự sinh và chuẩn hóa tên tham số. Bảy route Python được kiểm qua khai báo trong mã. Việc đối chiếu cấu hình triển khai thực tế là ca riêng. Ảnh chụp trạng thái trong tài liệu inventory thuộc phiên bản ghi trong tài liệu.

Khi thêm operation, cập nhật `scope/surfaces.yaml` và danh mục. Mỗi số trong `sec` trỏ tới tiêu chí trong `criteria.yaml`. Khai báo các biến thể nghiệp vụ riêng trong `cases.yaml`. Với cặp tiêu chí và bề mặt chưa có ca cụ thể, `check-scope.mjs` giữ một mục dự kiến và unit test báo lỗi nếu mục này áp dụng. Chỉ gọi `record` sau assertion hoặc bọc ca trong `verify`. Không đánh dấu cả luồng đạt dựa trên mã thoát của suite.
