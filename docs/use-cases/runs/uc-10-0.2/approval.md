# UC10 0.2 — Gói đề xuất phê duyệt

**Trạng thái:** bản dự thảo, chưa được phê duyệt; chờ duyệt trước khi sinh mã hoặc áp dụng migration. Phê duyệt phải trỏ tới toàn bộ nội dung cụ thể của gói này sau khi rà soát, bao gồm các thay đổi hợp đồng đề xuất. Mọi thay đổi vật chất sau đó cần phê duyệt lại. Bản này không xác nhận rằng các tính năng đã tồn tại hoặc đã được kiểm thử.

## Nguồn và phạm vi bảo toàn

- `docs/use-cases/detail/uc-10/uc-10-spec.md` và `uc-10-ui.md`, phiên bản 0.2 pending approval, R1–R3; toàn bộ SCN-UC10-01…09. Nền mã `1d6274d` cùng các thay đổi chưa commit trong checkout; không coi diff hiện hành là revision bất biến. Trước phê duyệt phải lưu hash nội dung của hai tài liệu, OpenAPI và các diff liên quan trong hồ sơ run để đóng băng chính xác đầu vào.
- `docs/api/core/v1/openapi.yaml`, OpenAPI 3.1.0, API 1.0.0 `/api/v1`, cùng diff chưa commit tại `paths/posts.yaml`, `paths/moderation.yaml`, `paths/communication.yaml`, `components/schemas/ReturnRequest.yaml` và `ReturnDisputeReport.yaml`; `docs/api/core/v1-notes.md`, `docs/core-api/domain-rules.md`, `scope.md`, `acceptance-tests.md`. Các đề xuất bổ sung bên dưới chưa có trong hợp đồng đó.
- Kiến trúc và kiểm thử: `docs/project-overview.md` mục Kiến trúc phần mềm và Tổ chức codebase; `docs/testing-and-delivery.md` mục Chiến lược kiểm thử; `docs/core-api/data-model.md`, `integration-contracts.md`, `db/migrations/` và `.agents/lost-and-found-context.md`.
- Điểm vào hiện có cần xác nhận lại trước sinh mã: `apps/core/src/api.ts`, `modules/posts/my-posts.ts`, `modules/conversations/claim-conversations.ts`, `message-notifications.ts`, các module claims và tầng lưu trữ; Mobile `MyPostsFlow.tsx`, `claims/ConversationScreen.tsx`, adapter tương ứng và `offline/api.ts`. `App.tsx` đi qua `RegistrationFlow`/`Feed`; APK hiện dùng SQLite offline, không có trạng thái chung hai tài khoản. Không giả định route UC10, báo cáo, hàng đợi hay Worker đã được nối chỉ vì OpenAPI mô tả chúng. Phải đối chiếu route, adapter và test thực tế trước khi bổ sung điểm vào thiếu.

## Đề xuất schema và hợp đồng cần quyết định

