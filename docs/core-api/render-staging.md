# Android trên Render và Supabase

M1 dùng hai phiên Core độc lập để đọc cùng bài Found. M2 dùng tài khoản người nhận gửi claim, tài khoản người nhặt duyệt, rồi hai bên nhắn tin qua REST v1. Supabase lưu dữ liệu PostgreSQL. APK chỉ cần URL HTTPS của Core.

**Trước khi chạy SQL trên database hiện hữu**, thực hiện [quy trình nâng cấp 031–038](workflow-upgrade.md) để sao lưu và dừng các tiến trình ghi cũ. Core cũ mất quyền ghi outbox và cột trao trả cũ sau khi nâng cấp.

## 1. Chuẩn bị Supabase

Mở project Supabase hiện tại của dịch vụ Render. Trong Dashboard, tắt **Enable Data API** và tắt **Automatically expose new tables** nếu có. Trong **Database Settings**, bật SSL enforcement và tải chứng chỉ CA. Trong **Connect → Session pooler**, lấy đúng hostname, project ref và cổng 5432. Username kết nối có dạng `<role>.<project-ref>`, còn `current_user` trong PostgreSQL trả tên role gốc. [Cấu hình Data API](https://supabase.com/docs/guides/api/securing-your-api) · [Session pooler](https://supabase.com/docs/guides/database/connecting-to-postgres) · [Kiểm chứng TLS qua psql](https://supabase.com/docs/guides/database/psql)

Nếu đang ở 035, áp dụng [quy trình 036](workflow-upgrade.md#nâng-cấp-từ-035-lên-036) trước. Không bật lại chế độ media thử nghiệm trên bản Core cũ.

Chạy từ gốc repo bằng Bash với Node.js 22, `psql` và `jq`. Lưu CA vào `.local/supabase-ca.pem`. Dùng mật khẩu riêng từ trình quản lý mật khẩu cho từng role. Tài khoản quản trị chỉ dùng để migrate và tạo dữ liệu thử nghiệm.

```bash
export SUPABASE_PROJECT_REF='<project-ref>'
export PGHOST='<session-pooler-host-from-connect>'
export PGPORT=5432 PGDATABASE=postgres PGSSLMODE=verify-full PGCONNECT_TIMEOUT=15
export PGSSLROOTCERT="$PWD/.local/supabase-ca.pem"
export PGUSER="postgres.$SUPABASE_PROJECT_REF"
for secret in PGPASSWORD CORE_DB_PASSWORD IDENTITY_DB_PASSWORD IDENTITY_WORKER_DB_PASSWORD; do
  read -rsp "$secret " staging_secret
  printf '\n'
  export "$secret=$staging_secret"
done
unset staging_secret

psql -X -v ON_ERROR_STOP=1 -c '\conninfo'
psql -X --file db/init-local.sql
psql -X --file infra/render/restrict-data-api.sql
psql -X --file db/check-workflow.sql
psql -X -c 'SELECT version FROM public.schema_migrations ORDER BY version;'
```

Checkout này áp dụng migration 001–022, 024–038. Migration `030_dismissed_found_posts` lưu các bài Found đã xoá khỏi Gợi ý và Bản tin theo tài khoản. Migration `029_document_processing_matching` dùng khóa ledger riêng và giữ nguyên các bản ghi lịch sử. Migration 020 bổ sung yêu cầu trao trả, báo cáo tranh chấp và lịch nhắc. Migration 022 chuyển tài khoản quản trị cũ thành thành viên và bỏ hai bảng cấp quyền quản trị. Có thể chạy lại để áp grant với cùng cấu hình. Kiểm tra quyền bằng hai phiên riêng. `\conninfo` cho thấy hostname, cổng và TLS. Lệnh `test` xác nhận role PostgreSQL của từng kết nối. Reader đọc được cột bảng tin và không có cột đọc tài khoản. Identity đọc được bảng tài khoản và phiên.

```bash
(
  set -e
  export PGUSER="core_reader.$SUPABASE_PROJECT_REF" PGPASSWORD="$CORE_DB_PASSWORD"
  psql -X -v ON_ERROR_STOP=1 -c '\conninfo' -c 'SELECT current_user, current_database();' \
    -c 'SELECT post_id, title FROM public.posts LIMIT 1;'
  test "$(psql -XAt -c "SELECT current_user = 'core_reader' AND current_database() = 'postgres'
    AND NOT has_any_column_privilege('public.identity_accounts', 'SELECT')
    AND NOT has_any_column_privilege('public.claim_conversations', 'SELECT');")" = t
)
(
  set -e
  export PGUSER="core_identity.$SUPABASE_PROJECT_REF" PGPASSWORD="$IDENTITY_DB_PASSWORD"
  psql -X -v ON_ERROR_STOP=1 -c '\conninfo' -c 'SELECT current_user, current_database();' \
    -c 'SELECT account_id FROM public.identity_accounts LIMIT 0;' \
    -c 'SELECT account_id FROM public.identity_sessions LIMIT 0;' \
    -c 'SELECT conversation_id FROM public.claim_conversations LIMIT 0;'
  test "$(psql -XAt -c "SELECT current_user = 'core_identity' AND current_database() = 'postgres';")" = t
)
psql -X -v ON_ERROR_STOP=1 -c "
  SELECT r AS data_api_role, t AS private_table
  FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) r
  CROSS JOIN unnest(ARRAY['public.identity_accounts', 'public.identity_sessions',
    'public.claim_verification_answers', 'public.claim_conversations', 'public.conversation_messages',
    'public.notifications', 'public.post_returns', 'public.post_interactions', 'public.dismissed_found_posts']) t
  WHERE has_any_column_privilege(r, t, 'SELECT,INSERT,UPDATE,REFERENCES')
     OR has_table_privilege(r, t, 'DELETE,TRUNCATE,TRIGGER');"
```

Truy vấn cuối phải trả 0 dòng. Giữ Data API ở trạng thái tắt trong Dashboard.

## 2. Khởi chạy Core trên Render

Dùng dịch vụ Render hiện tại và chọn revision bàn giao có [render.yaml](../../render.yaml). Với Render CLI đã đăng nhập, chạy `render blueprints validate render.yaml` để kiểm tra cấu hình theo workspace trước khi triển khai. Blueprint chọn Docker, gói Free, vùng Singapore, build context tại gốc repo, Dockerfile `apps/core/Dockerfile` và health check `/ready`. Chọn đúng commit trong **Deploys** và ghi lại SHA. Core dùng `PORT` và `RENDER_EXTERNAL_URL` mặc định của Render. Nếu có domain riêng, đặt `LF_PUBLIC_GATEWAY_ORIGIN` bằng HTTPS origin của domain. [Blueprint](https://render.com/docs/blueprint-spec) · [Biến môi trường mặc định](https://render.com/docs/environment-variables)

Điền cấu hình trên Render.

- `PGHOST`, `PGPORT=5432`, `PGDATABASE=postgres` theo kết nối Session pooler.
- `PGUSER=core_reader.<project-ref>`, `PGPASSWORD` lấy từ `CORE_DB_PASSWORD`.
- `LF_IDENTITY_DB_USER=core_identity.<project-ref>`, `LF_IDENTITY_DB_PASSWORD` lấy từ `IDENTITY_DB_PASSWORD`.
- `LF_PG_TLS_CA_PEM` nhận nội dung PEM đã tải. Core xác thực chứng chỉ và hostname cho cả hai pool.
- Blueprint tạo `LF_CURSOR_SECRET`. Tạo `LF_IDENTITY_OUTBOX_KEY` bằng `node -p "require('node:crypto').randomBytes(32).toString('hex')"` và giữ nguyên giữa các lần restart.

### Ảnh staging

Xác nhận gói Free của đúng dịch vụ Render và project Supabase trước khi thay đổi. Ghi SHA và ID của lần deploy Render hiện hành, lưu APK cũ cùng SHA-256, version code, application ID và fingerprint chứng chỉ ký để đối chiếu khi cần rollback.

Trong **Storage**, kiểm bucket private hiện hữu. Đặt giới hạn bucket 10.000.000 byte và cho phép `image/jpeg`, `image/png`, `image/webp`. Giữ quyền đọc và ghi của bucket cho Core, không cấp quyền truy cập qua các role client. Kiểm cấu hình bucket và chính sách Storage trước khi thử tải ảnh. [Bucket private](https://supabase.com/docs/guides/storage/buckets/fundamentals)

Trong phiên psql quản trị từ bước 1, cấp role chỉ xử lý ảnh sau khi đã áp các migration ở bước 1.

```bash
read -rsp 'Image worker database password: ' LF_IMAGE_WORKER_DB_PASSWORD
printf '\n'
export LF_IMAGE_WORKER_DB_PASSWORD
psql -X --file infra/render/grant-image-worker.sql
unset LF_IMAGE_WORKER_DB_PASSWORD
```

Trong Render, đặt `LF_SUPABASE_URL` thành HTTPS origin của project, `LF_SUPABASE_STORAGE_BUCKET` thành tên bucket và `LF_SUPABASE_STORAGE_KEY` thành khóa Storage server-side. Đặt `LF_IMAGE_WORKER_DB_USER=core_image_worker.<project-ref>` cùng mật khẩu role. Giữ `LF_MEDIA_GRANT_SECRET` ổn định giữa các lần triển khai. Các gói APK chỉ cần URL Core. Để bật luồng giấy tờ hoặc SigLIP 2, thêm cấu hình dịch vụ Python vào Core và áp lại grant worker sau migration 029. [Cấu hình dịch vụ Python](integration-contracts.md#ocr-và-đối-sánh)

Core cấp grant multipart POST tối đa 300 giây. Android gửi form tới đích HTTPS của grant rồi xác nhận qua REST v1. Với Supabase staging, Core kiểm kích thước và SHA-256 trước khi ghi vào đường dẫn tạm duy nhất của grant. Xác nhận thành công ghi job vào PostgreSQL. Cùng tiến trình Core xử lý từng ảnh, thu hồi lease hết hạn và dọn upload bỏ dở. Render Free có thể ngủ khi không có yêu cầu đến. Job đang chờ sẽ tiếp tục khi dịch vụ thức dậy. Trình xử lý ảnh không cần biến môi trường mail. [Render Free](https://render.com/docs/free)

Sau deploy, kiểm `/ready` rồi dùng hai tài khoản đã xác thực trên APK để đăng Lost có một ảnh, đăng Found có hai ảnh với một lần gián đoạn và thử lại, và đổi riêng avatar. Đọc lại từng kết quả sau khi mở lại ứng dụng. Restart Core khi có job đã xác nhận và kiểm ảnh xuất hiện sau khi Core phục hồi. Dùng phiên thứ hai gọi `GET /api/v1/uploads/{uploadId}` của tài khoản thứ nhất để kiểm 404. Nếu còn giữ URL đối tượng gốc, yêu cầu không có khóa Storage phải bị từ chối. Chỉ lưu trạng thái, ID kiểm thử và kết quả, tránh ghi token hoặc URL ký.

Thông báo claim được lưu trực tiếp. Web kiểm tra nhắc trao trả khi đang chạy. Dùng tiến trình `dist/worker.js` riêng để gửi thư và tiếp tục nhắc khi web ngủ. Đặt `LF_RESEND_API_KEY` và `LF_RESEND_FROM_EMAIL` trên Worker để gửi thư xác thực, đặt lại mật khẩu và thông báo đổi mật khẩu. Blueprint trong repo chỉ khai báo dịch vụ web và cấu hình Worker ảnh trong tiến trình API.

## 3. Kiểm tra sau triển khai

Mở `/ready` trên Core hiện hữu. Dùng APK trỏ vào origin đó với hai tài khoản đã xác thực. Đăng bài Found, tìm bài từ tài khoản thứ hai, gửi và duyệt claim, nhắn tin rồi xác nhận trao trả từ hai phía. Dùng các cặp riêng để kiểm hủy ghép cặp và hủy trao trả. Ghi SHA của bản Core và APK đang dùng cùng kết quả từng luồng.


## Nâng từ v0.1.6 lên v1.0.0

Migration 024 phục vụ trao trả hai bên như v0.1.6. Migration 025 và 026 bổ sung OTP email và quyền đặt lại mật khẩu sau khi xác nhận mã. Migration 027 khai báo xác thực Google, còn 028 tách tài khoản Google khỏi tài khoản mật khẩu. Kiểm tra ledger staging trước khi deploy để tránh áp lại migration đã ghi nhận.

Cấu hình `LF_GOOGLE_WEB_CLIENT_ID` trên Core và dùng cùng giá trị ở `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` khi build Android. Android OAuth client cần khai báo package `vn.campus.lostfound.staging` và SHA-1 của chứng chỉ ký APK thực tế. Worker xác thực gửi mã 6 số. Worker dùng cùng khóa outbox với Core.

Sau khi cài v1.0.0, xác minh bảng tin, chia sẻ chi tiết bài, hộp thư và trao trả hai bên. Đăng nhập email và mật khẩu, đăng xuất, rồi dùng Google có cùng email. Kiểm tra hai phiên có `accountId` khác nhau. Dùng tài khoản mật khẩu để thử thêm luồng quên mật khẩu và xác nhận bằng OTP.
