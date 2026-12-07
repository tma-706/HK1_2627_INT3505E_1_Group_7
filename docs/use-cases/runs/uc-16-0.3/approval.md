# UC‑16 0.3 · Bộ prompt A–F · Bản 0.1

**Chờ duyệt triển khai · 07/12/2026.** Đích là Mobile Android HTTPS trên checkout hiện tại, nhánh `codex/staging-android-verification-radius`, nền `8b6f26c716234b82f256812629a1acee82f781c5`. Run record ghi SHA‑256 của đặc tả, giao diện, OpenAPI và các tài liệu nguồn, kể cả diff cục bộ đã dùng khi soạn. Phê duyệt áp dụng cho đúng bộ prompt và các nguồn này. Khi nguồn thay đổi trọng yếu, đối chiếu và duyệt lại phần ảnh hưởng. [Bản ghi](run.json) · [UC‑16 0.3](../../detail/uc-16/uc-16-spec.md) · [UI 0.2](../../detail/uc-16/uc-16-ui.md)

## A · Phạm vi

Triển khai màn duyệt claim Found của tác giả theo UC‑16 0.3 và UI 0.2. Bao phủ SCN‑UC16‑01–04, SCN‑UC16‑06 và phần biên nhận, quyền đọc kết quả, ghi outbox trong SCN‑UC16‑05. Áp dụng hai quyết định ngày 07/12/2026. Core áp dụng từng lượt còn hợp lệ sau khi tuần tự hóa, tối đa một claim được chấp nhận. Tác giả thấy kết quả ngay. Core ghi `claimDecision` cho mỗi người gửi có claim đổi trạng thái và bàn giao cho UC20.

