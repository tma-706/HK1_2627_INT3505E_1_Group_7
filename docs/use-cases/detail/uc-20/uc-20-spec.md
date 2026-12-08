# UC20 · Xem thông báo trao trả

**Bổ sung đặc tả 0.1 · Chờ duyệt · 08/12/2026** · [Thiết kế thông báo trong Tin nhắn](../uc-10/uc-10-ui.md#cho-xac-nhan) · [Sơ đồ gốc UC20](uc-20-sequence.md)

Phạm vi bổ sung gồm các thông báo chọn đối tác, giữ chờ và trao trả của UC10, UC16 và UC18 theo yêu cầu ngày 08/12. Người nhận đã xác thực email, phiên hợp lệ và có quyền với tài nguyên nhận thông báo. Hạn là 168 giờ từ lúc tác giả chọn người. Hiển thị theo giờ địa phương.

## Thông báo và đích mở

- **Được chọn.** Người được chọn nhận thông báo mở chat, biết hạn và có thể trao đổi ngay. Tác giả thấy kết quả ở chi tiết mình vừa thao tác.
- **Đang giữ chờ.** Người có mục được giữ nhận thông báo mở chi tiết mục của mình, biết hạn chờ và diễn biến có thể xảy ra. Khi mục trở lại chờ duyệt hoặc kết thúc, cùng điểm mở hiển thị kết quả và lý do. Nếu tác giả từ chối mục, người gửi nhận kết quả trên đúng chi tiết.
- **Lời mời xác nhận.** Sau xác nhận đầu tiên, gửi ngay cho bên chưa xác nhận. Nội dung theo vai và dẫn thẳng tới thẻ trao trả trong đúng hội thoại. Bên thao tác thấy trạng thái đang chờ tại chỗ.
- **Nhắc trước hạn.** Khi còn 24 giờ và 12 giờ, mỗi bên chưa xác nhận của lượt đang hoạt động nhận một nhắc cho mốc đó. Mở nhắc đi tới cùng hội thoại. Gộp trạng thái **Cần bạn xác nhận** trên một dòng chat, không nhân bản dòng chat theo số nhắc.
- **Đã trao trả, đã hủy hoặc hết hạn.** Hai bên thấy trạng thái cuối trong chat. Bên thao tác thấy kết quả tại chỗ. Bên còn lại nhận thông báo. Nếu một bên hủy, thông báo nêu rõ người mất hay người nhặt đã hủy và mở đúng chat ở trạng thái chỉ đọc. Hết hạn do hệ thống thì báo cả hai. Người có mục khác bị đổi chỉ nhận lý do và trạng thái của mục mình. Đóng thường báo cho người có mục bị kết thúc hoặc chat bị chuyển chỉ đọc. Khi tác giả mở lại bài, kết quả hiện ở chi tiết bài. Báo cáo trả biên nhận trên màn gửi.
- **Hủy thao tác.** Bấm **Hủy** trong hộp xác nhận hoặc **Hủy thao tác** trong hộp hủy cuộc trao trả sẽ đóng hộp, giữ chat và trạng thái hiện hành. Đây là thao tác điều hướng, không phát thông báo cho bên kia.

## Mở thông báo và xử lý lỗi

Trong **Tin nhắn**, trạng thái cần hành động nằm trên dòng hội thoại. Quyền đọc và trạng thái hiện hành được kiểm khi mở. Thông báo cũ của lượt đã kết thúc mở đúng chat hoặc mục với kết quả cuối và thời điểm cập nhật. Khi tài nguyên đã mất quyền hoặc không khả dụng, hiện thông báo chung và cho quay lại. Danh sách thông báo theo tài khoản vẫn có thể dẫn vào cùng đích. Push theo tùy chọn hệ thống và người dùng. Trạng thái trong app vẫn hiện nếu push tắt. Nội dung push không chứa câu hỏi xác minh, tin nhắn hoặc thông tin riêng của người gửi mục khác.

## Hợp đồng và nghiệm thu

Baseline `listMyNotifications` của REST v1 tại `cce7b413` cung cấp `returnReminder` với lịch cũ. Sự kiện ngay sau xác nhận, sự kiện kết quả, dữ liệu điều hướng và lịch mới cần rà hợp đồng. Core ghi sự kiện cùng giao dịch thay đổi. Worker thử lại dựa trên định danh lượt, sự kiện hoặc mốc và người nhận. Trước phát nhắc, kiểm lượt còn hiệu lực và xác nhận còn thiếu. [Thông báo REST](../../../api/core/v1/paths/communication.yaml) · [UC10](../uc-10/uc-10-spec.md)

- **SCN-UC20-01.** Chạy hai thứ tự xác nhận trên cả hai loại bài, hai mốc nhắc và ba kết quả. Đối chiếu người nhận, thời gian, vai và đích mở. Thử cả người mất và người nhặt hủy để kiểm nội dung gửi bên kia. Kiểm mở thông báo cũ sau khi kết thúc và tắt push.
- **SCN-UC20-02.** Chạy lại Worker, đổi trạng thái ngay trước khi phát và thử đọc hoặc mở bằng tài khoản khác. Kiểm không phát trùng, không phát nhắc lỗi thời và giữ cách ly dữ liệu. Đo riêng độ trễ sau commit và sau mốc hẹn.

Kịch bản chờ nghiệm thu Core, Worker và Mobile.
