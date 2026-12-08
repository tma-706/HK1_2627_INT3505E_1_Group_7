# UI UC10 · Xác nhận trao trả trong chat

**Giao diện 0.6 · Chờ duyệt · 08/12/2026** · [Đặc tả 0.6](uc-10-spec.md)

Ảnh dựng từ bố cục chat và Tin nhắn Android trong ảnh người dùng cung cấp, đối chiếu `ConversationScreen`, `ClaimChatFlow` và thành phần chung `MobileUI` tại `cce7b413` với thay đổi cục bộ. Màu sắc và phân cấp thao tác theo [hướng dẫn UI 0.3 · Chờ duyệt](../../../design/ui-guidelines.md). Dùng điểm neo theo màn và trạng thái vì chưa có SCR ID xác định cho các thẻ trao trả. PNG dựng cục bộ bằng HTML và Chrome, dữ liệu mẫu và ảnh món đồ lấy từ ảnh staging của người dùng. Giao diện 0.2 và bằng chứng trước đó thuộc [bản ghi cũ](../../runs/uc-10-0.2/).

## Quy tắc hiển thị

- Điểm vào xác nhận là chính hội thoại. Trước khi giao nhận, cả hai có thể nhắn như thường. Khi cần hành động, đưa thẻ trạng thái gần vùng soạn. Chỉ người có hành động hợp lệ thấy nút. Ngày giờ hạn lấy từ Core, chuyển sang giờ địa phương và đọc được bằng TalkBack.
- Trước khi ghi, cho biết hệ quả trực tiếp với bài, chat và yêu cầu. Mỗi thao tác trao trả mở một hộp riêng trong chat với đúng hai lựa chọn. Nút hủy ở bên trái đóng hộp. **Tiếp tục** ở bên phải thực hiện thao tác vừa chọn. Trên màn hẹp hai nút có thể xếp dọc theo cùng thứ tự đọc. Hành động chính cao tối thiểu 50, vùng chạm điều hướng tối thiểu 48, nội dung cho xuống dòng hoặc cuộn khi tăng chữ.
- Sau khi thao tác, phản hồi tại cùng màn ngay khi đọc được kết quả. Thông báo dành cho bên kia mở đúng chat hoặc đúng chi tiết mục. Trạng thái được hiển thị bằng chữ, có thể dùng biểu tượng hỗ trợ. Thiết kế cần kiểm focus khi mở/đóng bảng, bàn phím, chữ lớn và TalkBack trên thiết bị.
- Với bài **Nhặt được**, tác giả là người nhặt. Với bài **Bị mất**, người gửi phản hồi được chọn là người nhặt. Bố cục dùng giống nhau. Nội dung cho mục khác gọi **yêu cầu** hoặc **phản hồi** theo loại bài.

<a name="chon-nguoi"></a>
## Chọn người và giữ các mục khác chờ kết quả

![Hộp chọn đối tác và trạng thái của yêu cầu khác còn giữ chờ](ui/trao-tra-03-01-chon-nguoi.png)

**M1 · SCN-UC10-01 · UC16/UC18.** Tác giả xem hậu quả ngay ở xác nhận chấp nhận. Nút **Chấp nhận và mở hội thoại** mở chat sau khi ghi thành công. Back về chi tiết đã cập nhật. Người được chọn nhận thông báo mở đúng chat. Người có mục khác còn hợp lệ thấy **Đang chờ kết quả trao trả** kèm hạn và mở đúng chi tiết từ thông báo, với các kết quả có thể xảy ra. Mục đã kết thúc giữ lịch sử.

<a name="bat-dau"></a>
## Xác nhận theo vai

![Xác nhận của người mất và người nhặt](ui/trao-tra-03-02-xac-nhan-theo-vai.png)

**M2 · SCN-UC10-01/05.** Sau khi giao nhận, bên nào cũng có thể bấm **Xác nhận trao trả**. Hộp hỏi **Bạn đã nhận lại Gấu bông?** hoặc **Bạn đã trả Gấu bông?**. Nếu đây là lượt xác nhận đầu tiên, hộp báo bên kia sẽ nhận lời mời và chat vẫn nhắn được. **Hủy** đóng hộp. **Tiếp tục** ghi xác nhận. Thao tác kết thúc cuộc trao trả nằm riêng trên thẻ trạng thái của chat.

<a name="cho-xac-nhan"></a>
## Chờ, nhắc và phản hồi trong chat

![Lời mời trong Tin nhắn, hai mốc nhắc và thẻ phản hồi](ui/trao-tra-03-03-thong-bao.png)

![Chat đang chờ và phản hồi khi người mất xác nhận trước](ui/trao-tra-03-06-doi-vai.png)

**M2–M3 · SCN-UC10-01/02.** Người gửi thấy **Đang chờ người mất xác nhận** hoặc **Đang chờ người nhặt xác nhận** theo vai. Bên kia nhận lời mời ngay và dòng chat hiện **Cần bạn xác nhận**. Chạm dòng chat hoặc thông báo mở thẻ trong đúng chat. Từ thẻ, **Xác nhận trao trả** mở hộp có nội dung theo vai. Nếu bên kia đã xác nhận, hộp nêu hệ quả sẽ xảy ra khi nhấn **Tiếp tục**: bài rời Bảng tin, các yêu cầu khác còn chờ hết hiệu lực và chat chỉ đọc. Hai lời nhắc chỉ gửi tới người còn thiếu xác nhận ở mốc còn 24 giờ và 12 giờ. Thiết kế dùng dòng chat và thông báo hoạt động, thay điểm vào riêng **Thông báo trao trả** tại đầu Tin nhắn. Thông báo cũ mở trạng thái hiện hành.

