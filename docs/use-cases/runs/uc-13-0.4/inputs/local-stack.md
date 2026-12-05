# Kế hoạch môi trường local và CI

1. **Cấu hình và dữ liệu.** Tạo Docker Compose và tệp biến môi trường mẫu với giá trị giả. Khai báo endpoint nội bộ, cổng cần truy cập từ host và tài khoản riêng theo vai trò. Dựng PostgreSQL với volume và hướng dẫn khởi tạo, dừng, đặt lại dữ liệu local.
2. **Lát cắt feed công khai.** Định tuyến `/api/v1` qua Nginx đến mock, sau đó chạy `GET /api/v1/posts` với Core thật và PostgreSQL đã chạy migration cùng dữ liệu mẫu. CI lint/bundle OpenAPI, gửi request qua Nginx và kiểm mã trạng thái cùng schema response. Kiểm readiness và hành vi khi upstream mất kết nối.
3. **Kho object và xử lý nền.** Khi tích hợp media, dựng bucket private và kiểm đường upload từ client. Khi tích hợp Worker, kiểm job bền qua restart, thu hồi lease hết hạn, retry, chuyển `DEAD` và replay.
4. **Staging.** Bổ sung cấu hình triển khai, readiness, thông tin xác thực, backup/restore và tài liệu xử lý lỗi.

## Mock để thử định tuyến

Dùng Node.js 22 trở lên và chạy từ gốc repo trên macOS/Linux.

```sh
spec="${TMPDIR:-/tmp}/lost-found-infra-openapi.json"
npx --yes @redocly/cli@2.82.0 bundle docs/api/core/v1/openapi.yaml --output "$spec"
node docs/api/core/v1/mock.mjs "$spec"
```

Gọi `curl -i http://127.0.0.1:4010/api/v1/posts`, dự kiến trả HTTP `200`. Các phản hồi mock lấy từ ví dụ tĩnh trong đặc tả. Dùng bản backend tích hợp để kiểm readiness, quyền truy cập dữ liệu và xử lý nền.

## Kết quả kiểm tra stack mock qua Nginx

