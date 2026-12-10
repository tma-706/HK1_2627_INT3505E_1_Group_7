# Demo Android trên Render Free và Supabase Free

M1 dùng hai phiên Core độc lập để đọc cùng bài Found. M2 dùng tài khoản người nhận gửi claim, tài khoản người nhặt duyệt, rồi hai bên nhắn tin qua REST v1. Supabase lưu dữ liệu PostgreSQL. APK chỉ cần URL HTTPS của Core.

## 1. Chuẩn bị Supabase

Tạo project Free riêng cho staging ở Singapore. Trong Dashboard, tắt **Enable Data API** và tắt **Automatically expose new tables** nếu có. Trong **Database Settings**, bật SSL enforcement và tải chứng chỉ CA. Trong **Connect → Session pooler**, lấy đúng hostname, project ref và cổng 5432. Username kết nối có dạng `<role>.<project-ref>`, còn `current_user` trong PostgreSQL trả tên role gốc. [Cấu hình Data API](https://supabase.com/docs/guides/api/securing-your-api) · [Session pooler](https://supabase.com/docs/guides/database/connecting-to-postgres) · [Kiểm chứng TLS qua psql](https://supabase.com/docs/guides/database/psql)

Chạy từ gốc repo bằng Bash với Node.js 22, `psql` và `jq`. Lưu CA vào `.local/supabase-ca.pem`. Dùng mật khẩu riêng từ trình quản lý mật khẩu cho từng role. Tài khoản quản trị chỉ dùng để migrate và tạo dữ liệu thử nghiệm.

```bash
export SUPABASE_PROJECT_REF='<project-ref>'
export PGHOST='<session-pooler-host-from-connect>'
export PGPORT=5432 PGDATABASE=postgres PGSSLMODE=verify-full PGCONNECT_TIMEOUT=15
export PGSSLROOTCERT="$PWD/.local/supabase-ca.pem"
export PGUSER="postgres.$SUPABASE_PROJECT_REF"
for secret in PGPASSWORD CORE_DB_PASSWORD IDENTITY_DB_PASSWORD MEDIA_DB_PASSWORD IDENTITY_WORKER_DB_PASSWORD; do
  read -rsp "$secret " staging_secret
  printf '\n'
  export "$secret=$staging_secret"
done
unset staging_secret

psql -X -v ON_ERROR_STOP=1 -c '\conninfo'
psql -X -v seed_public_posts=false --file db/init-local.sql
psql -X -v seed_public_posts=false --file db/init-local.sql
psql -X --file infra/render/restrict-data-api.sql
psql -X -c 'SELECT version FROM public.schema_migrations ORDER BY version;'
```

Checkout này áp dụng migration 001–021. Migration 020 bổ sung yêu cầu trao trả, hàng đợi tranh chấp và lịch nhắc. Migration 021 bổ sung nơi lưu thông báo yêu cầu nhận đồ mới và quyền xử lý `newClaim` cho Worker. Lần chạy thứ hai giữ nguyên danh sách, dữ liệu và áp lại grant cùng các mật khẩu đã nhập. Kiểm tra quyền bằng hai phiên riêng. `\conninfo` cho thấy hostname, cổng và TLS. Lệnh `test` xác nhận role PostgreSQL của từng kết nối. Reader đọc được cột bảng tin và không có cột đọc tài khoản. Identity đọc được bảng tài khoản và phiên.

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
    'public.activity_notification_outbox']) t
  WHERE has_any_column_privilege(r, t, 'SELECT,INSERT,UPDATE,REFERENCES')
     OR has_table_privilege(r, t, 'DELETE,TRUNCATE,TRIGGER');"