1. Thêm bản chiếu dành cho hai bên, kế thừa các trường ReturnRequest, với viewerRole (initiator hoặc counterpart), myCancellationConsent và otherCancellationConsent (boolean hoặc null), cùng myDisputeReceipt (biên nhận của chính người xem hoặc null). Dùng cho getReturnRequest và nhánh khởi tạo của ClosureResult. Danh sách Admin tiếp tục dùng ReturnRequest trung lập để tránh gán cho Admin vai trò của một bên.
2. Bổ sung projection có thẩm quyền cho chi tiết bài của tác giả và `PostLifecycle`: `canReopen: boolean`, được Core tính từ quyền, lần đóng hiện hành, giới hạn 7 ngày, lịch sử tương tác được chấp nhận và visibility. Không suy luận từ đồng hồ thiết bị; thao tác ghi vẫn kiểm tra lại trong transaction. Xác định và cập nhật schema của operation đọc chi tiết tương ứng và các consumer, không chỉ phản hồi ghi.
3. Sự kiện returnReminder tiếp tục dùng resourceId làm ID yêu cầu. Bổ sung postId cho riêng loại sự kiện này để người nhận mở getReturnRequest. Kiểm quyền lại khi mở và giữ tương thích với thông báo cũ của UC19.
4. Thiết kế migration tăng dần theo schema thực tế: lưu yêu cầu gắn bài/tương tác, người khởi tạo, thời điểm và trạng thái, hai ý kiến hủy; ràng buộc một yêu cầu đang chờ cho bài; lưu sự kiện nhắc duy nhất theo yêu cầu/mốc và báo cáo tranh chấp duy nhất theo người gửi/yêu cầu. Dùng khóa ngoại, ràng buộc và transaction phù hợp engine thực tế; giữ dữ liệu cũ, không xóa hay tái diễn giải dữ liệu ngoài phạm vi. Chi tiết tên bảng và migration được xác định từ schema hiện có. Các ngưỡng dùng đồng hồ Core, không tin thời gian client.
5. `ReturnDisputeReport` dùng `reason: other`, `returnRequestId`, ghi chú tùy chọn; kiểm đúng quan hệ và hai bên ngay cả Lost riêng tư; không tính báo cáo tranh chấp vào ngưỡng ẩn công khai. Biên nhận chỉ người gửi, hàng đợi chỉ Admin có quyền; tranh chấp không đổi trạng thái bài/yêu cầu.
6. Đề xuất quyền Admin hẹp `return_reviews:read` chỉ cho `listPendingReturnReviews`; ánh xạ role theo cơ chế quyền Core thực tế, không cấp quyền xử lý hay quyền kiểm duyệt khác. Nếu chính sách vai trò hiện hành không cho xác định ánh xạ, dừng phần ánh xạ để xin quyết định.
7. Khi mất phản hồi báo cáo, người dùng vuốt xuống để làm mới. Mobile đọc myDisputeReceipt qua getReturnRequest, kể cả khi mất receipt ID. Core lọc theo người gửi và đúng yêu cầu. Nếu đã có biên nhận, mở biên nhận hiện có; nếu chưa có, cho gửi lại. Ràng buộc duy nhất bảo vệ hai lần gửi đồng thời.
8. Đề xuất ranh giới mở lại: chỉ khi `now < closedAt + 7 ngày`; tại đúng mốc và sau đó từ chối. Với bản ghi cũ không có `closedAt` đáng tin cậy hoặc không chứng minh được lịch sử tương tác, `canReopen: false` và từ chối an toàn, không suy đoán hay backfill thời gian. Đây là lựa chọn cần phê duyệt vì UC nói trong 7 ngày nhưng chưa định nghĩa chính xác biên và dữ liệu cũ.

Đây là lựa chọn đề xuất để giải quyết khoảng trống M3/A2/A3 và SCN-02/05/07, không phải mô tả hợp đồng đã được chấp nhận. Việc phê duyệt cần bao gồm các thay đổi API/schema này; nếu không, giữ phần UI tương ứng bị chặn và không tự ý thay thế bằng suy đoán từ client.

## Prompt A — Phạm vi

Triển khai UC10 0.2 SCN-01…09 theo các nguồn đã đóng băng, Core HTTP và Mobile có kết nối Core, bao gồm nhắc 24/48 giờ, hàng đợi Admin qua API, chat chỉ đọc, báo cáo tranh chấp và phục hồi UI. Giao diện xử lý cuối của Admin ngoài phạm vi. APK SQLite offline không thể chứng minh trao đổi hai phiên; không giả lập dữ liệu cục bộ như nguồn sự thật chung. Không triển khai hoặc thay đổi hành vi ngoài UC10; bảo toàn các thay đổi hiện có của người dùng.

## Prompt B — Thiết kế và ánh xạ

| SCN | Điểm thực thi và kết quả |
| --- | --- |
| 01 | `closePost` với `returnedViaApp` ghi xác nhận đầu và chuyển bài chờ nguyên tử; `getReturnRequest`, `confirmPostReturn` chỉ bên còn lại xác nhận trước hạn; bài `returned`, yêu cầu `confirmed`, chat chỉ đọc. Kiểm Lost/Found và cả hai hướng khởi tạo. |
| 02 | Worker dựa `startedAt` tạo tối đa một nhắc mỗi mốc 24/48 giờ cho bên còn lại nếu vẫn chờ tại mốc; `listMyNotifications` chỉ trả người nhận; chạy lại không nhân bản. |
| 03–04 | Tại và sau 72 giờ xác nhận trả 409 `RETURN_CONFIRMATION_CONFLICT`, không đổi trạng thái; yêu cầu còn chờ vào `listPendingReturnReviews` từ đúng 7 ngày, không tự đóng bài. |
| 05 | `setMyReturnCancellation` ghi ý kiến đúng bên; chỉ hai đồng ý mới hủy yêu cầu và mở bài. Xác nhận cạnh tranh với đồng ý thứ hai chỉ có một kết cục cuối. |
| 06–07 | `closePost` thông thường chỉ tác giả với ba lý do; chat chỉ đọc. `reopenPost` chỉ tác giả, closed hợp lệ trong 7 ngày, không có tương tác từng được chấp nhận và không hidden/removed; returned không mở lại. |
| 08 | `reportPost`/`getMyReportReceipt` và `listPendingReturnReviews` bảo vệ quan hệ, quyền, dữ liệu riêng; báo cáo hợp lệ vào hàng đợi ngay, chống trùng, không đổi trạng thái hoặc kích hoạt ngưỡng ẩn công khai. |
| 09 | Các operation trả lỗi theo hợp đồng; Mobile khóa gửi lặp, giữ ghi chú khi còn quyền, xóa dữ liệu riêng khi mất quyền, hủy/bỏ phản hồi theo phiên và ngữ cảnh bài/yêu cầu; vuốt xuống để làm mới trước khi thử lại khi kết quả ghi chưa rõ. |

