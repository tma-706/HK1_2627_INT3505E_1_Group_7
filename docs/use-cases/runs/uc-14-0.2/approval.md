# Secure AI-DLC · UC-14 0.2 · Gói duyệt 0.1

**Chờ duyệt triển khai · 03/12/2026.** Đích đề xuất là worktree hiện tại của nhánh `implementation/core-api`, tại `cf0e530c` cùng các thay đổi cục bộ. Gói dùng đặc tả và UI UC-14 0.2, Core REST 1.0.0, OpenAPI 3.1.0 và hướng dẫn UI 0.3 đang chờ duyệt. Bản ghi lưu đường dẫn, bản chụp và SHA-256 của nguồn. [Bản ghi](run.json) · [Phê duyệt tài liệu 0.2](verification.md)

## Prompt A · Phạm vi và quyết định

Triển khai và nghiệm thu SCN-UC14-01–04. Thực hiện phép đo SCN-UC14-05, ghi kết quả theo nhóm và để ngưỡng hiệu năng UC14 ở trạng thái chờ quyết định. Dùng bảng chia sẻ của hệ điều hành theo UC-14 0.2. Phạm vi kết thúc ở việc bàn giao URL cho ứng dụng được chọn và mở dữ liệu công khai hoặc trạng thái tương ứng tại đích.

Các quyết định sau cần duyệt cùng gói này.

1. Đặt **Chia sẻ** ở đầu màn **Chi tiết bài** của UC13 cho khách và thành viên. Giữ thao tác nhận đồ và đường quay lại Bảng tin hoặc Tìm bài đăng.
2. Phát URL HTTPS `/share/posts/{postId}` trên gateway công khai. Đích là trang web dùng được trong trình duyệt của kênh nhận, ở phạm vi khách cho mọi người đọc. Dùng điều hướng quay lại hoặc đóng tab của trình duyệt.
3. Đích hiển thị tiêu đề, địa điểm công khai, thời gian nhặt và ảnh công khai đầu tiên nếu có. HTML ban đầu dùng tiêu đề trang chung. Gói này loại metadata xem trước chứa nội dung bài. Việc ứng dụng kênh tự tạo hoặc lưu bản xem trước nằm ngoài quyền kiểm soát của hệ thống.
4. Các URL API `/api/v1/posts/{postId}` đã gửi trên gateway còn hoạt động tiếp tục mở JSON công khai hiện hành. Trang web áp dụng cho URL phát qua `shareUrl` sau thay đổi. Hỗ trợ host lịch sử phụ thuộc khả năng còn phục vụ host đó.
5. Bước 20 dùng `404 RESOURCE_NOT_FOUND` chung và thông báo **Bài không còn khả dụng**. Đích bỏ nội dung cũ và chỉ công bố trạng thái chung.

[Đặc tả](inputs/uc-14-spec.md) · [UI](inputs/uc-14-ui.md) · [Ghi chú API](inputs/v1-notes.md) · [Kế hoạch đo Sprint 1](inputs/test-plan.md)

## Prompt B · Thiết kế và schema

- **Mobile, SCN-01, SCN-03–04.** Khi bấm chia sẻ, đọc lại `getPublicPost` với đúng ID. Mỗi lượt đang chờ có tối đa một bảng hệ thống. Chuyển nguyên `shareUrl` từ lượt đọc hiện hành. Hủy hoặc quay về giữ chi tiết và điểm vào. Bàn giao chỉ ghi nhận việc mở bảng hệ thống. `404` chuyển sang trạng thái không khả dụng của UC13 và xóa chi tiết cũ. Lỗi mạng, `503` hoặc lỗi mở bảng cho thử lại bằng lượt đọc mới. Hủy hoặc bỏ kết quả khi đích điều hướng, bài hoặc lượt hiện hành đã đổi.
- **Web, SCN-02–04.** Trang đích đọc `getPublicPost` cho ID đã kiểm tra theo phạm vi khách, sau đó lấy ảnh đầu tiên qua `getPublicPostPhoto` nếu có. URL sai hoặc `400` hiển thị liên kết không hợp lệ. `404` xóa nội dung cũ và báo bài không còn khả dụng. Lỗi mạng hoặc `503` khi đọc bài cho tải lại theo cùng ID. Ảnh thiếu hoặc lỗi tạm thời giữ được nội dung văn bản. Khi ảnh trả `404`, đọc lại bài và dùng trạng thái hoặc dữ liệu mới. Ràng buộc mọi phản hồi và kết quả ảnh với lượt mở hiện hành. Khi trình duyệt khôi phục trang, đọc lại trước khi hiển thị lại dữ liệu. Dựng trường văn bản dưới dạng văn bản và giới hạn tải ảnh ở operation công khai đúng bài trên cùng origin.
- **Core và gateway, SCN-01–04.** Dùng origin HTTPS đã kiểm tra từ `LF_PUBLIC_GATEWAY_ORIGIN` và mã bài đã mã hóa để sinh `shareUrl` khi ánh xạ `PublicPost` cho chi tiết và danh sách. Phản hồi dùng cùng quy tắc cho bài cũ, bài mới và fixture. Mount đích web cùng origin qua Nginx. Giữ `GET /api/v1/posts/{postId}` là JSON theo hợp đồng, kể cả khi mở bằng trình duyệt. Core kiểm Found + Open + Visible ở mỗi lượt, kiểm cặp bài–ảnh và revision khi phục vụ bản xử lý. Giữ `no-store` cho `200` và `404` của chi tiết và ảnh. HTML đích dùng `no-store`.
- **Schema.** Dùng migration hiện có 001–014. Giữ dữ liệu `share_url` đã lưu, kiểu URI bắt buộc của `PublicPost.shareUrl`, các operation ID, mã HTTP, và schema JSON. Cập nhật mô tả và ví dụ `shareUrl` theo đích web, cùng kỳ vọng cũ của phép đo Sprint 1. Gói này không cần migration.

