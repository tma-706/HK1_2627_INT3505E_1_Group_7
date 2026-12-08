# UC19 · Trò chuyện với đối tác

**Đặc tả 0.4 · Chờ duyệt · 08/12/2026** · [Giao diện 0.6](uc-19-ui.md) · [Bản ghi kiểm tra](../../runs/uc-19-0.1/verification.md#giao-dien-05)

## Mục tiêu, phạm vi và nguồn

Hai bên của một tương tác đã được chấp nhận trao đổi riêng để hẹn trao trả đồ. Với bài Found, hai bên là tác giả bài và người gửi claim được duyệt. Với bài Lost, hai bên là tác giả bài và người gửi phản hồi được chấp nhận. Quyền truy cập cần tài khoản đã xác thực email, phiên Core còn hiệu lực và tài khoản đủ điều kiện theo chính sách. [Quy tắc Core](../../../core-api/domain-rules.md)

UC19 bao gồm mở hội thoại, đọc và gửi tin văn bản, chỉ đọc khi bài đóng, đã trao trả hoặc lượt trao trả của hội thoại đã hủy hoặc hết hạn, thời hạn lưu lịch sử và báo cáo tin nhắn. UC16 và UC18 tạo hội thoại cùng quyết định chấp nhận. UC10 hoặc thao tác đóng bài cập nhật vòng đời bài. UC20 nhận sự kiện và phát thông báo. Quy trình xét báo cáo sau biên nhận thuộc luồng kiểm duyệt. Bản demo Android staging nối Core qua HTTPS cho nhánh claim Found. [Phạm vi Core](../../../core-api/scope.md) · [Runbook Android staging](../../../core-api/render-staging.md)

Nguồn nghiệp vụ là yêu cầu UC19 trong chat ngày 05/12/2026, mục **Luồng chính** bước 1–3, **Luồng phụ và ngoại lệ**, **Trạng thái sau khi hoàn tất** và ba **Tiêu chí chấp nhận**. Đối chiếu sơ đồ gốc, Core REST `1.0.0` theo OpenAPI `3.1.0` tại diff UC19 trên `11762d2`, và mã Mobile cùng revision. [Sơ đồ UC19](uc-19-sequence.md) · [OpenAPI](../../../api/core/v1/openapi.yaml) · [Ghi chú v1](../../../api/core/v1-notes.md#uc19--trò-chuyện-với-đối-tác) · [Nguồn đã ghim](../../runs/uc-19-0.1/verification.md#nguon-gim)

**Bổ sung 08/12.** Chat hiển thị trạng thái trao trả, hạn và nút theo quyền thực tế của từng vai. Sau lần đầu xác nhận, chat tiếp tục nhắn được. Dòng chat trong Tin nhắn hiện **Cần bạn xác nhận** cho bên cần phản hồi. Khi một bên hủy hoặc lượt hết hạn, chỉ chat của lượt đó chuyển chỉ đọc dù bài vẫn mở. Một cặp được chọn về sau có chat theo tương tác mới. Các tình huống mới thuộc [SCN-UC10-01/03/05](../uc-10/uc-10-spec.md#kich-ban-nghiem-thu), hợp đồng hiện hành cần bổ sung quyền, thời hạn và lý do chuyển chế độ.

## Luồng chính

**Tiền điều kiện nghiệp vụ.** Claim Found ở `approved` (UC16) hoặc phản hồi Lost ở `accepted` (UC18). Core đã tạo đúng một hội thoại cho bài và tương tác trong cùng giao dịch quyết định. Một bên mở hội thoại hoặc chọn gửi trong hội thoại cho ghi.

1. **M1 · Người dùng và Mobile.** Từ [chi tiết claim đã duyệt](uc-19-ui.md#claim-approved), chọn **Trò chuyện** bằng `conversationId`. Điểm vào thay thế là [Tin nhắn trên Bảng tin](uc-19-ui.md#feed-inbox-entry), xem A1. Phản hồi Lost dùng A4. [SCN-UC19-01](#scn-uc19-01)
2. **M2 · Core và Mobile.** Mobile [đang tải hội thoại](uc-19-ui.md#chat-loading) gọi `listMessages` trang đầu và `getConversation` cho cùng ID. Core kiểm phiên, quyền của đúng hai bên, vòng đời bài và thời hạn đọc tin. Với `200`, Mobile hiện [hội thoại và lịch sử](uc-19-ui.md#chat-history), [hội thoại rỗng](uc-19-ui.md#chat-empty) hoặc [hội thoại chỉ đọc](uc-19-ui.md#chat-readonly). **Quay lại** trở về chi tiết tương tác hoặc Tin nhắn theo điểm vào. [SCN-UC19-02](#scn-uc19-02) · [SCN-UC19-05](#scn-uc19-05)
3. **M3 · Người dùng và Mobile.** Trong `readWrite`, nhập văn bản và chọn **Gửi tin nhắn**. Mobile bỏ khoảng trắng hai đầu, kiểm nội dung và chuyển sang [Đang gửi](uc-19-ui.md#chat-sending) với trường soạn và nút gửi tạm khóa. Mobile gửi trường `text` qua `sendMessage`. Core kiểm lại phiên, tư cách tham gia, trạng thái bài và giới hạn nội dung. MVP cung cấp thao tác gửi văn bản và đọc lịch sử. Người dùng không đính kèm, sửa hoặc xóa tin đã gửi. [SCN-UC19-03](#scn-uc19-03) · [SCN-UC19-04](#scn-uc19-04)
4. **M4 · Core, Mobile và UC20.** Core ghi tin, cập nhật hội thoại và ghi sự kiện `newMessage` cho đối tác trong cùng giao dịch. Sau commit, `201` trả tin đã lưu cùng `Location` của `getMessage`. Mobile [hiện tin đã gửi](uc-19-ui.md#chat-sent) một lần theo `messageId` và xóa nội dung soạn của lượt đó. Đối tác thấy tin ở lần đọc REST tiếp theo. UC20 xử lý phát thông báo bất đồng bộ. [SCN-UC19-03](#scn-uc19-03) · [SCN-UC19-11](#scn-uc19-11)

**Hậu điều kiện.** Đọc và làm mới giữ nguyên dữ liệu nghiệp vụ. Gửi thành công để lại tin trong lịch sử và sự kiện chờ xử lý cho UC20. Kết quả trả về chỉ được áp dụng cho phiên, hội thoại và lượt đang mở. Màn đã rời không nhận kết quả của lượt cũ.

## Luồng thay thế

- **A1 · Mở từ Tin nhắn tại M1.** Chọn Tin nhắn ở Bảng tin. `listConversations` trả hội thoại của chủ thể hiện tại theo `updatedAt DESC, conversationId DESC`. Từ [đang tải](uc-19-ui.md#inbox-loading), Mobile hiện [hội thoại gần nhất](uc-19-ui.md#inbox-ready) hoặc [danh sách rỗng](uc-19-ui.md#inbox-empty). Khi cuộn gần cuối và còn cursor, Mobile [tự tải thêm](uc-19-ui.md#inbox-older-loading) với một yêu cầu đang chờ tại một thời điểm. Nối theo ID duy nhất, giữ vị trí cuộn và dừng khi hết cursor. [Vuốt xuống ở đầu danh sách](uc-19-ui.md#inbox-refresh) để lấy trang đầu hoặc thử lại lượt đọc theo E2. **Mở hội thoại** chuyển sang M2. Quay lại từ hội thoại qua điểm vào này tải trang đầu Tin nhắn. [SCN-UC19-02](#scn-uc19-02)
- **A2 · Đọc tin cũ hoặc làm mới tại M2/M4.** API trả tin mới nhất trước theo `sentAt DESC, messageId DESC`. Giao diện 0.4 đặt tin mới nhất ở cuối lịch sử. Khi có `nextCursor`, chọn [Xem tin nhắn cũ hơn](uc-19-ui.md#chat-older) để nối trang và loại ID trùng. Khi chưa có lỗi, [vuốt xuống ở đầu lịch sử](uc-19-ui.md#chat-refresh) để tải trang đầu và cập nhật chế độ. Demo cũng dò tin qua REST khi màn ở tiền cảnh. Mobile dùng đúng phiên và hội thoại của lượt tải. [SCN-UC19-02](#scn-uc19-02) · [SCN-UC19-06](#scn-uc19-06)
- **A3 · Chỉ đọc và hết hạn tại M2–M4.** Khi bài vào `closed` hoặc `returned`, hoặc lượt trao trả tương ứng bị hủy hoặc hết hạn, Core trả `readOnly` và Mobile hiện lý do theo UC10. Mobile [hiện chế độ chỉ đọc](uc-19-ui.md#chat-readonly), giữ lịch sử còn hạn và ẩn ô gửi. Từ mốc 12 tháng kể từ khi hội thoại chuyển sang chỉ đọc, `listMessages` trả `200` với `items: []` và `nextCursor: null`, `getMessage` trả `404`. Mobile hiện [lịch sử rỗng ở chế độ chỉ đọc](uc-19-ui.md#chat-expired). Yêu cầu lưu giữ tối đa 12 tháng còn cần tác vụ dọn dữ liệu. [SCN-UC19-05](#scn-uc19-05) · [SCN-UC19-08](#scn-uc19-08)
- **A4 · Tương tác Lost tại M1.** Khi tác giả chấp nhận phản hồi UC18, dùng `conversationId` của phản hồi `accepted` để mở M2. [Điểm vào trên chi tiết phản hồi](uc-19-ui.md#finder-response-accepted) là giao diện đề xuất. [SCN-UC19-09](#scn-uc19-09)
- **A5 · Báo cáo tin tại M2–M4.** Một bên có quyền đọc tin chọn [Báo cáo tin nhắn](uc-19-ui.md#report-entry), [chọn lý do](uc-19-ui.md#report-form) và gửi. Mobile [chờ kết quả](uc-19-ui.md#report-sending) trong lúc Core kiểm quyền đọc và quan hệ giữa tin và hội thoại. `reportMessage` trả `201` cùng biên nhận và `Location`, Mobile [xác nhận đã tiếp nhận](uc-19-ui.md#report-received) cho người báo cáo rồi quay lại hội thoại. `getMyReportReceipt` chỉ trả biên nhận cho chủ thể đã gửi báo cáo. Luồng áp dụng cả với hội thoại chỉ đọc nếu tin còn trong phạm vi được đọc. [SCN-UC19-10](#scn-uc19-10)
- **A6 · Xác minh ở đầu hội thoại bài nhặt tại M2.** Đọc các câu hỏi của bài Found và câu trả lời thuộc đúng claim đã được duyệt. Áp dụng cả khi người đăng bài mất mở bài nhặt khớp từ UC21 và gửi claim UC15 trên chính bài nhặt đó. Sau UC16, hai bên thấy [các cặp xác minh trước tin đầu tiên](uc-19-ui.md#chat-history), kể cả [khi chưa có tin trao đổi](uc-19-ui.md#chat-empty). Các hàng này lấy từ yêu cầu đã duyệt theo `questionId` và chỉ hiển thị một lần ở đầu lịch sử. Chúng không tạo tin, sự kiện gửi hoặc thao tác báo cáo tin. Khi nguồn xác minh gặp [lỗi tạm thời](uc-19-ui.md#chat-verification-error), người dùng vuốt xuống để thử lại. Khi mất quyền đọc hoặc hết hạn, ẩn cả nội dung xác minh. Phản hồi trực tiếp trên bài mất đi theo A4. [SCN-UC19-12](#scn-uc19-12)

## Luồng ngoại lệ

- **E1 · Chưa chấp nhận hoặc thiếu quyền tại M1–M3/A5.** [Claim chưa được duyệt](uc-19-ui.md#claim-pending) không có nút Trò chuyện. Tài khoản ngoài hai bên không thấy hội thoại trong danh sách. Khi đọc theo ID, Mobile dùng thông báo chung cho [`404` không khả dụng](uc-19-ui.md#chat-unavailable), thông báo [`403` không đủ quyền](uc-19-ui.md#chat-forbidden) cho phiên còn hiệu lực bị khóa quản trị hoặc thiếu quyền chức năng, và thông báo [`401` phiên hết hiệu lực](uc-19-ui.md#chat-session-expired) để người dùng quay lại và đăng nhập theo UC02. Khi lượt đọc nhận một trong các lỗi trên, Mobile xóa lịch sử của hội thoại khỏi màn. [SCN-UC19-01](#scn-uc19-01) · [SCN-UC19-06](#scn-uc19-06) · [SCN-UC19-10](#scn-uc19-10)
- **E2 · Tải hoặc phân trang thất bại tại M2/A1/A2.** Lỗi mạng hoặc `503` khi tải lần đầu hiện hướng dẫn vuốt xuống để thử lại trên [Tin nhắn](uc-19-ui.md#inbox-error) hoặc [lịch sử](uc-19-ui.md#chat-read-error). Sau [lỗi tự tải thêm hội thoại](uc-19-ui.md#inbox-older-error) hoặc [lỗi tải tin cũ](uc-19-ui.md#chat-older-error), giữ nội dung đã tải nếu vẫn có quyền. Dừng tự tải thêm ở Tin nhắn cho đến khi người dùng vuốt xuống từ đầu danh sách để thử lại cursor của lượt lỗi. Với `400` do cursor sai ngữ cảnh, lượt vuốt tiếp theo tải trang đầu. [SCN-UC19-06](#scn-uc19-06) · [SCN-UC19-07](#scn-uc19-07)
- **E3 · Nội dung không hợp lệ tại M3.** Mobile khóa nút khi nội dung trống hoặc vượt giới hạn, và hiện [lỗi độ dài](uc-19-ui.md#chat-invalid-text) cạnh trường. Core trả `400 INVALID_REQUEST` cho `text` ngoài khoảng 1–2.000 điểm mã Unicode, chuỗi chỉ có khoảng trắng, chứa NUL hoặc payload có trường ngoài `text`. Sau lỗi gửi đã xác định, Mobile [báo chưa gửi được](uc-19-ui.md#chat-send-error) và giữ nháp khi người dùng còn ở hội thoại cho ghi. [SCN-UC19-04](#scn-uc19-04)
- **E4 · Bài đổi trạng thái trong khi gửi tại M3/M4.** Nếu chuyển sang chỉ đọc trước khi yêu cầu gửi được Core xử lý, trả `409 STATE_CONFLICT`, không thêm tin hay sự kiện. Mobile tải lại và [hiện chế độ chỉ đọc cùng phản hồi gửi](uc-19-ui.md#chat-closed-after-send). Nếu gửi đã commit trước khi bài đóng, lịch sử còn hạn vẫn chứa tin. [SCN-UC19-05](#scn-uc19-05)
- **E5 · Chưa biết kết quả gửi tại M4.** Nếu mất phản hồi hoặc nhận `503`, hiện [chưa xác nhận kết quả](uc-19-ui.md#chat-uncertain). Sau lượt tải trang đầu thành công mới hơn lượt gửi lỗi, Mobile [cho soạn tin mới](uc-19-ui.md#chat-uncertain-reloaded) với hội thoại còn cho ghi. Người dùng đối chiếu lịch sử trước khi chọn hành động. Mỗi POST thành công có thể tạo một tin mới. [SCN-UC19-07](#scn-uc19-07)
- **E6 · Báo cáo thất bại tại A5.** Khi lý do hoặc ghi chú không hợp lệ, hiện [lỗi báo cáo và giữ dữ liệu nhập](uc-19-ui.md#report-error). `401`, `403` hoặc `404` theo E1. Khi mất phản hồi hoặc gặp `503`, hiện [chưa xác nhận báo cáo](uc-19-ui.md#report-uncertain) và cho trở về hội thoại. Biên nhận chỉ hiện sau kết quả xác nhận. [SCN-UC19-10](#scn-uc19-10)

## Bàn giao triển khai

- **Mobile Android staging.** `AppNavigator` mở `ClaimChatFlow`. `Inbox`, `ClaimDetail` và `ConversationScreen` quản lý điểm vào, tải trang, soạn tin và xử lý kết quả trong ngữ cảnh đang mở. `claim-chat-api.ts` dùng Bearer và kiểu từ OpenAPI. UI 0.5 cần triển khai tải thêm khi cuộn, cử chỉ tải lại và các hàng xác minh. [Thiết kế đích UI 0.5](uc-19-ui.md) · [Điều hướng](../../../../apps/mobile/src/AppNavigator.tsx) · [Màn chat](../../../../apps/mobile/src/features/claims/ConversationScreen.tsx)
- **Core HTTP và dữ liệu.** Các operation UC19 dùng `CoreSession`. Core kiểm quyền cấp tài khoản trước quyền tài nguyên và dùng cùng `404` cho tài nguyên vắng hoặc ngoài phạm vi. Cursor gắn với tài khoản và truy vấn, gồm ID hội thoại khi liệt kê tin. Trang mặc định 20, tối đa 50 mục, phản hồi riêng tư dùng `Cache-Control: no-store`. Migration 017 ghi hội thoại, tin nhắn và mốc chỉ đọc. Quyền, trạng thái và cùng giao dịch tin/outbox thực thi tại Core/PostgreSQL. [Các quyết định tương tác](../../../api/core/v1/paths/interactions.yaml) · [Operation và ví dụ hội thoại](../../../api/core/v1/paths/communication.yaml) · [Schema Conversation](../../../api/core/v1/components/schemas/Conversation.yaml) · [Schema MessageWrite](../../../api/core/v1/components/schemas/MessageWrite.yaml) · [Schema Message](../../../api/core/v1/components/schemas/Message.yaml) · [Lỗi HTTP](../../../api/core/v1/components/responses.yaml) · [Migration 017](../../../../db/migrations/017_claim_conversations.sql)
- **UC20 và báo cáo.** `201` của tin nhắn xác nhận lưu thành công. Thời điểm đối tác thấy thông báo được kiểm tại UC20 cho đúng tài khoản, qua `listMyNotifications` khi có consumer. `201` của báo cáo xác nhận tiếp nhận, biên nhận chỉ gồm ID và thời điểm. Quyền xét duyệt và thời hạn giữ bằng chứng đi cùng quyết định kiểm duyệt. [Operation thông báo](../../../api/core/v1/paths/communication.yaml) · [Schema ReportWrite](../../../api/core/v1/components/schemas/ReportWrite.yaml) · [Schema ReportReceipt](../../../api/core/v1/components/schemas/ReportReceipt.yaml) · [Operation đọc biên nhận](../../../api/core/v1/paths/moderation.yaml)
- **Ranh giới nghiệm thu.** Kiểm dữ liệu và quyền của APK kết nối HTTPS với Core staging hoặc stack thử nghiệm dùng PostgreSQL. Đo hiệu năng, khi có mục tiêu được chốt, từ thao tác **Mở hội thoại** đến khi Mobile hiện lịch sử hoặc trạng thái rỗng, từ **Gửi tin nhắn** đến khi hiện tin đã lưu, và riêng thời gian từ commit đến khi UC20 hiện thông báo. Giới hạn trang lấy theo v1. SRS tham chiếu chưa đặt SLO cho chat. [Phạm vi staging](../../../core-api/render-staging.md) · [Kiểm thử](../../../core-api/acceptance-tests.md)

## Kịch bản nghiệm thu

Các ID dưới đây được gán lần đầu cho UC19. Nguồn là các mục cùng tên trong yêu cầu chat. Tiêu chí SEC/PERF trỏ đến kiểm soát hoặc giới hạn đã có trong hợp đồng và ghi chú v1.

<a name="scn-uc19-01"></a>
### SCN-UC19-01 · Hội thoại Found chỉ sau duyệt

**Ca kiểm.** Tác giả, hai người gửi claim khác nhau và tài khoản thứ ba dùng một bài Found có claim chờ, bị từ chối và được duyệt. Duyệt cạnh tranh trên bài rồi đọc chi tiết và Tin nhắn. **Đạt khi** một quyết định thắng và tạo một hội thoại, hai bên cùng thấy ID và nút Trò chuyện, người ngoài và người gửi claim bị thay thế không thấy mục và nhận `404` khi mở theo ID. **Truy vết.** M1, E1, tiêu chí 1 của yêu cầu UC19, UC16. `decideClaim`, `getClaim`, `listConversations`, `getConversation`. **SEC** Quyền đối tượng và giao dịch quyết định.

<a name="scn-uc19-02"></a>
### SCN-UC19-02 · Mở, phân trang và điều hướng

**Ca kiểm.** Mở Tin nhắn với danh sách rỗng và danh sách nhiều trang. Cuộn nhanh tới cuối, cuộn tiếp sau khi hết cursor, vuốt xuống ở đầu và mở một hội thoại từ trang đã nối. Kiểm thêm lịch sử chat nhiều trang và quay lại điểm vào. **Đạt khi** Tin nhắn hiện hội thoại mới cập nhật trước, tải trang sau một lần cho mỗi lượt chạm ngưỡng, nối theo ID duy nhất, giữ vị trí đọc và dừng khi hết cursor. Chat đặt tin mới ở cuối, chèn tin cũ phía trên. Khi chưa có lỗi, vuốt xuống tải trang đầu trong đúng ngữ cảnh. **Truy vết.** M1–M2, A1–A2, luồng chính bước 1. `listConversations`, `getConversation`, `listMessages`, Mobile. **SEC** Quyền từng lượt và `no-store`. **PERF** Mặc định 20, tối đa 50 mục/trang.

<a name="scn-uc19-03"></a>
### SCN-UC19-03 · Lưu tin và bàn giao sự kiện

**Ca kiểm.** Hai bên ở `readWrite` lần lượt gửi tin và thử chạm lặp trong lúc chờ. Tại Core/PostgreSQL, thử lỗi giao dịch giữa ghi tin và outbox. **Đạt khi** mỗi lần gửi thành công có `201`, `Location` đọc đúng tin, đối tác thấy nội dung qua REST, và một sự kiện chỉ định đúng người nhận với ID tin, không mang văn bản. Giao dịch lỗi không để lại tin hoặc sự kiện. **Truy vết.** M3–M4, luồng chính bước 2–3. `sendMessage`, `getMessage`, DB, Mobile. **SEC** Ghi nguyên tử, chống gửi lặp ở UI và tối thiểu dữ liệu outbox.

<a name="scn-uc19-04"></a>
### SCN-UC19-04 · Biên nội dung tin

**Ca kiểm.** Người tham gia gửi 1, 2.000 và 2.001 điểm mã, gồm emoji. Gọi Core với chuỗi rỗng, toàn khoảng trắng, chứa NUL, trường ảnh hoặc tệp. **Đạt khi** Mobile khóa gửi với nháp rỗng hoặc quá dài, giữ nội dung để sửa, Core chấp nhận các cận hợp lệ và trả `400` cho ca không hợp lệ, dữ liệu chỉ thay đổi khi gửi hợp lệ. **Truy vết.** M3, E3, tiêu chí 2. `MessageWrite`, `sendMessage`, Mobile. **SEC** Kiểm đầu vào ở Core.

<a name="scn-uc19-05"></a>
### SCN-UC19-05 · Chỉ đọc và tranh chấp với thao tác gửi

**Ca kiểm.** Hai bên có lịch sử còn hạn, đóng bài hoặc xác nhận trao trả khi một thiết bị đang mở ô soạn. Thử hai thứ tự commit giữa gửi và đóng. **Đạt khi** `mode=readOnly` cho cả hai trạng thái, lượt gửi đến sau khi đóng nhận `409` và không tạo tin hoặc sự kiện, tin commit trước vẫn đọc được. Mobile cập nhật chế độ sau tải lại. **Truy vết.** M2–M4, A3, E4, tiêu chí 3, UC10. `getConversation`, `listMessages`, `sendMessage`, Mobile. **SEC** Kiểm vòng đời tại lúc ghi.

<a name="scn-uc19-06"></a>
### SCN-UC19-06 · Phiên, cursor và che tài nguyên

**Ca kiểm.** Thử phiên thiếu/hết hiệu lực, khóa quản trị sau khi đã mở màn, tin thuộc hội thoại khác, tài khoản ngoài và cursor chuyển giữa tài khoản hoặc hội thoại còn quyền truy cập. Rời hội thoại khi còn lượt đọc hoặc ghi đang chờ. **Đạt khi** `401` có Bearer challenge, `403` ở khóa với phiên còn hiệu lực, tài nguyên ngoài quyền dùng cùng `404` như ID vắng, cursor sai phạm vi trả `400`. Lượt đọc bị từ chối xóa lịch sử trên màn. Phản hồi cũ không hiển thị ở màn khác. **Truy vết.** M2–M4, A2, E1–E2, luồng phụ về khóa và người ngoài. CoreSession, operation đọc/gửi, Mobile. **SEC** Quyền từng lượt, cursor ràng buộc và cache riêng tư.

<a name="scn-uc19-07"></a>
### SCN-UC19-07 · Phục hồi sau lỗi đọc hoặc gửi

**Ca kiểm.** Ngắt mạng khi tải trang đầu, trang tiếp theo của Tin nhắn, trang tin cũ hoặc sau khi đã gửi POST nhưng chưa nhận được kết quả. Khôi phục mạng rồi vuốt xuống. **Đạt khi** cử chỉ thử lại đúng lượt đọc bị lỗi. Với cursor sai ngữ cảnh, cử chỉ lấy trang đầu. Khi quyền còn hiệu lực, lỗi tải thêm giữ dữ liệu đang xem. Nếu kết quả gửi chưa rõ, người dùng đối chiếu lịch sử trước khi soạn tin mới. Cử chỉ chỉ thực hiện lượt đọc. **Truy vết.** A1–A2, E2/E5, luồng chính bước 2–3, quyết định phân trang 05/12/2026. Mobile, `listConversations`, `listMessages`, `sendMessage`. **SEC** Cô lập phản hồi theo hội thoại, tránh ghi lặp.

<a name="scn-uc19-08"></a>
### SCN-UC19-08 · Biên lưu giữ 12 tháng

**Ca kiểm.** Với mỗi lý do chuyển chỉ đọc, dùng mốc kiểm soát ngay trước, đúng tại và sau 12 tháng kể từ khi chuyển sang chỉ đọc. Đọc qua trang và ID. Kiểm lớp lưu trữ sau mốc. **Đạt khi** tin còn đọc được trước mốc nếu đủ quyền, tới và sau mốc trả trang rỗng và `404` khi đọc ID. Tác vụ lưu trữ phải đáp ứng hạn dọn tin. **Truy vết.** A3, trạng thái sau khi hoàn tất của yêu cầu. `listMessages`, `getMessage`, storage. **SEC** Giới hạn đọc và lưu giữ. Ca HTTP có thể chuẩn bị trên Core Found, phần dọn dữ liệu chờ triển khai.

<a name="scn-uc19-09"></a>
### SCN-UC19-09 · Hội thoại từ phản hồi Lost

**Ca kiểm.** Tác giả bài Lost duyệt một phản hồi đang chờ trong khi có phản hồi cạnh tranh. Hai bên mở hội thoại, một bên gửi và bên kia đọc. **Đạt khi** chỉ tương tác thắng có ID hội thoại, `interactionType=finderResponse`, hai bên dùng được cùng quyền chat và người ngoài bị từ chối. **Truy vết.** A4, tiền điều kiện UC19, UC18. `decideFinderResponse`, các operation hội thoại, Mobile. **SEC** Quyền và giao dịch quyết định. Chờ tích hợp nhánh Lost.

<a name="scn-uc19-10"></a>
### SCN-UC19-10 · Báo cáo tin và quyền đọc biên nhận

**Ca kiểm.** Người có quyền đọc báo cáo một tin còn hạn ở `readWrite` và `readOnly`. Thử lý do không hợp lệ, ngoài quyền, tin sai hội thoại hoặc hết hạn và lỗi tiếp nhận tạm thời. **Đạt khi** `201` có biên nhận, chỉ người báo cáo đọc được biên nhận, các ca ngoài quyền dùng `404`, dữ liệu không hợp lệ dùng `400`, và UI chỉ hiện xác nhận khi có kết quả thành công. **Truy vết.** A5, E1/E6, luồng phụ báo cáo. `reportMessage`, `getMyReportReceipt`, Mobile. **SEC** Quyền đọc tin, biên nhận tối thiểu và trạng thái khi chưa rõ kết quả. Chờ tích hợp báo cáo.

<a name="scn-uc19-11"></a>
### SCN-UC19-11 · Đối tác nhận thông báo UC20

**Ca kiểm.** Một người gửi tin thành công, đối tác và tài khoản thứ ba kiểm inbox thông báo khi consumer đã xử lý sự kiện. Mô phỏng consumer đến muộn. **Đạt khi** đối tác vẫn đọc được tin qua REST sau commit, việc phát thông báo có thể đến sau `201` và thông báo chỉ xuất hiện cho người nhận. **Truy vết.** M4, luồng chính bước 3, UC20. Outbox, Worker, `listMyNotifications`. **SEC** Sự kiện và quyền inbox theo chủ thể. Phần phát thông báo chờ consumer UC20.

<a name="scn-uc19-12"></a>
### SCN-UC19-12 · Cặp xác minh của bài nhặt ở đầu hội thoại

**Ca kiểm.** Mở hội thoại từ một claim trực tiếp và một claim mà người đăng bài mất gửi trên bài nhặt sau đối sánh UC21. Mỗi claim thử từ hai tài khoản tham gia, lúc chưa có tin và khi lịch sử có nhiều trang. Kiểm thêm lỗi tải xác minh, mất quyền đọc, hết hạn và hội thoại từ phản hồi trực tiếp trên bài mất. **Đạt khi** cả hai bên đều thấy đúng cặp theo ID và thứ tự của câu hỏi trên bài nhặt đã ghép, kể cả khi chưa có tin trao đổi. Cặp chỉ xuất hiện một lần trước phần chat, được ẩn khi hết quyền hoặc hết hạn và chỉ thuộc hội thoại của claim. Khi lỗi đọc tạm thời, vuốt xuống thử lại lượt đọc xác minh. **Truy vết.** A6, UC15, UC16, UC21 và yêu cầu UI 0.4. **SEC** Xác nhận hai bên và thời hạn trước khi trả dữ liệu riêng. **PERF** Giữ phân trang tin nhắn độc lập với cặp xác minh.

## Điểm cần duyệt và kiểm chứng

- **Dữ liệu xác minh cho hai bên.** `getClaim` trả câu trả lời và ID câu hỏi. `getPostVerificationQuestions` dành cho tác giả bài nhặt. `getClaimQuestions` dành cho người đủ điều kiện gửi claim trên bài còn mở. Cần nguồn đọc dành riêng cho hai bên của claim đã duyệt, với thời hạn đọc của hội thoại, trước khi triển khai A6. [Quyền câu hỏi trên bài nhặt](../../../api/core/v1/paths/posts.yaml) · [Quyền đọc yêu cầu](../../../api/core/v1/paths/interactions.yaml)

- **Phân trang Tin nhắn.** Người dùng xác nhận ngày 05/12/2026 giữ trang đang xem khi tải trang tiếp theo thất bại. Minh họa [lỗi tải trang tiếp theo](uc-19-ui.md#inbox-older-error) và SCN-UC19-07 dùng quyết định này. Staging hiện xóa trang trước do `Inbox` dùng `useRead`. Nhánh lỗi này cần cập nhật Mobile trước nghiệm thu. [Hướng dẫn UI](../../../design/ui-guidelines.md#bố-cục-và-thành-phần) · [Hook đọc](../../../../apps/mobile/src/features/claims/ClaimChatUI.tsx)
- **Báo cáo.** Nhóm sản phẩm/kiểm duyệt cần chốt chính sách lưu bằng chứng và xử lý báo cáo sau khi lịch sử hết hạn. UI mở thao tác trên tin, lý do và biên nhận thuộc bản đề xuất cần duyệt cùng SCN-UC19-10.
- **Nghiệm thu.** SCN-UC19-01–06, phần phục hồi chat của SCN-UC19-07 và phần đọc HTTP của SCN-UC19-08 có thể kiểm trên nhánh Found. Nhánh giữ trang của SCN-UC19-07 cần cập nhật Mobile. Dọn dữ liệu của SCN-UC19-08 và SCN-UC19-09–11 cần các tích hợp tương ứng. [Kịch bản HTTP hiện có](../../../../tests/core-claim-chat.mjs) · [Bản ghi kiểm tra](../../runs/uc-19-0.1/verification.md)
