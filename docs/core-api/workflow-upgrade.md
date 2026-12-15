# Nâng cấp luồng nhận đồ và trao trả

Bản này dùng migration đến `038_conversation_handover`. Core cũ không tương thích với quyền ghi sau nâng cấp. Không triển khai hai phiên bản Core cùng lúc.

[Migration 037](../../db/migrations/037_lost_expiry_match_notifications.sql) bổ sung hạn tìm đồ và thông báo gợi ý. [Migration 038](../../db/migrations/038_conversation_handover.sql) lưu trạng thái trao trả qua hội thoại. Sau khi hoàn thành bước sao lưu và nâng cấp 036 nếu cần, tiếp tục chạy `db/init-local.sql` theo [hướng dẫn triển khai](render-staging.md) và kiểm tra phiên bản 038 trong `schema_migrations`.

## Kiểm thử trước khi triển khai

Từ gốc repo, cài dependency theo README. Dùng Node.js 22.18 trở lên, Docker và OpenSSL.

```sh
npm run check:clients
node --test tests/unit/*/*.mjs
npm run test:workflow
```

Lệnh cuối build Core, tạo container PostgreSQL 17 trên cổng loopback ngẫu nhiên, nạp schema đến 030 với dữ liệu giả, nâng cấp qua 032, kiểm tra dữ liệu lỗi và rollback 033, sau đó thử 035 và kiểm tra 036 từ chối bản sao thiếu hoặc sai dữ liệu. Bài thử chạy lại init sau 038 và kiểm tra cấp quyền, xác nhận ảnh đại diện và ảnh nháp với kho tệp mô phỏng. Các bài thử dùng Fastify và role thực của PostgreSQL. Container được dừng sau khi chạy. Không cần kết nối Supabase. Fixture có một lượt chờ cũ, một tác vụ giấy tờ mới và một quyết định cũ được giữ lại, nên báo cáo cuối có thể khác 0.

## Thay đổi ở 033

[ERD sau nâng cấp](../erd/README.md) có 41 bảng public gồm cả schema_migrations. Các view không tính vào số này. Trước 036, bản khởi tạo sạch có thêm 8 bảng ngoài public. Staging có 15 bảng ngoài public sau 035 trong hai schema ứng dụng. Không công khai hai schema phụ qua Supabase Data API.

| Nguồn ở 032 | Đích ở 033 |
|---|---|
| claim_submissions | post_interactions.submitted_at giữ nguyên độ chính xác thời gian. claim_id do PostgreSQL sinh từ interaction_id khi có submitted_at. Tương tác cũ chưa có lần gửi vẫn giữ NULL. |
| published_post_search_areas | posts.public_subarea_id chỉ nhận vùng đã công khai. Không sao chép tọa độ riêng. Cập nhật mọi script nạp vùng bên ngoài Core để ghi cột này theo post_id của Found. |
| claim_notifications và return_reminders | notifications giữ nguyên ID, người nhận và thời điểm. Câu lệnh đọc phải đặt app.notification_recipient trong cùng transaction. Hai loại FK ràng buộc với claim hoặc yêu cầu trao trả. |
| media_members, media_sessions, media_uploads | media_fixture, đã gỡ ở 036. |
| activity_notification_outbox, message_notifications, message_reports, return_dispute_reports, finder_response_details | lf_archive, giữ dữ liệu, không cấp quyền truy cập cho ứng dụng. Các khóa ngoại lịch sử vẫn tồn tại. |

Đảm bảo role migration có quyền tạo schema và sở hữu các bảng cũ. Kiểm kê dịch vụ ngoài repo, báo cáo và câu SQL tùy chỉnh trước khi chuyển đổi. Hai tên schema mới phải còn trống và chưa tồn tại. Dự trù thời gian khóa và dung lượng ghi lại post_interactions, tạo index, sao chép thông báo và so sánh tập dữ liệu. Không chạy migration 033 riêng ngoài giao dịch.

Nếu có thông báo thiếu claim, ID thông báo trùng giữa hai nguồn hoặc lời nhắc sai người nhận, migration từ chối nâng cấp. Xác minh nguồn dữ liệu trước khi xử lý, không xóa hàng để ép nâng cấp. Bốn bảng nguồn được gộp sẽ bị bỏ sau khi đối chiếu trong cùng giao dịch. Cần sao lưu đủ ba schema sau triển khai. Sau commit, lf_archive không thay thế bản sao lưu trước nâng cấp.

## Nâng cấp riêng từ 034 lên 035

Kiểm tra đúng bản Core và worker. Dừng nếu còn dịch vụ cần push UC10, còn thiết bị đăng ký, công việc gửi chưa hoàn tất hoặc tương tác đang được giữ. Kiểm tra cả cron, truy vấn theo lịch, trigger và các hàm gọi bằng SQL. Sao lưu và thử khôi phục cả ba schema ứng dụng. Giữ DDL, quyền truy cập và bản ghi migration cùng bản sao.