HTTP xử lý xác thực, kiểm tra đầu vào và ánh xạ lỗi; quy tắc nhiều bước thuộc module sở hữu vòng đời bài, phối hợp claims/conversations và dữ liệu trong transaction. Tái sử dụng chính sách phiên, quyền tài nguyên, chat và thông báo hiện hành sau khi kiểm chứng. Đối chiếu postId/requestId/interactionId và điều kiện hiện hành khi ghi; không tin quyết định UI. Trường hợp chat và bài đổi trạng thái cùng lúc phải có kết quả nhất quán ở điểm đọc/ghi thực tế.

Core hiện có route hội thoại tại apps/core/src/modules/claims/claim-conversation-routes.ts, tra biên nhận theo người gửi trong modules/conversations/message-reports.ts và Worker gọi deliverMessageNotifications. Migration 007 bảo đảm tối đa một tương tác đã chấp nhận trên mỗi bài; migration 018 hiện chỉ cấp một số quyền Worker theo loại sự kiện. Mở rộng đúng quyền cho tác vụ nhắc. Gắn quyền đọc hàng đợi vào tài khoản bằng dữ liệu phía máy chủ, thu hồi có hiệu lực ở lượt gọi kế tiếp. Chứng minh quyền bằng fixture tích hợp có và không có quyền. Đối với đối tác mở từ chat và tác giả mở từ chi tiết, thêm bản chiếu tối thiểu theo người xem trên getConversation và getMyPost cho ID yêu cầu hiện tại và quyền khởi tạo. Giao diện đọc trạng thái chi tiết qua getReturnRequest, dùng lại các màn đã có và hỗ trợ vuốt xuống để làm mới kể cả khi nội dung rỗng hoặc ngắn.

## Prompt C — Phạm vi an ninh đề xuất

UC 0.2 không gắn mã SEC catalog cụ thể; không tự tạo mã SEC giả. Dùng các tiêu chí dựa trực tiếp vào R1–R3 và SCN, với SR ổn định ở Prompt E: xác thực/phiên (E1), quyền tài nguyên và dữ liệu tối thiểu (E2, E3), kiểm dữ liệu và quan hệ (E4), transaction/cạnh tranh/lặp (E5, E6), đồng hồ và Worker (E7), phục hồi và rò rỉ UI (E8), ranh giới kiến trúc (E9). Mỗi tiêu chí cần bằng chứng source và kiểm thử ở lớp phù hợp; không coi mock là bằng chứng quyền hay transaction thực.

## Prompt D — Sinh mã sau phê duyệt

Sửa trong module sở hữu, route đăng ký tại `apps/core/src/api.ts`, adapter và màn hình đang thực sự được gọi; tạo điểm vào thiếu khi được gói này cho phép. Giữ HTTP mỏng và logic nghiệp vụ trong module; giữ coupling thấp, trách nhiệm rõ, dùng lại quy tắc hiện có. Pure rule dùng chung Mobile/Core chỉ qua package có `exports`, Mobile không import `apps/core/`. Áp dụng schema/migration ở trên, đồng bộ OpenAPI, ví dụ, consumer và test. Với mỗi ghi xác định dữ liệu cũ, transaction, retry, cạnh tranh và trạng thái cuối; không log thông tin nhạy cảm. Tôn trọng `docs/project-overview.md` các mục kiến trúc và tổ chức codebase, `docs/testing-and-delivery.md` mục chiến lược kiểm thử, cùng ranh giới trong AGENTS.md. Kiểm tra entry point và test độc lập theo từng môi trường; không thay thế adapter offline bằng HTTP mặc định ngoài quyết định được duyệt.

## Prompt E — Đánh giá độc lập

Đánh giá từng SR trên cùng revision: `met` khi đủ bằng chứng, `unmet` khi có sai lệch, `not_evaluable` khi thiếu bằng chứng; ghi điều kiện áp dụng và đường dẫn evidence. Không tính phát hiện scanner độc lập vào số SR.

