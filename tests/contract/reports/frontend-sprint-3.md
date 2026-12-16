# Cập nhật kiểm tra ngày 15/12/2026

- Functional HTTPS trên baseline `b5cef53` cùng bản sửa contract đã kiểm được thông báo `newClaim` tới người nhặt, ảnh Lost riêng tư và các bước trao trả `identify` → `agreeToReturn` → `confirmReceipt`.
- Sau bước xác nhận sở hữu, bài vẫn `open`; sau khi người nhặt đồng ý trả, trạng thái là `pendingReturnConfirmation`; người mất xác nhận đã nhận thì mới `returned`. Đây là kết quả trên dữ liệu test riêng, không thay thế kiểm tra UI/deployment.
- Quan sát APK trên điện thoại: preview giấy tờ có thể chờ OCR rồi hiện ảnh đã che và cho duyệt. Đã tái hiện một ca Found có ảnh che và Lost ở tài khoản khác đã nhập tên nhưng gợi ý vẫn rỗng trên staging. Chưa có dữ liệu job/profile trên DB nhóm để chốt nguyên nhân; không đánh dấu ca đó là đã sửa.
- Lượt cập nhật này không sửa component frontend, không thêm tài khoản demo, không thay đăng nhập và không build lại APK. Các phát hiện lịch sử bên dưới được giữ để đối chiếu, không coi là kết quả mới.

---

# Rà soát thông báo trên Android — Sprint 3

Ngày kiểm tra: 2026-12-15. Source: `staging/sprint-3`, HEAD `c55d4f1`, có các thay đổi contract local chưa commit.

## Phạm vi và mức độ xác minh

Người dùng báo trên APK v1.0.2: tài khoản A đăng Found bút xóa, tài khoản B gửi yêu cầu nhận đồ; A chỉ nhìn thấy yêu cầu khi mở bài đăng, không thấy thông báo như mong đợi.

Báo cáo này xác minh bằng cách đọc source Mobile, Core, Dockerfile, cấu hình Render và test hiện có. Chưa đọc log/cấu hình thực tế của Render, chưa gọi API bằng phiên của người dùng và chưa tái hiện bằng hai tài khoản trên staging. Vì vậy lỗi khởi chạy dưới đây được xác nhận trong repo; liên hệ với sự cố trên staging là giả thuyết có cơ sở cần đối chiếu runtime. Không sửa database, không đăng dữ liệu thử lên staging.

## N01 — Cấu hình web deployment chưa khởi chạy bộ xử lý thông báo claim

Mức ảnh hưởng: cao nếu triển khai chỉ theo `render.yaml`.

- `apps/core/src/modules/claims/verification-claims.ts`: khi gửi claim, Core ghi claim và ghi sự kiện `newClaim` vào `activity_notification_outbox` trong giao dịch.
- `apps/core/src/modules/conversations/message-notifications.ts`: `deliverClaimNotifications` chuyển sự kiện từ outbox sang `claim_notifications`. `GET /api/v1/me/notifications` đọc `claim_notifications`; không trực tiếp đọc claim đang chờ trong outbox.
- `apps/core/src/worker.ts` gọi `deliverClaimNotifications` trong vòng lặp nền.
- `apps/core/Dockerfile` khởi chạy `node dist/api.js`. `render.yaml` chỉ khai báo một web service; không khai báo tiến trình `node dist/worker.js`.
- `apps/core/src/api.ts` khởi chạy `startImageWorker` và `startDocumentTasks` khi bật inline worker. Hai đường khởi chạy này không gọi `deliverClaimNotifications`. Không thấy trigger SQL thay thế bước chuyển `newClaim` thành `claim_notifications`.

Hệ quả khi không có worker riêng khác được cấu hình ngoài repo: claim đã lưu nên chủ Found vẫn đọc được từ bài đăng, nhưng danh sách thông báo không có `newClaim` tương ứng. Chờ lâu hoặc cài lại APK không tự bù được bước xử lý nền bị thiếu.

Cách xác minh trên deployment thực: kiểm tra có tiến trình worker riêng đang chạy không; kiểm tra log xử lý `newClaim`, lỗi quyền hoặc kết nối. Người quản trị có thể đối chiếu chỉ-đọc claim cụ thể với outbox và `claim_notifications`, không xuất token/nội dung riêng tư vào báo cáo.

Hướng sửa: bổ sung bộ xử lý activity notification riêng ở tầng application và gắn vào vòng đời API cho mô hình single-web deployment, hoặc thực sự deploy worker riêng. Dùng hàm xử lý nghiệp vụ đã có, credentials worker hiện hữu có đúng quyền, cleanup lúc shutdown và retry có kiểm soát; không xử lý job bằng tài khoản HTTP hay cấp thêm quyền chỉ để né lỗi. Không cần thay schema database để khởi chạy consumer đã có.