[035](../../db/migrations/035_cleanup_staging_schema.sql) chỉ xử lý bộ 5 bảng và 6 cột UC10 đầy đủ. Bản cài sạch chỉ ghi thêm phiên bản. Trên staging, ba hàm cũ `finish_post_return`, `queue_return_activity_push`, `return_push_target` cùng trigger push bị gỡ. Không chạy lại worker UC10 với schema mới. Hàm `deliver_return_reminders` và các trigger kiểm tra trạng thái trao trả vẫn hoạt động.

Khi nâng cấp riêng, dùng giao dịch có khóa advisory 141501, kiểm tra ledger ở 034, chạy SQL 035 và ghi `035_cleanup_staging_schema` vào `public.schema_migrations` trong cùng giao dịch. Đối chiếu dữ liệu trước commit bằng cách ghép `lf_archive.uc10_interactions` theo cặp khóa tương tác và `lf_archive.uc10_returns` theo mã yêu cầu. Kiểm tra 5 bảng chuyển schema trước khi sao lưu cho bước 036. Không cần đổi mật khẩu role khi áp riêng 035.

## Nâng cấp từ 035 lên 036

Bản cài mới không có dữ liệu lịch sử chạy thẳng `db/init-local.sql`. Khi nâng từ phiên bản cũ có dữ liệu, dừng ở 035 để sao lưu cả hai schema phụ. Xác nhận không còn tiến trình dùng media thử nghiệm, bao gồm cả môi trường Render. Kiểm tra quyền, hàm, trigger, cron, publication và dịch vụ truy vấn trực tiếp. Core dùng tài khoản thật cho cả ảnh đại diện và ảnh nháp.

1. Tạo bản sao PostgreSQL định dạng custom ngoài repo và xuất role không kèm mật khẩu. Bảo vệ thư mục bằng quyền riêng, kiểm tra SHA-256. Sao lưu file Storage riêng nếu cần. Giữ cả `public` cùng thời điểm vì bảng lưu trữ có khóa ngoại trỏ về đó.
2. Khôi phục vào PostgreSQL 17 cô lập. Tạo các role cần thiết, nạp `public` trước, sau đó nạp `lf_archive` và `media_fixture` kèm DDL, quyền, dữ liệu và ràng buộc. Kiểm tra dữ liệu từng bảng. Lấy dấu kiểm tra từ **bản đã khôi phục**, giữ kết nối staging riêng.
3. Chạy thử lệnh nâng cấp trên bản sao, đối chiếu dữ liệu và thử khôi phục hai schema phụ trên bản sao khác. Chạy lại cùng lệnh trên staging với cùng dấu kiểm tra. Các biến kết nối dưới đây trỏ đến hai database khác nhau. Dùng cấu hình libpq an toàn, không ghi mật khẩu vào lịch sử lệnh.

```bash
set -euo pipefail
digest=$(psql -XqAt -v ON_ERROR_STOP=1 -d "$RESTORED_DB" -f db/archive-036.sql \
  -c 'SELECT pg_temp.archive_036_sha256()')
psql -X -v ON_ERROR_STOP=1 -d "$TARGET_DB" -v archive_036_sha256="$digest" \
  --single-transaction -c "SET LOCAL lock_timeout='4s'" \
  -c 'SELECT pg_advisory_xact_lock(141501)' -f db/apply-036.sql
psql -X -v ON_ERROR_STOP=1 -d "$TARGET_DB" -f db/check-workflow.sql
```

036 khóa các bảng nguồn, so sánh SHA-256 trên từng dòng theo thứ tự ổn định và dùng `RESTRICT`. Nếu có dữ liệu nhưng dấu kiểm tra thiếu hoặc sai, giao dịch dừng. Khi có thay đổi, tạo và thử lại bản sao mới. Sau commit, kiểm tra 41 bảng, 306 cột, 47 khóa ngoại, hai schema phụ đã biến mất và dữ liệu giữ lại khớp ngoại trừ phiên bản mới. Nếu cần tra cứu lịch sử, khôi phục bản sao 035 vào môi trường riêng. Không ghi đè dữ liệu phát sinh sau nâng cấp.

## Thứ tự triển khai