Chạy [các lệnh trong README](../../README.md#chạy-stack-mock-qua-https) từ bản sao sạch. Môi trường kiểm tra dùng macOS arm64, Docker Engine 29.8.1, Compose 5.5.1, Nginx 1.30.8, Node.js 22.23.4, Redocly CLI 2.82.0 và Ajv 8.18.0.

- `docker compose --progress plain build --no-cache mock` lint và bundle thành công. Redocly báo một cảnh báo có sẵn về `info.license`.
- `docker compose up --wait --wait-timeout 60` báo cả hai dịch vụ healthy. `curl --cacert` nhận `200 application/json` qua Nginx. `sh infra/smoke-posts.sh` xác nhận một bài đăng hợp schema `PublicPostPage`.
- `curl` trả mã thoát `60` khi thiếu `--cacert` hoặc khi dùng sai hostname. Ajv từ chối response thiếu `nextCursor` và response có `occurredAt` sai định dạng.
- Sau `docker compose stop mock`, request đầu nhận `504`, rồi Nginx trả `502` và chuyển sang `unhealthy`. Chạy lại `docker compose up --wait --wait-timeout 60` khôi phục HTTP `200` với cùng container Nginx.
- `actionlint .github/workflows/local-stack.yml` đạt. Cần xác minh lượt chạy `pull_request` trên runner GitHub `ubuntu-24.04`, gồm bước lint/bundle, smoke HTTPS và teardown.

## Kiểm tra bảng tin Core với PostgreSQL

Dùng cấu hình Compose tích hợp trong [README](../../README.md#chạy-bảng-tin-core-với-postgresql). Trên macOS arm64 với Compose 5.5.1, Node.js 22.23.4, Nginx 1.30.8 và PostgreSQL 17.12, `docker compose up --build --wait --wait-timeout 90` đã chạy migration từ volume rỗng. `sh tests/core-feed.sh` nhận HTTP 200 với TLS hợp lệ, đối chiếu schema và ID của hai fixture công khai, rồi kiểm tra bộ lọc, phân trang và cursor sai phạm vi. Sau `docker compose restart db` và `docker compose up --wait --wait-timeout 90`, phép kiểm vẫn đạt. Quyền của role `core_reader` trên bảng bài đăng cho phép SELECT và từ chối INSERT.

Chạy lại mode mock với `sh infra/smoke-posts.sh item-123` cũng đạt. GitHub Actions chạy cả hai chế độ trong hai job riêng.

## Kiểm tra Mobile và Admin với Core

Đã chạy theo [hướng dẫn demo](../../README.md#demo-bảng-tin-trên-mobile-và-admin) trên macOS arm64 với Node.js 24.4.0, Compose 5.5.1, Nginx 1.30.8 và PostgreSQL 17.12. `npm run check:clients`, build Admin và `sh tests/core-feed.sh` đều đạt. Phép kiểm Gateway xác nhận origin Admin được phép đọc bảng tin và một origin khác bị từ chối.

- **Mobile.** Build debug Expo 58.1.0 trên Android Emulator 37.3.10.0 chạy API 36. Ứng dụng xác minh TLS qua CA local với URL `https://10.0.2.2:8443/api/v1/posts`. Nginx ghi nhận HTTP 200 từ Android.
- **Admin.** Firefox 159.0 nạp CA local trong profile demo và nhận HTTP 200 từ `https://127.0.0.1:8443/api/v1/posts`. Admin chạy trên Vite 7.3.8 tại `http://127.0.0.1:5173`. Đã kiểm tra thông báo lỗi và nút thử lại khi ngắt request trong trình duyệt.

Cả hai màn hình hiển thị tiêu đề và mô tả của `fixture-found-keys` và `fixture-lost-wallet`.

## Kiểm tra kho ảnh riêng

Stack Core dùng SeaweedFS 4.55 với bucket `campus-private` trên volume riêng, bật versioning và quy tắc hết hạn sau một ngày cho các object tạm dưới `uploads/`. Core dùng tài khoản S3 giới hạn theo bucket và vùng object. Nginx công bố cổng HTTPS media riêng và chuyển tiếp đường dẫn cùng host đã ký.

Đã chạy [bộ kiểm ảnh mẫu](../../README.md#kiểm-tra-kho-ảnh-riêng) trên Docker Engine 29.8.1 và Compose 5.5.1 từ volume PostgreSQL và SeaweedFS rỗng. POST hợp lệ trả `204` và version ID. Policy hết hạn, sai key, sai loại ảnh và sai dung lượng đều bị kho từ chối. Chủ lượt lấy được ảnh đúng byte qua URL xem trước. Người dùng khác nhận `404`, khách nhận `401` từ Core, và kho trả `403` khi đọc object không có chữ ký. Bộ kiểm cũng kiểm việc gửi lại cùng khóa idempotency, giữ đúng phiên bản đã ký và không cấp preview cho dữ liệu sai SHA-256. Bài kiểm bảng tin chạy đạt trên cùng stack.

CI chạy các ca này trong job Core. Luồng đã tích hợp dùng ảnh đại diện tạm và phiên thử nghiệm được nạp trực tiếp vào PostgreSQL. Các mục đích upload gắn với bài đăng, phản hồi, khiếu nại, và xử lý ảnh qua Worker phụ thuộc vào các module nghiệp vụ tương ứng.

## Tích hợp Found và Lost qua Core thật

Dùng Docker Engine 29.8.1, Compose 5.5.1, Core Node.js 22.23.4, PostgreSQL 17.12, Nginx 1.30.8 và SeaweedFS 4.55 để chạy hồi quy local.

- `docker compose up --build --wait --wait-timeout 90` chạy migration và khởi động stack Core. Core trả `200` ở `/ready`. Gateway trả `502` khi dừng Core và trở lại `200` sau khi Core chạy lại với cùng container Nginx.
- `sh tests/core-feed.sh` đạt kiểm TLS, schema, dữ liệu fixture, bộ lọc, phân trang và CORS. `node tests/core-identity.mjs` và `node tests/core-profile.mjs` đạt UC01–04 với `NODE_EXTRA_CA_CERTS` trỏ đến CA local. Chạy lại bài kiểm feed sau UC04 cũng đạt.
- `node tests/core-media.mjs` đạt kiểm upload và preview riêng tư trên stack hồi quy Media riêng, với `LF_MEDIA_LEGACY_FIXTURES=1` và `LF_MEDIA_UPLOAD_SECONDS=10`.

Dùng stack UC01–04 và cấu hình Android Emulator trong [README](../../README.md#dùng-chung-gateway-và-media-giữa-host-và-android-emulator). Dùng hai tài khoản tổng hợp đã xác thực làm tác giả và người tương tác. Dùng tài khoản thứ ba để kiểm giới hạn truy cập. Giữ cả hai kịch bản chạy qua HTTPS Gateway.

Trên Android Emulator 37.3.10.0, API 36, bản debug Expo 58.1.0 build bằng `./gradlew :app:assembleDebug -PreactNativeArchitectures=arm64-v8a` và cài bằng `adb install -r`. Cả hai bài fixture hiển thị. Đăng nhập từ chi tiết bài Found và Lost đều quay về đúng bài. Màn Hồ sơ lưu tên hiển thị mới và giữ giá trị khi mở lại. Log Nginx ghi nhận `200` cho đăng nhập, chi tiết bài, đọc hồ sơ và cập nhật hồ sơ, cùng `204` khi đăng xuất.

Trên stack hiện tại, ba tài khoản đã xác thực đọc được hồ sơ của chính mình và hai bài fixture. Cả yêu cầu tạo nháp Found và Lost nhận `404` từ Fastify vì chưa có route. Hai kịch bản dừng ở bước tạo nháp.

- **Tạo và đăng bài.** Core còn thiếu `createPostDraft`, `getMyPostDraft`, `updatePostDraft`, `createDraftTextRedactionReview` và `publishPostDraft`. Found cần thêm `setDraftVerificationQuestions` với 1–3 câu hỏi. Bản xuất bản cần text review đủ điều kiện và ảnh đã xử lý nếu đính kèm. Worker còn thiếu xử lý ảnh bài đăng và tác vụ matching sau xuất bản. Mobile còn thiếu màn tạo nháp, xem trước nội dung đã che, nhập câu hỏi Found và xuất bản.
- **Found.** Người dùng thứ hai cần `getClaimQuestions` và `submitClaim`. Tác giả cần `listPostClaims`, `getClaim` và `decideClaim` với `approve`. Mobile hiện đưa khách từ chi tiết bài đến đăng nhập. Còn thiếu màn trả lời câu hỏi, danh sách claim và màn duyệt.
- **Lost.** Người dùng thứ hai cần `submitFinderResponse`. Tác giả cần `listFinderResponses`, `getFinderResponse` và `decideFinderResponse` với `accept`. Mobile còn thiếu form phản hồi, danh sách và màn chấp nhận. Upload ảnh phản hồi phụ thuộc mục đích upload tương ứng trong Media.
- **Chat và thông báo.** Hai luồng cần Core ghi quyền mở hội thoại cùng quyết định, các operation REST `listConversations`, `getConversation`, `listMessages`, `sendMessage`, cùng `listMyNotifications` và `setNotificationReadState`. Worker hiện xử lý email danh tính, email đổi mật khẩu và ảnh đại diện. Còn thiếu xử lý sự kiện tương tác và tin nhắn để phân phối thông báo theo ID sự kiện. Mobile còn thiếu danh sách hội thoại, màn đọc/gửi tin và hộp thông báo với thao tác đánh dấu đã đọc.

Khi các chức năng này có mặt, kiểm tài khoản thứ ba bị từ chối khi đọc tương tác riêng, duyệt thay tác giả, truy cập/gửi vào hội thoại hoặc đổi trạng thái thông báo của người nhận. Gửi lại quyết định và phát lại cùng ID sự kiện, rồi kiểm chỉ có một hội thoại và một thông báo trên mỗi sự kiện cho từng người nhận. Lặp thao tác đánh dấu đã đọc và kiểm trạng thái vẫn là đã đọc. Mỗi luồng đạt khi đi hết các bước trên Mobile với Core thật.