## N02 — Không có badge claim mới ở điều hướng chính

Mức ảnh hưởng: trung bình, độc lập với N01.

- Mobile có màn hình thông báo tại **Tin nhắn → biểu tượng chuông** (`ClaimChatFlow`, `ClaimInbox`, `ClaimNotifications`).
- `AppRouter` truyền cho `MainTabs` tổng số tin chat chưa đọc từ `useUnreadMessages`. Tổng này chưa cộng thông báo claim chưa đọc.
- `ClaimInbox` mới gọi `countUnreadNotifications` khi màn hình Tin nhắn được mount; kiểm tra khoảng 25 giây khi app active. Số này chỉ hiện ở chuông bên trong màn hình Tin nhắn.

Hệ quả: dù backend đã có `newClaim`, người đứng ở Bảng tin/Hồ sơ không có badge điều hướng báo yêu cầu mới. Đây là phần thiếu hiển thị, không chứng minh dữ liệu thông báo đã bị mất.

Hướng sửa: đưa việc theo dõi số thông báo chưa đọc lên cấp phiên đăng nhập, phân biệt số chat và số thông báo, cập nhật badge điều hướng và trạng thái đã xem theo tài khoản. Giữ đường mở thông báo đến đúng claim của người nhận.

## N03 — Danh sách thông báo không tự làm mới khi đang mở

`ClaimNotifications` tải khi mount và cho kéo xuống để làm mới/phân trang; chưa có polling hoặc refresh khi app quay lại foreground. Nếu nhận claim trong lúc màn hình thông báo vẫn mở, cần kéo xuống hoặc mở lại màn hình. Đây là hạn chế cập nhật UI, không phải chưa có màn hình thông báo.

Không thấy tích hợp đăng ký push token/FCM/Expo Notifications trong luồng này. Thông báo trong app và thông báo hệ điều hành khi app đóng là hai khả năng khác nhau; không mặc định bản hiện tại đã có push notification.

## Khoảng trống của contract test hiện tại

`tests/contract/scenarios.mjs` gọi `listMyNotifications` bằng tài khoản người gửi claim và kiểm response 200/schema/header. Chưa assert tài khoản chủ Found phải nhận đúng `newClaim` sau khi người khác gửi yêu cầu. Stack test cũng khởi chạy `worker.ts` riêng, khác cấu hình single-web trong `render.yaml`.

Do đó kết quả contract 455/455 trước đây không chứng minh luồng thông báo hoạt động trên cấu hình triển khai web-only. Không nên kết luận test pass đồng nghĩa thông báo end-to-end đã đạt.

Ca hồi quy cần bổ sung khi sửa:

1. B gửi claim cho Found của A; poll API của A với thời hạn hữu hạn đến khi có `newClaim` đúng `resourceId`, `postId` và tiêu đề.
2. B và tài khoản C không nhận thông báo dành cho A.
3. Worker chạy lại không tạo trùng thông báo.
4. Kiểm tra đường khởi chạy tương ứng cấu hình single-web nếu chọn inline activity worker; không để worker test riêng che khuất việc API thiếu consumer.
5. Trên điện thoại: A ở Bảng tin vẫn thấy dấu hiệu mới, mở chuông xem được claim, đọc xong badge cập nhật; kiểm tra khi đổi tài khoản, app quay lại foreground và lỗi mạng.

## Trạng thái thay đổi

Chỉ ghi nhận phát hiện và hướng xử lý. Chưa sửa logic notification, chưa deploy backend, chưa build/cài APK mới và chưa commit/push trong lượt rà soát này. Không sửa database/migration.


## N04 — Bài rời bảng tin khi mới ở trạng thái “Chờ xác nhận trao trả”

### Quan sát đã được người dùng xác nhận

Trên APK v1.0.2, người mất bấm “Đồ của tôi”, người nhặt chưa xác nhận trao trả nhưng bài biến mất khỏi bảng tin. Người dùng sau đó kiểm tra và cho biết bài mang trạng thái **Chờ xác nhận trao trả** (`pendingReturnConfirmation`). Bài vẫn còn bản ghi được hiển thị trong phần quản lý bài; không có bằng chứng bài bị xóa.

Chưa trực tiếp đọc log request, phiên người dùng hoặc revision server đang chạy. Do đó đã xác định được điều kiện khiến trạng thái này rời feed trong source, nhưng chưa chứng minh endpoint mà thao tác trên APK thực tế đã gọi.

### Nguyên nhân bài không còn trên feed

`apps/core/src/modules/posts/public-posts.ts:47` đặt điều kiện bảng tin/chi tiết công khai là:

```sql
type = 'found' AND status = 'open' AND visibility = 'visible'
```

