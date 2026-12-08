# UC18 · Duyệt phản hồi bài mất

**Bổ sung đặc tả 0.1 · Chờ duyệt · 08/12/2026** · [Thiết kế liên UC](../uc-10/uc-10-ui.md#chon-nguoi) · [Sơ đồ gốc](uc-18-sequence.md)

Phần bổ sung mô tả điểm nối giữa duyệt phản hồi, hội thoại và trao trả của bài **Bị mất**, theo yêu cầu ngày 08/12 và [UC10 0.6](../uc-10/uc-10-spec.md). Tác giả là người mất. Người gửi phản hồi được chọn là người nhặt. Tác giả đã xác thực email, có phiên hợp lệ, bài đang mở và chưa có lượt trao trả hoạt động. Phản hồi phải còn chờ và thuộc bài.

## Luồng chính

1. Tác giả mở danh sách, xem nội dung một phản hồi và chọn chấp nhận. Trước khi ghi, Mobile báo sẽ mở một chat, hạn trao trả là 7 ngày từ lúc chọn và các phản hồi khác còn hợp lệ tạm chờ tới khi có kết quả hoặc tới hạn.
2. Core kiểm quyền tác giả và tuần tự hóa theo bài. Chấp nhận đúng một phản hồi, mở một chat, tạm dừng nhận phản hồi mới và giữ các phản hồi khác còn hiệu lực cùng hạn của lượt trao trả. Với **Chấp nhận và mở hội thoại**, Mobile mở chat ngay sau khi ghi thành công và hiện kết quả cùng hạn tại đó. Back về chi tiết phản hồi đã cập nhật.
3. Người nhặt được chọn nhận thông báo mở chat. Người gửi các phản hồi được giữ chờ nhận thông báo về trạng thái và hạn của chính mình. Cả hai bên thấy cùng hạn trong chat.

## Luồng thay thế và ngoại lệ

- **Từ chối.** Trước khi ghi, Mobile báo phản hồi này sẽ kết thúc và người gửi sẽ được thông báo. Core cập nhật riêng phản hồi được chọn, gửi một kết quả cho chính người gửi. Tác giả thấy kết quả tại chỗ và có thể xét tiếp. Quay lại khỏi xác nhận giữ trạng thái cũ.
- **Trao trả kết thúc.** Xử lý các phản hồi được giữ theo UC10 M4, A3 và E1. Khi một bên hủy trước hạn, tác giả có thể xét lại phản hồi vẫn hợp lệ trong danh sách hiện tại. Không tự chọn người khác.
- **Quyền và cạnh tranh.** Hai lượt chọn đồng thời chỉ mở một hội thoại. Tác giả mất quyền hoặc trạng thái thay đổi thì Mobile đọc lại thay vì ghi theo dữ liệu cũ. Khi chưa biết kết quả do ngắt mạng, đối chiếu trước khi thử lại.

## Hợp đồng và kiểm tra

Đối chiếu Core REST v1 tại `cce7b413`. `listFinderResponses`, `getFinderResponse` và `decideFinderResponse` là điểm vào hiện có. Quy tắc hết hiệu lực tại lần chấp nhận của v1 cần đổi cùng UC10 trước khi triển khai. Chuyển trạng thái phản hồi, tạo chat và ghi thông báo cần nhất quán. [Thao tác phản hồi](../../../api/core/v1/paths/interactions.yaml) · [UC19](../uc-19/uc-19-spec.md) · [UC20](../uc-20/uc-20-spec.md)

- **SCN-UC18-01.** Có hai phản hồi chờ và một đã kết thúc. Chọn một phản hồi, kiểm đúng người mở được chat, phản hồi thứ hai còn hiệu lực tới hạn, phản hồi đã kết thúc giữ nguyên. Kiểm người ngoài, hai lần chọn đồng thời và phiên mất hiệu lực.
- **SCN-UC18-02.** Thử hoàn tất, hủy và hết hạn. Kiểm người nhặt là người gửi phản hồi và người mất là tác giả đều có thể tự hủy lượt của mình. Thử gọi bằng tài khoản không tham gia cuộc trao trả. Kiểm phản hồi được giữ chuyển sang đúng kết quả và thông báo chỉ tới người gửi tương ứng.

Kịch bản chờ nghiệm thu Core, Worker và Mobile.