1. Kiểm thử trên bản sao dữ liệu. Đo thời gian khóa khi cập nhật hàng đợi và tạo index. Ghi nhận phiên bản Core, worker, APK và danh sách migration. Xác nhận bản sao lưu có thể phục hồi.
2. Tạm dừng lưu lượng ghi, Core cũ, worker và các tiến trình chạy nền. Chụp điểm khôi phục cuối cùng trước khi nâng cấp. Kiểm tra đúng project, database và role theo [hướng dẫn staging](render-staging.md). Không dùng mật khẩu thử nghiệm cho staging.
3. Dùng đúng các biến môi trường của runbook. Chạy `psql -X -v ON_ERROR_STOP=1 -f db/init-local.sql` với role quản lý migration. Script đặt lại mật khẩu cho các role theo biến môi trường, vì vậy phải dùng đúng giá trị đang cấu hình. Tiếp tục các bước giới hạn Data API và cấp quyền worker ảnh trong runbook.
4. Chạy `psql -X -v ON_ERROR_STOP=1 -f db/check-workflow.sql`. Nếu báo lỗi, giữ dịch vụ ở chế độ bảo trì và đối chiếu dữ liệu. Không sửa trực tiếp trạng thái từng bảng để vượt kiểm tra.
5. Chạy Core và worker mới. Kiểm tra `/ready` trả 200. Mở lại lưu lượng sau khi kiểm tra hai tài khoản. Phát hành Mobile sau Core. Các bản Mobile cũ dùng PUT handover-agreement vẫn gọi được API, nhưng chưa hiển thị đầy đủ thông báo kết quả và hạn xác nhận.
6. Dùng hai bài thử để kiểm tra lần lượt thao tác từ chat sang bài đăng và chiều ngược lại. Xác minh thông báo đến đúng bên, bài tạm ẩn khi chờ, xác nhận hoàn tất chuyển chat sang chỉ đọc, hủy yêu cầu giữ cặp và hủy cặp mở lại bài. Dùng một tài khoản khác kiểm tra cách ly.

## Quy tắc dữ liệu

- Lần xác nhận đầu tiên tạo một hàng pending trong post_returns. Khi đủ hai xác nhận, hàng chuyển confirmed và bài chuyển returned. Một bài có tối đa một yêu cầu chờ và một lần hoàn tất. Kiểm tra trạng thái chờ diễn ra lúc commit. Mọi thao tác ghi phải khóa bài trước khi đọc lại yêu cầu.
- Hạn xác nhận là 72 giờ. Sau hạn vẫn có thể hủy song phương hoặc hủy ghép cặp. Mốc 7 ngày chỉ đánh dấu cần xem xét. Khi đóng bài vì lý do khác trong lúc có cặp, người dùng được cảnh báo rằng không thể mở lại.
- Lượt đồng ý cũ trên bài mở được cấp lại 72 giờ từ lúc chuyển đổi. Không suy diễn thời điểm xác nhận từ tin nhắn cuối. Cột handover_first_agreed_by cũ chỉ lưu lịch sử. Cặp đã hoàn tất trong chat trước 031 vẫn nhắn được. Không dùng trường handoverCompleted để quyết định quyền gửi, hãy đọc mode.
- Thông báo newClaim và claimDecision được ghi cùng giao dịch nghiệp vụ. Migration chuyển newClaim hợp lệ còn chờ sang hộp thư. Quyết định cũ được lưu trong bản sao ngoài database từ 036, tránh gửi lại hàng loạt. Chỉ tạo việc matching cho giấy tờ. Công việc đồ thường từng xếp hàng được đánh dấu skipped.
- Không xóa bảng báo cáo, phản hồi cũ hoặc dữ liệu vị trí. Trước khi loại bỏ cần đối chiếu nghiệp vụ lưu lịch sử, phụ thuộc ngoài Core và dữ liệu thực. Vị trí tìm kiếm công khai vẫn yêu cầu nguồn cấp vùng được phép công khai riêng.

## Theo dõi và khôi phục

Chạy lại db/check-workflow.sql bằng role quản lý khi kiểm tra hệ thống. Báo cáo chỉ trả số liệu tổng hợp.

| Dấu hiệu | Cách xử lý |
| --- | --- |
| expired hoặc needs_review tăng | Kiểm tra luồng xác nhận và hủy. Hết hạn không tự động khẳng định đã trao trả. |
| due tăng qua nhiều lần kiểm tra | Kiểm tra cấu hình matcher, nguồn giấy tờ và worker. Nếu matcher bị tắt, việc giấy tờ vẫn chờ để tiếp tục sau này. |
| expired_leases hoặc failed tăng | Kiểm tra tình trạng dịch vụ và lịch thử lại trước khi chạy lại job. |
| unavailable_source khác 0 | Đối chiếu bài đóng, ẩn, đang chờ trao trả hoặc sai revision. Không xóa hàng loạt vì một bài có thể mở lại. |

Web kiểm tra nhắc việc khi bắt đầu và mỗi phút khi đang chạy. Worker riêng kiểm tra mỗi 30 giây. Khóa duy nhất theo yêu cầu và mốc giờ ngăn trùng. Duy trì worker độc lập nếu cần nhắc đúng giờ khi web ngủ. Chỉ nhắc yêu cầu còn chờ và chưa quá 72 giờ. Worker riêng vẫn cần thiết để gửi email.

Nếu init lỗi trước commit, PostgreSQL rollback cả đợt migration. Kiểm tra ledger trước khi khởi động lại phiên bản cũ. Nếu đã commit nhưng chưa mở ghi, phục hồi điểm sao lưu và chạy lại Core cùng worker tương ứng. Nếu đã nhận dữ liệu mới, dừng ghi, sao lưu trạng thái hiện tại và ưu tiên bản sửa tiến tới. Chỉ phục hồi bản cũ sau khi đã có phương án đối chiếu và giữ các giao dịch mới. Không xóa dòng ledger để chạy lại migration.