Bài có `status = pendingReturnConfirmation` không thỏa điều kiện này nên bị loại khỏi bảng tin trước khi trao trả hoàn tất. Chính sách RLS của `core_reader` cũng chỉ cho đọc Found mở và đang hiển thị (migration 010; chỉ đọc để đối chiếu, không sửa).

### Hai luồng trao trả hiện chưa đồng nhất

| Luồng | Sau ý kiến đầu tiên | Khi bên còn lại đồng ý |
| --- | --- | --- |
| `PUT /conversations/{id}/handover-agreement` | Ghi `handover_first_agreed_by`, bài vẫn `open`, còn trên feed | Ghi hoàn tất và chuyển sang `returned` |
| `POST /posts/{id}/closures`, reason `returnedViaApp` | Tạo `post_returns`, chuyển bài sang `pendingReturnConfirmation`, rời feed | Luồng xác nhận return chuyển bài sang `returned` |

Căn cứ:

- `apps/core/src/modules/conversations/claim-conversations.ts:99`: `agreeConversationHandover` chỉ lưu ý kiến đầu tiên; cùng tài khoản bấm lại không được tính thành người thứ hai.
- `apps/core/src/modules/posts/post-returns.ts:96`: `closePost` tạo yêu cầu pending và đổi trạng thái bài ngay tại dòng 123.
- `docs/api/core/v1/paths/communication.yaml`: handover-agreement quy định một bên đồng ý thì bài vẫn open.
- `docs/api/core/v1/paths/posts.yaml`: closePost quy định returnedViaApp chuyển bài sang pendingReturnConfirmation.
- `apps/mobile/src/features/claims/ConversationScreen.tsx`: nút “Đồ của tôi” trong chat hiện gọi handover-agreement.
- `apps/mobile/src/features/returns/PostReturnScreen.tsx`: màn hình “Đóng bài và trao trả” vẫn có đường gọi closures.

Trạng thái người dùng báo khớp với kết quả của luồng closures cũ. Source hiện tại của nút trong chat không trực tiếp tạo trạng thái này. Cần đối chiếu request và revision APK/backend để chốt vì sao bài đã đi vào luồng pending; không khẳng định đây là lỗi riêng frontend hay backend khi chưa có evidence runtime.

### Nghiệp vụ và hướng thống nhất

Gửi claim, duyệt claim và xác nhận trao trả là ba thao tác khác nhau. Duyệt claim chỉ mở ghép cặp/chat; không thay thế xác nhận trao trả.

Theo hành vi mong muốn người dùng nêu: một bên xác nhận chỉ hiển thị “Đang chờ bên còn lại xác nhận”, bài vẫn ở bảng tin; hai tài khoản khác nhau cùng xác nhận mới hoàn tất và bài rời bảng tin. Lịch sử bài vẫn được giữ.

Ưu tiên thống nhất các điểm vào UI theo luồng handover-agreement đã có cho hội thoại, đồng thời xác định cách xử lý các yêu cầu pending cũ đang tồn tại. Không chỉ sửa một điều kiện SQL của feed: RLS, chi tiết công khai, ảnh công khai, khả năng nhận claim và hợp đồng trả về còn có quy tắc về trạng thái open. Không tự đổi các chính sách này hoặc database trong phạm vi rà soát.

Không tự xác nhận hộ người dùng hoặc đổi trạng thái bài staging để làm bài xuất hiện lại. Các thao tác xác nhận/hủy cần do đúng hai bên thực hiện theo nghiệp vụ.

### Ca hồi quy cần bổ sung

1. Sau gửi và duyệt claim: chưa hoàn tất trao trả, bài còn công khai.
2. Thử cả hai thứ tự xác nhận: người mất trước và người nhặt trước. Sau ý kiến đầu tiên, đọc lại trạng thái bài, feed và chat.
3. Một tài khoản bấm lặp không được tự hoàn tất; người ngoài không xác nhận thay được.
4. Sau ý kiến của tài khoản còn lại: bài returned, rời bảng tin, còn lịch sử.
5. Kiểm tra các đường UI còn gọi luồng cũ và hành vi của bài pending có sẵn.
6. Kiểm tra hủy ghép cặp/hủy yêu cầu theo đúng luồng; chưa đủ ý kiến không được báo trao trả thành công.

Suite contract trước đây kiểm tra cờ chờ ý kiến của bên thứ hai và hoàn tất sau hai bên ở handover-agreement; chưa assert bài còn trên feed sau ý kiến đầu tiên. Luồng closures được kiểm riêng theo hợp đồng pending cũ, nên test pass không chứng minh các điểm vào UI đã thống nhất.

### Trạng thái xử lý

Đã xác định điều kiện khiến bài pending rời feed và ghi nhận sự khác nhau giữa hai luồng. Chưa sửa logic ứng dụng, database/migration, chưa deploy và chưa thay APK trong lượt này.