<a name="huy-trao-tra"></a>
## Hủy cuộc trao trả

![Người mất xác nhận hủy và người nhặt nhận kết quả trong chat](ui/trao-tra-03-04-dung.png)

**A3 · SCN-UC10-05.** Cả hai vai thấy **Hủy cuộc trao trả** trên thẻ trạng thái chat, từ lúc mở chat đến khi kết thúc lượt. Hộp riêng hỏi **Hủy cuộc trao trả này?** và nêu rõ bài vẫn mở, chat này sẽ chỉ đọc, mục còn hợp lệ về chờ duyệt và bên kia nhận thông báo. **Hủy thao tác** đóng hộp. **Tiếp tục** kết thúc cuộc trao trả. Sau khi hủy thành công, người thao tác thấy **Bạn đã hủy cuộc trao trả**. Bên kia thấy **Người mất đã hủy cuộc trao trả** hoặc **Người nhặt đã hủy cuộc trao trả**.

<a name="ket-qua"></a>
## Đã trao trả

![Kết quả hoàn tất và hết hạn trong chat](ui/trao-tra-03-05-ket-qua.png)

**M4 · SCN-UC10-01.** Thẻ **Đã trao trả** giải thích bài đã rời Bảng tin, mục chờ đã hết hiệu lực và chat chỉ đọc. Người thao tác thấy kết quả tại chỗ, bên kia nhận thông báo. Tại chi tiết của mục khác bị kết thúc, người gửi thấy **Hết hiệu lực** và lý do bài đã trao trả.

<a name="het-han"></a>
## Hết hạn sau 7 ngày

**E1 · SCN-UC10-03/04.** Xem màn phải trong [ảnh hai kết quả](#ket-qua). Sau khi đạt hạn, người dùng thấy **Đã hết hạn trao trả**, lý do chưa đủ xác nhận, mốc vừa qua và bài vẫn mở. Bỏ các nút xác nhận hoặc hủy khi tải được trạng thái cuối. Bên có mục hết hiệu lực nhận thông báo mô tả hết thời gian chờ. Chat hiện lịch sử chỉ đọc.

<a name="dong-mo-bai"></a>
## Đóng và mở lại bài

![Bố cục đóng bài thông thường](ui/chon-ly-do-dong.png)

Bố cục bản 0.2 cho hai trường hợp [có thể mở lại](ui/co-the-mo-lai.png) và [hết hạn mở lại](ui/het-han-mo-lai.png).

**A1–A2 · SCN-UC10-06/07.** Khi có lượt trao trả đang hoạt động, điều hướng về chat và ẩn nút đóng thường trên chi tiết. Khi được phép đóng, sau chọn lý do, bảng xác nhận báo bài rời Bảng tin, mục đang chờ kết thúc và chat chỉ đọc. Khi mở lại, bảng xác nhận báo bài có thể xuất hiện lại và nhận yêu cầu mới. Kết quả hiện ngay trong chi tiết. Ảnh nền minh họa bố cục, nội dung đích theo đoạn này.

<a name="bao-cao"></a>
## Báo cáo tranh chấp

![Bố cục gửi báo cáo](ui/bao-cao-tranh-chap.png)

**A4 · SCN-UC10-08.** Dùng bố cục báo cáo và [biên nhận](ui/bien-nhan-tranh-chap.png) của 0.2. Từ menu trong chat, hai bên còn quyền xem có thể gửi báo cáo đúng lượt. Lời dẫn trước nút ghi báo rằng thông tin sẽ chuyển tới quản trị. Sau ghi, hiển thị biên nhận có đường quay lại đúng chat. Báo cáo không làm đổi trạng thái trao trả. [Danh sách Admin](ui/danh-sach-admin.png) minh họa bố cục 0.2. Danh sách đích chỉ hiển thị các lượt có báo cáo.

<a name="phuc-hoi"></a>
## Tải, lỗi và đối chiếu kết quả

![Bố cục phản hồi khi chưa rõ kết quả ghi](ui/chua-ro-ket-qua.png)

**E2–E4 · SCN-UC10-09.** Dùng mẫu [làm mới chat](../uc-19/ui/chat-refresh.png) của UC19 và bố cục [không khả dụng](ui/yeu-cau-khong-kha-dung.png) của 0.2 trong cùng màn. Khóa thao tác ghi khi đang gửi. Nếu bên kia vừa xác nhận, tải lại hộp với hệ quả mới và chờ người dùng chọn **Hủy** hoặc **Tiếp tục**. Nếu lượt đã kết thúc, đóng hộp và hiện kết quả hiện hành trong chat. [Quyết định về hệ quả trước khi xác nhận](uc-10-spec.md#quyet-dinh-he-qua-xac-nhan) Khi chưa rõ kết quả, hướng dẫn vuốt xuống để kiểm lại trạng thái trước khi thử tiếp. Khi hết phiên, đi đăng nhập. Nếu tài nguyên không khả dụng, bỏ dữ liệu riêng đang hiển thị và cho quay lại. Khi mở thông báo cũ, thông tin đã tải quyết định quyền và hành động hiện tại.

## Kiểm tra

Đối chiếu ảnh với M1–M4, A3 và E1. Kiểm mốc và thứ tự trạng thái, quyền hủy và thông báo theo từng vai, chữ tiếng Việt và liên kết tới giao diện liên quan. Chưa kiểm hiển thị trên APK, số thao tác với TalkBack hoặc hành vi Core.
