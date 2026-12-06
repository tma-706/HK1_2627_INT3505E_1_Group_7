# UC-15 0.3 · Bộ prompt A–F · Bản 0.1

**Chờ duyệt triển khai.** Phạm vi đề xuất gồm SCN-UC15-01 đến SCN-UC15-07 trên Mobile staging HTTPS và Core REST. Checkout `codex/staging-android-verification-radius` ở `759bce7e0c080805037c8ce932ed9dbc8d41158a` có bản thảo tài liệu cục bộ cần giữ nguyên. [Bản ghi lượt chạy và SHA-256 các nguồn](run.json)

## Nguồn đóng băng để duyệt

- `docs/use-cases/detail/uc-15/uc-15-spec.md` 0.3, SHA-256 `2ac64818dacc0e9f5d3f2e2345b4d6cf55c6ac844da716f288af2c177c69b2af`; `uc-15-ui.md` 0.2, SHA-256 `0a85f617215c1a7755209af93ac283f37a72101a98c2feccd2f40a27ff00d84cd`.
- `docs/api/core/v1/openapi.yaml` 1.0.0, SHA-256 `b15adcecb55bc013516b373e181f237c7a56e3c5dd213e3efae5aa82f7fffd9c`; `paths/interactions.yaml` bản diff cục bộ SHA-256 `79227f9821472cd741a2d12e2eaf84a1924d895db8ed2821225d637d31a0b533`. Các schema được tham chiếu là một phần hợp đồng và cần đóng băng cùng bundle khi duyệt.
- `docs/api/core/v1-notes.md` (có diff cục bộ), `docs/core-api/domain-rules.md`, `docs/core-api/acceptance-tests.md`, `docs/project-overview.md` (kiến trúc, tổ chức code), `docs/testing-and-delivery.md` (chiến lược kiểm thử); `docs/use-cases/runs/uc-15-0.3/verification.md` là bằng chứng thiết kế, không phải phê duyệt. Khi resume phải đối chiếu lại toàn bộ nguồn, diff và hash; thay đổi trọng yếu cần duyệt lại.

## A · Phạm vi

Thực hiện M1–M3, A1–A3, E1–E6 theo UC15 và giao diện 0.2: từ chi tiết bài Found qua đăng nhập nếu cần, mở màn UC15 rồi tải 1–3 câu theo thứ tự; kiểm nhập và gửi; lịch sử đã gửi, chi tiết, phân trang, vuốt tải lại và trạng thái truy cập. Quyết định 06/12 chọn GET ở màn UC15, thay cách cũ trong UC13 0.5. Xem thiết kế 0.2 là đích, không xem các khoảng trống staging đã ghi trong UC là hành vi đã đạt. Quyền và dữ liệu phải do Core kiểm lại. Bao gồm các kiểm thử hồi quy thích hợp; không triển khai withdraw/resubmit, UC16 hoặc giao thông báo UC20. Ghi outbox là ranh giới của UC15.

## B · Thiết kế, operation và schema