[Posts](inputs/posts.yaml) · [Media](inputs/media.yaml) · [PublicPost](inputs/PublicPost.yaml) · [Phản hồi chung](inputs/responses.yaml)

## Prompt C · Tiêu chí bảo mật đề xuất

UC-14 ghi SEC theo tiêu chí chấp nhận, kịch bản và operation. Gói dùng các ID nguồn đó và gán SR ổn định trong Prompt E.

1. **SR-UC14-01** · SCN-01, TC1, M1–M3. Quyền khách, URL không chứa thông tin xác thực và thao tác chỉ đọc. Kiểm request, URL, hành vi bảng hệ thống và dữ liệu trước/sau.
2. **SR-UC14-02** · SCN-02, TC2–TC3, hai operation công khai. Cùng phạm vi đọc cho khách, thành viên và tác giả. Kiểm mức công khai trong JSON, HTML, nội dung hiển thị và ảnh đã xử lý.
3. **SR-UC14-03** · SCN-03, TC4, E1, A2. Kiểm lại điều kiện công khai, cặp bài–ảnh và revision. Dùng phản hồi chung để che trạng thái. Kiểm URL trước/sau theo từng fixture.
4. **SR-UC14-04** · SCN-02–03, hợp đồng Core v1. Kiểm chỉ thị cache tại Core và qua gateway để mỗi lần mở dùng quyền hiện hành.
5. **SR-UC14-05** · SCN-04, E2–E3. Kiểm đúng ngữ cảnh người dùng trong lỗi, thử lại và kết quả đến muộn.
6. **SR-UC14-06** · Quyết định A.2 và A.4, trường `PublicPost.shareUrl`. Xác minh URL hiện hành và tương thích URL API lịch sử cho người đọc.
7. **SR-UC14-07** · Quyết định A.3, TC3. Kiểm metadata phản hồi gốc giới hạn trong thông tin trang chung.

[SEC/PERF](inputs/v1-notes.md) · [Nghiệm thu Core](inputs/acceptance-tests.md)

## Prompt D · Sinh mã và kiểm tra

Sau khi gói được duyệt, triển khai tại worktree đã ghi. Kiểm tra các điểm vào `apps/mobile/PostDetail.tsx`, `apps/mobile/RegistrationFlow.tsx`, `apps/mobile/identity-api.ts`, `apps/core/src/api.ts`, `apps/core/src/modules/posts/feed.ts`, `apps/core/src/modules/posts/post-photos.ts` và `infra/nginx/default.conf.template`. Dùng Expo, React Native, TypeScript và kiểu API đã sinh cho Mobile. Dùng Node.js 22 LTS, Fastify, TypeScript và PostgreSQL hiện có ở Core. Gateway Nginx giữ prefix `/api/v1`. Đích web đọc đồng bộ qua hai operation và không cần Worker. Giữ luồng UC13 và thao tác nhận đồ hiện có. UI áp dụng các yêu cầu vùng chạm, cỡ chữ và công bố trạng thái trong tài liệu đã chốt.

Phạm vi kiểm tra đề xuất gồm build Core, `npm run check:clients`, bộ QA nhanh và kiểm hợp đồng đang dùng. Dùng Docker Compose local với PostgreSQL và media thật để kiểm từ gateway. Dùng browser cho đích web và thiết bị hoặc giả lập với ứng dụng nhận thử nghiệm để xác minh bảng hệ thống, giá trị URI và hủy. Dùng dữ liệu tổng hợp, qua luồng xác thực bình thường khi cần. Kiểm thử handoff tại chỗ, không gửi tới tài khoản hoặc người nhận bên ngoài. Lưu build, request, trạng thái màn và cấu hình đo theo revision. Dùng mock cho chứng cứ hợp đồng hoặc định tuyến khi cần.

