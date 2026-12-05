# Mô hình dữ liệu Core API

PostgreSQL là nguồn dữ liệu nghiệp vụ. Core quản lý thay đổi dữ liệu qua giao dịch và migration SQL có thứ tự. Kho đối tượng S3 giữ tệp gốc và bản dẫn xuất. PostgreSQL giữ tham chiếu, thông tin sở hữu, mục đích upload và kết quả xử lý. Hợp đồng HTTP định nghĩa bản chiếu dành cho từng nhóm người gọi. [Migration](../../db/migrations/) · [OpenAPI](../api/core/v1/openapi.yaml)

## ERD và migration SQL

Sơ đồ thể hiện các khóa chính và quan hệ trọng yếu của migration 001–016. Với khóa ngoại ghép, đường nối biểu diễn toàn bộ quan hệ. Các bảng quota, audit, cấp quyền, công việc mail và fixture media được tra theo migration tương ứng.

```mermaid
erDiagram
    identity_accounts ||--o| personal_profiles : "hồ sơ"
    identity_accounts ||--o{ identity_sessions : "phiên"
    identity_accounts ||--o{ identity_verification_tokens : "xác minh email"
    identity_accounts ||--o{ identity_password_reset_tokens : "đặt lại mật khẩu"
    identity_accounts ||--o{ profile_uploads : "upload avatar"
    profile_uploads o|--o| personal_profiles : "avatar được chọn"
    identity_accounts ||--o{ post_drafts : "tác giả"
    identity_accounts o|--o{ posts : "tác giả"
    post_drafts o|--o| posts : "bài đã lưu"
    geo_areas o|--o{ post_drafts : "mã khu vực"
    post_drafts ||--o{ draft_text_reviews : "review theo revision"
    post_drafts ||--o{ draft_photo_uploads : "nguồn và bản dẫn xuất"
    post_drafts ||--o{ draft_verification_questions : "câu hỏi nháp"
    posts ||--o| published_post_locations : "vị trí riêng"
    posts ||--o| published_post_search_areas : "tiểu khu lọc công khai"
    posts ||--o{ published_post_photos : "ảnh đã xử lý"
    posts ||--o{ published_verification_questions : "câu hỏi đã công bố"
    posts ||--o{ post_match_outbox : "sự kiện theo revision"
    posts ||--o{ post_interactions : "bài đích"
    identity_accounts ||--o{ post_interactions : "người gửi"
    post_interactions ||--o{ post_interaction_events : "lịch sử"
    post_interactions ||--o| claim_submissions : "claim"
    claim_submissions ||--o{ claim_verification_answers : "câu trả lời"
    published_verification_questions ||--o{ claim_verification_answers : "câu hỏi"
    identity_accounts {
        uuid account_id PK
    }
    posts {
        text post_id PK
        uuid author_account_id FK
        text area_id
        text type
        text status
        text visibility
        timestamptz occurred_until
        text public_location_label
    }
    post_drafts {
        uuid draft_id PK
        uuid account_id FK
        text area_id FK
        text published_post_id FK,UK
        int revision
        timestamptz occurred_until
        text public_location_label
    }
    draft_text_reviews {
        uuid review_id PK
        uuid draft_id FK
        int revision
        text public_location_label_preview
    }
    published_post_search_areas {
        text post_id PK,FK
        text post_type FK
        text subarea_id
    }
    post_interactions {
        text interaction_kind PK
        text interaction_id PK
        text post_id FK
        uuid sender_account_id FK
    }
    published_verification_questions {
        text post_id PK,FK
        int position PK
        uuid question_id UK
    }
    claim_submissions {
        text claim_id PK,FK
        text post_id FK
    }
    claim_verification_answers {
        text claim_id PK,FK
        uuid question_id PK,FK
        text post_id FK
    }
    post_match_outbox {
        uuid event_id PK
        text post_id FK
        int revision
    }
```