```

Truy vấn cuối phải trả 0 dòng. Giữ Data API ở trạng thái tắt trong Dashboard.

## 2. Khởi chạy Core trên Render

Tạo Blueprint từ revision staging có [render.yaml](../../render.yaml). Với Render CLI đã đăng nhập, chạy `render blueprints validate render.yaml` để kiểm tra cấu hình theo workspace trước khi triển khai. Blueprint chọn Docker, gói Free, vùng Singapore, build context tại gốc repo, Dockerfile `apps/core/Dockerfile` và health check `/ready`. Chọn đúng commit trong **Deploys** và ghi lại SHA. Core dùng `PORT` và `RENDER_EXTERNAL_URL` mặc định của Render. Nếu có domain riêng, đặt `LF_PUBLIC_GATEWAY_ORIGIN` bằng HTTPS origin của domain. [Blueprint](https://render.com/docs/blueprint-spec) · [Biến môi trường mặc định](https://render.com/docs/environment-variables)

Điền cấu hình trên Render.

- `PGHOST`, `PGPORT=5432`, `PGDATABASE=postgres` theo kết nối Session pooler.
- `PGUSER=core_reader.<project-ref>`, `PGPASSWORD` lấy từ `CORE_DB_PASSWORD`.
- `LF_IDENTITY_DB_USER=core_identity.<project-ref>`, `LF_IDENTITY_DB_PASSWORD` lấy từ `IDENTITY_DB_PASSWORD`.
- `LF_PG_TLS_CA_PEM` nhận nội dung PEM đã tải. Core xác thực chứng chỉ và hostname cho cả hai pool.
- Blueprint tạo `LF_CURSOR_SECRET`. Tạo `LF_IDENTITY_OUTBOX_KEY` bằng `node -p "require('node:crypto').randomBytes(32).toString('hex')"` và giữ nguyên giữa các lần restart.

### Ảnh staging

Xác nhận gói Free của đúng dịch vụ Render và project Supabase trước khi thay đổi. Ghi SHA và ID của lần deploy Render hiện hành, lưu APK cũ cùng SHA-256, version code, application ID và fingerprint chứng chỉ ký để đối chiếu khi cần rollback.

Trong **Storage**, tạo bucket private riêng cho staging. Đặt giới hạn bucket 10.000.000 byte và cho phép `image/jpeg`, `image/png`, `image/webp`. Giữ quyền đọc và ghi của bucket cho Core, không cấp quyền truy cập qua các role client. Kiểm cấu hình bucket và chính sách Storage trước khi thử tải ảnh. [Bucket private](https://supabase.com/docs/guides/storage/buckets/fundamentals)

Trong phiên psql quản trị từ bước 1, cấp role chỉ xử lý ảnh sau khi đã áp các migration ở bước 1.

```bash
read -rsp 'Image worker database password: ' LF_IMAGE_WORKER_DB_PASSWORD
printf '\n'
export LF_IMAGE_WORKER_DB_PASSWORD
psql -X --file infra/render/grant-image-worker.sql
unset LF_IMAGE_WORKER_DB_PASSWORD
```

Trong Render, đặt `LF_SUPABASE_URL` thành HTTPS origin của project, `LF_SUPABASE_STORAGE_BUCKET` thành tên bucket và `LF_SUPABASE_STORAGE_KEY` thành khóa Storage server-side. Đặt `LF_IMAGE_WORKER_DB_USER=core_image_worker.<project-ref>` cùng mật khẩu role. Giữ `LF_MEDIA_GRANT_SECRET` ổn định giữa các lần triển khai. Các gói APK chỉ cần URL Core.

Core cấp grant multipart POST tối đa 300 giây. Android gửi form tới đích HTTPS của grant rồi xác nhận qua REST v1. Với Supabase staging, Core kiểm kích thước và SHA-256 trước khi ghi vào đường dẫn tạm duy nhất của grant. Xác nhận thành công ghi job vào PostgreSQL. Cùng tiến trình Core xử lý từng ảnh, thu hồi lease hết hạn và dọn upload bỏ dở. Render Free có thể ngủ khi không có yêu cầu đến. Job đang chờ sẽ tiếp tục khi dịch vụ thức dậy. Trình xử lý ảnh không cần biến môi trường mail. [Render Free](https://render.com/docs/free)

Sau deploy, kiểm `/ready` rồi dùng hai tài khoản đã xác thực trên APK để đăng Lost có một ảnh, đăng Found có hai ảnh với một lần gián đoạn và thử lại, và đổi riêng avatar. Đọc lại từng kết quả sau khi mở lại ứng dụng. Restart Core khi có job đã xác nhận và kiểm ảnh xuất hiện sau khi Core phục hồi. Dùng phiên thứ hai gọi `GET /api/v1/uploads/{uploadId}` của tài khoản thứ nhất để kiểm 404. Nếu còn giữ URL đối tượng gốc, yêu cầu không có khóa Storage phải bị từ chối. Chỉ lưu trạng thái, ID kiểm thử và kết quả, tránh ghi token hoặc URL ký.

Thư và thông báo hoạt động cần tiến trình `dist/worker.js` chạy riêng. Đặt `LF_RESEND_API_KEY` và `LF_RESEND_FROM_EMAIL` trên Worker để gửi thư xác thực, đặt lại mật khẩu và thông báo đổi mật khẩu. Blueprint trong repo chỉ khai báo dịch vụ web và cấu hình Worker ảnh trong tiến trình API. Chế độ S3 tự host dùng [runbook hiện hành](cloud-deployment.md).

## 3. Chuẩn bị và đọc thử mẫu

Giữ biến `PG*` quản trị ở bước 1. Thêm ba mật khẩu thử nghiệm khác nhau từ 15 ký tự. Dùng mã chạy mới mỗi khi cần bài chưa có claim. Chạy lại cùng mã và mật khẩu trước khi có claim sẽ giữ nguyên tài khoản, bài và ID câu hỏi. Dữ liệu thử nghiệm không xóa lịch sử của lần chạy trước.

```bash
export LF_PUBLIC_GATEWAY_ORIGIN='https://<service>.onrender.com'
export LF_STAGING_FIXTURES=1 LF_DEMO_RUN='android-demo-01'
for secret in LF_DEMO_FINDER_PASSWORD LF_DEMO_CLAIMANT_PASSWORD LF_DEMO_OUTSIDER_PASSWORD; do
  read -rsp "$secret " staging_secret
  printf '\n'
  export "$secret=$staging_secret"
