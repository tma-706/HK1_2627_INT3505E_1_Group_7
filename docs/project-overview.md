# Tổng quan thiết kế Campus Lost & Found

## Bài toán và hành trình trao trả

Thông tin thất lạc ở VNU Xuân Thủy thường nằm rải rác trong các nhóm chat và bài đăng mạng xã hội. Người mất khó tìm đúng món đồ. Người nhặt khó xác định chủ và cần giữ lại một số đặc điểm để xác minh. Campus Lost & Found tập trung việc đăng tin, tìm kiếm, xác minh và trao trả tại một nơi, đồng thời giới hạn dữ liệu theo vai trò và trạng thái bài.

Người nhặt đăng bài Found, chọn khu vực, xử lý nội dung nhạy cảm và đặt câu hỏi về đặc điểm có thể kiểm chứng. Khách xem, tìm và chia sẻ bài Found công khai. Người mất đăng nhập, trả lời câu hỏi và gửi yêu cầu nhận đồ. Người nhặt so câu trả lời với món đồ và quyết định duyệt. Khi claim được duyệt, hai bên liên hệ qua chat và cùng xác nhận trao trả trên Mobile staging. Người mất cũng có thể đăng và xem bài Lost riêng tư trong Bài của tôi. [Quy tắc nghiệp vụ](core-api/domain-rules.md)

## Use case

- **UC01–04 · Tài khoản** gồm đăng ký, đăng nhập, đặt lại mật khẩu và quản lý hồ sơ cá nhân.
- **UC05–08, UC10 · Bài đăng** gồm đăng bài mất riêng tư, đăng bài nhặt, đặt câu hỏi xác minh, xem bài của tôi, đóng bài và xác nhận trao trả.
- **UC11–14 · Bảng tin và tìm kiếm** gồm xem bảng tin, tìm và lọc, xem chi tiết, chia sẻ bài.
- **UC15–16 · Yêu cầu nhận đồ** gồm gửi và duyệt claim cho bài nhặt trên staging.
- **UC18 · Duyệt phản hồi bài mất** hiện có API đọc và quyết định trên phản hồi đã tồn tại trong Core.
- **UC19–20 · Liên lạc** gồm chat REST và báo cáo tin nhắn. Phần thông báo đã có nhắc trao trả trên Mobile staging. Core cũng trả thông báo tin mới.
- **UC23, UC25 · Hỗ trợ đăng bài** gồm che văn bản nhạy cảm và gợi ý câu hỏi xác minh bằng câu mẫu.
- **UC27 · Quản trị tài khoản** hiện có API tra cứu cho Admin được cấp quyền. [Phạm vi và ánh xạ operation](core-api/scope.md)

## Thiết kế tài nguyên

- **Danh tính và hồ sơ.** Account sở hữu nhiều phiên và có một hồ sơ. Client đọc bản chiếu theo chủ thể qua `/me/profile`; phiên hiện hành có vòng đời riêng tại `/auth/sessions/current`.
- **Bài và vị trí.** PostDraft là tài nguyên riêng của tác giả. Core chuyển nội dung đạt điều kiện qua `/post-drafts/{draftId}/publications`. `/posts` và `/posts/{postId}` cung cấp bản công khai đã che của Found Open + Visible. `/me/posts` cung cấp bản chiếu của tác giả và có tài nguyên vị trí riêng. Vị trí công khai dùng mã khu vực hoặc tiểu khu đã chọn cho tìm kiếm. Vị trí chính xác là ghim Found hoặc tâm và bán kính Lost.
- **Xác minh và trao trả.** VerificationQuestion gắn với bài Found. Claim và FinderResponse gắn với bài đích và người gửi. Quyết định tương tác giới hạn chủ thể được tham gia Conversation. ReturnRequest theo dõi việc xác nhận trao trả và lịch sử của hai bên.
- **Ảnh và dữ liệu riêng tư.** Upload có mục đích, hạn và đích cụ thể. Core cấp quyền có thời hạn để gửi ảnh tới kho đối tượng. Core kiểm nguồn khi xác nhận rồi phục vụ bản dẫn xuất theo quyền của tài nguyên gắn ảnh. Bản công khai sử dụng ảnh đã xử lý và văn bản đã che.
- **Liên lạc, AI và kiểm duyệt.** Message thuộc Conversation. Notification và tùy chọn gửi thuộc người nhận. MatchSuggestion gắn với bài Lost sở hữu và một ứng viên Found. Report ghi nhận báo cáo. Vụ việc, quyết định và Appeal giữ căn cứ và lịch sử xét duyệt. [Đặc tả tài nguyên và operation](api/core/v1/openapi.yaml) · [Vòng đời và phân quyền](core-api/domain-rules.md)

