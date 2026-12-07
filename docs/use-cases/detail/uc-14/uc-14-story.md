# UC-14 · Story

Mục tiêu: Người dùng chia sẻ liên kết bài đăng qua ứng dụng có thể nhận liên kết để nhiều người biết đến bài, mà không làm lộ thông tin riêng
Người thực hiện: Khách; Người dùng đã đăng nhập
Tiền điều kiện: Bài Found đang mở và hiển thị; khách có thể chia sẻ
Sự kiện kích hoạt: Người dùng chọn chia sẻ một bài đăng
Luồng chính
Người dùng chọn chia sẻ bài đăng
Hệ thống cung cấp liên kết của bài đăng. Liên kết chỉ cho xem nội dung công khai đã được phép hiển thị
Hệ điều hành mở bảng chia sẻ và hiển thị các ứng dụng có thể nhận liên kết. Người dùng chọn một ứng dụng, ví dụ TikTok nếu xuất hiện, rồi tiếp tục chia sẻ trong ứng dụng đó
Người nhận mở liên kết thì hệ thống hiển thị nội dung công khai đã được phép hiển thị của bài
Luồng phụ và ngoại lệ
Bài không còn "Đang mở" hoặc "Hiển thị" (Chờ xác nhận trả đồ, Đã đóng, Đã trả, Bị ẩn, Bị gỡ): trang đích không hiển thị nội dung bài như một bài công khai đang hoạt động
Mọi trường hợp: liên kết và trang đích không làm lộ dữ liệu cá nhân, ghi chú riêng, yêu cầu nhận đồ, phản hồi, tin nhắn hoặc ảnh gốc
Trạng thái sau khi hoàn tất
Thành công: liên kết bài đăng đã được chia sẻ; người nhận chỉ thấy nội dung công khai được phép
Dữ liệu bài đăng không bị thay đổi
Tiêu chí chấp nhận
Khách và người dùng đã đăng nhập đều chia sẻ được liên kết bài đăng qua ứng dụng có thể nhận liên kết
Liên kết chỉ cung cấp nội dung công khai đã được phép hiển thị
Liên kết và trang đích không lộ dữ liệu cá nhân, ghi chú riêng, yêu cầu nhận đồ, phản hồi, tin nhắn hoặc ảnh gốc
Khi bài không còn "Đang mở" và "Hiển thị", trang đích không hiển thị nội dung bài như một bài công khai đang hoạt động

## Trạng thái triển khai và điểm chờ duyệt

Core trả `shareUrl` cho Found Open + Visible. URL mở trang web `/share/posts/{postId}` qua Gateway. Trang đọc lại bản công khai và hiện **Bài không còn khả dụng** nếu API trả `404`. Khi kiểm tích hợp, mở cùng URL trước và sau khi bài mất điều kiện công khai, với cả khách và thành viên. [Hợp đồng và đích hiện hành](../../../api/core/v1-notes.md#uc14--chia-sẻ-bài-đăng)

APK chuyển `shareUrl` do Core cấp vào bảng chia sẻ Android. Các quyết định về mở liên kết trong app và xem trước trên kênh ngoài còn chờ duyệt. [Đặc tả UC14](uc-14-spec.md)
