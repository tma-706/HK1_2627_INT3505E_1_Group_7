# Kiểm tra hợp đồng OpenAPI và functional HTTP · Sprint 3

## Độ phủ toàn bộ response · 15/12/2026

Functional HTTP hiện yêu cầu **tất cả cặp operation–HTTP status được khai báo trong OpenAPI** đều có response thật được xác thực. Baseline hiện tại là **68 operation, 399 cặp**. Không chỉ kiểm đường thành công. Nếu thêm một status vào OpenAPI mà chưa có ca test tương ứng, CI sẽ fail và liệt kê `missingResponses`.

- `response-scenarios.mjs`: tham số sai, hạn chế tài khoản, quyền truy cập, trạng thái nghiệp vụ, upload/grant, claim, quota và trao trả.
- `identity-response-scenarios.mjs`: OTP, link hết hạn, giới hạn gửi lại, Google email không đủ điều kiện, hai confirmation cạnh tranh và IP rate limit.
- `fixtures/preload.mjs`: tạo lỗi DB theo từng request trong stack tạm, tại dependency `pg.Client.query`. Handler Core thật tự chuyển lỗi thành 503. Không dựng response HTTP giả; không ngắt DB của worker hoặc các request khác. Header điều khiển phải khớp secret test sinh ngẫu nhiên; file này không được nạp trong production.
- `http.mjs` và `http-report.mjs`: chỉ ghi nhận cặp sau khi kiểm status, header, content type và body/schema; báo cả status đã test, status khai báo và danh sách còn thiếu.

Một bản sửa Core đi cùng test: duyệt che ảnh cho upload không thuộc category giấy tờ trả **422 `DOCUMENT_CATEGORY_REQUIRED`**, nhất quán với tạo redaction job và hợp đồng đã khai báo. Sai job, trạng thái hoặc nguồn ảnh vẫn trả 409. Không sửa DB, migration hoặc policy OCR.

Độ phủ cặp response không phải độ phủ mọi nhánh code, mọi dữ liệu đầu vào, độ chính xác OCR/SigLIP2 hoặc kết quả trên staging.



## Cập nhật theo staging/sprint-3 ngày 15/12/2026

- Baseline `b5cef53`. Suite được khôi phục từ nhánh backup riêng, giữ các kiểm tra security hiện có của nhóm.
- Matching đồ vật được kiểm theo luồng worker chạy nền: chờ job xử lý, đọc gợi ý/thông báo; lỗi inference tạo retry, không giả định API đọc gợi ý trả 503. Ca timeout chờ giới hạn thật 50 giây của adapter.
- Trao trả kiểm các bước `identify` → `agreeToReturn` → `confirmReceipt`; xác nhận sở hữu chưa làm bài thành `returned`.
- Bổ sung thành công và quyền truy cập cho `renewLostSearch`, `getMyPostPhoto`, thông báo `newClaim` cho người nhặt và tình huống Found có profile `insufficientData` dù HTTP 200.
- Trường hợp profile Found rỗng phải cho gợi ý rỗng; không tự dựng tên hoặc biến thành cặp có điểm 0. Test dùng dữ liệu giả, không chứng minh lỗi dữ liệu staging đã được sửa.

### Document HTTP provider

```sh
python -m pip install -r tests/security/requirements.txt
python tests/contract/test_document_http.py
```

19 test chạy handler FastAPI/lifespan/validation qua ASGI HTTP, dùng RapidFuzz/parser thật và pipeline OCR tổng hợp. Kiểm auth, header, giới hạn body/profile, JSON sai, ảnh không hợp lệ, lỗi xử lý 503, metadata blocked/needs_review, tên có dấu, Lost text-only, profile Found thiếu dữ liệu và không trộn định danh nhiều thẻ. Không import Paddle/Torch, tải weight hay gọi dịch vụ ngoài.

CI có bốn job: Spectral, functional HTTPS Core/Worker, SigLIP2 handler và document providers. Chỉ fixture nằm trong `tests/contract/`; không thêm tài khoản mock hoặc cơ chế bỏ qua xác thực vào app. Các dependency test được ignore tại `tests/contract/node_modules/`.

## Phạm vi hiện có

Suite có bốn phần: lint tĩnh; functional HTTP qua Core/Worker thật; kiểm HTTP handler SigLIP2 với inference cố định; và HTTP ASGI contract của hai service giấy tờ. Không có lượt đánh giá độ chính xác model hoặc hiệu năng AI.

Lint hợp đồng tại `docs/api/core/v1/openapi.yaml` bao gồm các file path/schema được tham chiếu. Redocly gom OpenAPI thành một bundle rồi Spectral kiểm tra bằng bộ quy tắc chuẩn `spectral:oas`. Không có custom rule hoặc rule bị tắt. Error **hoặc warning** đều làm lệnh trả mã lỗi.

Riêng bước lint không gọi Core, database, Docker, OCR hoặc SigLIP2. Kết quả lint đạt không chứng minh response thực tế hay chất lượng matching đã đúng.

