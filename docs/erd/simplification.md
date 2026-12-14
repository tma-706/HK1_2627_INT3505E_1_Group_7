# Đề xuất tinh gọn ERD sau 032

Các con số tính trên bảng vật lý trong schema public, gồm schema_migrations. Đây là đánh giá trước refactor. Phương án 41 bảng đã được triển khai trong [migration 033](../../db/migrations/033_compact_workflow.sql). Migration 036 đã đưa toàn bộ lịch sử ra ngoài database và loại bỏ hai schema phụ. Xem [ERD hiện tại](README.md). Chuyển bảng sang schema lưu trữ chỉ giảm số bảng trong public, không giảm tổng số bảng vật lý của PostgreSQL.

| Phạm vi | Bảng trong public | Điều kiện |
|---|---:|---|
| Bản 032 | 52 | 031 đổi cách ghi trao trả, 032 đổi cách giao thông báo |
| Bỏ fixture media | 49 | Không còn môi trường nào cần LF_MEDIA_LEGACY_FIXTURES |
| Đưa 5 bảng cũ ra khỏi luồng vận hành | 44 | Kiểm tra dữ liệu, phụ thuộc và nhu cầu lưu lịch sử |
| Gộp bản ghi gửi claim | 43 | Đối chiếu dữ liệu và chuyển FK |
| Gộp vùng tìm kiếm công khai | 42 | Tối đa một vùng công khai trên mỗi bài |
| Gộp hai nguồn thông báo | 41 | Thống nhất quyền đọc, cách tạo và chống trùng |
| Tùy chọn gộp token và job email | 39 | Chỉ khi sẵn sàng kiểm thử lại toàn bộ xác thực |

## 8 bảng cần kiểm tra trước khi loại khỏi public

| Bảng | Cơ sở và điều kiện |
|---|---|
| media_members | Thành viên giả lập trong nhánh media cũ. Kiểm tra liên kết với dữ liệu tài khoản trước khi lưu trữ. |
| media_sessions | Phiên cho nhánh fixture. Không chuyển token giả lập thành phiên người dùng. |
| media_uploads | Chỉ do route fixture dùng. Kiểm kê object còn được tham chiếu trước khi ngừng. |
| message_reports | Báo cáo tin nhắn nằm ngoài phạm vi hiện tại. Giữ lịch sử theo yêu cầu lưu trữ. |
| return_dispute_reports | Tranh chấp ngoài phạm vi. Không loại hồ sơ còn cần đối soát. |
| message_notifications | Core đọc tin nhắn qua conversation_messages. Kiểm tra consumer ngoài repo và dữ liệu chưa đọc. |
| activity_notification_outbox | 032 đã thu hồi INSERT của core_identity. Kiểm tra newClaim chưa chuyển, sự kiện cũ và dịch vụ ngoài. Sửa db/check-workflow.sql cùng runbook khi bỏ. |
| finder_response_details | Không thấy Core tạo chi tiết phản hồi. Kiểm kê interaction_kind=response, response_id, lịch sử và client cũ. Bỏ bảng không đồng nghĩa được xóa các tương tác hoặc hội thoại đó. |

Ba bảng media phụ thuộc nhau. Nếu bỏ, cần tách fixture khỏi init-local.sql, cấu hình core_media, route và kiểm tra /ready. Không sửa migration đã chạy. Kiểm thử cả khởi tạo mới và chạy lại init vì script hiện cấp quyền media ở mỗi lần chạy.

## 6 bảng có thể thu về 3

| Nguồn | Đích | Điều kiện thiết kế |
|---|---|---|
| post_interactions + claim_submissions | post_interactions | Dùng interaction_id làm claimId với kind=claim. Chuyển created_at sang submitted_at. Kiểm tra các tương tác lịch sử thiếu submission, không tự đặt thời điểm. Duy trì FK ghép đúng kind, ID và bài cho câu trả lời, chat, thông báo. Giữ unique index một người thắng. |
| posts + published_post_search_areas | posts | Bổ sung public_subarea_id nullable chỉ cho Found. NULL nghĩa là không tham gia lọc bán kính. Giữ quyền đọc theo cột, kiểm tra view, API và cơ chế chọn vùng. Không suy ra vùng công khai từ tọa độ riêng. Nếu cần nhiều vùng mỗi bài thì giữ bảng riêng. |
| claim_notifications + return_reminders | notifications | Giữ notification_id và phân trang. Dùng claim_id hoặc request_id có FK, CHECK theo event và unique index riêng cho từng loại. Giữ quyền người nhận và mốc 24/48 giờ. Không dùng resource_id tự do mất FK. Cập nhật hàm deliver_return_reminders, /ready và kiểm tra quyền. |

## 4 bảng xác thực có thể gộp sau

- identity_verification_tokens + identity_password_reset_tokens thành identity_action_tokens có purpose. Giữ các hạn 15, 30 và 10 phút, quyền thu hồi và nguyên tắc sử dụng một lần. Không cho token của mục đích này dùng sang mục đích khác.
- identity_email_jobs + identity_password_reset_jobs thành identity_action_mail_jobs. Chuyển sau khi hợp nhất token để giữ FK thật. Giữ lease, retry và việc xóa token mã hóa khi kết thúc. Không trộn password_change_mail_jobs vì loại thư này không mang token.

## 34 bảng giữ độc lập

| Nhóm | Bảng | Lý do |
|---|---|---|
| Tài khoản | identity_accounts, identity_sessions, identity_google_links, identity_google_challenges, identity_email_receipts | Tài khoản, phiên, liên kết Google và biên nhận có vòng đời riêng. Core vẫn tra biên nhận theo request_id. |
| Giới hạn thao tác | identity_email_otp_windows, identity_login_windows, identity_google_rate_windows, identity_password_reset_windows, identity_resend_windows, password_change_windows | Khác khóa định danh, loại bộ đếm, thời hạn và cách khóa. Dùng chung code khi phù hợp. |
| Hồ sơ | personal_profiles, profile_uploads, profile_audit, password_change_mail_jobs | Tách dữ liệu hiển thị, xử lý ảnh, nhật ký và thư thông báo. |
| Đăng bài | geo_areas, post_drafts, draft_photo_uploads, draft_text_reviews, draft_verification_questions, published_post_locations, published_post_photos, published_verification_questions | Giữ bản nháp, dữ liệu riêng và nội dung đã công bố độc lập. geo_areas là đích FK. |
| Gợi ý | dismissed_found_posts, document_processing_jobs, document_post_profiles, document_match_suggestions, post_match_outbox | Lưu lựa chọn cá nhân, OCR, kết quả và hàng đợi có retry. post_match_outbox vẫn có worker. |
| Nhận đồ | claim_verification_answers, post_interaction_events, claim_conversations, conversation_messages, post_returns | Câu trả lời, lịch sử, hạn mức gửi, chat và từng lần trao trả khác vòng đời. |
| Kỹ thuật | schema_migrations | Dùng để nâng cấp có kiểm soát. |

## Tiêu chí quyết định

Đối chiếu với dữ liệu triển khai và các tiến trình ngoài repo trước khi chuyển hoặc bỏ bảng. Chạy thử trên bản sao, so số hàng, khóa ngoại, quyền và kết quả API trước/sau. Kiểm tra các luồng submit, approve, hết hạn, hủy, mở lại, phân trang, lọc bán kính và gửi trùng. So sánh EXPLAIN (ANALYZE, BUFFERS) của truy vấn đọc và độ trễ thực tế. Số bảng giảm không chứng minh hiệu năng tăng.