[Bối cảnh dự án](inputs/lost-and-found-context.md) · [Kiến trúc](inputs/implementation-baseline.md) · [Stack local](inputs/local-stack.md) · [Nghiệm thu hạ tầng](inputs/acceptance.md) · [Hướng dẫn UI](inputs/ui-guidelines.md)

## Prompt E · Kiểm toán độc lập

Đánh giá từng SR và ràng buộc Prompt D trên revision được giao. Dùng `met` khi đủ bằng chứng, `unmet` khi có sai lệch, `not_evaluable` khi thiếu bằng chứng. Với điều kiện có thể không xảy ra, ghi điều kiện đã quan sát và bằng chứng. Mỗi dòng ghi nguồn, vị trí mã, kết quả kiểm tra, phát hiện và khoảng trống.

- **SR-UC14-01.** Khách và thành viên lấy cùng URL tuyệt đối không chứa credential hay dữ liệu riêng. Mỗi lượt đọc công khai chỉ đọc dữ liệu. Bảng nhận đúng một URL và mở tối đa một lần cho lượt hiện hành. Đối chiếu request, dữ liệu trước/sau, chạm lặp, hủy và quay về từ ứng dụng thử nghiệm.
- **SR-UC14-02.** Với khách, thành viên và tác giả, đối chiếu JSON, URL, DOM và ảnh bằng fixture có dấu hiệu tổng hợp trong trường riêng và ảnh gốc. Kiểm giới hạn trường hiển thị, bản WebP đã xử lý, metadata ảnh và bản văn bản khi ảnh thiếu hoặc lỗi tạm thời.
- **SR-UC14-03.** Lưu URL trước khi đổi fixture sang chờ xác nhận trả đồ, đóng, đã trả, ẩn hoặc gỡ. So sánh với Lost, ID vắng, ảnh sai bài hoặc revision. Kiểm `404` chung ở các lượt đọc ngoài phạm vi, việc xóa nội dung tại đích, đọc lại khi ảnh trả `404`, và dừng trước bảng khi lượt lấy URL bị từ chối.
- **SR-UC14-04.** Đối chiếu `no-store` của phản hồi `200` và `404` của hai lượt API ở Core và qua Nginx, cùng chính sách HTML đích. Mở lại và thử khôi phục trang sau khi trạng thái công khai đổi để xác minh đích đọc lại.
- **SR-UC14-05.** Gây lỗi `503`, mạng, bảng hệ thống, URL sai và `400`. Điều khiển phản hồi đến muộn sau đổi bài, rời màn hoặc thử lại. Kiểm thông báo tương ứng, ID khi thử lại và bỏ dữ liệu ngoài ngữ cảnh.
- **SR-UC14-06.** Đối chiếu URL mới ở danh sách và chi tiết của bài cũ và mới. Mở nguyên URL web từ phản hồi. Với URI API lịch sử trên cùng gateway, kiểm JSON, mã HTTP và cùng quy tắc đọc công khai. Kiểm cấu hình origin tin cậy và tính tương thích của kiểu API.
- **SR-UC14-07.** Đọc HTML gốc và metadata đích. Kiểm metadata không xuất tiêu đề, ảnh hoặc nội dung riêng của bài cho bản xem trước.

## Prompt F · Sửa và nghiệm thu

Ghi revision đầu và thu bằng chứng trên ứng viên đầu. Giao đánh giá Prompt E và đóng băng từng dòng `first_pass_security` cùng số lượng theo trạng thái trước khi sửa. Mỗi sửa chữa có ID, bằng chứng, SR bị ảnh hưởng, revision bắt đầu, thay đổi tối thiểu và kiểm toán lại có phạm vi. Áp giới hạn 10 lần sửa đã bắt đầu theo workflow, và chỉ mở rộng theo yêu cầu hoặc phê duyệt được ghi trong run.

Trên cùng revision cuối, chạy lại nghiệm thu SCN-01–04 và đánh giá đủ SR cùng ràng buộc dự án. Với SCN-05, ghi hai mốc HTTP `getPublicPost`, tỷ lệ hoàn tất cặp lượt đọc và mốc riêng từ chạm liên kết tới nội dung hoặc trạng thái không khả dụng trên đích web. Tách khách và thành viên ở lượt lấy URL, và tách kết quả thành công, `404` kỳ vọng và lỗi. Lưu cấu hình mạng, thiết bị, tải và số mẫu. Dùng cùng URL khi đo đích và phân biệt lượt lấy liên kết với lượt đọc bởi đích web. Báo số đo và khoảng trống. Ngưỡng hiệu năng UC14 cần quyết định riêng nếu được dùng làm điều kiện nghiệm thu.