## Functional HTTP trên stack riêng

Cần Docker Desktop ở chế độ Linux containers (hoặc Docker Engine/Compose trên Linux), Node/npm và OpenSSL. Windows có thể dùng OpenSSL đi kèm Git for Windows. Từ gốc repo:

```sh
npm ci --prefix tests/contract --ignore-scripts --no-audit --no-fund
npm run test:contract:http
```

Lệnh tự tạo project `lf-contract-<random>`, chọn cổng loopback còn trống, tạo TLS/khóa test và chạy Core, Worker, PostgreSQL, kho S3-compatible, HTTPS gateway và fixture. **Không dùng connection string từ deployment hoặc DB đang có.** Chỉ áp dụng nguyên các migration hiện có vào database test mới; không sửa file trong `db/`. Sau lượt chạy, `finally` dừng/xóa đúng container, network và volume của project vừa tạo, kể cả khi assertion fail. Các project demo hoặc deployment khác giữ nguyên.

Core được build từ source hiện tại. Suite gửi request thật qua HTTPS; mỗi response kiểm mã HTTP, Content-Type, header bắt buộc, schema JSON/Problem và bytes WebP. Request của ca thành công cũng được kiểm schema trước khi gửi. Suite fail nếu bất kỳ assertion nào sai, operation chưa có ca thành công, hoặc bất kỳ cặp operation–status được khai báo nào còn thiếu. Báo cáo liệt kê cả status đã xác thực, status khai báo và `missingResponses`.

Các nhóm kịch bản nằm trong `scenarios.mjs`:

- OTP, đăng nhập/đăng xuất, hồ sơ/avatar, đổi/reset mật khẩu, session bị thu hồi, rate limit và tài khoản bị hạn chế.
- Google challenge, xác nhận tài khoản, đăng nhập lại, token sai audience và confirmation dùng lại. Chỉ thay nguồn public key bằng test issuer; chữ ký JWT, issuer, audience và expiry vẫn được Google library kiểm tra thật.
- Lost/Found: nháp, upload thật, theo dõi ảnh, review văn bản, câu hỏi xác minh, publication, đọc công khai/riêng tư và ngăn truy cập chéo tài khoản.
- Claim, xét duyệt, chat, hủy ghép cặp gọi lặp, đồng ý trao trả hai phía, đóng/mở lại và luồng xác nhận trao trả tương thích.
- SigLIP2: lọc bài chính tác giả, top 5 mỗi lượt rank, ngưỡng điểm, xóa/khôi phục gợi ý; worker retry với ID lạ, ID trùng, điểm ngoài phạm vi, JSON sai, service lỗi và timeout.
- Giấy tờ: Lost text-only, OCR nhiều ảnh/nhiều thẻ, lưu riêng nội dung OCR, chặn publication khi chưa duyệt/bị blocked, job không khớp, retry có giới hạn và phục hồi sau khi yêu cầu thử lại.
- Ma trận lỗi cho từng operation phù hợp: không đăng nhập, JSON hỏng và tài nguyên không tồn tại.

### Phần nào là fixture?

| Thành phần | Trong bộ test |
| --- | --- |
| Core, Worker, SQL/RLS, migration, upload/rendition, TLS | Code và dịch vụ thật trên dữ liệu tổng hợp |
| Gửi email | Chuyển request Resend vào mailbox nội bộ; không gửi Gmail thật |
| Google | Key/JWT của test issuer; không chạy giao diện consent hoặc gọi Google thật |
| OCR, RapidFuzz, SigLIP2 trong luồng Core | Fixture HTTP có kiểm service token, trả dữ liệu cố định và chế độ lỗi có kiểm soát |
| Kho ảnh | S3-compatible có versioning; chưa xác minh deployment Supabase Storage thực tế |

Preload fixture chỉ được mount bởi Compose test và tự từ chối chạy khi thiếu dấu hiệu môi trường test. Không thêm mock hoặc cơ chế bỏ qua đăng nhập vào source ứng dụng. Các ảnh, tên và email trong test là dữ liệu tổng hợp. Fixtures không chứng minh khả năng OCR hoặc chất lượng match thật.

### Báo cáo và mã lỗi

Mỗi lượt tạo `.local/contract/http/lf-contract-*/summary.json`, `summary.md` và `infrastructure.json`. Summary có từng case, nhóm nghiệp vụ, độ phủ operation và các cặp operation–status. Bước upload bật `include-hidden-files` vì `.local` là thư mục ẩn, nhưng chỉ lấy đúng ba tên file báo cáo được chỉ định; thiếu báo cáo làm bước upload fail. Không upload `manifest.json`, `stack.env`, private key, mailbox hoặc bundle vào artifact.

Lệnh trả `0` chỉ khi mọi nhóm/case và gate phủ operation đều đạt, đồng thời cleanup thành công. **Không có allowlist bỏ qua lỗi.** Bộ test đã phát hiện ba phản hồi thiếu `Cache-Control`; sau khi bổ sung hook cho đúng hai module Core, suite chạy lại đạt với nguyên các assertion cũ. Xem [báo cáo functional trước/sau sửa](reports/http-sprint-3.md). Không nới hợp đồng hoặc sửa database.