- SCN-01/02/07: `RegistrationFlow` kiểm lại đúng bài và tác giả sau UC02; `ClaimChatFlow` mở màn rồi `getClaimQuestions` (`GET /posts/{postId}/claim-questions`); không tải câu hỏi từ chi tiết công khai. GET 401/403, 404 che bài không thuộc quyền, 409 không đủ điều kiện; private response `no-store`.
- SCN-01/03/04/05: `submitClaim` (`POST /posts/{postId}/claims`) gửi mỗi ID đúng một lần, trim đầu cuối, chống bấm lặp; Core kiểm quyền, trạng thái và bộ ID lại dưới khóa theo bài. `201` trả `Claim` pending và `Location`; 400 body, 401/403, 404 không khả dụng, 409 xung đột, 422 `CLAIM_QUESTIONS_CHANGED` tại `answers`, 429 `CLAIM_ATTEMPT_LIMIT` với `Retry-After` theo giây. GET hết quota dùng 409. Quota ba lần ghi thành công theo tài khoản–bài trong 30 ngày trượt, mốc đúng 30 ngày loại trước khi tính. Ghi claim, đáp án, `claimSubmitted`, khóa câu hỏi đầu tiên và `newClaim` outbox cùng transaction; không tính lượt khi rollback.
- SCN-05/06/07: `listMyClaims?role=sent` chỉ theo phiên, mới nhất trước; nối trang theo claimId, giữ vị trí, dừng khi hết cursor, lỗi cursor thử trang đầu; `getClaim` kiểm cặp bài–claim và người gửi hoặc tác giả được phép. Dùng vị trí cuộn, refresh và thao tác tương đương TalkBack theo UI. Mọi kết quả bất đồng bộ ràng buộc lần mở, phiên/tài khoản, bài, claim và cursor; hủy client không chứng minh rollback server.
- 422: giữ đáp án theo ID còn tồn tại, tải lại câu hỏi và đợi xác nhận lại. POST timeout/mất mạng/503 là chưa rõ; không tự gửi lại và không kết luận thất bại từ một trang lịch sử trống. Vấn đề định danh lần gửi còn chờ quyết định bên dưới.
- Giữ schema hiện tại: `VerificationQuestions.questions` 1–3; `ClaimAnswerSubmission.answers` 1–3, chỉ `questionId` và `answer`, không trường bổ sung; `Claim` có ID, trạng thái, timestamps, answers, conversationId; `MyClaimPage` gồm items và nextCursor nullable. Không đề xuất migration hay thay hợp đồng trong bundle này; nếu quyết định tương quan đòi schema/API mới, thiết kế và duyệt lại trước khi sửa. Không coi cấu trúc hiện tại là bảo đảm idempotency.
- `RegistrationFlow` điều phối điểm vào và trở về đúng bài sau UC02. `ClaimForm`, `ClaimList` và `ClaimDetail` trong `ClaimChatFlow.tsx` gọi `claim-chat-api.ts` qua `gatewayFetch` ở chế độ HTTPS. Dùng lại mẫu `Inbox` cho danh sách kéo làm mới và phân trang. Giữ luồng duyệt của tác giả và các thao tác UC19 tại các điểm vào đang dùng.
- `api.ts` đăng ký `registerVerificationRoutes` cho tải câu hỏi, gửi và đọc claim, và `registerClaimConversationRoutes` cho lịch sử. `draftHandler` gọi `withSession` để kiểm phiên, quyền chức năng và chạy operation trong transaction. `verification-claims.ts` dùng `foundPost` với khóa theo bài, chung với sửa câu hỏi và duyệt claim. `claim-decisions.ts` định phạm vi từng trang theo tài khoản, vai trò, thứ tự và cursor. Kiểm Core với dữ liệu cũ, gửi lặp và các thao tác cùng bài.

## C · Phạm vi an toàn được chọn

Đặc tả gắn nhãn SEC theo SCN. Các mã `SEC-UC15-*` được đề xuất cho lượt chạy này và gắn với từng SR trong Prompt E.

- **SEC-UC15-01 → SR-01** · E1, SCN-02/06 và Quy tắc nghiệp vụ, mục quyền. Bảo vệ bốn operation theo phiên, chính sách tài khoản và quyền đối với tài nguyên.
- **SEC-UC15-02 → SR-02** · SCN-02/06 và Quy tắc nghiệp vụ, mục dữ liệu và log. Giới hạn câu hỏi và câu trả lời theo bản chiếu, bảo vệ cache và loại nội dung nhạy cảm khỏi log.
- **SEC-UC15-03 → SR-03** · M2, E4, SCN-01/05 và schema `ClaimAnswerSubmission`. Chỉ ghi đáp án có cấu trúc hợp lệ và khớp bộ câu hỏi hiện hành.
- **SEC-UC15-04 → SR-04** · M3, E2/E3, SCN-01/03/04 và Quy tắc nghiệp vụ, mục vòng đời. Giữ ràng buộc khi ghi đồng thời, tính quota và xếp duy nhất một sự kiện cho đúng tác giả trên mỗi ghi thành công.
- **SEC-UC15-05 → SR-05** · A2/A3, E5/E6, SCN-05–07 và Quy tắc nghiệp vụ, mục cursor. Giữ kết quả đọc và ghi đúng ngữ cảnh, bảo vệ phân trang và tránh tự gửi lại khi chưa rõ kết quả.

