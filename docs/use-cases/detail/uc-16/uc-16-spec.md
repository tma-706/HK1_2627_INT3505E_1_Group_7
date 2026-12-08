# UC16 · Duyệt yêu cầu nhận đồ

**Đặc tả 0.4 · Chờ duyệt · 08/12/2026** · [Giao diện 0.3](uc-16-ui.md) · [Bản ghi bản 0.3](../../runs/uc-16-0.3/verification.md)

## Mục tiêu và điều kiện

Tác giả bài nhặt tự đối chiếu câu trả lời với món đồ mình đang giữ và quyết định chấp nhận hoặc từ chối từng yêu cầu nhận đồ (claim). Hệ thống hiển thị câu hỏi đã dùng và câu trả lời của người gửi. Đáp án mẫu và chấm điểm tự động nằm ngoài UC16.

**Tác nhân chính.** Tác giả bài Found, đã xác thực email, có phiên hợp lệ và đủ quyền theo chính sách tài khoản. Người gửi claim tham gia khi đọc kết quả, nhận thông báo hoặc mở hội thoại.

**Phạm vi.** UC07 cung cấp câu hỏi. UC15 cung cấp claim đã gửi và điểm đọc kết quả của người gửi. UC16 ghi quyết định và mở quyền chat theo UC19. Giao thông báo thuộc UC20. Đích nghiệm thu giao diện là Mobile Android staging qua HTTPS.