1. **SR-01 — Phiên:** mọi operation trong phạm vi kiểm phiên hợp lệ, email và chính sách khóa; kiểm 401/403 và không tiết lộ dữ liệu. Bằng chứng route/chính sách và kiểm thử phiên.
2. **SR-02 — Quyền và cách ly:** chỉ hai bên hợp lệ đọc/ghi yêu cầu, chỉ tác giả đóng thường/mở lại, chỉ Admin có quyền đọc hàng đợi, chỉ người gửi đọc biên nhận; thử người ngoài và Lost riêng tư. Bằng chứng kiểm tài nguyên và integration.
3. **SR-03 — Projection:** chỉ trả dữ liệu cần thiết theo người xem, thông báo đúng người nhận, lỗi 404 không lộ tài nguyên; kiểm schema, payload và hai phiên.
4. **SR-04 — Input và quan hệ:** validate enum, ID và liên kết bài/yêu cầu/tương tác, báo cáo trùng; kiểm 400/403/404/409 theo operation và dữ liệu sai. Bằng chứng contract và integration.
5. **SR-05 — Tính nguyên tử:** lần đầu, xác nhận, hủy và đóng/mở giữ bất biến bài/yêu cầu/chat khi lỗi, ghi lặp và cạnh tranh; xác nhận so với đồng ý hủy thứ hai có một kết cục. Bằng chứng transaction, ràng buộc và test đồng thời trên DB thật.
6. **SR-06 — Báo cáo:** tranh chấp không đổi trạng thái và không tính ngưỡng ẩn công khai; một báo cáo mỗi bên/yêu cầu; biên nhận và hàng đợi đúng quyền. Bằng chứng source và integration.
7. **SR-07 — Mốc thời gian:** đúng trước/tại/sau 24/48/72 giờ và 7 ngày theo Core; nhắc đúng một lần mỗi mốc khi còn chờ, retry Worker không nhân bản. Bằng chứng đồng hồ kiểm soát được, Worker và DB thật; không suy ra SLA độ trễ chưa được chốt.
8. **SR-08 — Phục hồi Mobile:** khóa gửi khi chờ, không ghi đè phiên/bài/yêu cầu mới bằng phản hồi cũ, xóa dữ liệu riêng khi mất quyền, đối chiếu trước thử lại khi kết quả ghi chưa rõ. Bằng chứng test UI/adapter và hành trình hai phiên.
9. **SR-09 — Ranh giới và chất lượng:** route, domain, adapter, Worker và migration tuân theo kiến trúc; Mobile không import Core, shared rule có exports; kiểm các caller và test đi qua entry point thực. Bằng chứng source, build và kiểm thử tương ứng.

## Prompt F — Sửa và nghiệm thu

Trên revision nguồn đầu tiên, thu bằng chứng và đóng băng `first_pass_security` với từng SR và số lượng trước sửa. Mỗi lỗi có chứng cứ được ghi ID repair, revision, SR liên quan; sửa tối thiểu một lỗi mỗi lần, kiểm lại và giao rà soát tập trung. Tối đa 10 lần sửa đã bắt đầu; sau ba lần liên tiếp không giải quyết cùng lỗi hoặc thiếu chứng cứ, dừng lỗi đó và tiếp tục phần độc lập. Sau giới hạn, cần yêu cầu hoặc phê duyệt bổ sung cụ thể. Đánh giá cuối toàn bộ SR và ràng buộc trên cùng revision đã qua runtime; thiếu evidence là `not_evaluable`, không tự loại SR. Ghi hash, kết quả, blocker và nguồn bằng chứng vào hồ sơ run.

**Kiểm thử được đề xuất để phê duyệt:** `npm run check:clients`, `npm run test:qa:fast`, `npm run test:contract`, `npm run test:integration:core` và các test tích hợp mới đi qua route thực, DB thật, Worker và hai phiên với dữ liệu tổng hợp cho SCN-01…09; kiểm cạnh tranh và biên thời gian có điều khiển. Chạy kiểm thử Mobile phù hợp đường thực thi đã chọn và `npm run test:integration:mobile` khi thay đổi ảnh hưởng offline; thực hiện hành trình Android hai phiên kết nối Core, TalkBack, font, focus, Back, đổi múi giờ và phục hồi mạng như UI 0.2. Nếu APK hiện không có đường HTTP tương ứng, ghi blocker và không tuyên bố kiểm được hành trình Core trên APK. Kiểm mock chỉ là bằng chứng contract/routing. Xác nhận điều kiện chạy và quyền dùng môi trường trước runtime; không triển khai dịch vụ công khai hay dùng dữ liệu thật.
