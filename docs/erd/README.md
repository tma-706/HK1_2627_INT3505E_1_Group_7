# Lost & Found · PostgreSQL sau migration 036

Đối chiếu với staging ngày **15/12/2026**. Bắt đầu bằng [sơ đồ tổng quan](overview.mmd) cho luồng đăng và nhận đồ, hoặc đọc [mô tả bài đăng và đối sánh ở 034](034-post-descriptions.md) nếu bạn muốn hiểu dữ liệu nào được lưu và gửi tới SigLIP 2.

## Schema đang chạy trên staging

| Schema | Bảng | Cột | Khóa ngoại |
|---|---:|---:|---:|
| `public` | 41 | 306 | 47 |

[ERD đầy đủ](full.mmd) bao gồm cả `schema_migrations`. Sau [migration 036](../../db/migrations/036_remove_legacy_schemas.sql), cả bản cài mới và staging đều có **41 bảng ứng dụng**. Tám view trong `public` và các bảng hệ thống do Supabase quản lý nằm ngoài số đếm này.

### Đối chiếu sau 036

| Phiên bản staging | public | lf_archive | media_fixture | Tổng bảng ứng dụng |
|---|---:|---:|---:|---:|
| 034 | 46 | 5 | 3 | 54 |
| 035 | 41 | 12 | 3 | 56 |
| 036 | 41 | 0 | 0 | 41 |

Hai schema phụ đã được gỡ khỏi staging. Bản sao lưu ngoài Supabase chứa 321 dòng lịch sử của 12 bảng và cấu trúc 3 bảng thử nghiệm trống. Khi nâng cấp, 628 dòng trong 41 bảng giữ lại khớp với bản sao lưu sau khi loại trừ dòng phiên bản 036 mới.

