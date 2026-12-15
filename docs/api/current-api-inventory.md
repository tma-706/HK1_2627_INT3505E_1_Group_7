# Danh mục API hiện tại của Lost & Found

Đối chiếu ngày **15/12/2026, 11:51 (UTC+7)** giữa checkout `1470aea0` (schema trong repo `038_conversation_handover`) và các deploy `live` trong workspace Render của dự án.

| Dịch vụ Render | Deploy live | Commit đang chạy | Kiểm tra HTTP |
| --- | --- | --- | --- |
| Core staging | [`dep-dcg9f3uc6qcc73e58jhg`](https://dashboard.render.com/web/srv-dcafksgu01pc73d02n50/deploys/dep-dcg9f3uc6qcc73e58jhg) | `27bc207b` | [`GET /ready`](https://campus-lost-found-staging-lelr.onrender.com/ready) trả `200` |
| OCR giấy tờ | [`dep-dcf6g0l6e07s73bnv92g`](https://dashboard.render.com/web/srv-dcf6b90473hc739jmiu0/deploys/dep-dcf6g0l6e07s73bnv92g) | `f7d67bd4` | [`GET /ready`](https://campus-lost-found-doc-ocr.onrender.com/ready) trả `200`, policy `document-redaction-v2` |
| Matching giấy tờ | [`dep-dcf6atc0916s73a1pu5g`](https://dashboard.render.com/web/srv-dcf6ass0916s73a1pru0/deploys/dep-dcf6atc0916s73a1pu5g) | `f7d67bd4` | [`GET /ready`](https://campus-lost-found-doc-matching.onrender.com/ready) trả `200`, matcher `document-fuzzy-v2` |

**Cả 68 thao tác Core v1, 8 route HTTP phụ của Core và 5 endpoint OCR/RapidFuzz đã triển khai trên Render. Không có endpoint Core mới chỉ có trong repo.** Mã route và OpenAPI của Core giống nhau giữa commit live và checkout. Mã phục vụ HTTP của OCR và RapidFuzz cũng khớp các commit đang chạy.

**SigLIP 2 chạy ngoài Render theo cấu hình.** Core bật cờ đối sánh `semantic`, nhưng hostname Cloudflare Tunnel đã cấu hình trả `NXDOMAIN` khi kiểm tra. Route Core `GET /api/v1/me/posts/{postId}/match-suggestions` đã triển khai. Luồng gợi ý đồ vật thông thường hiện không liên lạc được với SigLIP 2 qua URL đã cấu hình. Luồng giấy tờ dùng một dịch vụ riêng trên Render.

Nhãn **Đã triển khai** dựa vào commit live, cấu hình và kiểm tra HTTP đại diện. Đã thấy `200` trên bảng tin, danh mục, trang chia sẻ và trang reset. Các endpoint phiên và gợi ý trả `401` đúng khi thiếu Bearer. Preview ảnh trả lỗi nghiệp vụ `404 RESOURCE_NOT_FOUND` khi thiếu token ký. Các thao tác có ghi dữ liệu hoặc cần đăng nhập chưa được kiểm thử đầu cuối. [Cách đọc trạng thái deploy trên Render](https://render.com/docs/deploys)

| Bề mặt trong repo | Số thao tác hoặc route |
| --- | ---: |
| Core v1 đọc dữ liệu công khai | 5, gồm 1 thao tác hỗ trợ phiên tùy chọn |
| Core v1 đăng ký, đăng nhập, xác thực email và khôi phục mật khẩu | 11, không cần phiên Core trước khi gọi |
| Core v1 yêu cầu phiên Core | 52 |
| HTTP ngoài `/api/v1` trên Core | 8 |
| HTTP của dịch vụ nội bộ | 7, gồm 3 health check |

Mỗi cặp phương thức và đường dẫn được tính là một thao tác. Các số trên bỏ qua `HEAD` tự sinh của Fastify. Android gọi các route Core qua HTTPS. Phiên Core được truyền qua `Authorization: Bearer <session-token>`. Tùy thao tác, Core còn kiểm tra trạng thái tài khoản, quyền chủ bài hoặc quyền của bên tham gia. Xem schema, tham số, mã phản hồi và ví dụ trong [OpenAPI Core v1](core/v1/openapi.yaml).

## Core v1 đọc dữ liệu công khai

| Phương thức và đường dẫn | Chức năng | Render |
| --- | --- | --- |
| `GET /api/v1/posts` | Bảng tin và tìm bài công khai. Có bộ lọc từ khóa, loại bài, danh mục, khu vực, thời gian hoặc bán kính, cùng phân trang cursor. Khi gửi phiên hợp lệ, bảng tin áp dụng danh sách bài Found người dùng đã ẩn. | Đã triển khai |
| `GET /api/v1/posts/{postId}` | Đọc chi tiết công khai của bài. | Đã triển khai |
| `GET /api/v1/posts/{postId}/photos/{imageId}` | Đọc ảnh WebP đã xử lý được phép công bố. Cần kho ảnh để phục vụ nội dung. | Đã triển khai |
| `GET /api/v1/avatars/{avatarId}` | Đọc ảnh đại diện WebP đã công bố. Route được đăng ký khi có Identity và kho ảnh. | Đã triển khai |
| `GET /api/v1/item-categories` | Lấy danh mục đồ, chiến lược đối sánh và cờ `matchingEnabled`. | Đã triển khai |

## Core v1 đăng ký, xác thực và khôi phục tài khoản

Các thao tác sau gọi được trước khi có phiên Core. Một số thao tác yêu cầu mật khẩu, OTP, token hoặc thông tin xác thực Google. Ba thao tác Google trả `503` khi Identity đã bật nhưng thiếu cấu hình Google.

| Phương thức và đường dẫn | Chức năng | Render |
| --- | --- | --- |
| `POST /api/v1/accounts` | Đăng ký bằng email và mật khẩu, nhận mã biên nhận yêu cầu email. | Đã triển khai |
| `POST /api/v1/email-verifications` | Xác thực email bằng mã 6 số hoặc token xác thực. | Đã triển khai |
| `POST /api/v1/email-verification-requests` | Yêu cầu gửi lại email xác thực. | Đã triển khai |
| `GET /api/v1/email-request-status/{requestId}` | Tra trạng thái gửi email bằng mã biên nhận. | Đã triển khai |
| `POST /api/v1/auth/sessions` | Đăng nhập bằng email và mật khẩu, nhận Bearer mới. | Đã triển khai |
| `POST /api/v1/auth/google/challenges` | Xin challenge cho luồng Google. | Đã triển khai |
| `POST /api/v1/auth/google/continue` | Xác thực Google ID token và challenge, nhận phiên hoặc thông tin để xác nhận tạo tài khoản. | Đã triển khai |
| `POST /api/v1/accounts/google` | Xác nhận tạo tài khoản Google. | Đã triển khai |
| `POST /api/v1/password-reset-requests` | Yêu cầu gửi email đặt lại mật khẩu. | Đã triển khai |
| `POST /api/v1/password-reset-verifications` | Xác nhận OTP đặt lại mật khẩu và nhận token. | Đã triển khai |
| `POST /api/v1/password-resets` | Đặt mật khẩu mới bằng email và OTP, hoặc bằng token. | Đã triển khai |

## Core v1 yêu cầu phiên

### Phiên và hồ sơ

| Phương thức và đường dẫn | Chức năng | Render |
| --- | --- | --- |
| `GET /api/v1/auth/sessions/current` | Kiểm tra phiên hiện tại. | Đã triển khai |
| `DELETE /api/v1/auth/sessions/current` | Thu hồi phiên hiện tại. | Đã triển khai |
| `GET /api/v1/me/profile` | Đọc hồ sơ của mình. | Đã triển khai |
| `PATCH /api/v1/me/profile` | Sửa hồ sơ, gồm gắn ảnh đại diện đã xử lý khi có. | Đã triển khai |
| `PUT /api/v1/me/password` | Đổi mật khẩu. | Đã triển khai |

### Bản nháp và câu hỏi xác minh

| Phương thức và đường dẫn | Chức năng | Render |
| --- | --- | --- |
| `POST /api/v1/post-drafts` | Tạo bản nháp Lost hoặc Found. | Đã triển khai |
| `GET /api/v1/post-drafts/{draftId}` | Đọc bản nháp của mình. | Đã triển khai |
| `PATCH /api/v1/post-drafts/{draftId}` | Sửa bản nháp. | Đã triển khai |
| `POST /api/v1/post-drafts/{draftId}/publications` | Xuất bản bản nháp. | Đã triển khai |
| `PUT /api/v1/post-drafts/{draftId}/verification-questions` | Đặt câu hỏi xác minh cho nháp Found. | Đã triển khai |
| `GET /api/v1/posts/{postId}/verification-questions` | Chủ bài Found đọc bộ câu hỏi xác minh. | Đã triển khai |
| `PUT /api/v1/posts/{postId}/verification-questions` | Chủ bài Found thay bộ câu hỏi xác minh. | Đã triển khai |
| `POST /api/v1/post-drafts/{draftId}/text-redaction-reviews` | Tạo bản xem trước văn bản đã che. | Đã triển khai |
| `GET /api/v1/post-drafts/{draftId}/text-redaction-reviews/{reviewId}` | Đọc bản xem trước đã che. | Đã triển khai |
| `PUT /api/v1/post-drafts/{draftId}/text-redaction-reviews/{reviewId}/manual-redaction` | Ghi phần văn bản che thủ công. | Đã triển khai |
| `GET /api/v1/post-drafts/{draftId}/text-redaction-reviews/{reviewId}/original-text` | Chủ bản nháp xem văn bản gốc. | Đã triển khai |

### Bài của tôi, gợi ý và trao trả

| Phương thức và đường dẫn | Chức năng | Render |
| --- | --- | --- |
| `GET /api/v1/me/posts` | Liệt kê bài của mình. | Đã triển khai |
| `GET /api/v1/me/posts/{postId}` | Đọc chi tiết bài của mình. | Đã triển khai |
| `GET /api/v1/me/posts/{postId}/photos/{imageId}` | Đọc ảnh WebP đã xử lý của bài mình đăng. | Đã triển khai |
| `GET /api/v1/me/posts/{postId}/location` | Xem vị trí riêng của bài mình đăng. | Đã triển khai |
| `GET /api/v1/me/posts/{postId}/interaction-history` | Đọc lịch sử tương tác của bài. | Đã triển khai |
| `PUT /api/v1/me/posts/{postId}/search-renewal` | Gia hạn tìm kiếm cho bài Lost đủ điều kiện. | Đã triển khai |
| `GET /api/v1/me/posts/{postId}/match-suggestions` | Xem gợi ý Found cho bài Lost của mình. Có thể trả trạng thái tính năng chưa bật. | Đã triển khai. Kết nối tới SigLIP 2 đang lỗi DNS. |
| `PUT /api/v1/me/dismissed-found-posts/{postId}` | Ẩn bài Found khỏi gợi ý và bảng tin cá nhân. | Đã triển khai |
| `DELETE /api/v1/me/dismissed-found-posts/{postId}` | Hoàn tác ẩn bài Found. | Đã triển khai |
| `POST /api/v1/posts/{postId}/closures` | Đóng bài. | Đã triển khai |
| `POST /api/v1/posts/{postId}/reopenings` | Mở lại bài đã đóng nếu đủ điều kiện. | Đã triển khai |
| `GET /api/v1/posts/{postId}/return-requests/{requestId}` | Bên có quyền đọc yêu cầu xác nhận trao trả. | Đã triển khai |
| `POST /api/v1/posts/{postId}/return-confirmations` | Ghi xác nhận trao trả theo luồng của bài. | Đã triển khai |
| `PUT /api/v1/posts/{postId}/return-requests/{requestId}/my-cancellation` | Ghi ý kiến của mình về việc hủy xác nhận trao trả. | Đã triển khai |

### Claim, hội thoại và thông báo

| Phương thức và đường dẫn | Chức năng | Render |
| --- | --- | --- |
| `GET /api/v1/posts/{postId}/interaction-item` | Đọc tên và ảnh đầu của món đồ trong tương tác được phép xem. | Đã triển khai |
| `GET /api/v1/posts/{postId}/claim-questions` | Đọc câu hỏi cần trả lời khi gửi claim. | Đã triển khai |
| `POST /api/v1/posts/{postId}/claims` | Gửi yêu cầu nhận đồ cùng câu trả lời. | Đã triển khai |
| `GET /api/v1/posts/{postId}/claims` | Chủ bài Found liệt kê claim trên bài. | Đã triển khai |
| `GET /api/v1/me/claims` | Liệt kê claim của mình. | Đã triển khai |
| `GET /api/v1/posts/{postId}/claims/{claimId}` | Đọc chi tiết claim nếu có quyền. | Đã triển khai |
| `POST /api/v1/posts/{postId}/claims/{claimId}/decisions` | Chủ bài duyệt hoặc từ chối claim. | Đã triển khai |
| `GET /api/v1/conversations` | Liệt kê hội thoại của mình. | Đã triển khai |
| `GET /api/v1/conversations/{conversationId}` | Đọc chi tiết hội thoại. | Đã triển khai |
| `GET /api/v1/conversations/{conversationId}/verification` | Đọc câu hỏi và câu trả lời của claim đã duyệt theo quyền hội thoại. | Đã triển khai |
| `GET /api/v1/conversations/{conversationId}/messages` | Liệt kê tin nhắn hội thoại. | Đã triển khai |
| `POST /api/v1/conversations/{conversationId}/messages` | Gửi tin nhắn văn bản. | Đã triển khai |
| `GET /api/v1/conversations/{conversationId}/messages/{messageId}` | Đọc một tin nhắn. | Đã triển khai |
| `PUT /api/v1/conversations/{conversationId}/handover-agreement` | Ghi bước trao trả trong hội thoại theo giá trị `identify`, `agreeToReturn` hoặc `confirmReceipt`. | Đã triển khai |
| `PUT /api/v1/conversations/{conversationId}/match-cancellation` | Hủy ghép cặp từ hội thoại. | Đã triển khai |
| `GET /api/v1/me/notifications` | Đọc thông báo cá nhân qua REST. | Đã triển khai |

### Upload ảnh và OCR

Các route trong bảng được đăng ký khi Core có Identity và kho ảnh. Luồng OCR còn cần cấu hình Redaction và worker xử lý.

| Phương thức và đường dẫn | Chức năng | Render |
| --- | --- | --- |
| `POST /api/v1/post-drafts/{draftId}/uploads` | Cấp URL và grant để upload ảnh nháp. | Đã triển khai |
| `POST /api/v1/me/uploads` | Cấp URL và grant upload ảnh đại diện. | Đã triển khai |
| `POST /api/v1/uploads/{uploadId}/confirmations` | Xác nhận tệp đã upload để Core kiểm tra và xử lý. | Đã triển khai |
| `GET /api/v1/uploads/{uploadId}` | Xem trạng thái xử lý và preview nếu có. | Đã triển khai |
| `POST /api/v1/uploads/{uploadId}/redaction-jobs` | Yêu cầu OCR và che ảnh giấy tờ đã upload. | Đã triển khai |
| `POST /api/v1/uploads/{uploadId}/redaction-approvals` | Duyệt ảnh giấy tờ đã che theo job hiện hành. | Đã triển khai |

## HTTP ngoài Core v1

| Phương thức và đường dẫn | Loại | Chức năng | Render |
| --- | --- | --- | --- |
| `GET /ready` | Vận hành, không cần phiên | Readiness của Core, kiểm tra Postgres và các phụ thuộc đã cấu hình. Render dùng đường dẫn này để kiểm tra dịch vụ. | Đã triển khai |
| `GET /share/posts` | Web công khai | Trang mở liên kết chia sẻ, xử lý trường hợp thiếu ID ở trình duyệt. | Đã triển khai |
| `GET /share/posts/*` | Web công khai | Route trang chia sẻ. URL hợp lệ có dạng `/share/posts/{postId}`. | Đã triển khai |
| `GET /share/assets/post.js` | Tài nguyên web công khai | JavaScript của trang chia sẻ. | Đã triển khai |
| `GET /account/reset-password` | Web công khai | Trang nhập mật khẩu mới từ liên kết có token. Được đăng ký khi bật Identity. | Đã triển khai |
| `GET /.well-known/assetlinks.json` | Tích hợp Android | Tệp Digital Asset Links. Được đăng ký khi bật Identity, trả mảng rỗng nếu chưa cấu hình chứng chỉ. | Đã triển khai |
| `POST /_media/upload` | HTTP cho client, yêu cầu grant ký | Nhận multipart gồm `grant` và `file`, chuyển ảnh vào Supabase Storage. Được đăng ký khi có Identity và provider Supabase. | Đã triển khai |
| `GET /_media/preview` | HTTP cho client, yêu cầu token ký | Phục vụ ảnh riêng qua query `token` có hạn. Được đăng ký khi có Identity và provider Supabase. | Đã triển khai |

Tệp Android App Links hiện trả mảng rỗng dù route hoạt động. Fastify tự đăng ký `HEAD` cho các route `GET` của Core, ngoại trừ `/_media/preview`. Xem [điểm đăng ký route Core](../../apps/core/src/api.ts), [route Supabase media](../../apps/core/src/modules/media/supabase-routes.ts) và [Blueprint Render](../../render.yaml).

## HTTP giữa các dịch vụ nội bộ

Các đường dẫn áp dụng trên host của từng dịch vụ. Health check không cần Bearer. Nghiệp vụ OCR và RapidFuzz dùng `LF_INTERNAL_SERVICE_TOKEN`. SigLIP 2 dùng `LF_MATCHING_TOKEN`. Client Android lấy kết quả qua Core.

| Dịch vụ | Phương thức và đường dẫn | Chức năng | Render |
| --- | --- | --- | --- |
| Redaction | `GET /ready` | Kiểm tra readiness và phiên bản policy. | Đã triển khai |
| Redaction | `POST /v1/analyses` | Nhận byte ảnh, chạy OCR và che dữ liệu, trả metadata và ảnh PNG đã che dưới dạng base64. | Đã triển khai |
| Matching giấy tờ (RapidFuzz) | `GET /ready` | Kiểm tra readiness và phiên bản matcher. | Đã triển khai |
| Matching giấy tờ (RapidFuzz) | `POST /v1/profiles` | Tạo hồ sơ đối sánh từ trường nhập và dữ liệu OCR. | Đã triển khai |
| Matching giấy tờ (RapidFuzz) | `POST /v1/rank` | Xếp hạng bài ứng viên từ hồ sơ giấy tờ. | Đã triển khai |
| Matching đồ vật (SigLIP 2) | `GET /ready` | Kiểm tra readiness. | Ngoài Render, tunnel không phân giải DNS |
| Matching đồ vật (SigLIP 2) | `POST /rank` | Xếp hạng ứng viên bằng văn bản và ảnh khi có. | Ngoài Render, tunnel không phân giải DNS |

[Redaction API](../../apps/redaction-service/redaction_service/api.py) · [RapidFuzz API](../../apps/matching-service/matching_service/api.py) · [SigLIP 2 API](../../notebooks/siglip2_matching_service.py) · [Cấu hình Core và worker](../core-api/integration-contracts.md#cấu-hình-và-chạy)

## Tích hợp ngoài và giao diện dữ liệu

| Tích hợp | Cách dự án dùng | Tình trạng trên Render |
| --- | --- | --- |
| Supabase Storage | Core và worker gọi `GET /storage/v1/bucket/{bucket}`, `GET /storage/v1/object/authenticated/{bucket}/{key}`, `POST /storage/v1/object/{bucket}/{key}`, `POST /storage/v1/object/list/{bucket}` và `DELETE /storage/v1/object/{bucket}` bằng credential của backend. Đây là provider khai báo trong Blueprint Render. [Adapter](../../apps/core/src/modules/media/supabase-storage.ts) | Core staging dùng provider này và `/ready` đạt. |
| S3 tương thích | Provider thay thế, dùng SDK để đọc, ghi, liệt kê và xóa object. Client upload qua POST ký sẵn và xem preview qua GET ký sẵn tới kho S3. [Adapter](../../apps/core/src/modules/media/storage.ts) | Có trong repo. Staging dùng Supabase Storage. |
| Google Sign-In | Android dùng SDK để nhận ID token. Core dùng thư viện Google để lấy khóa xác minh và kiểm tra token. [Android](../../apps/mobile/src/features/identity/staging-session.ts) · [Core](../../apps/core/src/modules/identity/google.ts) | Core có cấu hình Google OAuth. Chưa chạy luồng đăng nhập đầu cuối. |
| Resend | Worker gọi `POST https://api.resend.com/emails` nếu có cấu hình để gửi email xác thực, reset và thông báo đổi mật khẩu. [Worker](../../apps/core/src/worker.ts) · [Adapter](../../apps/core/src/modules/identity/email-jobs.ts) | Có adapter trong repo. Workspace Render đang kiểm tra không có dịch vụ worker gửi mail riêng. Chưa xác minh có worker chạy ở nơi khác. |
| PostgreSQL trên Supabase | Core và worker truy cập trực tiếp qua SQL với role riêng. SQL nội bộ gồm nhắc trao trả và thông báo gợi ý. Repo có script giới hạn quyền Data API của Supabase cho staging. [Cấu hình kết nối](../../apps/core/src/application/database.ts) · [Quyền Data API](../../infra/render/restrict-data-api.sql) · [ERD](../erd/README.md) | Kiểm tra phụ thuộc Postgres của Core qua `/ready` đạt. |
| Tác vụ nền | Worker dùng bảng job và các bản ghi sự kiện trong Postgres để xử lý ảnh, OCR, matching, email và nhắc trao trả. Tiến trình worker độc lập không mở cổng HTTP. [Worker](../../apps/core/src/worker.ts) · [Worker tích hợp Core](../../apps/core/src/application/workers/lifecycle.ts) | Core bật worker ảnh tích hợp. Chưa kiểm tra từng job đầu cuối. |

## Chỉ chạy trong môi trường phát triển

- Mock chạy cục bộ, phục vụ `GET /docs`, `GET /openapi.json`, các thao tác mô phỏng từ OpenAPI và `OPTIONS` cho các route mock. [Mã mock](core/v1/mock.mjs)
- Proxy HTTPS của demo Run 2 chuyển tiếp cùng các đường dẫn tới Core cục bộ. Mock và proxy không xuất hiện trong danh sách dịch vụ Render của dự án. [Mã proxy](../../infra/demo/run2-fixtures.mjs)
- Trong các entry point đã rà, chưa thấy route admin, webhook, GraphQL, WebSocket hoặc SSE. Chat và thông báo đi qua các thao tác REST được liệt kê ở trên.
