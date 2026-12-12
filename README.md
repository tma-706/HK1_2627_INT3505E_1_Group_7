# Campus Lost & Found

Campus Lost & Found giúp người mất và người nhặt được đồ tại VNU Xuân Thủy tìm thấy nhau, xác minh quyền sở hữu và xác nhận trao trả. Bảng tin và tìm kiếm công khai hiển thị bài Found đủ điều kiện. Bài Lost thuộc không gian riêng tư của tác giả và cung cấp dữ liệu đã xử lý cho luồng đối sánh.

- [Hướng dẫn làm việc cho agent](AGENTS.md) và [quy ước tổ chức codebase](docs/project-overview.md#tổ-chức-codebase)
- [Tổng quan sản phẩm, sơ đồ UC, thiết kế tài nguyên và kiến trúc](docs/project-overview.md)
- [Đặc tả REST v1](docs/api/core/v1/openapi.yaml) và [ánh xạ use case](docs/core-api/scope.md)
- [Ngôn ngữ thiết kế và nguyên tắc tối giản Mobile](docs/design/ui-guidelines.md)
- [Quy tắc nghiệp vụ và phân quyền](docs/core-api/domain-rules.md)
- [Mô hình dữ liệu và ERD](docs/core-api/data-model.md)
- [Mô hình SigLIP 2 và các feature hỗ trợ AI](docs/ai/siglip2.md)
- [OCR, che ảnh, RapidFuzz và chạy APK Integration qua Wi-Fi](docs/document-integration-handout.md)
- [Chiến lược kiểm thử và quy trình CI/CD](docs/testing-and-delivery.md)
- [Chạy Core và mock cục bộ](docs/core-api/README.md)

## APK Android kết nối Core

APK gọi Core qua HTTPS. Đặt `EXPO_PUBLIC_GATEWAY_URL` thành origin của Core, bỏ phần `/api/v1`. Android dùng application ID `vn.campus.lostfound.staging`. MapLibre đọc nền OpenFreeMap đóng gói cho cơ sở 144 Xuân Thủy. [Quy trình build và kiểm APK](docs/core-api/render-staging.md#4-diễn-tập-15-phút) · [Nguồn dữ liệu bản đồ](apps/mobile/assets/campus-map/SOURCES.md)

## Bàn giao nhánh OCR/redaction: mock và cấu hình local

Nhánh `feature/redaction-integration` tích hợp che ảnh và matching giấy tờ vào Core hiện có. Đăng ký, đăng nhập, kiểm tra mật khẩu, phiên và phân quyền vẫn chạy bằng Identity/Core thật. Bản demo đã dùng **mailbox giả lập để nhận email xác minh/reset**, nên email không được gửi đến Gmail. Đây không phải luồng đăng nhập Google/OAuth và không phải cơ chế bỏ qua xác thực.

| Thành phần | Trạng thái trong bản thử local | Khi ghép vào hệ thống nhóm |
| --- | --- | --- |
| `compose.test-mail.yaml`, `tests/support/resend-fixture.mjs`, `resend-intercept.mjs` | Chặn request gửi mail Resend từ Worker và chuyển vào mailbox local cổng 8025; khóa `re_test_fixture` chỉ dùng cho fixture | Không nạp overlay này trên môi trường gửi email thật; giữ cấu hình Identity/mail đang hoạt động của nhóm |
| `compose.yaml` / `infra/mock/` | Mock REST theo hợp đồng nếu chạy riêng; khi thêm `compose.core.yaml`, Gateway chuyển sang `core` | Dùng stack Core thật. Container mock còn tồn tại không có nghĩa app đang gọi mock |
| Core, Worker, PostgreSQL, object storage, OCR/redaction và RapidFuzz | Xử lý thật trong stack local, không trả điểm matching hoặc ảnh che giả | Giữ module, migration, quyền DB và hợp đồng HTTP nội bộ; cấu hình endpoint/token theo môi trường |
| Dữ liệu demo, ảnh giấy tờ thật, tài khoản thử, khóa, TLS local và APK | Chỉ ở `.local/`, volume Docker hoặc thư mục model bị ignore | Không có sẵn khi clone; không chép vào dữ liệu thật hoặc commit lên Git |
| SigLIP2 | Chưa tích hợp vào luồng này; matching đồ không phải giấy tờ đang tắt | Tích hợp sau theo strategy của category |

Bạn ghép code nên giữ luồng đăng nhập và email đang chạy được của nhóm. Nếu vẫn dùng adapter Resend hiện có, đặt `LF_RESEND_API_KEY`, `LF_RESEND_FROM_EMAIL` hợp lệ và các URL xác minh/reset ở cấu hình server, đồng thời bỏ overlay test-mail; không đổi tên biến thành thông tin Gmail/SMTP vì adapter hiện gọi API Resend. Nếu nhóm dùng SMTP hay provider khác, giữ adapter gửi mail của nhóm và bảo toàn hợp đồng token/phiên hiện tại.

`infra/start-document-demo.ps1` **luôn thêm overlay test-mail**, chỉ dùng thử local; không dùng nguyên script này để khởi động môi trường gửi mail thật. APK Integration có package riêng và CA local; khi build bản nhóm, giữ gateway HTTPS, package và cấu hình ký/TLS của nhóm. Chi tiết các file cần ghép và bước kiểm tra nằm trong [handout bàn giao](docs/document-integration-handout.md#ghi-chú-bàn-giao-mock-và-đăng-nhậpemail-thật).

Git chỉ lưu source, migration, test, cấu hình mẫu và tài liệu. `.gitignore` loại môi trường Python/Node, model, input/output local, cache, khóa, cấu hình thật và APK. Model OCR không nằm trong repo: máy mới cần chuẩn bị theo [README Redaction Service](apps/redaction-service/README.md#5-chuẩn-bị-model). Không ignore toàn bộ ảnh hoặc test: asset ứng dụng và fixture tổng hợp vẫn cần để build/kiểm thử.

## Chạy kiểm thử UC-01 qua Gateway

Core v1 dùng `compose.yaml` và `compose.core.yaml`. Cấu hình bổ sung `compose.test-mail.yaml` ghi nhận email tổng hợp ngay trong stack kiểm thử. Tạo chứng chỉ với Git Bash (`sh infra/nginx/generate-local-tls.sh`). Trong PowerShell, đặt khóa mã hóa trước khi khởi chạy stack local. Dùng lại cùng khóa khi khởi động lại stack còn công việc chờ gửi.

```powershell
$env:LF_IDENTITY_OUTBOX_KEY = node -p "require('node:crypto').randomBytes(32).toString('hex')"
docker compose -f compose.yaml -f compose.core.yaml -f compose.test-mail.yaml up -d --build --wait
$env:NODE_EXTRA_CA_CERTS = (Resolve-Path '.local/tls/gateway-ca.crt').Path
node tests/integration/cross-uc/core-identity.mjs
```

Dùng Git Bash với `sh tests/integration/uc-11/core-feed.sh` để kiểm hồi quy bảng tin khi stack đã chạy.

Với UC04, cấu hình `LF_PUBLIC_GATEWAY_ORIGIN` và `LF_S3_PUBLIC_ENDPOINT` theo địa chỉ HTTPS của stack thử nghiệm. Chạy `node tests/integration/uc-04/core-profile.mjs` với `COMPOSE_PROJECT_NAME`, `LF_TEST_GATEWAY_URL` và `LF_TEST_MAILBOX_URL` của stack kiểm thử riêng.

Chế độ mặc định dùng phiên Identity cho upload avatar. Đặt `LF_MEDIA_LEGACY_FIXTURES=1` riêng trên stack hồi quy Media cũ. `LF_AVATAR_RETENTION_HOURS` cấu hình thời gian lưu ảnh tạm chưa gắn trong local, mặc định 24 giờ.
