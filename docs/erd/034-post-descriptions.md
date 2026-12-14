# Mô tả bài đăng và đối sánh ở migration 034

[ERD toàn hệ thống](README.md) · [ERD đăng bài](03-posts.mmd) · [ERD đối sánh](04-matching.mmd)

Màn hình đăng bài Found có một ô **Mô tả**. Ô này lưu vào `private_note`. Từ migration 034, bài Found mới có thể lưu `description = ''`, tức là không có mô tả công khai. Với Lost, `description` là mô tả người mất nhập và cả bài Lost được đọc theo quyền chính chủ.

## Từ bản nháp đến bài đã đăng

~~~mermaid
flowchart LR
    Form["Form đăng bài"] --> Draft["post_drafts · bản nháp chính chủ"]
    Draft -->|"Found · duyệt văn bản công khai"| Review["draft_text_reviews · bản xem trước"]
    Review -->|"title_preview và description_preview"| Post["posts · bài đã đăng"]
    Draft -->|"Found · sao chép private_note"| Post
    Draft -->|"Lost · sao chép title và description"| Post
    Post -->|"Found đang mở và hiển thị"| Feed["Bản tin · trường công khai"]
    Post -->|"Core kiểm quyền và che thông tin liên hệ"| Matcher["SigLIP 2 tự host · tiêu đề và mô tả"]
~~~

| Nơi lưu | Ý nghĩa |
|---|---|
| `post_drafts.title`, `post_drafts.description` | Tiêu đề và mô tả ở bản nháp. Với Found mới, mô tả công khai có thể rỗng. Với Lost, mô tả là nội dung chính người dùng nhập. |
| `post_drafts.private_note` | Mô tả riêng người nhặt nhập. Có thể là `NULL` và chỉ áp dụng cho Found. |
| `draft_text_reviews.title_preview`, `description_preview` | Văn bản đã qua duyệt công khai của một phiên bản nháp, được xác định bằng `draft_id` và `revision`. Khi mô tả công khai rỗng, bản xem trước có thể rỗng. |
| `posts.title`, `posts.description` | Văn bản đã đăng. Found lấy từ bản duyệt. Lost lấy từ nháp. |
| `posts.private_note` | Mô tả riêng của Found được sao chép khi đăng. API công khai chỉ trả các trường công khai. API chính chủ trả thêm `privateNote`. |
| `post_drafts.published_post_id` | Khóa ngoại tới `posts.post_id`, có ràng buộc duy nhất để truy ngược bài về bản nháp đã xuất bản. |

`description` trong `posts` và `post_drafts` vẫn là `text NOT NULL`. Hai ràng buộc `posts_description_check` và `post_drafts_description_check` cho phép 0–2.000 ký tự với Found và 1–2.000 ký tự với Lost. Core còn từ chối mô tả Lost chỉ gồm khoảng trắng.

## Migration 034 chuyển dữ liệu cũ thế nào?

Migration thay hai ràng buộc độ dài rồi đổi câu mặc định **“Bài báo nhặt đồ trong khuôn viên.”** thành chuỗi rỗng trong các bài Found, bản nháp Found và bản duyệt của các nháp đó. Điều kiện so khớp là toàn bộ trường sau khi `btrim`. Bài Lost, mô tả khác câu mặc định và nội dung `private_note` được giữ nguyên. Core cũng chuẩn hoá câu mặc định khi APK cũ gửi lại.

Migration giữ nguyên tên bảng, tên cột và các khóa ngoại. [Migration SQL](../../db/migrations/034_found_public_description.sql) · [Luồng duyệt văn bản](../../apps/core/src/modules/posts/drafts.ts)

## Dữ liệu nào đi vào phép tính điểm?

| Đầu vào | Nội dung Core dùng |
|---|---|
| Bài Lost | `posts.title` + `posts.description`. |
| Bài Found | `posts.title` + `posts.private_note` nếu có nội dung. Với bài cũ không có mô tả riêng, Core dùng `posts.description` có nội dung. Nếu cả hai đều rỗng, Core dùng tiêu đề. |

Core che các mẫu thông tin liên hệ trước khi gửi văn bản tới SigLIP 2 tự host. Ảnh, thời gian và vị trí không nằm trong đầu vào tính cosine. Danh mục và trạng thái giúp Core chọn ứng viên trước khi chấm. Khi chủ bài mở gợi ý, Core chấm tối đa 200 bài Found đủ điều kiện, lọc theo ngưỡng cấu hình và trả tối đa 5 bài. Staging dùng ngưỡng **0,88**. Điểm SigLIP 2 được tính khi đọc gợi ý. Bảng `document_match_suggestions` lưu kết quả của luồng giấy tờ riêng. [Mã đối sánh](../../apps/core/src/modules/matching/semantic-suggestions.ts) · [Điều kiện chọn ứng viên](../../apps/core/src/modules/matching/suggestion-posts.ts)

## Kiểm tra bằng SQL chỉ đọc

Câu truy vấn xác nhận migration và đếm dấu vết của câu mặc định. Kết quả mong đợi là `migration_034 = true` và ba bộ đếm bằng 0. Truy vấn chỉ trả số liệu tổng hợp.

~~~sql
BEGIN READ ONLY;

SELECT
    EXISTS (
        SELECT 1 FROM public.schema_migrations
        WHERE version = '034_found_public_description'
    ) AS migration_034,
    (
        SELECT count(*) FROM public.posts
        WHERE type = 'found'
          AND btrim(description) = 'Bài báo nhặt đồ trong khuôn viên.'
    ) AS found_posts_with_placeholder,
    (
        SELECT count(*) FROM public.post_drafts
        WHERE type = 'found'
          AND btrim(description) = 'Bài báo nhặt đồ trong khuôn viên.'
    ) AS found_drafts_with_placeholder,
    (
        SELECT count(*) FROM public.draft_text_reviews review
        JOIN public.post_drafts draft USING (draft_id)
        WHERE draft.type = 'found'
          AND btrim(review.description_preview) = 'Bài báo nhặt đồ trong khuôn viên.'
    ) AS found_reviews_with_placeholder;

COMMIT;
~~~