Ảnh đại diện và ảnh bản nháp dùng `profile_uploads` và `draft_photo_uploads` với phiên đăng nhập `identity_sessions`. Ảnh bài đăng dùng `published_post_photos`. Nội dung tệp vẫn ở kho lưu trữ riêng. [Hướng dẫn nâng cấp và phục hồi](../core-api/workflow-upgrade.md#nâng-cấp-từ-035-lên-036)

### Kết quả kiểm tra 034

- `schema_migrations` đã có `034_found_public_description`. Hai ràng buộc độ dài mô tả mới đã được PostgreSQL xác thực.
- Staging có **18 bài Found**, trong đó **13 bài có mô tả công khai rỗng**. Câu mặc định cũ xuất hiện **0 lần** trong bài Found, nháp Found và bản duyệt của nháp Found.
- Staging có **9 bài Lost** và **0 bài Lost có mô tả rỗng**.

~~~mermaid
erDiagram
    identity_accounts ||--o{ post_drafts : "soạn"
    post_drafts o|--o| posts : "xuất bản"
    posts ||--o{ published_post_photos : "có ảnh"
    posts ||--o{ published_verification_questions : "có câu hỏi"
    posts ||--o{ post_interactions : "nhận tương tác"
    identity_accounts ||--o{ post_interactions : "gửi"
    post_interactions ||--o{ claim_verification_answers : "có câu trả lời"
    published_verification_questions ||--o{ claim_verification_answers : "được trả lời"
    post_interactions |o--o| claim_conversations : "được duyệt"
    claim_conversations ||--o{ conversation_messages : "chứa"
    post_interactions ||--o{ post_returns : "lịch sử trao trả"
    post_returns |o--o{ notifications : "nhắc xác nhận"
    post_interactions |o--o{ notifications : "báo yêu cầu và kết quả"
    identity_accounts ||--o{ notifications : "nhận"
~~~

## Cách đọc

PK là khóa chính, FK là khóa ngoại, UK đánh dấu UNIQUE riêng lẻ. Vòng tròn biểu thị tùy chọn, vạch đứng biểu thị một, chân quạ biểu thị nhiều. Nhãn trên đường nối là cột ở bảng con. Bảng ngoài nhóm chỉ hiện các khóa liên quan.

Mỗi bài có tối đa một tương tác thắng, một lượt trao trả đang chờ và một lượt hoàn tất nhờ các unique index có điều kiện. post_interactions.claim_id được sinh từ interaction_id khi có submitted_at. Hai liên kết từ claim_conversations tới post_interactions tương ứng claim và phản hồi cũ, mỗi hàng chỉ dùng một trong hai. notifications liên kết với một claim hoặc một yêu cầu trao trả. posts.public_subarea_id chỉ lưu vùng được phép công khai.

## [Tài khoản và đăng nhập](01-identity.mmd)

~~~mermaid
erDiagram
    identity_accounts {
        uuid account_id PK
        text email_normalized
        text password_hash
        timestamptz verified_at
        text role
        timestamptz moderation_until
        timestamptz created_at
    }
    identity_email_jobs {
        uuid event_id PK
        bytea token_digest FK, UK
        text encrypted_token
        text state
        int4 attempts
        timestamptz next_attempt_at
        uuid lease_id
        timestamptz lease_until
        text terminal_reason
    }
    identity_email_otp_windows {
        text purpose PK
        bytea email_digest PK
        timestamptz[] failures
        timestamptz locked_until
        timestamptz discard_after
    }
    identity_email_receipts {
        uuid request_id PK
        timestamptz received_at
    }
    identity_google_challenges {
        bytea token_digest PK
        bytea nonce_digest
        text purpose
        bytea session_digest
        timestamptz expires_at
        text google_subject
        text email_normalized
    }
    identity_google_links {
        uuid account_id PK, FK
        text google_subject
        timestamptz retired_at
    }
    identity_google_rate_windows {
        bytea rate_key PK
        int4 attempts
        timestamptz expires_at
    }
    identity_login_windows {
        text email_normalized PK
        timestamptz[] failures
        timestamptz locked_until
        timestamptz discard_after
    }
    identity_password_reset_jobs {
        uuid event_id PK
        bytea token_digest FK, UK
        text encrypted_token
        text state
        int4 attempts
        timestamptz next_attempt_at
        uuid lease_id
        timestamptz lease_until
        text terminal_reason
    }
    identity_password_reset_tokens {
        bytea token_digest PK
        uuid account_id FK
        timestamptz issued_at
        timestamptz expires_at
        timestamptz consumed_at
        timestamptz revoked_at
        bytea otp_digest
    }
    identity_password_reset_windows {
        text email_normalized PK
        timestamptz first_at
        timestamptz[] resent_at
        timestamptz discard_after
    }
    identity_resend_windows {
        text email_normalized PK
        timestamptz[] accepted_at
    }
    identity_sessions {
        bytea token_digest PK
        uuid account_id FK
        timestamptz issued_at
        timestamptz expires_at
        timestamptz revoked_at
        text auth_method
    }
    identity_verification_tokens {
        bytea token_digest PK
        uuid account_id FK
        timestamptz issued_at
        timestamptz expires_at
        timestamptz consumed_at
        bytea otp_digest
    }
    identity_verification_tokens ||--o| identity_email_jobs : "token_digest"
    identity_accounts ||--o| identity_google_links : "account_id"
    identity_password_reset_tokens ||--o| identity_password_reset_jobs : "token_digest"
    identity_accounts ||--o{ identity_password_reset_tokens : "account_id"
    identity_accounts ||--o{ identity_sessions : "account_id"
    identity_accounts ||--o{ identity_verification_tokens : "account_id"
~~~

## [Hồ sơ và ảnh](02-profile.mmd)

~~~mermaid
erDiagram
    password_change_mail_jobs {
        uuid event_id PK
        uuid account_id FK
        text state
        int4 attempts
        timestamptz next_attempt_at
        uuid lease_id
        timestamptz lease_until
    }
    password_change_windows {
        uuid account_id PK, FK
        timestamptz[] failures
        timestamptz locked_until
    }
    personal_profiles {
        uuid account_id PK, FK
        text display_name
        uuid avatar_upload_id FK
        uuid avatar_public_id UK
    }
    profile_audit {
        uuid event_id PK
        uuid actor_id
        text action
        uuid target_id
        timestamptz occurred_at
        text outcome
    }
    profile_uploads {
        uuid upload_id PK
        uuid account_id FK
        text idempotency_key
        text content_type
        int4 size_bytes
        text sha256
        jsonb form_fields
        timestamptz upload_expires_at
        timestamptz confirmation_expires_at
        text source_version
        text rendition_key UK
        text status
        text failure_code
        timestamptz cleaned_at
        timestamptz updated_at
        timestamptz next_attempt_at
        uuid lease_id
        timestamptz lease_until
        int4 attempts
    }
    identity_accounts {
        uuid account_id PK
    }
    identity_accounts ||--o{ password_change_mail_jobs : "account_id"
    identity_accounts ||--o| password_change_windows : "account_id"
    identity_accounts ||--o| personal_profiles : "account_id"
    profile_uploads |o--o| personal_profiles : "account_id, avatar_upload_id"
    identity_accounts ||--o{ profile_uploads : "account_id"
~~~

## [Soạn và đăng bài](03-posts.mmd)

Ở Found mới, ô **Mô tả** người nhặt nhập được lưu vào `private_note`. `description` là mô tả công khai và có thể rỗng. Với Lost, `description` là mô tả chính chủ dùng cho đối sánh. [Luồng dữ liệu và ràng buộc 034](034-post-descriptions.md)

~~~mermaid
erDiagram
    draft_photo_uploads {
        text upload_id PK
        uuid draft_id FK
        text idempotency_key
        text content_type
        int4 size_bytes
        text sha256
        jsonb form_fields
        timestamptz upload_expires_at
        timestamptz confirmation_expires_at
        text status
        text source_version
        text rendition_key
        text[] public_clues
        text failure_code
        timestamptz updated_at
        timestamptz next_attempt_at
        int4 attempts
        uuid lease_id
        timestamptz lease_until
        timestamptz cleaned_at
    }
    draft_text_reviews {
        uuid review_id PK
        uuid draft_id FK
        int4 revision
        text title_preview
        text description_preview
        text mode
        bool publishable
        int2 warning_count
        timestamptz reviewed_at
        text public_location_label_preview
    }
    draft_verification_questions {
        uuid draft_id PK, FK
        int2 position PK
        uuid question_id UK
        text text
    }
    geo_areas {
        text area_id PK
        text label
        text status
        text catalog_version
    }
    post_drafts {
        uuid draft_id PK
        uuid account_id FK
        text type
        text title
        text description
        text category_id
        timestamptz occurred_at
        text custody
        text private_note
        jsonb location
        text area_id FK
        text[] photo_ids
        int4 revision
        timestamptz updated_at
        text published_post_id FK, UK
        timestamptz occurred_until
        text public_location_label
        jsonb document_details
    }
    posts {
        text post_id PK
        text type
        text title
        text description
        text category_id
        text area_id
        timestamptz occurred_at
        timestamptz published_at
        text status
        text visibility
        text author_display_name
        text share_url
        text custody
        uuid author_account_id FK
        text private_note
        timestamptz first_claim_at
        bool verification_history_unresolved
        int8 verification_revision
        timestamptz occurred_until
        text public_location_label
        timestamptz chat_read_only_since
        timestamptz chat_history_before
        timestamptz lifecycle_changed_at
        text public_subarea_id
    }
    published_post_locations {
        text post_id PK, FK
        text post_type FK
        float8 latitude
        float8 longitude
        float8 radius_m
        text campus_version
    }
    published_post_photos {
        text post_id PK, FK
        text image_id UK
        int2 position PK
        text rendition_key
    }
    published_verification_questions {
        text post_id PK, FK
        int2 position PK
        uuid question_id UK
        text text
    }
    identity_accounts {
        uuid account_id PK
    }
    post_drafts ||--o{ draft_photo_uploads : "draft_id"
    post_drafts ||--o{ draft_text_reviews : "draft_id"
    post_drafts ||--o{ draft_verification_questions : "draft_id"
    geo_areas |o--o{ post_drafts : "area_id"
    identity_accounts ||--o{ post_drafts : "account_id"
    posts |o--o| post_drafts : "published_post_id"
    identity_accounts |o--o{ posts : "author_account_id"
    posts ||--o| published_post_locations : "post_id, post_type"
    posts ||--o{ published_post_photos : "post_id"
    posts ||--o{ published_verification_questions : "post_id"
~~~

## [Đối sánh và giấy tờ](04-matching.mmd)

SigLIP 2 đối sánh đồ vật thông thường theo tiêu đề và mô tả khi mở gợi ý. Luồng giấy tờ dùng các bảng xử lý và lưu gợi ý riêng trong sơ đồ dưới đây. [Đầu vào và cách tính điểm](034-post-descriptions.md#dữ-liệu-nào-đi-vào-phép-tính-điểm)

~~~mermaid
erDiagram
    dismissed_found_posts {
        uuid account_id PK, FK
        text found_post_id PK, FK
        text post_type FK
    }
    document_match_suggestions {
        text lost_post_id PK, FK
        text found_post_id PK, FK
        uuid lost_account_id FK
        int4 lost_revision
        int4 found_revision
        float8 score
        text evidence_level
        text[] matched_fields
        text[] conflicting_fields
        text matcher_version
        timestamptz updated_at
    }
    document_post_profiles {
        text post_id PK, FK
        uuid account_id FK
        int4 revision
        text category_id
        text post_type
        jsonb profiles_private
        text state
        timestamptz updated_at
    }
    document_processing_jobs {
        uuid job_id PK
        uuid account_id FK
        text upload_id FK
        text source_version
        text policy_version
        text status
        text rendition_key
        jsonb ocr_private
        text[] review_reasons
        int4 attempts
        timestamptz next_attempt_at
        uuid lease_id
        timestamptz lease_until
        timestamptz created_at
        timestamptz updated_at
    }
    post_match_outbox {
        uuid event_id PK
        text post_id FK
        int4 revision
        timestamptz created_at
        int4 attempts
        timestamptz next_attempt_at
        uuid lease_id
        timestamptz lease_until
        text delivery_status
    }
    identity_accounts {
        uuid account_id PK
    }
    posts {
        text post_id PK
        text type
    }
    draft_photo_uploads {
        text upload_id PK
    }
    identity_accounts ||--o{ dismissed_found_posts : "account_id"
    posts ||--o{ dismissed_found_posts : "found_post_id, post_type"
    identity_accounts ||--o{ document_match_suggestions : "lost_account_id"
    posts ||--o{ document_match_suggestions : "lost_post_id"
    posts ||--o{ document_match_suggestions : "found_post_id"
    identity_accounts ||--o{ document_post_profiles : "account_id"
    posts ||--o| document_post_profiles : "post_id"
    draft_photo_uploads ||--o{ document_processing_jobs : "upload_id"
    identity_accounts ||--o{ document_processing_jobs : "account_id"
    posts ||--o{ post_match_outbox : "post_id"
~~~

## [Yêu cầu nhận đồ và xác minh](05-claims.mmd)

~~~mermaid
erDiagram
    claim_verification_answers {
        text claim_id PK, FK
        text post_id FK
        uuid question_id PK, FK
        text answer
    }
    post_interaction_events {
        text event_id PK
        text interaction_kind FK
        text interaction_id FK
        text post_id FK
        text event_type
        timestamptz occurred_at
    }
    post_interactions {
        text interaction_kind PK
        text interaction_id PK
        text post_id FK
        text post_type FK
        uuid sender_account_id FK
        text status
        bool author_readable
        timestamptz submitted_at
        text claim_id
    }
    published_verification_questions {
        text post_id PK, FK
        int2 position PK
        uuid question_id UK
    }
    identity_accounts {
        uuid account_id PK
    }
    posts {
        text post_id PK
        text type
    }
    post_interactions ||--o{ claim_verification_answers : "claim_id, post_id"
    published_verification_questions ||--o{ claim_verification_answers : "post_id, question_id"
    post_interactions ||--o{ post_interaction_events : "interaction_kind, interaction_id, post_id"
    identity_accounts ||--o{ post_interactions : "sender_account_id"
    posts ||--o{ post_interactions : "post_id, post_type"
~~~

## [Hội thoại, trao trả và thông báo](06-returns.mmd)

~~~mermaid
erDiagram
    claim_conversations {
        text conversation_id PK
        text claim_id FK, UK
        text post_id FK
        timestamptz updated_at
        text response_id FK, UK
        text response_kind FK
        timestamptz match_cancelled_at
        uuid handover_first_agreed_by FK
        timestamptz handover_completed_at
    }
    conversation_messages {
        text message_id PK
        text conversation_id FK
        uuid sender_account_id FK
        text text
        timestamptz sent_at
    }
    notifications {
        text notification_id PK
        text event
        uuid recipient_account_id FK
        timestamptz created_at
        text post_id FK
        text claim_id FK
        text request_id FK
        int4 hours
    }
    post_returns {
        text request_id PK
        text post_id FK
        text interaction_kind FK
        text interaction_id FK
        uuid initiator_id FK
        uuid counterpart_id FK
        timestamptz started_at
        timestamptz finished_at
        text status
        bool initiator_consent
        bool counterpart_consent
    }
    identity_accounts {
        uuid account_id PK
    }
    post_interactions {
        text interaction_kind PK
        text interaction_id PK
        text post_id FK
        text claim_id
    }
    identity_accounts |o--o{ claim_conversations : "handover_first_agreed_by"
    post_interactions |o--o| claim_conversations : "claim_id, post_id"
    post_interactions |o--o| claim_conversations : "response_kind, response_id, post_id"
    claim_conversations ||--o{ conversation_messages : "conversation_id"
    identity_accounts ||--o{ conversation_messages : "sender_account_id"
    identity_accounts ||--o{ notifications : "recipient_account_id"
    post_interactions |o--o{ notifications : "claim_id, post_id"
    post_returns |o--o{ notifications : "request_id, post_id, recipient_account_id"
    identity_accounts ||--o{ post_returns : "initiator_id"
    identity_accounts ||--o{ post_returns : "counterpart_id"
    post_interactions ||--o{ post_returns : "interaction_kind, interaction_id, post_id"
~~~

## Đối chiếu khóa ngoại

| Bảng con | Cột | Bảng cha | Cột |
|---|---|---|---|
| claim_conversations | claim_id, post_id | post_interactions | claim_id, post_id |
| claim_conversations | handover_first_agreed_by | identity_accounts | account_id |
| claim_conversations | response_kind, response_id, post_id | post_interactions | interaction_kind, interaction_id, post_id |
| claim_verification_answers | claim_id, post_id | post_interactions | claim_id, post_id |
| claim_verification_answers | post_id, question_id | published_verification_questions | post_id, question_id |
| conversation_messages | conversation_id | claim_conversations | conversation_id |
| conversation_messages | sender_account_id | identity_accounts | account_id |
| dismissed_found_posts | account_id | identity_accounts | account_id |
| dismissed_found_posts | found_post_id, post_type | posts | post_id, type |
| document_match_suggestions | found_post_id | posts | post_id |
| document_match_suggestions | lost_account_id | identity_accounts | account_id |
| document_match_suggestions | lost_post_id | posts | post_id |
| document_post_profiles | account_id | identity_accounts | account_id |
| document_post_profiles | post_id | posts | post_id |
| document_processing_jobs | account_id | identity_accounts | account_id |
| document_processing_jobs | upload_id | draft_photo_uploads | upload_id |
| draft_photo_uploads | draft_id | post_drafts | draft_id |
| draft_text_reviews | draft_id | post_drafts | draft_id |
| draft_verification_questions | draft_id | post_drafts | draft_id |
| identity_email_jobs | token_digest | identity_verification_tokens | token_digest |
| identity_google_links | account_id | identity_accounts | account_id |
| identity_password_reset_jobs | token_digest | identity_password_reset_tokens | token_digest |
| identity_password_reset_tokens | account_id | identity_accounts | account_id |
| identity_sessions | account_id | identity_accounts | account_id |
| identity_verification_tokens | account_id | identity_accounts | account_id |
| notifications | claim_id, post_id | post_interactions | claim_id, post_id |
| notifications | recipient_account_id | identity_accounts | account_id |
| notifications | request_id, post_id, recipient_account_id | post_returns | request_id, post_id, counterpart_id |
| password_change_mail_jobs | account_id | identity_accounts | account_id |
| password_change_windows | account_id | identity_accounts | account_id |
| personal_profiles | account_id | identity_accounts | account_id |
| personal_profiles | account_id, avatar_upload_id | profile_uploads | account_id, upload_id |
| post_drafts | account_id | identity_accounts | account_id |
| post_drafts | area_id | geo_areas | area_id |
| post_drafts | published_post_id | posts | post_id |
| post_interaction_events | interaction_kind, interaction_id, post_id | post_interactions | interaction_kind, interaction_id, post_id |
| post_interactions | post_id, post_type | posts | post_id, type |
| post_interactions | sender_account_id | identity_accounts | account_id |
| post_match_outbox | post_id | posts | post_id |
| post_returns | counterpart_id | identity_accounts | account_id |
| post_returns | initiator_id | identity_accounts | account_id |
| post_returns | interaction_kind, interaction_id, post_id | post_interactions | interaction_kind, interaction_id, post_id |
| posts | author_account_id | identity_accounts | account_id |
| profile_uploads | account_id | identity_accounts | account_id |
| published_post_locations | post_id, post_type | posts | post_id, type |
| published_post_photos | post_id | posts | post_id |
| published_verification_questions | post_id | posts | post_id |