done
unset staging_secret
npm ci --prefix apps/core
npm run build --prefix apps/core
node infra/render/prepare-demo.mjs
post_id="demo-$LF_DEMO_RUN-found"
curl --max-time 120 -fsS "$LF_PUBLIC_GATEWAY_ORIGIN/ready" | jq -e '.status == "ready"'
curl --max-time 120 -fsS "$LF_PUBLIC_GATEWAY_ORIGIN/api/v1/posts" \
  | jq -e --arg id "$post_id" '.items[] | select(.postId == $id and .type == "found")'
curl --max-time 30 -fsS "$LF_PUBLIC_GATEWAY_ORIGIN/api/v1/posts/$post_id" \
  | jq -e --arg id "$post_id" 'select(.postId == $id and .status == "open" and .visibility == "visible")'
```

Script dùng cùng bộ băm mật khẩu với Core và chỉ tạo thành viên đã xác thực thuộc miền `campus-demo.invalid`. Sau khi đăng nhập tài khoản người nhận qua Android, mở biểu mẫu gửi yêu cầu và kiểm tra câu hỏi “Móc khóa có hình gì và có chi tiết nào dễ nhận ra?”. Biểu mẫu đọc `GET /api/v1/posts/{postId}/claim-questions` bằng phiên người nhận. Điều kiện sẵn sàng gồm tài khoản có phiên hợp lệ, người nhận khác tác giả, bài Found mở và hiển thị, câu hỏi đã công bố, chưa có claim sử dụng và còn quota.

## 4. Diễn tập 15 phút

Từ gốc repo, build APK với cùng cấu hình HTTPS ở cả prebuild và Gradle. Chọn ABI theo thiết bị. Lệnh dưới đây dùng được cho các thiết bị ARM và emulator x86_64.

```bash
npm ci
(
  set -e
  cd apps/mobile
  export EXPO_NO_DOTENV=1
  export EXPO_PUBLIC_GATEWAY_URL="$LF_PUBLIC_GATEWAY_ORIGIN"
  npx expo prebuild --clean --platform android --no-install
  cd android
  ./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a,armeabi-v7a,x86_64 \
    -Pandroid.enableMinifyInReleaseBuilds=false
)
mkdir -p .local
cp apps/mobile/android/app/build/outputs/apk/release/app-release.apk .local/campus-staging.apk
adb devices -l
adb -s '<serial-A>' install -r .local/campus-staging.apk
adb -s '<serial-B>' install -r .local/campus-staging.apk
```

APK cài với application ID `vn.campus.lostfound.staging`. Giữ một bản sao ở `.local/campus-staging.apk` nếu cần cài lại sau lần build tiếp theo.

Nếu cần đo cold start, để dịch vụ không có truy cập ít nhất 15 phút, rồi đo từ yêu cầu đầu tiên tới khi `/ready` trả JSON ready. Có thể ghi thời lượng lần gọi đầu bằng `curl --max-time 120 -fsS -w '\ntime_total=%{time_total}\n' "$LF_PUBLIC_GATEWAY_ORIGIN/ready"`. Ghi thời gian này riêng trước đồng hồ diễn tập. [Render Free](https://render.com/docs/free)

1. Phút 0–4. Đăng nhập người nhặt trên A và người nhận trên B. Cả hai mở bài có cùng tiêu đề duy nhất “Móc khóa vải tại thư viện (<mã chạy>)”. Đối chiếu tiêu đề trên hai thiết bị với phản hồi chi tiết của `curl` có `postId` tương ứng. Với lỗi mạng, kiểm tra thông báo lỗi và nút thử lại khi mở bảng tin hoặc chi tiết.
2. Phút 4–8. Trên B, trả lời câu hỏi và gửi claim. Mở **Yêu cầu của tôi**, kiểm tra trạng thái chờ và chưa có nút **Trò chuyện**. Trên A, vào chi tiết bài → **Yêu cầu nhận đồ**, mở claim, đọc câu trả lời và duyệt.
3. Phút 8–12. Trên A mở **Trò chuyện**. Trên B vào **Yêu cầu của tôi → Làm mới**, mở claim đã duyệt rồi chọn **Trò chuyện**, hoặc mở hội thoại mới từ **Tin nhắn**. B gửi một tin, A trả lời và cả hai thấy tin mới qua làm mới REST. Dùng phiên Core thứ ba để xác nhận người ngoài cuộc nhận 404 khi truy cập cùng ID hội thoại.
4. Phút 12–15. Đóng hẳn rồi mở lại cả hai app. Mở **Tin nhắn** và kiểm tra hai tin còn trong lịch sử.

Sau diễn tập, chọn **Manual Deploy → Restart service** trong Render. Chờ commit cũ lên lại, chạy các lệnh HTTPS ở bước 3 và mở lại hội thoại. Đối chiếu cùng post ID, cùng hội thoại và hai tin đã gửi. [Restart trên Render](https://render.com/docs/deploys#restarting-a-service)

Ngoài kịch bản diễn tập, Core tạo hội thoại khi chấp nhận phản hồi Lost đã tồn tại. Core và Mobile staging hỗ trợ báo cáo tin nhắn và biên nhận. Worker tạo thông báo tin mới và nhắc trao trả. Mobile staging hiển thị nhắc trao trả. Tác vụ xóa vật lý dữ liệu chat đã hết hạn vẫn thuộc thiết kế.

Ghi SHA, URL, mã lần chạy, thiết bị, trạng thái từng mốc, thời gian cold start và thời gian diễn tập. Gỡ các biến mật khẩu khỏi shell sau khi hoàn tất.

Sau khi kiểm tra release đang chạy, dùng [bộ deployment smoke](../../tests/deployment/README.md) để xác nhận Core HTTPS, Supabase Storage, Resend và thông báo qua Worker.


## Kiểm tra luồng vận hành

Dùng hai tài khoản thành viên đã xác thực, một tài khoản ngoài cuộc và bài Found thử nghiệm. Ghi revision của Core và APK, kết quả migration 020, tình trạng Worker và từng bước quan sát được. Bài Lost riêng tư có thể kiểm bằng **Bài của tôi**. Nhánh xử lý phản hồi Lost dùng API với dữ liệu tạo sẵn.

1. **Đăng nhập và nhận đồ.** Người nhận mở bài Found, chọn **Gửi yêu cầu nhận đồ**, đăng nhập và kiểm quay về đúng bài. Chọn lại nút để vào màn gửi và tải câu hỏi. Tác giả mở **Yêu cầu nhận đồ**, đọc câu trả lời rồi duyệt. Người nhận làm mới **Yêu cầu của tôi** để thấy kết quả và mở chat. Core lưu trạng thái ngay khi duyệt. [UC13](../use-cases/detail/uc-13/uc-13-spec.md#luồng-thay-thế) · [UC16](../use-cases/detail/uc-16/uc-16-spec.md)
2. **Trao trả và hết hạn.** Từ chat, một bên khởi tạo trao trả. Bên kia mở yêu cầu trong chat và xác nhận trước 72 giờ. Khi cả hai đã xác nhận, bài chuyển **Đã trao trả** và chat chỉ đọc. Dùng yêu cầu khác để kiểm quá 72 giờ vẫn ở trạng thái chờ, hai bên có thể đồng ý hủy và API hàng đợi trả mục còn chờ từ ngày thứ 7. Dùng môi trường thử nghiệm có dữ liệu theo mốc thời gian để kiểm các biên. [UC10](../use-cases/detail/uc-10/uc-10-spec.md)
3. **Thông báo và email.** Xác nhận migration 021 đã áp dụng và Worker đang chạy với role `identity_worker`. Từ **Tin nhắn → Thông báo**, kiểm tác giả mở đúng yêu cầu nhận đồ mới và bên còn lại mở đúng nhắc trao trả. Nếu chưa thấy thông báo, kiểm Worker và kết quả đọc API. Với email xác thực hoặc đặt lại mật khẩu, kiểm hộp thư thực của môi trường thử nghiệm. HTTP `202` xác nhận tiếp nhận yêu cầu. [UC20](../use-cases/detail/uc-20/uc-20-sequence.md) · [UC03](../use-cases/detail/uc-03/uc-03-spec.md)
4. **Tranh chấp.** Một bên gửi báo cáo từ yêu cầu đang mở và tra biên nhận. Admin được cấp quyền đọc `GET /api/v1/admin/return-reviews` để kiểm mục xuất hiện ngay. Màn Admin trên APK chỉ xác nhận phiên. Phạm vi vận hành hiện dừng ở hàng đợi đọc qua API. [UC10 A4](../use-cases/detail/uc-10/uc-10-spec.md#luồng-thay-thế)
5. **Chia sẻ.** Dùng `shareUrl` từ Core để kiểm người nhận mở trang web công khai. [UC14](../use-cases/detail/uc-14/uc-14-spec.md)