- **Tài khoản và hồ sơ.** Chuẩn hóa email trước khi kiểm tính duy nhất. Phiên, token xác thực và token reset gắn với tài khoản và có thời hạn. Tiêu thụ token reset và đổi mật khẩu trong cùng giao dịch. Khóa ngoại avatar ghép cả account ID và upload ID để giữ quyền sở hữu.
- **Bản chiếu bài đăng.** `posts` giữ một hàng cho mỗi bài đã lưu, với trạng thái xử lý và trạng thái hiển thị tách biệt. `published_post_locations` có tối đa một hàng cho bản công bố hiện hành. Bản ghi cũ có thể thiếu vị trí. Tọa độ WGS84 và bán kính theo mét thuộc phần riêng. `posts.area_id` là mã khu vực công khai dạng text, gồm cả mã lịch sử. `category_id` là cột tương thích của schema v1. [Thiết kế GEO](geo.md#danh-mục-lưu-trữ-và-migration)
- **Đọc công khai và theo chủ thể.** Feed dùng B-tree một phần trên `published_at DESC, post_id DESC` cho trạng thái mở và hiển thị. Core giới hạn tập công khai vào Found và kiểm quyền với vị trí riêng, ghi chú, câu hỏi và ảnh. Chỉ mục chính chủ hỗ trợ phân trang theo tác giả và loại bài.
- **Tương tác và câu hỏi.** Khóa ngoại ghép của câu trả lời bảo đảm claim và câu hỏi thuộc cùng bài. Claim đầu tiên khóa sửa câu hỏi. Chỉ mục unique một phần giới hạn một tương tác đã chấp nhận trên mỗi bài. Các sự kiện giữ lịch sử theo ID tương tác và bài.
- **Outbox và job.** Sự kiện đối sánh có ID ổn định và duy nhất theo cặp bài–revision. Ghi sự kiện cùng giao dịch công bố. Job mail và ảnh có trường phục vụ lịch xử lý, giới hạn số lần thử và hồi phục theo loại việc. [Hợp đồng xử lý nền](integration-contracts.md)

## Thay đổi từ 011 đến 014

- **012 · Tiểu khu tìm kiếm.** `published_post_search_areas` có tối đa một dòng mỗi Found, khóa ngoại ghép với bài và loại bài. `core_reader` đọc `post_id` và `subarea_id`. Dữ liệu mẫu gán mã, còn bài lịch sử và luồng công bố hiện hành để trống. Core dùng điểm đại diện trong cấu hình tổng hợp để chọn mã khớp vòng tròn. [Migration 012](../../db/migrations/012_public_search_areas.sql) · [GEO v1](geo.md#uc12--tiểu-khu-tìm-kiếm-công-khai)
- **013 · Khoảng giờ Lost.** Thêm `occurred_until` tùy chọn vào nháp và bài đã xuất bản. Khi có giá trị, loại bài phải là Lost và mốc cuối phải từ `occurred_at` trở đi. Role Identity đọc trường này trên bảng bài. Bài cũ giữ mốc đơn. [Migration 013](../../db/migrations/013_lost_time_range.sql)
- **014 · Nhãn địa điểm Found.** Nháp giữ nhãn gốc, bản duyệt giữ nhãn xem trước theo revision và bài giữ nhãn đã duyệt. Nhãn lưu trên nháp và bài là tùy chọn, tối đa 100 ký tự. Role đọc feed và Identity chỉ đọc nhãn đã lưu trên bài qua quyền bổ sung của migration. [Migration 014](../../db/migrations/014_public_location_label.sql)

Áp dụng migration trước khi đưa Core mới vào phục vụ. `db/init-local.sql` chạy theo ledger trong giao dịch và nạp fixture cục bộ. Khi quay lui, dùng bản ứng dụng tương thích với schema đã áp dụng và kiểm lại truy vấn đọc, ghi liên quan. Trên PostgreSQL 17 cục bộ đã kiểm DB sạch, nâng 011 → 014 và chạy lại. Bài cũ thử nghiệm giữ `area_id`, hai cột mới vẫn null và không tự gán tiểu khu. [Bộ khởi tạo local](../../db/init-local.sql)

## Mô hình logic theo vòng đời sản phẩm

```mermaid
erDiagram
    ACCOUNT ||--o{ POST : "tạo"
    POST ||--o{ POST_REVISION : "có phiên bản"
    POST_REVISION ||--o| PRIVATE_LOCATION : "định vị"
    POST_REVISION ||--o{ MEDIA_ASSET : "gắn ảnh"
    MEDIA_ASSET ||--o{ MEDIA_VARIANT : "sinh bản dẫn xuất"
    POST ||--o{ INTERACTION : "nhận claim hoặc phản hồi"
    INTERACTION ||--o{ SUBMISSION_ATTEMPT : "lượt gửi claim"
    INTERACTION ||--o| RETURN_REQUEST : "trao trả"
    INTERACTION ||--o| CONVERSATION : "trao đổi"
    CONVERSATION ||--o{ MESSAGE : "gồm tin nhắn"
    ACCOUNT ||--o{ NOTIFICATION : "nhận"
    POST ||--o{ REPORT : "bị báo cáo"
    POST ||--o{ MODERATION_CASE : "được xem xét"
    MODERATION_CASE o|--o{ MODERATION_DECISION : "ghi quyết định về bài"
    ACCOUNT o|--o{ MODERATION_DECISION : "nhận quyết định về tài khoản"
    MODERATION_DECISION ||--o{ APPEAL : "được khiếu nại"
```

ERD logic thể hiện quan hệ nghiệp vụ trong hợp đồng v1. Bài giữ bản công bố có hiệu lực đến khi revision thay thế đạt điều kiện. Trao trả và hội thoại gắn với tương tác đã được chấp nhận. Quyết định kiểm duyệt và khiếu nại lưu lịch sử, người thực hiện và căn cứ. Quyết định có thể thuộc vụ việc trên bài hoặc hành động trên tài khoản. Embedding và index Matching là dữ liệu dẫn xuất có thể dựng lại. [Quy tắc vòng đời](domain-rules.md#vòng-đời-và-tính-nhất-quán) · [Thiết kế AI](../ai/siglip2.md)

## Kiểm migration và dữ liệu mẫu

- Dùng cùng thứ tự trong [bộ khởi tạo local](../../db/init-local.sql) cho database sạch và nâng cấp. Kiểm migrations, cấp quyền theo vai trò và tương thích dữ liệu lịch sử.
- Dùng [fixture](../../db/fixtures/) có vai trò tác giả, người gửi tương tác, người ngoài và quản trị. Khi nghiệm thu lưu trữ, bao phủ bài Open + Visible, bài ẩn hoặc đóng, ảnh gốc và ảnh dẫn xuất, phiên bị thu hồi, cùng biên thời gian của quota hoặc trao trả.
- Dùng ví dụ HTTP trong OpenAPI để kiểm contract. Dùng dữ liệu ghi thật trên stack tích hợp để kiểm truy vấn, ràng buộc và xử lý nền.

## Migration 016 · Xử lý ảnh bài đăng

Migration 016 đưa lượt ảnh cũ đang chờ xử lý và đã xác nhận phiên bản nguồn trở lại hàng đợi Worker. Ảnh ở trạng thái `ready` và các bản đã xuất bản giữ nguyên khóa bản dẫn xuất. Core lưu thứ tự ảnh đã xuất bản trong `published_post_photos.position`. [Migration 016](../../db/migrations/016_disable_manual_photo_redaction.sql)