## HTTP handler SigLIP2 không dùng weight

```sh
python tests/contract/test_siglip_http.py
```

Trên Linux dùng `python3` nếu cần. Chỉ dùng Python stdlib: không cần pip, Torch hoặc model. Test import handler, `read_request` và normalizer thật trong `notebooks/`; thay các import ML chưa dùng và instance matcher bằng test double. Chín test kiểm ready/route, bearer token, JSON response, danh sách rỗng, query/ID sai, giới hạn body/candidate, inference exception và khóa busy khi có hai request đồng thời. Đây là kiểm hợp đồng HTTP phía provider, không phải inference hoặc chất lượng embedding.

## Chạy trên máy cá nhân

Dùng Node.js 22 hoặc 24 và npm. Từ gốc repo:

```sh
npm ci --prefix tests/contract --ignore-scripts --no-audit --no-fund
npm run test:contract:lint
```

Dependency chỉ cài trong `tests/contract/node_modules/`, có lockfile riêng và được Git ignore. Không cần cài dependency của Mobile/Core chỉ để lint. Nếu muốn đặt npm cache trên ổ G trong PowerShell, thêm `--cache G:\SOA-group-repo\.local\npm-cache` vào lệnh cài.

Khi đạt, Spectral in `No results with a severity of 'warn' or higher found!` và lệnh kết thúc với exit code `0`. Khi gom file thất bại, lệnh dừng ngay và trả lỗi, không dùng lại bundle cũ.

Muốn xuất kết quả dạng JSON, chạy từ gốc repo:

```sh
npm run test:contract:lint -- --format json --output .local/contract-lint.json
```

Bundle tạm được tạo trong `.local/contract/lint-*` rồi dọn sau mỗi lượt, cả khi lỗi. Lint trên bundle giúp các Path Item và component nằm ở nhiều file được xử lý nhất quán. Đường dẫn/dòng trong chẩn đoán Spectral thuộc bundle tạm; tên operation và đường dẫn JSON trong thông báo giúp tra lại file nguồn. Báo cáo chủ động xuất ra `.local/contract-lint.json` được giữ lại và không commit.

## GitHub Actions

Workflow [Contract](../../.github/workflows/contract-lint.yml) chạy khi:

- Push vào `staging/sprint-3`.
- Mở/cập nhật Pull Request hướng vào `staging/sprint-3`.
- Chạy thủ công qua `workflow_dispatch` khi workflow có trên ref được GitHub cho phép chạy.

Job `Contract / OpenAPI lint` dùng Ubuntu, Node 24, cài dependency bằng `npm ci` rồi chạy cùng lệnh local. `pipefail` giữ nguyên trạng thái fail khi lưu log bằng `tee`. Ba job sau lint chạy functional HTTPS, HTTP handler SigLIP2 và document providers. Artifact giữ log lint/provider và các summary HTTP 14 ngày, kể cả khi test lỗi.

Workflow không deploy và không cần secret ứng dụng/service AI thật. Job HTTP dùng nguyên migration hiện có chỉ để khởi tạo PostgreSQL test dùng một lần. Lần chạy trên GitHub chỉ có sau khi commit/push workflow; kết quả local không được ghi nhận thay cho một lượt CI thật.

## File chính

| File | Vai trò |
| --- | --- |
| `tests/contract/package.json`, `package-lock.json` | Ghim phiên bản và cài lại dependency lint |
| `tests/contract/lint.mjs` | Gom file, chạy Spectral, truyền exit code và dọn bundle tạm |
| `tests/contract/spectral/.spectral.yaml` | Kế thừa nguyên bộ rule `spectral:oas` |
| `.github/workflows/contract-lint.yml` | CI: OpenAPI lint, functional HTTPS, SigLIP2 và document provider HTTP; artifact reports |
| [Báo cáo lint](reports/lint-sprint-3.md) | Các lỗi đã sửa và phạm vi kiểm chứng |
| `http.mjs`, `scenarios.mjs`, `http-report.mjs` | Functional HTTPS scenarios, response validation and sanitized reports |
| `run-http.mjs`, `stack/` | Disposable Core/Worker/PostgreSQL/S3/HTTPS stack and cleanup |
| `fixtures/` | Email, Google certificate issuer and AI fixtures for the isolated test stack only |
| `test_siglip_http.py` | Production SigLIP2 HTTP handler with a deterministic matcher |
| [HTTP report](reports/http-sprint-3.md) | Before/after results and verification limits |
| [Frontend review](reports/frontend-sprint-3.md) | Notification and handover findings; application logic not changed |

Manual APK demo-account scripts, credentials, images and builds in `.local/` are excluded from Git. CI creates fresh accounts through the real registration and verification API on its disposable database; no demo login or authentication bypass is added to the application.
