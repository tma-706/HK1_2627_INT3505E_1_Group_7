# UI UC19 · Trò chuyện với đối tác

**Giao diện 0.6 · Chờ duyệt · 08/12/2026** · [Đặc tả UC19 0.4](uc-19-spec.md) · [Nguồn và kiểm tra bản 0.5](../../runs/uc-19-0.1/verification.md#giao-dien-05)

## Cơ sở thiết kế

Hướng dẫn Lost & Found **0.3 · Chờ duyệt** cung cấp bố cục trạng thái, màu theo vai trò, điều hướng và yêu cầu trợ năng. Đối chiếu mã Android staging tại `11762d2` theo đường `Feed → RegistrationFlow → ClaimChatFlow → ConversationScreen`. Tiêu đề, nút, thẻ và nhãn dùng mẫu `MobileUI` và `ClaimChatUI`. Các màn Tin nhắn, Trò chuyện, chi tiết tương tác và Báo cáo dùng anchor theo chức năng vì chưa có ID SCR trong nguồn rà soát. [Hướng dẫn UI](../../../design/ui-guidelines.md) · [Điều hướng](../../../../apps/mobile/src/AppNavigator.tsx) · [Thành phần chung](../../../../apps/mobile/src/shared/MobileUI.tsx) · [Thành phần chat](../../../../apps/mobile/src/features/claims/ClaimChatUI.tsx)

PNG dựng cục bộ bằng dữ liệu mẫu ở chiều rộng logic 390. Ảnh tham khảo ngày 05/12/2026 định hướng biểu tượng hai bong bóng, cách căn tin trái–phải và ô soạn đặt dưới cùng. Bản 0.3 chuyển thao tác làm mới sang cử chỉ vuốt xuống theo yêu cầu trên ảnh lỗi tải trang Tin nhắn và chỉnh lại nét icon điều hướng. Màu tím hồng và kiểu chữ theo Lost & Found. Staging tại `11762d2` dùng icon chuông cho Tin nhắn, ẩn tab Đăng bài và hiển thị tin mới nhất ở đầu. [Bảng tin](../../../../apps/mobile/src/features/feed/Feed.tsx) · [Màn Tin nhắn và claim](../../../../apps/mobile/src/features/claims/ClaimChatFlow.tsx) · [Màn Trò chuyện](../../../../apps/mobile/src/features/claims/ConversationScreen.tsx)

<a name="quy-tac-hien-thi"></a>
### Trạng thái trao trả trong chat

Tin nhắn hiển thị một dòng theo hội thoại, có nhãn **Cần bạn xác nhận** khi còn quyền phản hồi. Chat mở thẻ theo vai. **Xác nhận trao trả** và **Hủy cuộc trao trả** mở hai hộp riêng, mỗi hộp cho hủy thao tác hoặc tiếp tục khi lượt còn hoạt động. Khi đã trao trả, đã hủy hoặc hết hạn, nội dung trạng thái thay vùng soạn và người dùng vẫn đọc lịch sử còn hạn. Các thay đổi 0.6 dùng [ảnh Inbox và chat UC10](../uc-10/uc-10-ui.md#cho-xac-nhan) và [ảnh kết quả](../uc-10/uc-10-ui.md#ket-qua). Mẫu lịch sử, phân trang và lỗi bên dưới tiếp tục áp dụng.

## Quy tắc hiển thị 0.5

- **Danh sách Tin nhắn.** Các hàng liền nhau, dùng avatar tròn, tiêu đề đậm, một dòng xem trước và giờ cập nhật ở mép phải. Loại tương tác nằm dưới dòng xem trước, trạng thái **Chỉ đọc** có nhãn chữ. Chạm cả hàng để mở hội thoại. TalkBack đọc tên hoặc loại tương tác, thời gian, trạng thái và hành động **Mở hội thoại**. Tham khảo cách bố trí danh sách trò chuyện của Messenger và dùng màu, tiêu đề và nhãn của Lost & Found. [Minh họa Messenger của Meta, hình 22](https://ppc.land/content/files/2025/03/481770322_1578920512785307_385504078597978166_n.pdf#page=68)
- **Dữ liệu theo quyền.** Tên đối tác, chữ cái đại diện và nội dung tin cuối trong hình là dữ liệu mẫu. Nếu bản chiếu có tên được phép hiển thị, có thể dùng chữ cái tên làm avatar. Với hợp đồng v1 hiện tại, dùng avatar mặc định, loại tương tác làm tiêu đề và giờ cập nhật. Chỉ hiện dòng xem trước khi có tin trao đổi mà người dùng còn quyền đọc. Câu hỏi xác minh và câu trả lời chỉ hiện trong hội thoại. [Schema Conversation](../../../api/core/v1/components/schemas/Conversation.yaml)
- **Cuộn xuống xem hội thoại cũ hơn.** Trang đầu hiển thị theo giờ cập nhật mới nhất. Khi tiến gần cuối danh sách và còn cursor, Mobile tự tải trang sau rồi nối các hội thoại vào cuối theo ID duy nhất, giữ vị trí đang xem. Chỉ báo tải xuất hiện dưới danh sách. Khi hết cursor, cuối danh sách chỉ còn các hội thoại đã tải. Sau lỗi, hiện hướng dẫn vuốt xuống ở đầu danh sách để thử lại và tạm dừng tải tự động.
- **Vuốt xuống để làm mới hoặc tải lại.** Vuốt từ đầu vùng nội dung, kể cả khi danh sách rỗng hoặc ngắn hơn màn hình. Bình thường, cử chỉ tải trang đầu hoặc làm mới chi tiết đang xem. Sau lỗi đọc tạm thời, thông báo hướng dẫn **Vuốt xuống để thử lại** đúng yêu cầu bị lỗi. Nếu cursor hết hiệu lực, vuốt để lấy trang đầu. Vòng tiến trình xuất hiện trong lúc chờ. TalkBack có hành động tương ứng trên vùng nội dung.
- **Mở đầu hội thoại bài nhặt.** Hiển thị **Câu hỏi xác minh** rồi đến **Câu trả lời** ở đầu lịch sử, trước các tin trao đổi. Với nhiều câu, lặp lại theo thứ tự bộ câu hỏi của bài nhặt. Câu hỏi thuộc tác giả bài nhặt, câu trả lời thuộc người gửi yêu cầu đã được duyệt. Bong bóng của người đang xem nằm bên phải. Các cặp xuất hiện một lần, trước tin cũ nhất, với cùng quyền đọc và thời hạn hiển thị của hội thoại.
- **Trò chuyện.** Tiêu đề dùng nhãn **Đối tác** và avatar mặc định sau khi tải được hội thoại. Hợp đồng hiện chỉ có dữ liệu hội thoại và ID người gửi. Tin nhận dùng bong bóng trắng bên trái, tin gửi dùng nền tím hồng bên phải. Nhãn ngày và giờ lấy từ `sentAt`. Khi đọc bằng TalkBack, mỗi tin có nhãn người gửi **Bạn** hoặc **Đối tác** cùng thời điểm và nội dung. [Conversation](../../../api/core/v1/components/schemas/Conversation.yaml) · [Message](../../../api/core/v1/components/schemas/Message.yaml)
- **Cuộn lịch sử.** Giao diện đặt tin mới sát ô soạn. Khi mở hoặc gửi thành công, hiển thị tin mới nhất. Khi tải thêm tin cũ, chèn phía trên và giữ vị trí tin đang đọc. Lượt làm mới giữ vị trí nếu người dùng đang xem tin cũ. Nút **Xem tin nhắn cũ hơn** ở đầu lịch sử khi còn cursor.
- **Ô soạn và phản hồi.** Ô soạn nhiều dòng nằm ở đáy, dịch lên khi bàn phím xuất hiện. Nút biểu tượng có vùng chạm tối thiểu 48 × 48 và nhãn **Gửi tin nhắn**. Khi gửi, hiện **Đang gửi…**. Nhãn **Đã gửi** xuất hiện sau khi Core xác nhận đã lưu tin của lượt gửi hiện tại. Phạm vi ô soạn là văn bản.

## Kịch bản UX

- **Từ tương tác.** [Claim chờ](#claim-pending) → [claim đã duyệt](#claim-approved) → [tải chat](#chat-loading) → [lịch sử](#chat-history), [rỗng](#chat-empty) hoặc [chỉ đọc](#chat-readonly). Quay lại chi tiết tương tác. [Phản hồi Lost](#finder-response-accepted) dùng cùng đường đi sau khi UC18 trả hội thoại.
- **Từ kết quả ghép cặp.** Người đăng bài mất mở bài nhặt khớp từ UC21, trả lời câu hỏi của bài nhặt trong yêu cầu nhận đồ UC15, rồi mở [hội thoại bài nhặt](#chat-history) sau khi tác giả bài nhặt duyệt. Trường hợp [phản hồi trực tiếp trên bài mất](#finder-response-accepted) mở hội thoại qua UC18 và bắt đầu bằng tin trao đổi. [UC21](../uc-21/uc-21-sequence.md)
- **Từ Tin nhắn.** [Bảng tin](#feed-inbox-entry) → [đang tải](#inbox-loading) → [danh sách](#inbox-ready) hoặc [rỗng](#inbox-empty). **Mở hội thoại** vào chat. Bình thường, quay lại hoặc [vuốt xuống](#inbox-refresh) để tải trang đầu. Sau [lỗi trang đầu](#inbox-error) hoặc [lỗi trang tiếp theo](#inbox-older-error), vuốt xuống để thử lại lượt đọc bị lỗi.
- **Đọc lịch sử.** [Xem tin cũ](#chat-older) nối trang. [Vuốt xuống](#chat-refresh) kiểm trang đầu và chế độ. Sau [lỗi đọc](#chat-read-error), [lỗi tải thêm](#chat-older-error) hoặc [lỗi tải nội dung xác minh](#chat-verification-error), vuốt xuống để thử lại. [Hết hạn](#chat-expired) đưa về lịch sử rỗng ở chế độ chỉ đọc.
- **Gửi.** [Đang gửi](#chat-sending) → [đã lưu](#chat-sent). Lỗi có thể là [nháp quá dài](#chat-invalid-text), [lỗi đầu vào từ Core](#chat-send-error) hoặc [bài chuyển chỉ đọc](#chat-closed-after-send). [Chưa rõ kết quả](#chat-uncertain) → [đối chiếu sau khi tải lại](#chat-uncertain-reloaded) → người dùng chủ động soạn tin mới.
- **Quyền.** [Phiên hết hiệu lực](#chat-session-expired), [thiếu quyền](#chat-forbidden) và [mục không khả dụng](#chat-unavailable) đều loại lịch sử khỏi màn khi lượt đọc bị từ chối. Nút quay lại và Back Android về điểm vào. Người dùng đăng nhập lại theo UC02 khi cần. [UC02](../uc-02/uc-02-spec.md)
- **Báo cáo.** [Thao tác trên tin](#report-entry) → [chọn lý do](#report-form) → [đang gửi](#report-sending) → [biên nhận](#report-received), [lỗi dữ liệu](#report-error) hoặc [chưa xác nhận](#report-uncertain). Quay lại cùng hội thoại và tin nếu còn quyền. Minh họa báo cáo chờ triển khai.

## Minh họa từng trạng thái

<a name="feed-inbox-entry"></a>
### Điểm vào Tin nhắn trên Bảng tin

![Điểm vào Tin nhắn trên Bảng tin](ui/feed-inbox-entry.png)

**Màn** Bảng tin · **Bước** M1, A1. Thanh điều hướng có **Bảng tin**, **Đăng bài**, **Tin nhắn**, **Hồ sơ**. Bốn icon dùng cùng nét 2 đơn vị logic, đầu nét và góc bo tròn. Màu tím hồng đánh dấu mục đang chọn. Chạm **Tin nhắn** với biểu tượng hai bong bóng để mở danh sách của tài khoản hiện tại khi có phiên. **Đăng bài** là điểm vào luồng đăng bài hiện có của Mobile và cần được nối trên bản hỗ trợ cả bốn mục. [SCN-UC19-02](uc-19-spec.md#scn-uc19-02)

<a name="claim-pending"></a>
### Chi tiết claim đang chờ

![Chi tiết claim đang chờ](ui/claim-pending.png)

**Màn** Chi tiết yêu cầu · **Bước** E1. Người gửi thấy trạng thái **Đang chờ** và câu trả lời của mình. Điểm vào chat chỉ xuất hiện khi claim đã duyệt và có `conversationId`. [SCN-UC19-01](uc-19-spec.md#scn-uc19-01)

<a name="claim-approved"></a>
### Chi tiết claim đã duyệt

![Chi tiết claim đã duyệt](ui/claim-approved.png)

**Màn** Chi tiết yêu cầu · **Bước** M1. Chọn **Trò chuyện**. Quay lại từ hội thoại tải lại chi tiết của cùng claim. Ảnh dùng góc nhìn người gửi nên câu hỏi hiển thị nhãn **Câu trả lời 1**. [SCN-UC19-01](uc-19-spec.md#scn-uc19-01) · [SCN-UC19-02](uc-19-spec.md#scn-uc19-02)

<a name="finder-response-accepted"></a>
### Chi tiết phản hồi đã chấp nhận

![Chi tiết phản hồi đã chấp nhận](ui/finder-response-accepted.png)

**Màn** Chi tiết phản hồi · đề xuất · **Bước** A4. Điểm vào đề xuất dùng cùng mẫu nút **Trò chuyện** sau khi UC18 trả `conversationId`. Mobile quay về cùng phản hồi sau khi rời chat. Mẫu lấy bố cục từ chi tiết claim. [SCN-UC19-09](uc-19-spec.md#scn-uc19-09)

<a name="inbox-loading"></a>
### Đang tải danh sách

![Đang tải danh sách](ui/inbox-loading.png)

**Màn** Tin nhắn · **Bước** A1. Hiện chỉ báo **Đang tải** khi mở danh sách. Sau `200`, hiện danh sách hoặc trạng thái rỗng. [SCN-UC19-02](uc-19-spec.md#scn-uc19-02)

<a name="inbox-ready"></a>
### Danh sách có hội thoại

![Danh sách có hội thoại](ui/inbox-ready.png)

**Màn** Tin nhắn · **Bước** A1. Hội thoại cập nhật gần nhất nằm trên cùng. Hàng cuối minh họa cách hiển thị bằng dữ liệu v1 hiện có. Chạm hàng để mở đúng hội thoại, [cuộn gần cuối](#inbox-older-loading) để xem hội thoại cũ hơn, hoặc [vuốt xuống ở đầu danh sách](#inbox-refresh) để làm mới. [SCN-UC19-02](uc-19-spec.md#scn-uc19-02) · [SCN-UC19-05](uc-19-spec.md#scn-uc19-05)

<a name="inbox-older-loading"></a>
### Đang tải hội thoại cũ hơn

![Chỉ báo tải hội thoại cũ hơn dưới danh sách Tin nhắn](ui/inbox-older-loading.png)

**Màn** Tin nhắn · **Bước** A1. Khi cuộn gần cuối và còn cursor, ứng dụng tự bắt đầu một lượt tải. Danh sách vẫn cuộn được trong lúc chờ. Kết quả nối phía dưới các hội thoại hiện có theo thứ tự của API. [SCN-UC19-02](uc-19-spec.md#scn-uc19-02)

<a name="inbox-refresh"></a>
### Đang tải sau khi vuốt xuống

![Chỉ báo tải sau khi vuốt xuống trên màn Tin nhắn](ui/inbox-refresh.png)

**Màn** Tin nhắn · **Bước** A1, E2. Vòng tiến trình xuất hiện dưới tiêu đề và các hội thoại đang xem vẫn hiện trong lúc chờ. Hình minh họa lượt tải trang đầu. Nếu đang có lỗi tải trang tiếp theo và cursor còn hiệu lực, cử chỉ thử lại trang đó. [SCN-UC19-02](uc-19-spec.md#scn-uc19-02) · [SCN-UC19-07](uc-19-spec.md#scn-uc19-07)

<a name="inbox-empty"></a>
### Danh sách trống

![Danh sách trống](ui/inbox-empty.png)

**Màn** Tin nhắn · **Bước** A1. Trang đầu rỗng hiển thị **Chưa có hội thoại**. Người dùng có thể vuốt xuống trong vùng nội dung hoặc quay lại Bảng tin. [SCN-UC19-01](uc-19-spec.md#scn-uc19-01) · [SCN-UC19-02](uc-19-spec.md#scn-uc19-02)

<a name="inbox-error"></a>
### Lỗi tải danh sách ban đầu

![Lỗi tải danh sách ban đầu](ui/inbox-error.png)

**Màn** Tin nhắn · **Bước** E2. Thông báo lỗi hướng dẫn **Vuốt xuống để thử lại**. Cử chỉ yêu cầu trang đầu của tài khoản hiện tại. [SCN-UC19-07](uc-19-spec.md#scn-uc19-07)

<a name="inbox-older-error"></a>
### Lỗi tải trang tiếp theo

![Lỗi tải trang tiếp theo](ui/inbox-older-error.png)

**Màn** Tin nhắn · **Bước** A1, E2. Giữ các hội thoại đã tải nếu quyền còn hiệu lực. Tạm dừng tự tải thêm. [Vuốt xuống ở đầu danh sách](#inbox-refresh) để thử lại bằng cursor của lượt bị lỗi. [SCN-UC19-07](uc-19-spec.md#scn-uc19-07)

<a name="chat-loading"></a>
### Đang mở hội thoại

![Đang mở hội thoại](ui/chat-loading.png)

**Màn** Trò chuyện · **Bước** M2. Hiện chỉ báo **Đang tải**. Ô soạn xuất hiện sau khi cả lịch sử và chế độ đã tải thành công và Core trả `readWrite`. [SCN-UC19-02](uc-19-spec.md#scn-uc19-02)

<a name="chat-history"></a>
### Hội thoại có lịch sử

![Hội thoại có lịch sử](ui/chat-history.png)

**Màn** Trò chuyện · **Bước** M2–M3, A6. Hình dùng góc nhìn người gửi yêu cầu nhận đồ. Câu hỏi của tác giả bài nhặt nằm bên trái, câu trả lời đã gửi trong yêu cầu nằm bên phải. Các tin trao đổi bắt đầu bên dưới, tin mới nhất nằm sát ô soạn. [SCN-UC19-02](uc-19-spec.md#scn-uc19-02) · [SCN-UC19-12](uc-19-spec.md#scn-uc19-12)

<a name="chat-empty"></a>
### Hội thoại chưa có tin

![Hội thoại chưa có tin](ui/chat-empty.png)

**Màn** Trò chuyện · **Bước** M2–M3, A6. Hội thoại bài nhặt mới mở đã có cặp xác minh. Dòng **Chưa có tin nhắn trao đổi** nằm dưới cặp xác minh. Với `readWrite`, người dùng có thể nhập tin. Nút gửi khóa khi nội dung trống. [SCN-UC19-04](uc-19-spec.md#scn-uc19-04) · [SCN-UC19-12](uc-19-spec.md#scn-uc19-12)

<a name="chat-older"></a>
### Đang tải tin cũ hơn

![Đang tải tin cũ hơn](ui/chat-older.png)

**Màn** Trò chuyện · **Bước** A2. Chỉ hiện **Xem tin nhắn cũ hơn** khi có cursor. Khi đang tải, nút chuyển thành **Đang tải tin cũ…** và khóa. Kết quả hợp lệ được chèn phía trên, giữ vị trí tin đang đọc. [SCN-UC19-02](uc-19-spec.md#scn-uc19-02) · [SCN-UC19-06](uc-19-spec.md#scn-uc19-06)

<a name="chat-refresh"></a>
### Đang làm mới lịch sử

![Đang làm mới lịch sử](ui/chat-refresh.png)

**Màn** Trò chuyện · **Bước** A2. Vuốt xuống tại đầu lịch sử để kiểm tra trang đầu và chế độ hiện tại. Vòng tiến trình xuất hiện dưới tiêu đề, lịch sử đã hiển thị vẫn hiện trong lúc chờ. Khi hoàn tất, màn áp dụng kết quả của hội thoại đang mở. [SCN-UC19-02](uc-19-spec.md#scn-uc19-02) · [SCN-UC19-06](uc-19-spec.md#scn-uc19-06)

<a name="chat-readonly"></a>
### Hội thoại chỉ đọc

![Hội thoại chỉ đọc](ui/chat-readonly.png)

**Màn** Trò chuyện · **Bước** M2, A3. Khi Core trả `readOnly`, hiện **Hội thoại chỉ đọc** và lịch sử còn hạn. Vùng soạn bị ẩn. Về thao tác báo cáo đề xuất, xem [Thao tác trên tin nhắn](#report-entry). [SCN-UC19-05](uc-19-spec.md#scn-uc19-05) · [SCN-UC19-10](uc-19-spec.md#scn-uc19-10)

<a name="chat-expired"></a>
### Lịch sử đã hết hạn

![Lịch sử đã hết hạn](ui/chat-expired.png)

**Màn** Trò chuyện · **Bước** A3. Tại mốc hết hạn, API trả trang rỗng và không có cursor. Mobile hiện cùng nhãn **Chưa có tin nhắn** trong hội thoại chỉ đọc. Hai nguồn rỗng dùng cùng mô tả vì phản hồi hiện hành không có trường phân biệt. [SCN-UC19-08](uc-19-spec.md#scn-uc19-08)

<a name="chat-invalid-text"></a>
### Nháp vượt 2.000 ký tự

![Nháp vượt 2.000 ký tự](ui/chat-invalid-text.png)

**Màn** Trò chuyện · **Bước** E3. Mobile hiện lỗi cạnh ô soạn và khóa **Gửi tin nhắn**. Người dùng chỉnh phần văn bản đang nhập. Ảnh chỉ mô tả vùng văn bản nhìn thấy trong ô nhiều dòng. [SCN-UC19-04](uc-19-spec.md#scn-uc19-04)

<a name="chat-sending"></a>
### Đang gửi tin

![Đang gửi tin](ui/chat-sending.png)

**Màn** Trò chuyện · **Bước** M3. Giữ nội dung trong ô soạn, tạm khóa chỉnh sửa và nút gửi, hiện **Đang gửi…**. Lịch sử giữ các tin đã lưu. [SCN-UC19-03](uc-19-spec.md#scn-uc19-03)

<a name="chat-sent"></a>
### Tin đã được lưu

![Tin đã được lưu](ui/chat-sent.png)

**Màn** Trò chuyện · **Bước** M4. Tin trả về qua `201` xuất hiện bên phải ở cuối lịch sử với nhãn **Đã gửi** bên dưới. Ô soạn trống và nút gửi trở về trạng thái khóa cho đến khi có nội dung mới. [SCN-UC19-03](uc-19-spec.md#scn-uc19-03) · [SCN-UC19-11](uc-19-spec.md#scn-uc19-11)

<a name="chat-read-error"></a>
### Lỗi tải lịch sử ban đầu

![Lỗi tải lịch sử ban đầu](ui/chat-read-error.png)

**Màn** Trò chuyện · **Bước** E2. Hiện **Chưa tải được tin nhắn. Vuốt xuống để thử lại.** Lượt đọc thành công mở lịch sử của đúng hội thoại. [SCN-UC19-07](uc-19-spec.md#scn-uc19-07)

<a name="chat-verification-error"></a>
### Lỗi tải câu hỏi và câu trả lời

![Lỗi tải cặp xác minh với hướng dẫn vuốt xuống để thử lại](ui/chat-verification-error.png)

**Màn** Trò chuyện · **Bước** A6. Khi đã xác nhận quyền đọc hội thoại nhưng gặp lỗi tạm thời ở lượt đọc xác minh, lịch sử chat vẫn hiện. Vuốt xuống để yêu cầu lại cặp xác minh. Ô soạn dựa trên chế độ của hội thoại. [SCN-UC19-12](uc-19-spec.md#scn-uc19-12)

<a name="chat-older-error"></a>
### Lỗi tải tin cũ hơn

![Lỗi tải tin cũ hơn](ui/chat-older-error.png)

**Màn** Trò chuyện · **Bước** A2, E2. Với lỗi tạm thời, lịch sử đã đọc vẫn hiện khi quyền còn hợp lệ. Vuốt xuống từ đầu lịch sử để thử lại trang tin cũ bằng cursor đang giữ. Vùng soạn chờ lượt đọc thành công. [SCN-UC19-06](uc-19-spec.md#scn-uc19-06) · [SCN-UC19-07](uc-19-spec.md#scn-uc19-07)

<a name="chat-send-error"></a>
### Core từ chối nội dung

![Core từ chối nội dung](ui/chat-send-error.png)

**Màn** Trò chuyện · **Bước** E3. Sau phản hồi `400` và tải lại thành công với `readWrite`, màn giữ nháp và hiện thông báo chưa gửi được. Người dùng sửa nội dung hoặc quay lại. [SCN-UC19-04](uc-19-spec.md#scn-uc19-04)

<a name="chat-closed-after-send"></a>
### Bài chuyển chỉ đọc trong khi gửi

![Bài chuyển chỉ đọc trong khi gửi](ui/chat-closed-after-send.png)

**Màn** Trò chuyện · **Bước** E4. Khi Core trả `409`, Mobile làm mới. Ảnh thể hiện kết quả sau khi chế độ mới đã về. Tin cũ còn hạn vẫn hiện, thông báo gửi thất bại còn đọc được và ô soạn bị ẩn. [SCN-UC19-05](uc-19-spec.md#scn-uc19-05)

<a name="chat-uncertain"></a>
### Chưa xác nhận kết quả gửi

![Chưa xác nhận kết quả gửi](ui/chat-uncertain.png)

**Màn** Trò chuyện · **Bước** E5. Thông báo yêu cầu kiểm tra lịch sử. **Soạn tin mới** còn khóa cho đến khi lượt tải trang đầu mới hơn thành công. Chỉ báo tải biểu thị lượt đối chiếu tự khởi động. [SCN-UC19-07](uc-19-spec.md#scn-uc19-07)

<a name="chat-uncertain-reloaded"></a>
### Lịch sử đã tải lại sau lỗi gửi

![Lịch sử đã tải lại sau lỗi gửi](ui/chat-uncertain-reloaded.png)

**Màn** Trò chuyện · **Bước** E5. Đối chiếu các tin mới nhất để tránh gửi trùng. Nếu chọn **Soạn tin mới**, Mobile xóa nháp của lượt trước và mở lại ô soạn. Ví dụ minh họa tin vừa gửi đã có trong lịch sử. [SCN-UC19-07](uc-19-spec.md#scn-uc19-07)

<a name="chat-session-expired"></a>
### Phiên đọc không còn hiệu lực

![Phiên đọc không còn hiệu lực](ui/chat-session-expired.png)

**Màn** Trò chuyện · **Bước** E1. Với `401`, lịch sử bị xóa khỏi màn và hiện hướng dẫn đăng nhập lại. Quay về điểm vào rồi dùng luồng đăng nhập UC02. [SCN-UC19-06](uc-19-spec.md#scn-uc19-06)

<a name="chat-forbidden"></a>
### Phiên còn hiệu lực nhưng thiếu quyền

![Phiên còn hiệu lực nhưng thiếu quyền](ui/chat-forbidden.png)

**Màn** Trò chuyện · **Bước** E1. Với `403`, hiện thông báo quyền chung và ẩn lịch sử cùng cặp xác minh. Sau khi quyền được khôi phục, người dùng có thể vuốt xuống để kiểm lại. [SCN-UC19-06](uc-19-spec.md#scn-uc19-06)

<a name="chat-unavailable"></a>
### Hội thoại ngoài quyền hoặc không tồn tại

![Hội thoại ngoài quyền hoặc không tồn tại](ui/chat-unavailable.png)

**Màn** Trò chuyện · **Bước** E1, E6. Với `404`, hiện **Mục này không còn khả dụng** và dùng cùng giao diện cho cả hai trường hợp. Quay lại điểm vào. Cùng biến thể lỗi được dùng khi A5 không còn quyền đọc tin. [SCN-UC19-01](uc-19-spec.md#scn-uc19-01) · [SCN-UC19-06](uc-19-spec.md#scn-uc19-06) · [SCN-UC19-10](uc-19-spec.md#scn-uc19-10)

<a name="report-entry"></a>
### Thao tác trên tin nhắn

![Thao tác trên tin nhắn](ui/report-entry.png)

**Màn** Trò chuyện · đề xuất · **Bước** A5. Nút dấu ba chấm vùng chạm 48 × 48 có nhãn đọc màn hình **Thao tác tin nhắn**. Mở menu của đúng tin và chọn **Báo cáo tin nhắn**. Phiên bản này minh họa cả khi hội thoại chỉ đọc và tin còn hạn. [SCN-UC19-10](uc-19-spec.md#scn-uc19-10)

<a name="report-form"></a>
### Chọn lý do báo cáo

![Chọn lý do báo cáo](ui/report-form.png)

**Màn** Báo cáo tin nhắn · đề xuất · **Bước** A5. Bốn lựa chọn ứng với `spam`, `fraud`, `harmfulContent` và `other`. Ghi chú là tùy chọn. Nút chính cho gửi sau khi đã chọn lý do. Quay lại trở về đúng tin mà không gửi. [SCN-UC19-10](uc-19-spec.md#scn-uc19-10)

<a name="report-sending"></a>
### Đang gửi báo cáo

![Đang gửi báo cáo](ui/report-sending.png)

**Màn** Báo cáo tin nhắn · đề xuất · **Bước** A5. Tạm khóa trường và nút gửi. Khi có `201`, chuyển sang biên nhận. Khi thất bại, áp dụng E6. [SCN-UC19-10](uc-19-spec.md#scn-uc19-10)

<a name="report-received"></a>
### Đã tiếp nhận báo cáo

![Đã tiếp nhận báo cáo](ui/report-received.png)

**Màn** Báo cáo tin nhắn · đề xuất · **Bước** A5. Hiện biên nhận gồm mã và thời điểm. **Về hội thoại** quay lại đúng tin nếu vẫn còn quyền đọc. Người báo cáo là người có quyền đọc biên nhận. [SCN-UC19-10](uc-19-spec.md#scn-uc19-10)

<a name="report-error"></a>
### Dữ liệu báo cáo không hợp lệ

![Dữ liệu báo cáo không hợp lệ](ui/report-error.png)

**Màn** Báo cáo tin nhắn · đề xuất · **Bước** E6. Đặt lỗi gần nhóm lý do hoặc ghi chú và giữ dữ liệu để sửa. Lỗi quyền quay về thông báo chung của E1. [SCN-UC19-10](uc-19-spec.md#scn-uc19-10)

<a name="report-uncertain"></a>
### Chưa xác nhận báo cáo

![Chưa xác nhận báo cáo](ui/report-uncertain.png)

**Màn** Báo cáo tin nhắn · đề xuất · **Bước** E6. Khi mất phản hồi hoặc gặp `503`, hiện trạng thái chưa xác nhận. Cho về hội thoại và giữ nguyên lịch sử còn đọc được. Biên nhận chỉ hiện khi có xác nhận tiếp nhận. [SCN-UC19-10](uc-19-spec.md#scn-uc19-10)


## Kiểm tra trên thiết bị

Mục tiêu vùng chạm tối thiểu 48 × 48 đơn vị logic, nút chung cao ít nhất 50, trạng thái lỗi có chữ độc lập với màu. Trên Android cần kiểm cử chỉ và TalkBack khi danh sách rỗng hoặc có nhiều trang, vị trí khi nối trang, ngừng tải khi hết dữ liệu, thử lại đúng trang lỗi và cặp xác minh ở cả hai góc nhìn. [Bản ghi kiểm tra](../../runs/uc-19-0.1/verification.md#giao-dien-05)
