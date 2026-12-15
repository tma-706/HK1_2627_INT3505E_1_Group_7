# Chạy kiểm thử hồi quy bảo mật

Dùng Node 24, Python 3.12 hoặc 3.13, Docker, Google Chrome, Semgrep 1.176.0 và các lệnh sau từ gốc repo.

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

## ZAP passive trên CI

`tests/security/zap/scan.mjs` nhập HAR vào ZAP 2.17.0 với `--network none` và `sendRequests: false`. Core dùng Fastify `onSend`. Ba dịch vụ Python dùng hook của HTTPX trên ASGI hoặc loopback. Các đường dẫn Python có tiền tố tên dịch vụ để phân biệt các route trùng nhau trên origin HTTPS mô phỏng. Ảnh đầu vào OCR không đưa vào HAR. Các lần gọi vẫn kiểm tra giới hạn ảnh trên handler.

- `zap/history` đối chiếu mã giao dịch, method, đường dẫn, status và yêu cầu rule 10010 phát hiện cookie kiểm chứng. Mẫu này được loại khỏi kết quả ứng dụng. `zap/success` yêu cầu từng route có phản hồi 2xx. `zap/services` yêu cầu từng POST Python chấp nhận đúng vai trò và từ chối cả yêu cầu ẩn danh lẫn phiên người dùng.
- `zap.json` chứa `matrix` theo route, ngữ cảnh và status. `owner` và `non-owner` là vai trò do fixture xác định cho ca sửa câu hỏi. `bearer` chỉ biểu thị có header xác thực. `session` là tài khoản thử nghiệm, `internal` và `matching` là vai trò dịch vụ. Các nhãn này không suy đoán chủ sở hữu từ status. `comparison` đối chiếu với mốc 9f4da8ec có 525 giao dịch và 74 route thành công. Khi so sánh cần tính cả phần mở rộng phạm vi Python.
- `zap/risk` chặn Low, Medium và High. `zap/header-regression` theo dõi riêng 10055, 10035 và 10021. Các kiểm tra trong `zap/checks.mjs` là assertion bổ sung trên cùng dữ liệu.
- HAR tạm chỉ dùng dữ liệu thử nghiệm. Header xác thực và cookie được thay thế. Token trong query preview bị thay trước khi ghi. Không đưa HAR hoặc báo cáo ZAP thô vào artifact kết quả. Token URL vẫn cần được che trong log gateway thật.

## Bằng chứng staging

Dùng HAR đã làm sạch từ lưu lượng thử nghiệm hợp lệ trên gateway. Loại bỏ thông tin xác thực, cookie, dữ liệu cá nhân và bí mật trong cả response trước khi lưu hoặc truyền file. Trên máy cục bộ, đặt `LF_STAGING_ORIGIN` bằng HTTPS origin của gateway và `LF_STAGING_HAR` bằng đường dẫn HAR rồi chạy `npm run test:security`.

Khi chạy thủ công workflow trên `staging/sprint-3`, biến repository `LF_STAGING_ORIGIN` chỉ định origin được phép. Input `gateway_run` nhận ID của lượt push hoặc workflow_dispatch thành công cùng repository, nhánh và SHA, có artifact `gateway-har` chứa `staging.har`. Workflow chỉ đọc artifact đã có. CI không tự thu thập lưu lượng staging.

Bước này nhập riêng các giao dịch Core khớp origin và route, thay giá trị query và ID động, bỏ request body và request headers. Bằng chứng `gateway-zap.json` ghi đúng phạm vi đã quan sát. Ca `passive` yêu cầu ít nhất một phản hồi thành công, đối chiếu đủ giao dịch nhập, kiểm chứng bộ quét và không có cảnh báo từ Low trở lên. Không có HAR thì ca này giữ trạng thái `not-run`. Việc phân tích HAR không xác nhận bắt tay TLS hoặc chính sách lưu log của gateway.

## Hai ca CWE bổ sung cho báo cáo

Hai ca này có kết quả riêng trong `report.json` và chạy bắt buộc trong `npm run test:security`.

- `CWE-89/search` gọi API tìm kiếm bằng Fastify và chạy truy vấn qua vai trò đọc trên PostgreSQL tạm. Test so sánh câu SQL, các tham số riêng và ID kết quả giữa năm tổ hợp từ khóa, danh mục, khu vực. Dữ liệu có dấu nháy đơn, dấu phần trăm và gạch dưới.
- `CWE-79/share` dùng Playwright với Chrome cài trên máy, chạy trang chia sẻ đã build trên loopback với API bài đăng giả lập. Test yêu cầu tiêu đề và địa điểm chứa ký tự HTML chỉ tạo nút văn bản, kiểm tra CSP và lỗi JavaScript. Ca này không bao phủ mọi điểm hiển thị của ứng dụng.

Hai ca chạy độc lập với ZAP, không phát sinh lưu lượng cho HAR và không yêu cầu dịch vụ staging.