Mobile sử dụng Core REST 1.0.0 theo OpenAPI 3.1.0 và hội thoại hiện hành của UC19. Phần giao và hiển thị thông báo là phạm vi UC20. Đích nghiệm thu là bản Android dùng transport HTTPS với dữ liệu tổng hợp và Core cô lập. APK SQLite chưa có luồng claim. Phạm vi thay đổi mã là Mobile và kiểm thử tập trung khi cần bổ sung bằng chứng. Phát hiện đòi sửa Core, HTTP, schema hoặc migration được trình duyệt phạm vi trước khi áp dụng. [OpenAPI](../../../api/core/v1/openapi.yaml) · [Ghi chú v1](../../../api/core/v1-notes.md#uc16--duyệt-yêu-cầu-nhận-đồ) · [Phạm vi Core](../../../core-api/scope.md#ánh-xạ-uc-sang-operationid)

## B · Thiết kế và dữ liệu

- **M1, A2, E4 và SCN‑03/06.** Bắt đầu tại `PostDetail` → `RegistrationFlow` → `ClaimChatFlow.ClaimReviewList`. Tác giả gọi `listPostClaims` qua `claim-chat-api.ts`. `ClaimPage` có các hàng tóm tắt, thứ tự mới nhất trước theo `createdAt` và `claimId`, mặc định 20, tối đa 50. Mỗi hàng hiển thị trạng thái và giờ gửi, chạm cả hàng để mở đúng cặp bài–claim. Dùng thành phần hàng, điều hướng và mẫu `FlatList` hiện có. Tự tải khi cuộn gần cuối và còn cursor, chỉ một lượt đang chạy. Nối theo `claimId`, giữ vị trí cuộn, dừng khi hết cursor. Vuốt ở đầu để đọc trang đầu. Sau lỗi trang tiếp theo, giữ hàng đã tải, tạm dừng tự tải, vuốt để thử cursor lỗi. Nếu cursor bị từ chối, lần vuốt tiếp theo lấy trang đầu. Áp dụng trên cả nội dung rỗng hoặc ngắn và có thao tác tương đương cho TalkBack.
- **M1, M4, E1 và SCN‑01/03/05/06.** `ClaimDetail` gọi `getClaim` bằng đúng cặp ID. Tác giả đọc câu hỏi qua `getPostVerificationQuestions`, ghép theo `questionId`. Khi claim đã đọc thành công nhưng thiếu bộ câu hỏi, hiện nhãn theo thứ tự. Vuốt xuống để đọc lại chi tiết. Với lượt đọc bị từ chối, dọn dữ liệu ngoài quyền và dùng thông báo 401, 403 hoặc 404 phù hợp. Người gửi đọc các claim của mình qua `listMyClaims?role=sent` hoặc `getClaim`. Chỉ bên được chấp nhận dùng `conversationId` để tới UC19. Dùng đường quay lại hiện có, đọc lại trạng thái của bài khi về danh sách.
- **M2–M4, A1, E2–E3 và SCN‑01/02/04.** `ClaimDecision` chỉ chứa `decision` là `approve` hoặc `reject`. Mỗi lượt POST cần xác nhận. Chặn bấm lặp và vuốt làm mới khi đang ghi, rồi áp dụng phản hồi cho đúng phiên, bài, claim và lần mở. `200` trả `approved` cùng ID chat hoặc `rejected` với ID null. `409 CLAIM_DECISION_CONFLICT`, `503` hoặc mất phản hồi dẫn đến đọc lại claim. Khi GET còn `pending`, giao diện giữ khả năng đối chiếu và chỉ gửi POST mới khi tác giả chủ động xác nhận. Dừng áp dụng phản hồi cũ khi người dùng rời màn hoặc đổi ngữ cảnh.
- **Core và SCN‑01–05.** `registerClaimConversationRoutes` dùng `draftHandler` và quyền theo phiên. `listPostClaims` và `decideClaim` thuộc `claim-decisions.ts`. `getClaim` dùng `readVerificationClaim`. Quyết định và gửi claim dùng chung khóa bài. Chấp nhận ghi claim đích, `superseded` các claim chờ, lịch sử, hội thoại và outbox cùng giao dịch. Từ chối chỉ đổi claim đích. Dữ liệu kết thúc trước đó giữ trạng thái. Chỉ mục unique một phần bảo vệ bất biến một chấp nhận. Hợp đồng, schema và migration hiện hành là baseline để hồi quy. [API tương tác](../../../api/core/v1/paths/interactions.yaml) · [Mô hình dữ liệu](../../../core-api/data-model.md) · [Quy tắc nghiệp vụ](../../../core-api/domain-rules.md) · [Tích hợp](../../../core-api/integration-contracts.md)

## C · Phạm vi bảo mật đề xuất

Các mã SEC dưới đây dùng cho lượt UC‑16 này. Chúng truy vết nhãn SEC trong đặc tả, hợp đồng và quy tắc dự án.

- **SEC-UC16-01 → SR-UC16-01.** Bảo vệ quyền theo phiên và tài nguyên ở SCN‑03 và truy cập hội thoại ở SCN‑01.
- **SEC-UC16-02 → SR-UC16-02.** Giới hạn trường đọc, cache riêng tư và dữ liệu log ở SCN‑03.
- **SEC-UC16-03 → SR-UC16-03.** Ràng buộc cursor với tài khoản, bài và truy vấn ở SCN‑03/06.
- **SEC-UC16-04 → SR-UC16-04.** Giữ đúng giao dịch quyết định, lịch sử, trạng thái cũ và quyền chat ở SCN‑01/02/04.
- **SEC-UC16-05 → SR-UC16-05.** Giữ hành vi nhất quán khi xung đột, quyết định lặp hoặc mất phản hồi ở SCN‑04.
- **SEC-UC16-06 → SR-UC16-06.** Ràng buộc phản hồi bất đồng bộ vào đúng ngữ cảnh, dọn trạng thái khi quyền đọc bị từ chối ở SCN‑03/04/06.
- **SEC-UC16-07 → SR-UC16-07.** Giữ đúng phạm vi người nhận và dữ liệu tối thiểu của outbox ở phần Core của SCN‑05.

## D · Chỉ dẫn triển khai sau phê duyệt

Sửa tại module Mobile đang sở hữu luồng. Đối chiếu diff rồi giữ các chỉnh sửa cục bộ, gồm Worker email đang được sửa ở Core. Tái sử dụng `Page`, `ReadStatus`, `useWrite`, cơ chế hủy request và mẫu phân trang phù hợp từ `SentClaimList` hoặc `Inbox`. Theo đúng bước xử lý cursor của UC16 khi hành vi mẫu UC15 khác. Nếu chia sẻ logic, kiểm hồi quy các caller hiện hành của UC15 và UC19. Giữ `RegistrationFlow` là lớp điều phối. Mobile gọi API qua client hiện có và giữ độc lập với `apps/core/`. Quy tắc thuần thực sự cần dùng chung đi qua package có `exports`. Core tiếp tục sở hữu quyền, trạng thái và giao dịch. [Kiến trúc](../../../project-overview.md#kiến-trúc-phần-mềm) · [Tổ chức codebase](../../../project-overview.md#tổ-chức-codebase) · [UI 0.2](../../detail/uc-16/uc-16-ui.md)

Giữ thứ tự đọc TalkBack và hành vi Back. Hiện thông báo bằng chữ và chỉ báo tiến trình đúng vùng. Tránh để câu trả lời, token hoặc dữ liệu phiên xuất hiện trong log hay ảnh nghiệm thu. Tách thời gian đọc trang, tải chi tiết, quyết định và đối chiếu sau lỗi khi đo được. Ngưỡng độ trễ UC‑16 chưa được duyệt. [Chiến lược kiểm thử](../../../testing-and-delivery.md#chiến-lược-kiểm-thử) · [Nghiệm thu Core](../../../core-api/acceptance-tests.md)

## E · Chỉ dẫn đánh giá độc lập

- **SR-UC16-01.** Đối chiếu `CoreSession`, kiểm tác giả bài Found ở danh sách/quyết định và người gửi hoặc tác giả được phép ở chi tiết. Kiểm tài khoản thử có vai trò tương ứng qua HTTP, `401`, `403`, `404 RESOURCE_NOT_FOUND` và hai bên được phép vào đúng hội thoại.
- **SR-UC16-02.** Đối chiếu schema và phản hồi đọc danh sách/chi tiết. Danh sách chỉ chứa tóm tắt, câu trả lời vào đúng chi tiết được cấp quyền, phản hồi riêng có `Cache-Control: no-store`. Rà log của đường xử lý, dữ liệu UI và ảnh bằng chứng để bảo vệ nội dung xác minh và token.
- **SR-UC16-03.** Kiểm quyền từng trang, cursor đúng tài khoản và bài, thứ tự ổn định, giới hạn mặc định 20/tối đa 50, và phản hồi hợp đồng khi cursor không hợp lệ. Kiểm giao diện nối theo ID, thấy trạng thái mới sau đọc lại và giữ vị trí cuộn khi tải thêm.
- **SR-UC16-04.** Đối chiếu mã và thực thi HTTP/PostgreSQL. Một lần chấp nhận hợp lệ tạo đúng hội thoại, cập nhật claim chờ khác và dừng nhận claim. Từ chối giữ trạng thái claim khác. Kiểm dữ liệu claim đã kết thúc và bằng chứng giao dịch giữ nhất quán trạng thái, lịch sử, chat và outbox khi rollback.
- **SR-UC16-05.** Kiểm hai lượt chấp nhận và một lượt lặp, hai lượt từ chối khác claim, cùng hai thứ tự giữa gửi claim và chấp nhận. Trên Mobile hoặc test double ở biên HTTP, kiểm xung đột và mất phản hồi dẫn tới GET, và POST lần nữa cần xác nhận tường minh.
- **SR-UC16-06.** Dùng phản hồi có độ trễ điều khiển để kiểm rời màn, đổi phiên, đổi bài, đổi claim và tải trang kế tiếp. Kết quả cũ chỉ tác động tới ngữ cảnh còn hiệu lực. Lỗi từ chối quyền đọc dọn dữ liệu cũ. Kiểm luồng vuốt xuống cho trạng thái rỗng, lỗi, cursor bị từ chối và khi đang xử lý.
- **SR-UC16-07.** Kiểm tác giả thấy phản hồi, người gửi có thể đọc đúng kết quả và mỗi claim vừa đổi trạng thái có đúng một `claimDecision` cho người gửi tương ứng. Đối chiếu trường tối thiểu và thời điểm commit bằng PostgreSQL. Bằng chứng bàn giao tới outbox dùng để đánh giá SR này, còn nghiệm thu phát thông báo thuộc UC20.

Mỗi SR ghi revision, điều kiện áp dụng, bằng chứng và trạng thái `met`, `unmet` hoặc `not_evaluable`. Kiểm cả hướng phụ thuộc, ranh giới module, tái sử dụng quy tắc và tác động caller tại cùng revision. Đóng băng bảng `first_pass_security` và các tổng trước khi sửa. Bằng chứng từ mock chỉ dùng cho routing hoặc hợp đồng.

## F · Sửa và nghiệm thu

Sau phê duyệt, build và chạy `npm run check:clients`, `npm run test:qa:fast` và `npm run test:contract -- --spec-only`. Dùng các suite claim và quyết định hiện có. Có thể bổ sung ca kiểm có khoảng trống cụ thể, ưu tiên đường ứng dụng đang gọi. Nếu runner trong sandbox gặp `spawn EPERM`, kiểm cùng tập ca theo tiến trình thích hợp và ghi đúng phạm vi. [Core claim unit](../../../../tests/core-claims.unit.test.mjs) · [Core quyết định unit](../../../../tests/core-uc19-decisions.unit.test.mjs) · [Mobile claim test](../../../../tests/uc-15-mobile.test.mjs)

Kiểm `tests/core-claim-chat.mjs` trên stack Core HTTPS/PostgreSQL cô lập với CA test và tài khoản tổng hợp. Xác nhận cấu hình trỏ đúng đích test trước khi chạy script có ghi fixture. Kiểm Android bằng bản ứng viên HTTPS trên thiết bị hoặc emulator, bao gồm cuộn, vuốt xuống, phục hồi sau lỗi, Back, chữ lớn và TalkBack. Mọi thao tác ghi ở stack dùng tạm. Trạng thái Docker engine, thiết bị Android và kết nối giữa hai lớp cần xác minh sau phê duyệt. [Hướng dẫn Core](../../../core-api/README.md) · [Hướng dẫn build Android HTTPS](../../../core-api/render-staging.md) · [Suite Core qua HTTP](../../../../tests/core-claim-chat.mjs)

Mỗi sửa có ID, bằng chứng, phạm vi SR, revision trước/sau, kiểm tra và một lần đánh giá lại tập trung. Giới hạn mặc định là 10 lượt sửa đã bắt đầu. Khi thêm phạm vi hoặc vượt giới hạn, cần phê duyệt riêng. Kết thúc bằng runtime và đánh giá toàn bộ SR trên cùng revision, ghi rõ lớp và kịch bản còn thiếu bằng chứng.