## D · Chỉ dẫn sinh mã sau phê duyệt

Triển khai trên checkout đã ghi ở Prompt A qua các điểm vào Prompt B. Xem diff trước khi sửa và giữ thay đổi cục bộ. Mobile sở hữu điều hướng, dữ liệu hiển thị và vòng đời request. Core giữ quyền và giao dịch trong module sở hữu nghiệp vụ, route xử lý HTTP. Mobile dùng API client và kiểu sinh từ OpenAPI. Quy tắc thuần phát sinh nhu cầu chia sẻ phải qua package có `exports`; Mobile tuyệt đối không import từ `apps/core/`. Rà hướng phụ thuộc, trách nhiệm của từng module và hành vi các caller UC07, UC13, UC16 và UC19. Ưu tiên giữ Core hiện có khi bằng chứng xác nhận đúng hợp đồng. [Kiến trúc và tổ chức codebase](../../../project-overview.md#tổ-chức-codebase)

Đối chiếu request, response và mã lỗi trong `interactions.yaml`, schema và ghi chú v1. Dùng dữ liệu tổng hợp. Ghi riêng thời gian từ chạm đến hiện câu hỏi, từ chạm gửi đến hiện kết quả, độ trễ HTTP theo operation và thời gian phục hồi khi đo được. Giao thông báo và phép đo từ commit đến nhận thuộc UC20. Đặc tả chưa chốt ngưỡng PERF cho UC15. [Chiến lược kiểm thử](../../../testing-and-delivery.md#chiến-lược-kiểm-thử)

## E · Chỉ dẫn đánh giá độc lập

- **SR-01.** Cần bằng chứng Core HTTP về người gửi, tác giả, người ngoài, phiên thiếu/hết hạn và tài khoản thiếu quyền. Đối chiếu `401`, `403`, `404 RESOURCE_NOT_FOUND` chung và quyền đọc qua đúng cặp bài–claim. Trên Mobile xác nhận đăng nhập quay lại đúng bài và chỉ màn gửi gọi GET câu hỏi.
- **SR-02.** Rà các bản chiếu và header trên HTTP, cùng cấu hình và log đã lọc. Bản công khai và lịch sử dạng tóm tắt giữ đúng trường công khai/tóm tắt. Câu hỏi, đáp án và token được loại khỏi log. Phản hồi riêng tư có `no-store`.
- **SR-03.** Kiểm bộ 1 và 3 câu đúng thứ tự, câu thiếu/trống, body sai cấu trúc và bộ ID thiếu/trùng/đã đổi. Đối chiếu `400` hoặc `422` với mã trường đúng, số bản ghi trong DB và việc Mobile yêu cầu xác nhận lại sau khi đọc bộ mới.
- **SR-04.** Kiểm qua Gateway và PostgreSQL trong tranh chấp cùng bài, thay trạng thái và cạnh tranh với sửa câu hỏi. Xác nhận một lần ghi thắng đối với cặp tài khoản–bài có claim trùng, khóa câu hỏi và ghi outbox đúng tác giả. Đối chiếu rollback, cửa sổ 30 ngày, `Retry-After` làm tròn lên, dữ liệu claim đã kết thúc và tách quota giữa tài khoản/bài.
- **SR-05.** Đối chiếu cursor theo phiên và vai trò, nối đúng thứ tự và không trùng claim. Dùng test double và Mobile ứng viên để kiểm phản hồi đến muộn, đổi ngữ cảnh, lỗi đọc và mất phản hồi POST. Rà việc chỉ khẳng định claim đã xuất hiện khi có bằng chứng theo quyết định được duyệt.

Mỗi SR ghi SCN, revision, điều kiện áp dụng, đường dẫn bằng chứng và `met`, `unmet` hoặc `not_evaluable`. Ghi các ràng buộc kiến trúc và chất lượng tại Prompt D trên cùng revision. Đóng băng `first_pass_security`, số lượng theo trạng thái và khoảng trống trước sửa. Ghi riêng bằng chứng mock và bằng chứng runtime. Lần đánh giá cuối dùng revision đã nghiệm thu.

## F · Sửa và nghiệm thu

Mỗi lỗi có bằng chứng được ghi ID sửa, SR ảnh hưởng và revision bắt đầu; thực hiện sửa tối thiểu, kiểm lại và yêu cầu đánh giá tập trung. Tối đa 10 lần sửa đã bắt đầu, kể cả thất bại hoặc gián đoạn; cần yêu cầu hoặc phê duyệt riêng cho lần bổ sung. Cuối cùng chạy lại kiểm thử và đánh giá toàn bộ SR trên cùng revision; ghi kết quả cuối, hạn chế và các kịch bản chưa xác minh. Chỉ chốt hoàn tất khi runtime và đánh giá cuối đáp ứng điều kiện.

Chạy `npm run check:clients`, `npm run test:qa:fast` và `npm run test:contract -- --spec-only`. Trên stack Core cô lập qua Gateway, chạy `node tests/core-verification-questions.mjs` và `node tests/core-claim-chat.mjs` với CA cục bộ và dữ liệu tổng hợp. Hai suite hiện có bao phủ cạnh tranh sửa câu hỏi, quota, lịch sử và duyệt. Bổ sung ca kiểm tập trung cho gửi trùng cùng tài khoản, biên quota và outbox nếu suite chưa có bằng chứng tương ứng. `npm run test:integration:core` có thể chạy hồi quy chung, nhưng bộ Newman hiện ghi UC15 là khoảng trống. [Hướng dẫn stack Core](../../../core-api/README.md)

Kiểm các bước Mobile trên Android từ bản ứng viên dùng `EXPO_PUBLIC_TRANSPORT=https`. Bao phủ đổi phiên/bài, mất phản hồi, giữ vị trí, retry đúng cursor, TalkBack, cỡ chữ lớn, bàn phím và Back. Dùng test double cho các thứ tự phản hồi cần điều khiển. Gắn bằng chứng với môi trường thực tế và ghi điều kiện còn thiếu.

## Quyết định cần người yêu cầu chốt trước phần phụ thuộc

1. **POST chưa rõ kết quả.** Đề xuất giữ Core REST 1.0.0. Mobile giữ dấu hiệu chưa rõ theo tài khoản và bài khi người dùng rời hoặc mở lại trong phiên ứng dụng. Người dùng đối chiếu lịch sử và chi tiết. Mobile giữ trạng thái chưa rõ khi chỉ có mục giống nhau về thời gian hoặc đáp án, hoặc trang vừa đọc chưa thấy mục khớp. Dữ liệu xác minh không được lưu bền chỉ để hỗ trợ đối chiếu. Nếu cần tự động xác nhận chính xác lần POST giữa nhiều phiên/thiết bị hoặc sau khi khởi động lại, cần quyết định hợp đồng nhận dạng lần gửi rồi duyệt lại SCN-05/07 và phạm vi schema tương ứng.
2. **Phiên, quyền và quota trên UI.** Đề xuất ẩn và xóa câu hỏi/câu trả lời trên màn khi nhận `401`, `403` hoặc `404`. `401` dùng điểm vào UC02 và quay về đúng bài để Core kiểm lại. `403` hoặc `404` cho quay lại bài. `400` báo dữ liệu bị từ chối, `409` dùng thông báo xung đột chung, và `429` dùng nhãn hết lượt với thời điểm có thể thử lại nếu `Retry-After` hợp lệ. Các hình giữ biểu mẫu sau `401`, `403`, `404` trong UI 0.2 ghi hiện trạng staging. Phê duyệt phương án này sẽ chốt hành vi đích cho SCN-02/03/04.

Phê duyệt phải ghi người duyệt, thời điểm, quyết định cho các điểm trên và phiên bản chính xác của bundle; thay đổi trọng yếu cần duyệt lại. Model soạn và model đánh giá ghi theo thông tin thực tế trong bản ghi điều phối; không suy đoán.