**Nguồn.** Yêu cầu UC16 ngày 07/12/2026 gồm Luồng chính 1–5, Luồng phụ và ngoại lệ và ba Tiêu chí chấp nhận. Hai quyết định trong chat cùng ngày xác nhận áp dụng từng lượt còn hợp lệ sau khi tuần tự hóa và giao thông báo UC20 cho người gửi có claim đổi trạng thái. Core REST `1.0.0` theo OpenAPI `3.1.0` ở `8b6f26c` có diff rà soát UC16 cục bộ. Mobile đối chiếu ở cùng revision. UC15 0.3, UC19 0.3 và hướng dẫn UI 0.3 đang chờ duyệt. [Sơ đồ nghiệp vụ](uc-16-sequence.md) · [UC15](../uc-15/uc-15-spec.md) · [UC19](../uc-19/uc-19-spec.md) · [Ánh xạ Core](../../../core-api/scope.md#ánh-xạ-uc-sang-operationid) · [Quy tắc nghiệp vụ](../../../core-api/domain-rules.md)

<a name="luong-chinh"></a>
## Luồng chính

**Kích hoạt và tiền điều kiện.** Tác giả mở **Yêu cầu nhận đồ** của bài Found. Luồng chấp nhận bắt đầu khi bài còn `open`, có claim `pending` thuộc phạm vi tác giả được xem và không có lượt trao trả đang hoạt động. Đọc danh sách vẫn khả dụng khi rỗng hoặc chỉ có yêu cầu đã kết thúc.

1. **M1 · Tác giả, Mobile và Core.** Từ [chi tiết bài](uc-16-ui.md#chi-tiet-bai), mở [danh sách đang tải](uc-16-ui.md#danh-sach-dang-tai). `listPostClaims` kiểm quyền tác giả và trả [bản tóm tắt](uc-16-ui.md#danh-sach) mới nhất trước. Khi tác giả chạm một hàng, Mobile [tải chi tiết](uc-16-ui.md#chi-tiet-dang-tai) qua `getClaim` cho đúng cặp bài–claim, ghép câu hỏi theo `questionId` từ `getPostVerificationQuestions` của UC07 và hiện [câu trả lời](uc-16-ui.md#dang-cho) để tác giả đối chiếu. Danh sách rỗng, phân trang và quay lại theo A2. Lỗi đọc theo E1 hoặc E4. [SCN-UC16-03](#scn-uc16-03) · [SCN-UC16-06](#scn-uc16-06)
2. **M2 · Tác giả và Mobile.** Chọn **Chấp nhận** và xác nhận ở [hộp thoại](uc-16-ui.md#xac-nhan-chap-nhan). Bảng xác nhận báo mở chat, hạn 7 ngày và số yêu cầu khác tạm chờ nếu có. Mobile gửi `decideClaim` với `decision: approve` cho đúng một claim. Trong lúc [chờ ghi](uc-16-ui.md#dang-ghi), Mobile khóa nút quyết định và tạm dừng thao tác vuốt xuống làm mới. Hủy xác nhận hoặc từ chối theo A1. Core kiểm lại quyền và trạng thái ở M3. [SCN-UC16-01](#scn-uc16-01) · [SCN-UC16-04](#scn-uc16-04)
3. **M3 · Core.** Core tuần tự hóa các lượt ghi theo bài và kiểm lại điều kiện quyết định. Trong một giao dịch, Core chuyển claim đích sang `approved`, tạm dừng nhận claim mới, giữ các claim chờ khác còn hợp lệ theo hạn của lượt trao trả, tạo hội thoại riêng và ghi sự kiện cho người được chọn và từng người có claim chuyển sang chờ kết quả. Các claim đã kết thúc giữ nguyên trạng thái. Quyền hoặc trạng thái đã đổi theo E1–E2. [SCN-UC16-01](#scn-uc16-01) · [SCN-UC16-04](#scn-uc16-04)
4. **M4 · Mobile, người gửi và UC20.** Sau commit, `200` trả claim đích ở `approved` và `conversationId`. Mobile mở thẳng chat nếu tác giả chọn **Chấp nhận và mở hội thoại**. Tác giả thấy hạn và xác nhận đã chọn thành công trong chat. Back về chi tiết cùng claim với kết quả [Đã chấp nhận](uc-16-ui.md#da-chap-nhan) và đường mở lại chat. Back từ chi tiết về [danh sách đã cập nhật](uc-16-ui.md#danh-sach-sau-chap-nhan). Người gửi xem [kết quả của mình](uc-16-ui.md#nguoi-gui) qua `listMyClaims?role=sent` hoặc `getClaim`. Hai bên mở cùng [hội thoại UC19](uc-16-ui.md#tro-chuyen). UC20 giao [thông báo kết quả](uc-16-ui.md#thong-bao-uc20) cho từng người gửi có claim đổi trạng thái sau commit. Phản hồi bị mất theo E3. [SCN-UC16-01](#scn-uc16-01) · [SCN-UC16-05](#scn-uc16-05)

**Hậu điều kiện.** Sau một lần chấp nhận thành công, bài có một claim `approved`, các claim khác còn hiệu lực đang chờ kết quả, bài tạm ngừng nhận claim mới và hội thoại sẵn sàng cho hai bên. Nếu một bên hủy trước hạn, các claim còn hợp lệ quay về chờ duyệt. Nếu trao trả hoàn tất hoặc tới hạn, các claim còn đang được giữ hết hiệu lực và mỗi người gửi thấy lý do trên claim của mình. Core đã xếp việc gửi thông báo. Việc người gửi thấy thông báo được nghiệm thu qua UC20.

<a name="luong-thay-the"></a>
## Luồng thay thế

- **A1 · Từ chối hoặc hủy tại M2.** Chọn **Từ chối** và xác nhận ở [hộp thoại](uc-16-ui.md#xac-nhan-tu-choi), hoặc chọn **Quay lại** trong một trong hai hộp xác nhận để giữ [chi tiết đang chờ](uc-16-ui.md#dang-cho). Khi xác nhận từ chối, Mobile gửi `decision: reject`. Core ghi claim đích thành `rejected`, ghi lịch sử và xếp thông báo cho người gửi trong cùng giao dịch. `200` trả `conversationId: null`. Tác giả thấy [Đã từ chối](uc-16-ui.md#da-tu-choi), có thể về danh sách để xét tiếp. Bài vẫn nhận claim khi còn đủ điều kiện UC15. [SCN-UC16-02](#scn-uc16-02)
- **A2 · Duyệt danh sách và lịch sử tại M1 hoặc M4.** Chạm toàn bộ hàng để mở yêu cầu. Khi cuộn gần cuối và còn cursor, Mobile [tự tải yêu cầu cũ hơn](uc-16-ui.md#danh-sach-trang-sau), nối theo `claimId`, giữ vị trí cuộn và dừng khi hết cursor. Mỗi lần chỉ đọc một trang. [Vuốt xuống từ đầu vùng nội dung](uc-16-ui.md#danh-sach-vuot-xuong) để đọc lại trang đầu, kể cả khi [danh sách rỗng](uc-16-ui.md#danh-sach-trong). Ở chi tiết, [vuốt xuống](uc-16-ui.md#chi-tiet-vuot-xuong) đọc lại đúng claim và bộ câu hỏi. Claim [đã rút hoặc hết hạn](uc-16-ui.md#da-ket-thuc) còn quyền xem chỉ có nội dung đọc. Back từ chi tiết về danh sách của bài và lấy trạng thái mới. Back từ danh sách về chi tiết bài. [SCN-UC16-03](#scn-uc16-03) · [SCN-UC16-06](#scn-uc16-06)

<a name="luong-ngoai-le"></a>
## Luồng ngoại lệ

- **E1 · Quyền hoặc tài nguyên tại M1–M3.** Core dùng [`401`](uc-16-ui.md#het-phien) khi thiếu phiên hợp lệ, [`403`](uc-16-ui.md#thieu-quyen) khi tài khoản thiếu quyền chức năng và [`404 RESOURCE_NOT_FOUND`](uc-16-ui.md#khong-kha-dung) cho tài nguyên vắng hoặc ngoài phạm vi. Cặp bài–claim sai hoặc phiên người gửi, người ngoài gọi quyết định hợp lệ về cấu trúc đều nhận `404`. Mobile dọn dữ liệu chi tiết sau khi lượt đọc bị từ chối và hiển thị lỗi tại màn. Tác giả có thể quay ra, qua [đăng nhập UC02](../uc-15/uc-15-ui.md#dang-nhap) khi cần phiên mới. [SCN-UC16-03](#scn-uc16-03)
- **E2 · Tranh chấp hoặc gửi lặp tại M3.** Core áp dụng từng lượt còn hợp lệ sau khi giành khóa bài. Hai lượt từ chối trên hai claim khác nhau có thể cùng thành công. Nếu claim đã rời `pending`, bài đã rời `open` hoặc đã có lượt trao trả hoạt động, Core trả `409 CLAIM_DECISION_CONFLICT`. Mobile [đọc lại chi tiết](uc-16-ui.md#doi-chieu-ket-qua), có thể thấy [Hết hiệu lực](uc-16-ui.md#het-hieu-luc) hoặc kết quả hiện hành khác. Với `submitClaim` đồng thời, claim ghi trước và còn chờ được đưa vào nhóm chờ kết quả trong giao dịch chấp nhận. Lượt gửi lấy khóa sau commit nhận xung đột theo UC15. [SCN-UC16-04](#scn-uc16-04)
- **E3 · Chưa rõ kết quả tại M2–M4.** Khi POST mất phản hồi hoặc nhận `503`, Mobile báo [chưa xác nhận được kết quả](uc-16-ui.md#doi-chieu-ket-qua) và đọc lại `getClaim`. Nếu [vẫn đang chờ](uc-16-ui.md#ket-qua-con-cho), người dùng có thể kiểm lại hoặc chủ động xác nhận một lượt mới. Một lượt GET thấy `pending` chưa đủ để kết luận POST trước thất bại. Gửi lặp quyết định đã ghi trả `409`. Khi đổi phiên, đổi bài, đổi claim hoặc rời màn, kết quả cũ chỉ thuộc lần mở đã gửi, còn Core vẫn có thể đã ghi. Lần mở mới đọc lại trạng thái. [SCN-UC16-04](#scn-uc16-04)
- **E4 · Đọc bị gián đoạn tại M1, A2 hoặc E2–E3.** Sau [lỗi ở trang đầu](uc-16-ui.md#danh-sach-loi) hoặc [lỗi chi tiết](uc-16-ui.md#chi-tiet-loi), vuốt xuống ở đầu vùng nội dung để thử lại đúng lượt đọc. Khi [lỗi tải thêm](uc-16-ui.md#danh-sach-loi-tai-them), giữ các hàng và vị trí cuộn, tạm dừng tự tải thêm. Về đầu danh sách rồi vuốt xuống để thử đúng cursor bị lỗi. Nếu cursor bị từ chối, lượt vuốt tiếp theo lấy trang đầu. Nếu thiếu bộ câu hỏi nhưng đã đọc được claim, hiện [nhãn câu trả lời theo thứ tự](uc-16-ui.md#thieu-cau-hoi) và vuốt xuống để đọc lại. Khi thiếu phiên hoặc quyền, đi E1. TalkBack có hành động tương đương trên vùng nội dung. [SCN-UC16-06](#scn-uc16-06)

## Bàn giao triển khai

- **Mobile staging.** `PostDetail` mở `ClaimReviewList` khi `AppNavigator` xác định phiên là tác giả. `ClaimDetail` đọc câu trả lời và hiển thị nút theo trạng thái trả về. Quyền ghi thuộc Core. [Điều hướng](../../../../apps/mobile/src/AppNavigator.tsx) · [Danh sách và chi tiết](../../../../apps/mobile/src/features/claims/ClaimChatFlow.tsx) · [Quản lý lượt đọc và ghi](../../../../apps/mobile/src/features/claims/ClaimChatUI.tsx)
- **Core REST 1.0.0.** `listPostClaims` và `listMyClaims` đọc trang tóm tắt. `getClaim` đọc chi tiết theo quyền. `decideClaim` nhận `ClaimDecision`, trả `Claim` của đúng claim đích. Kiểm `CoreSession`, quyền theo tài nguyên, `Cache-Control: no-store` và mã lỗi `Problem`. `decideClaim` dùng chung khóa bài với `submitClaim`. PostgreSQL có chỉ mục unique một phần bảo vệ một lần chấp nhận. [Operations và ví dụ](../../../api/core/v1/paths/interactions.yaml) · [ClaimPage](../../../api/core/v1/components/schemas/ClaimPage.yaml) · [Claim](../../../api/core/v1/components/schemas/Claim.yaml) · [ClaimDecision](../../../api/core/v1/components/schemas/ClaimDecision.yaml) · [Problem](../../../api/core/v1/components/schemas/Problem.yaml) · [Handler](../../../../apps/core/src/modules/claims/claim-decisions.ts) · [Mô hình dữ liệu](../../../core-api/data-model.md)
- **Outbox và UC20.** `200` và quyền chat có hiệu lực sau commit. Sự kiện outbox có mã loại, ID tài nguyên, người nhận và thời điểm. Consumer hiện hỗ trợ tin nhắn và nhắc trao trả. Nghiệm thu việc người gửi xem được thông báo `claimDecision` cần thêm Consumer và inbox của UC20. [Tích hợp nền](../../../core-api/integration-contracts.md) · [Consumer và inbox](../../../../apps/core/src/modules/conversations/message-notifications.ts)
- **SEC và PERF.** Kiểm quyền theo phiên và tài nguyên, giảm dữ liệu danh sách, ràng buộc cursor, loại token và nội dung xác minh khỏi log, tránh áp dụng phản hồi sai ngữ cảnh và kiểm tính nguyên tử. Đo riêng thời gian tải trang, tải chi tiết, xác nhận quyết định, đọc lại sau lỗi và từ commit đến lúc thông báo hiển thị. Phân trang v1 mặc định 20, tối đa 50. UC16 chưa có ngân sách độ trễ được duyệt. [Quy tắc nghiệp vụ](../../../core-api/domain-rules.md) · [Kiểm thử Core](../../../core-api/acceptance-tests.md) · [Ghi chú v1](../../../api/core/v1-notes.md#uc16--duyệt-yêu-cầu-nhận-đồ)

## Tiêu chí chấp nhận

<a name="scn-uc16-01"></a>
### SCN-UC16-01 · Chấp nhận và mở chat

**Tác giả, hai người gửi, người ngoài · Mobile staging, Core HTTP và PostgreSQL.** Với ít nhất hai claim `pending` và một claim đã kết thúc, tác giả xem câu trả lời rồi chấp nhận một claim. Đạt khi `decideClaim` trả `200 approved` cùng ID hội thoại, Core ngừng nhận claim mới, các claim chờ khác vẫn còn hiệu lực và có hạn chờ, claim đã kết thúc giữ trạng thái. Thử hủy, hết hạn và hoàn tất theo UC10 để kiểm trạng thái tiếp theo. Mobile hiện nút **Trò chuyện** đúng chi tiết. Hai bên mở được cùng hội thoại qua UC19. Người ngoài và người gửi có claim đang giữ chờ không đọc được chat của cặp được chọn. **Nguồn** M1–M4, Luồng chính 1–5, Tiêu chí 1–2 và UC19. **SEC** Quyền, tính nguyên tử. **PERF** Đo lúc xác nhận đến lúc thấy kết quả.

<a name="scn-uc16-02"></a>
### SCN-UC16-02 · Từ chối hoặc hủy xác nhận

**Tác giả và người gửi · Mobile staging, `decideClaim` và outbox.** Với hai claim còn chờ, thử đóng hộp xác nhận rồi xác nhận từ chối một claim. Đạt khi lượt hủy giữ chi tiết và không gửi POST. Lượt xác nhận trả `200 rejected` và `conversationId: null`, hiện đúng trạng thái, để claim khác ở `pending`, giữ khả năng nhận claim theo UC15 và tạo một sự kiện kết quả cho người gửi bị từ chối. **Nguồn** A1, Luồng phụ Từ chối và Tiêu chí 3. **SEC** Quyền ghi và phạm vi cập nhật.

<a name="scn-uc16-03"></a>
### SCN-UC16-03 · Quyền, dữ liệu và phân trang

**Tác giả, người gửi, người ngoài, tài khoản bị khóa hoặc phiên hết hạn · Core HTTP và Mobile staging.** Thử bài không có claim, bài nhiều trang, đổi cursor sang tài khoản hoặc bài khác và dùng cặp bài–claim sai. Đạt khi danh sách chỉ có tóm tắt theo quyền, phân trang 20 mặc định hoặc tối đa 50, thứ tự ổn định, và chi tiết chỉ trả câu trả lời được phép. Người gửi đọc claim của mình và không quyết định được. Kiểm `401`, `403` và `404` theo E1, `no-store` trên phản hồi riêng, và log không chứa token hoặc câu trả lời. **Nguồn** M1, A2, E1, Luồng phụ Người không phải tác giả và OpenAPI. **SEC** Bảo vệ phiên, dữ liệu và quyền tài nguyên. **PERF** Giới hạn trang và thời gian tải.

<a name="scn-uc16-04"></a>
### SCN-UC16-04 · Cạnh tranh và đối chiếu kết quả

**Tác giả trên hai phiên, người gửi · Core HTTP, PostgreSQL và Mobile staging.** Hai lượt chấp nhận trên hai claim và một lượt lặp chỉ có một `200`, một hội thoại và các sự kiện tương ứng. Hai lượt từ chối khác claim cùng nhận `200` khi đều còn hợp lệ. Thử gửi claim cạnh tranh ở cả hai thứ tự commit, rồi mô phỏng rollback và mất phản hồi của POST đã commit hoặc chưa ghi. Đạt khi lượt xung đột trả `409`, rollback không để lại thay đổi một phần, và Mobile chỉ cập nhật màn đúng phiên/lần mở, đọc lại trạng thái trước khi người dùng chủ động ghi tiếp. Back rồi mở lại đọc đúng claim mới chọn. **Nguồn** M2–M4, E2–E3, Luồng phụ Hai quyết định đồng thời và quyết định ngày 07/12. **SEC** Nhất quán, chống ghi lặp và gắn đúng ngữ cảnh. **PERF** Đo thời gian phục hồi sau lỗi.

<a name="scn-uc16-05"></a>
### SCN-UC16-05 · Kết quả đến đúng người

**Tác giả và người gửi · Mobile, Core, Worker và inbox UC20.** Tạo các trường hợp được chọn, bị từ chối, giữ chờ, quay lại chờ duyệt và hết hiệu lực. Đạt khi tác giả thấy kết quả sau ghi, người gửi thấy đúng trạng thái bằng GET và mỗi lần thay đổi tạo đúng một sự kiện outbox cho người gửi bị ảnh hưởng. Khi có đường giao UC20, thử đọc inbox bằng các tài khoản khác nhau và xử lý lại sự kiện. Đạt khi thông báo hiển thị đúng người, đúng kết quả và một lần. **Nguồn** M4, A1, Tiêu chí 3 và quyết định người nhận ngày 07/12. **SEC** Phạm vi người nhận, dữ liệu tối thiểu và xử lý lặp. **PERF** Đo từ commit đến lúc đọc được thông báo. Phần giao thông báo chờ triển khai UC20.

<a name="scn-uc16-06"></a>
### SCN-UC16-06 · Phục hồi màn đọc và trợ năng

**Tác giả · Android staging đã triển khai giao diện 0.2 và test double Core.** Kiểm vuốt xuống trên danh sách rỗng, ngắn và chi tiết. Cuộn gần cuối liên tiếp và giả lập lỗi trang đầu, trang sau, cursor hết hiệu lực, chi tiết hoặc bộ câu hỏi. Đạt khi vuốt đọc trang đầu hoặc thử đúng lượt lỗi, các trang nối theo `claimId` không trùng, vị trí cuộn được giữ khi nối, tự tải dừng khi hết cursor hoặc khi lỗi, và không có hai lượt đọc đồng thời. Kiểm khi thoát màn hoặc đổi phiên, chữ lớn, TalkBack có hành động làm mới hoặc thử lại và đọc được trạng thái, thời gian, thao tác mở trên từng hàng. **Nguồn** M1–M2, A2, E4, yêu cầu cử chỉ và danh sách ngày 07/12 và hướng dẫn UI 0.3. **SEC** Lượt đọc cũ không cập nhật màn mới. **PERF** Đo thời gian tải và thử lại trên thiết bị.

## Trạng thái nghiệm thu

Thiết kế đích 0.4 dùng yêu cầu 08/12 và [UC10](../uc-10/uc-10-spec.md). Hợp đồng tại `cce7b413` vẫn kết thúc claim khác ngay khi duyệt; cần đổi bản chiếu trạng thái, hạn và thông báo. SCN-01–04 và SCN-06 có tiêu chí kiểm cho Core hoặc Android staging. Các tiêu chí vuốt xuống, hàng có thể chạm và tự tải thêm cần bản Android triển khai giao diện 0.2. SCN-05 có thể kiểm biên nhận, đọc kết quả và outbox. Phần giao thông báo cần Consumer và inbox UC20. Kiểm giao dịch thật qua Core và kiểm TalkBack, chữ lớn, hộp thoại và Back trên Android còn chờ. [Bản ghi bản 0.3](../../runs/uc-16-0.3/verification.md) · [Kịch bản HTTP](../../../../tests/core-claim-chat.mjs)