## Thiết kế API

Core REST dùng OpenAPI 3.1.0, phiên bản hợp đồng 1.0.0 và tiền tố HTTPS `/api/v1`. Tệp gốc tham chiếu các nhóm operation trong `paths/` và kiểu dữ liệu dùng chung trong `components/`. `operationId` là định danh cho client, tài liệu và kiểm thử. `x-use-cases` nối từng operation đến nghiệp vụ, kể cả khi một operation phục vụ nhiều UC.

Core xác định chủ thể từ Bearer ở các operation có phiên, rồi kiểm quyền chức năng, quyền theo đối tượng và trạng thái hiện hành. Lỗi dùng `application/problem+json` với mã nghiệp vụ ổn định. Danh sách dùng phân trang theo cursor, ràng buộc với bộ lọc và chủ thể khi cần. Feed sắp theo `publishedAt DESC, postId DESC`. Những operation công bố, xác nhận và quyết định áp dụng điều kiện chuyển trạng thái của từng tài nguyên. Trường danh mục đồ vật còn xuất hiện trong hợp đồng v1 vì tương thích. UI sản phẩm dùng khu vực GEO ở các luồng tìm và đăng bài. [OpenAPI](api/core/v1/openapi.yaml) · [Ghi chú hợp đồng](api/core/v1-notes.md)

## Kiến trúc phần mềm

APK Android gọi Core qua HTTPS. Sơ đồ thể hiện cấu hình Render staging, stack Docker Compose cục bộ và điểm tích hợp Matching theo thiết kế.

```mermaid
flowchart LR
    Client["Android · Expo / React Native"] -->|"HTTPS /api/v1"| Render["Core API · Render"]
    Render --> StagingDB[("PostgreSQL · Supabase")]
    Render --> StagingStorage[("Kho ảnh riêng tư · Supabase Storage")]
    Client -->|"MapLibre"| Maps["Nền Xuân Thủy trong APK"]
    Edge["Nginx Gateway · Docker Compose"]
    MediaEdge["Media Edge"]
    Edge --> Core["Core API · Fastify / TypeScript"]
    Core --> DB[("PostgreSQL · dữ liệu nghiệp vụ và job")]
    Core --> Storage[("Kho đối tượng private · S3")]
    MediaEdge --> Storage
    Worker["Core Worker · tiến trình riêng"] --> DB
    Worker --> Storage
    Worker --> Email["Email · Resend"]
    Worker -.->|"Hợp đồng nội bộ"| Matching["Matching · Python / FastAPI"]
```

Core là modular monolith, chạy trên Node.js 22 với Fastify, TypeScript và `pg`. API và Worker có điểm khởi động riêng trong cùng mã nguồn. Nginx kết thúc TLS và giữ prefix API. PostgreSQL giữ dữ liệu nghiệp vụ, metadata ảnh và công việc nền. Kho S3 giữ object gốc và bản dẫn xuất. Worker xử lý email và ảnh ngoài vòng đời HTTP. Các tác vụ theo mô hình outbox dùng ID sự kiện ổn định, nhận việc theo lease, retry có backoff và chuyển `DEAD` khi hết lượt. Khi xuất bản, Core ghi sự kiện Matching theo revision cùng giao dịch. Bước chuyển sự kiện từ Worker sang Matching và kiểm revision khi áp dụng đề xuất thuộc thiết kế UC21.

