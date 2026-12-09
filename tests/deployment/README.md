# Kiểm thử deployment staging

Chạy sau khi deploy đúng commit lên Render. Dùng Node.js 22 trở lên và đặt origin của staging từ thư mục gốc repo.

### Chạy trên GitHub Actions

Sau khi xác nhận SHA trong Render Deploys, mở **Actions → Staging → Run workflow**, chọn nhánh `staging/sprint-2` và đặt `deployment_checks` thành `public` hoặc `full`. Workflow kiểm URL từ biến `STAGING_CORE_HTTPS_ORIGIN` của môi trường `staging` hoặc URL Render mặc định trong workflow. Khi chạy `full`, đặt `LF_DEPLOYMENT_CONVERSATION_ID` và `LF_DEPLOYMENT_RESEND_FROM_EMAIL` trong Variables, và các mục `LF_DEPLOYMENT_*` còn lại trong Secrets của môi trường `staging`. Kết quả step cho biết từng phép kiểm đạt hay lỗi. Việc đối chiếu SHA trên Render thực hiện ở bước trước khi chạy workflow.

### Chạy từ máy local

```bash
export LF_PUBLIC_GATEWAY_ORIGIN='https://<service>.onrender.com'
npm run test:deployment -- --public
```

Chế độ `--public` kiểm TLS, `GET /ready` và đọc bảng tin qua Core. Để chạy toàn bộ, nạp cấu hình sau từ môi trường hoặc trình quản lý bí mật rồi chạy `npm run test:deployment`.

- `LF_DEPLOYMENT_SENDER_EMAIL`, `LF_DEPLOYMENT_SENDER_PASSWORD`, `LF_DEPLOYMENT_RECIPIENT_EMAIL` và `LF_DEPLOYMENT_RECIPIENT_PASSWORD` là thông tin của hai thành viên thử nghiệm đã xác thực.
- `LF_DEPLOYMENT_CONVERSATION_ID` là ID hội thoại thử nghiệm còn cho phép gửi tin nhắn của đúng hai thành viên. Có thể tạo một lần bằng luồng gửi và duyệt yêu cầu nhận đồ trong [runbook Render](../../docs/core-api/render-staging.md#4-diễn-tập-15-phút). Dùng lại hội thoại cho các lần chạy sau.
- `LF_DEPLOYMENT_MAILBOX_EMAIL` là địa chỉ hộp thư dành riêng cho test, gắn với tài khoản staging đã xác thực. Chạy tuần tự với hộp thư này và chờ các lượt gửi trước hoàn tất trước khi chạy lại.
- `LF_DEPLOYMENT_RESEND_FROM_EMAIL` khớp địa chỉ gửi của Worker. `LF_DEPLOYMENT_RESEND_API_KEY` là khóa của cùng nhóm Resend, có quyền gọi `GET /emails`. Lưu khóa ở môi trường chạy test. [Resend List Sent Emails](https://resend.com/docs/api-reference/emails/list-emails)

Core cần kết nối Supabase PostgreSQL và private Storage, đồng thời bật image worker. Email và thông báo tin mới cần tiến trình `dist/worker.js` kết nối cùng DB staging bằng role Worker, dùng cùng `LF_IDENTITY_OUTBOX_KEY` với Core và có `LF_RESEND_API_KEY`, `LF_RESEND_FROM_EMAIL`. Blueprint Render trong repo khai báo dịch vụ Core web. [Runbook Render](../../docs/core-api/render-staging.md)

- **PostgreSQL và Storage.** Tạo và đọc lại bản nháp Lost, tải ảnh tổng hợp lên bản nháp, xác nhận qua Core, chờ trạng thái `ready` rồi tải bản WebP đã xử lý.
- **Thông báo.** Gửi một tin trong hội thoại thử nghiệm, chờ Worker giao đúng một thông báo cho bên nhận, mở tin từ ID trong thông báo và kiểm hộp của bên gửi.
- **Resend.** Yêu cầu email đặt lại mật khẩu qua Core rồi tìm thư mới khớp người nhận, người gửi và tiêu đề trong Resend. Test đạt khi Resend ghi nhận giao thư đến máy chủ đích hoặc có tương tác sau giao. Muốn nghiệm thu thư hiển thị trong inbox, mở trực tiếp hộp thư thử nghiệm.

Mỗi lần chạy đầy đủ có thể để lại một bản nháp Lost riêng tư, một lượt upload, một tin nhắn thử, thông báo tương ứng và một yêu cầu đặt lại mật khẩu. Runner thu hồi các phiên nó đã mở và trả mã thoát khác 0 khi có bước lỗi. Ghi kết quả cùng SHA trên Render. Bài kiểm APK trên thiết bị hoặc emulator vẫn chạy qua [android-smoke.sh](mobile-connectivity/android-smoke.sh).

Nếu release có đổi schema, đối chiếu version trong `schema_migrations` của DB staging theo [runbook](../../docs/core-api/render-staging.md#1-chuẩn-bị-supabase). Kịch bản nâng cấp, chạy lặp, giữ dữ liệu và cấp quyền DB chạy riêng trong [integration](../integration/migration/check-post-return-migration.sh).
