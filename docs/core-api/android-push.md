# Push Android · Thông báo hoạt động

Khi một thành viên gửi claim thành công, Core ghi `newClaim` cho tác giả bài Found cùng transaction với claim và sự kiện `claimSubmitted`. Worker gửi qua Expo Push Service đến các bản cài đặt Android đang liên kết với tác giả. Payload chỉ có tên ứng dụng, câu **Bạn có một yêu cầu nhận đồ mới.** và loại `newClaim`. Android mở ứng dụng khi người nhận bấm thông báo.

## Cấu hình APK

- Đăng ký Android app `vn.campus.lostfound.staging` trong Firebase và tải client config `google-services.json`. Đặt file ngoài Git, chẳng hạn trong `.local`.
- Dùng dự án Expo tương ứng và tải Google service account có quyền gửi FCM v1 lên mục Android Push Notifications trong `eas credentials`. Service account key chỉ dùng để cấu hình Expo. [Cấu hình FCM v1 cho Expo](https://docs.expo.dev/push-notifications/fcm-credentials/)
- Với build local, đặt `LF_EXPO_PROJECT_ID` thành UUID của dự án Expo, `LF_ANDROID_GOOGLE_SERVICES_FILE` thành đường dẫn tuyệt đối đến file Firebase và `EXPO_PUBLIC_GATEWAY_URL` thành HTTPS origin của môi trường nghiệm thu. Chạy `npx expo prebuild --platform android` rồi build lại APK bằng Gradle. Trên CI staging, dùng biến `STAGING_EXPO_PROJECT_ID` và secret `STAGING_GOOGLE_SERVICES_JSON`. Khi cả hai biến build push vắng, APK vẫn chạy các luồng staging thông thường. [Expo Android push](https://docs.expo.dev/push-notifications/push-notifications-setup/)

## Cấu hình Core và Worker

Áp dụng các migration đến `022_activity_push.sql` qua `db/init-local.sql` trước khi triển khai Core. Migration `022` mở rộng loại sự kiện và nối lịch nhắc UC10 với hàng đợi push. Bản nâng cấp Render dùng lại lịch gọi `public.deliver_return_reminders()` và quyền của role push hiện có. Với Docker Compose, đặt `LF_PUSH_MODE=expo` cho Worker. Khi thiết lập role push lần đầu trên Render, dùng kết nối quản trị staging và một mật khẩu dành riêng cho role:

```bash
read -rsp 'Push worker database password: ' LF_PUSH_WORKER_DB_PASSWORD
printf '\n'
export LF_PUSH_WORKER_DB_PASSWORD
psql -X --file infra/render/grant-push-worker.sql
unset LF_PUSH_WORKER_DB_PASSWORD
```

Trong Render đặt `LF_PUSH_WORKER_DB_USER=core_push_worker.<project-ref>`, `LF_PUSH_WORKER_DB_PASSWORD` và `LF_PUSH_MODE=expo` để Core chạy Worker push cùng tiến trình. Nếu dự án Expo bật enhanced push security, đặt `LF_EXPO_ACCESS_TOKEN` bí mật ở tiến trình Worker. Health check `/ready` kiểm tra các bảng push theo quyền API và Worker. Khi chạy trên Render Free, các tác vụ chờ tiếp tục khi dịch vụ thức dậy.

Worker lưu ticket của Expo và bắt đầu tra receipt sau 15 phút. Receipt thành công xác nhận FCM đã nhận việc. Hãy kiểm khay trên thiết bị để xác nhận việc hiển thị. Worker thử lại với backoff khi có lỗi tạm thời và vô hiệu hóa đúng liên kết token khi nhận `DeviceNotRegistered`. Nếu mất kết nối sau khi Expo đã nhận request nhưng trước khi Core ghi ticket, một lần thử lại có thể tạo thông báo trùng. [Ticket, receipt và retry của Expo](https://docs.expo.dev/push-notifications/sending-notifications/)

## Nghiệm thu trên Android

1. Dùng bản build có FCM trên thiết bị Android thật hoặc giả lập có Google Play Services. Đăng nhập tài khoản A, cấp quyền thông báo và đăng bài Found có câu hỏi xác minh. Đưa app của A xuống nền.
2. Từ thiết bị khác, dùng tài khoản B gửi yêu cầu nhận đồ theo UC15. B thấy claim đang chờ. A thấy **Bạn có một yêu cầu nhận đồ mới.** trong khay và bấm để mở app. B và tài khoản ngoài cuộc không nhận push đó.
3. Dùng một bài Found khác. Tạm dừng Worker trước khi B gửi claim. Đăng xuất A hoặc chuyển thiết bị của A sang tài khoản khác, rồi chạy lại Worker. Thiết bị đã bỏ phiên của A không nhận push cũ. Kiểm việc chuyển tài khoản trước khi gửi để loại trừ thông báo đã được bàn giao cho Expo hoặc FCM.
4. Tắt quyền thông báo Android, mở lại app và kiểm tra luồng UC15 vẫn sử dụng được. Trong lần nghiệm thu, ghi SHA của Core/APK, thiết bị và phiên bản Android, kết quả khay và kết quả bấm mở app.

Có thể kiểm riêng đường gửi trước UC15 bằng lệnh nội bộ trong Compose. Truyền UUID của tài khoản thử đã xác thực và UUID sự kiện tự tạo, dùng lại đúng UUID sự kiện nếu chạy lại.

```bash
docker compose -f compose.yaml -f compose.core.yaml exec -e LF_ALLOW_DEV_PUSH=1 core \
  sh -c 'PGUSER=core_identity PGPASSWORD="$LF_IDENTITY_DB_PASSWORD" node dist/scripts/enqueue-dev-push.js "$1" "$2"' \
  sh '<recipient-uuid>' '<event-uuid>'
```

`tests/core-push.mjs` kiểm UC15 qua HTTPS Gateway và PostgreSQL thật với adapter Expo giả lập. Chạy trên Compose project cô lập đã build Core, có CA qua `NODE_EXTRA_CA_CERTS`, cấu hình `LF_TEST_GATEWAY_URL`, `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD` và `PGDATABASE` trỏ đến DB thử nghiệm. Giữ `LF_PUSH_MODE=disabled` trong lần kiểm này. Script tự chạy Core Worker với adapter giả lập.

## Thông báo hoạt động

- UC16 gửi kết quả đến từng người gửi claim có trạng thái thay đổi. Claim được chấp nhận dùng `claimApproved`. Claim bị từ chối hoặc hết hiệu lực dùng `claimDecision`.
- UC18 gửi kết quả đến từng người gửi phản hồi có trạng thái thay đổi. Phản hồi được chấp nhận dùng `finderResponseAccepted`. Các kết quả còn lại dùng `finderResponseDecision`.
- UC19 gửi `newMessage` cho đối tác. Khi điện thoại đang mở màn trò chuyện, lịch sử tiếp tục làm mới và app ẩn banner tin nhắn. Khi app ở nền, kiểm thông báo trong khay Android.
- UC10 gửi `returnReminder` cho bên cần xác nhận khi lịch ghi nhắc mới ở mốc 24 hoặc 48 giờ và yêu cầu còn trong thời hạn xác nhận. Mỗi mốc có một sự kiện riêng. Các nhắc đã ghi vào hộp thư trước đó giữ nguyên.

Build lại APK có FCM để kiểm các loại mới khi ứng dụng đang mở. Khi nghiệm thu, kiểm đúng tài khoản nhận, nội dung chung trên khay, hành vi mở app và một lần gọi lặp không tạo thêm sự kiện cho cùng thao tác.

## Tái sử dụng trong use case khác

Gọi `await enqueuePush(client, { eventId, recipientId, type })` với **cùng client của transaction nghiệp vụ** sau khi kiểm quyền và ghi chuyển trạng thái. Chọn ID bền vững của lần chuyển trạng thái và dùng lại ID khi ghi lặp. UC15 dùng `claimId`. Hàng đợi chống trùng theo `(eventId, recipientId)`. Worker chỉ thấy bản ghi sau commit và kiểm lại phiên cùng liên kết thiết bị ngay trước khi gửi.

Khi Core có luồng `submitFinderResponse`, ghi `newFinderResponse` cho tác giả bài Lost cùng giao dịch tạo phản hồi.

Điều hướng từ payload đến claim, phản hồi hoặc chat thuộc bước tích hợp sau. Màn đích phải gọi API để kiểm quyền tài nguyên trước khi hiện dữ liệu.