APK Android dùng dữ liệu OpenFreeMap đóng gói cho vùng Xuân Thủy. Core kiểm vị trí dựa trên cấu hình campus có phiên bản. Matching là đích tích hợp riêng, với index dẫn xuất có thể dựng lại từ dữ liệu được phép dùng. Compose Core cung cấp gateway, PostgreSQL 17, bước migration, kho S3, Media Edge, Core và Worker. Bộ kiểm thử dùng cấu hình Compose riêng để thay dịch vụ gửi thư bằng fixture Resend. [Bản đồ và vận hành](core-api/geo.md#bản-đồ-và-vận-hành) · [Compose Core](../compose.core.yaml) · [Hợp đồng tích hợp](core-api/integration-contracts.md) · [Kiến trúc V4 tham chiếu](https://github.com/tma-706/HK1_2627_INT3505E_1_Group_7/blob/5438d8be44360ca264e5759dc41c16554f9141bc/docs/architecture/Lost_and_Found_Architecture_v4_Testing.pdf)

### Ranh giới nghiệp vụ trong Core API

- **Identity và Profile** sở hữu xác thực email/mật khẩu, phiên, hạn và thu hồi, hồ sơ và ảnh đại diện. Miền khác nhận chủ thể và quyền qua giao diện xác thực.
- **Posts và GEO** sở hữu nháp, loại bài, câu hỏi xác minh, điều kiện công bố, revision và vị trí. **Discovery và My Items** đọc các bản chiếu có quyền tương ứng. Feed, tìm kiếm, chi tiết và chia sẻ dùng cùng điều kiện công khai.
- **Claims và Returns** sở hữu claim, phản hồi, hạn mức, quyết định và xác nhận trao trả. Claim đầu tiên khóa bộ câu hỏi. Hai quyết định cạnh tranh trên cùng bài phải giữ bất biến chỉ một tương tác được chấp nhận. Kết quả xác nhận của hai bên quyết định việc chuyển sang Returned.
- **Media và Privacy** sở hữu grant, xác nhận object, xử lý ảnh và tham chiếu bản dẫn xuất. Posts áp dụng điều kiện công bố theo kết quả che văn bản, ảnh và vị trí.
- **Communication** sở hữu hội thoại, tin nhắn, inbox và tùy chọn. Quyền chat dựa trên tương tác đã được chấp nhận. Chat dùng REST trong hợp đồng v1.
- **Matching** sở hữu giao diện đề xuất và phản hồi về gợi ý. Worker chuyển dữ liệu được phép dùng. Core kiểm quyền, trạng thái và revision. **Moderation** sở hữu báo cáo, hành động kiểm duyệt, khiếu nại và audit. Moderation thay đổi trục hiển thị của bài theo quyết định có thẩm quyền.

Các ranh giới trên mô tả quyền sở hữu nghiệp vụ. Mã nguồn nhóm Identity, Profile, Posts, Claims, Conversations và Media dưới `apps/core/src/modules/`. Xuất bản và ghi outbox phối hợp qua giao dịch PostgreSQL. Core có route duyệt claim, chat REST và trao trả. Công bố ghi sự kiện đối sánh vào outbox. Tích hợp xử lý sự kiện và trả gợi ý đối sánh vẫn thuộc thiết kế. [Điểm khởi động Core](../apps/core/src/api.ts) · [Điểm khởi động Worker](../apps/core/src/worker.ts) · [ERD và migration](core-api/data-model.md)

## Tổ chức codebase

- **Mobile.** `apps/mobile/index.ts` khởi tạo Expo và cấu hình origin Core. `src/application/` lắp ghép màn hình và điều phối phiên, điều hướng, đích quay lại sau đăng nhập. `src/features/` nhóm màn hình, trạng thái, API client và kiểu sinh theo tính năng, gồm cả upload và hiển thị ảnh trong `features/media/`. `src/shared/` chứa kết nối HTTPS và thành phần UI dùng chung. `native/`, `plugins/` và `assets/` cung cấp lưu phiên và bản đồ cho bản build Android.
- **Core.** Đặt hành vi trong module sở hữu nghiệp vụ. Với một thao tác nhiều bước, để route xử lý HTTP và gọi hàm nghiệp vụ có tên theo thao tác. Dùng phần truy vấn chung khi có nhiều caller. Ví dụ, `publishPost` chịu trách nhiệm về trình tự xuất bản và gọi `draft-store.ts` để đọc hoặc khóa dữ liệu nháp.
- **Ranh giới ứng dụng.** APK Android gọi Core REST v1 tại origin HTTPS cấu hình lúc build. Core có bộ kiểm thử độc lập. Khi cả hai ứng dụng cần cùng một quy tắc thuần, dùng package với `exports` rõ ràng. Package quy tắc dùng chung giữ độc lập với Fastify, PostgreSQL và Expo.
- **Hợp đồng và dữ liệu.** Sửa OpenAPI khi đổi giao diện HTTP và sinh lại kiểu client liên quan bằng script trong `package.json`. Sửa schema qua migration có thứ tự. Khi đổi thao tác ghi đã có, kiểm dữ liệu cũ và giữ các ghi cần nhất quán trong cùng transaction.

Khi review một thay đổi, kiểm hướng phụ thuộc giữa các module (*coupling*) và kiểm xem mỗi phần có cùng phục vụ một trách nhiệm hay không (*cohesion*). Ví dụ, việc gọi quy tắc vị trí qua `@lost-found/post-rules/geo` giảm phụ thuộc vào bố cục thư mục Core. Việc tách `publishPost` giúp tập trung quy tắc xuất bản ở một điểm đọc.

### Đọc code theo use case

- **APK Android** bắt đầu ở [index.ts](../apps/mobile/index.ts), nơi cấu hình origin HTTPS trước khi mở [App.tsx](../apps/mobile/src/application/App.tsx). [AppRouter.tsx](../apps/mobile/src/application/AppRouter.tsx) điều phối phiên và điều hướng. [IdentityScreen.tsx](../apps/mobile/src/features/identity/IdentityScreen.tsx) hiển thị đăng nhập, đăng ký và xác thực. Mỗi tính năng gọi Core qua [gateway.ts](../apps/mobile/src/shared/api/gateway.ts).
- **Core** bắt đầu ở [api.ts](../apps/core/src/api.ts), nơi đăng ký route theo module. Với một request cụ thể, tra đường dẫn và kiểu dữ liệu trong [OpenAPI](api/core/v1/openapi.yaml) rồi tìm route dưới `apps/core/src/modules/`. [worker.ts](../apps/core/src/worker.ts) xử lý công việc nền.
- **Quy tắc dùng chung** nằm trong [packages/post-rules](../packages/post-rules/package.json). Mobile và Core cùng dùng hai điểm vào `@lost-found/post-rules/geo` và `@lost-found/post-rules/text` để kiểm vị trí, kiểm văn bản, che thông tin nhạy cảm và cảnh báo câu hỏi xác minh.
- **Dữ liệu và kiểm thử** nằm dưới `db/` và `tests/`. Tra migration khi cần xác minh ràng buộc dữ liệu. Tra test của use case để xem đầu vào, lỗi và kết quả mong đợi.

#### Ví dụ UC-06 · Đăng bài báo nhặt

1. Đọc [đặc tả UC-06](use-cases/detail/uc-06/uc-06-spec.md) để nắm điều kiện đăng.
2. Với APK, mở [FoundPostFlow.tsx](../apps/mobile/src/features/posts/FoundPostFlow.tsx) và tìm `publish`. [found-post-api.ts](../apps/mobile/src/features/posts/found-post-api.ts) gửi yêu cầu xuất bản tới Core qua HTTPS.
3. Với Core, mở [drafts.ts](../apps/core/src/modules/posts/drafts.ts) và tìm `publications`. Route `POST /api/v1/post-drafts/:draftId/publications` gọi `publishPost` và trả HTTP 201 cùng đường dẫn bài của tác giả.
4. Mở [publish-post.ts](../apps/core/src/modules/posts/publish-post.ts) để review thứ tự kiểm nháp, vị trí, câu hỏi, văn bản và ảnh rồi ghi bài. [draft-store.ts](../apps/core/src/modules/posts/draft-store.ts) cung cấp truy vấn đọc và khóa nháp, ảnh, câu hỏi và bản duyệt. Lớp phiên bao quanh thao tác ghi bằng một giao dịch PostgreSQL, bao gồm bản ghi bàn giao cho đối sánh.
5. Đọc [test tích hợp UC-06](../tests/integration/cross-uc/core-found-post.mjs) để đối chiếu hành vi từ yêu cầu HTTP đến dữ liệu đã lưu.

## AI, kiểm thử và bàn giao

- [Ngôn ngữ thiết kế và tiêu chí trải nghiệm Mobile](design/ui-guidelines.md).
- [Kiến trúc SigLIP 2, dữ liệu huấn luyện và các feature hỗ trợ AI](ai/siglip2.md).
- [Chiến lược kiểm thử, Semgrep và OWASP ZAP, phát triển song song theo API spec và CI/CD](testing-and-delivery.md).

## Căn cứ thiết kế

Đặc tả UC và quyết định nghiệp vụ theo từng luồng xác định hành vi sản phẩm. OpenAPI xác định giao diện HTTP. Mã nguồn, migration, Compose và kết quả CI xác định phạm vi kiểm chứng của từng bản tích hợp. Sơ đồ UC đính kèm, SRS và kiến trúc V4 cung cấp bối cảnh thiết kế. Tài liệu tổng quan áp dụng email/mật khẩu, chat REST, quyền riêng tư cho bài Lost và quyết định bỏ danh mục đồ vật theo hợp đồng và quyết định sản phẩm tương ứng. [Phạm vi và operation](core-api/scope.md) · [OpenAPI](api/core/v1/openapi.yaml) · [SRS tham chiếu](https://github.com/tma-706/HK1_2627_INT3505E_1_Group_7/blob/f32e7c6e1e0c0f09283811ab79410efb22925d0e/docs/requirements/lost-and-found-srs.pdf)
