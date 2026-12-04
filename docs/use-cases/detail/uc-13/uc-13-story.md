# UC-13 · Story

Mục tiêu: Người dùng xem chi tiết một bài đăng ở phạm vi công khai, không làm lộ thông tin riêng của các bên
Người thực hiện: Khách; Người dùng đã đăng nhập
Tiền điều kiện: Bài báo nhặt đang mở và hiển thị. Khách có thể xem mà không cần đăng nhập
Sự kiện kích hoạt: Người dùng chọn một bài đăng để xem chi tiết
Luồng chính
Người dùng chọn một bài đăng
Chi tiết Android hiển thị tiêu đề, toàn bộ ảnh công khai, địa điểm công khai và thời điểm nhặt.
Core trả dữ liệu công khai của bài, gồm mô tả đã xử lý, trạng thái và tên hoặc ảnh đại diện công khai của tác giả.
Luồng phụ và ngoại lệ
Người xem không có quyền với thông tin riêng: hệ thống không hiển thị ghi chú riêng, câu trả lời của yêu cầu nhận đồ, phản hồi riêng, thông tin liên hệ và dữ liệu gốc chưa che. Câu hỏi xác minh cũng không hiển thị vì không được công khai (UC07)
Khách thực hiện thao tác yêu cầu định danh: hệ thống chuyển Khách đến UC02. Sau khi đăng nhập, hệ thống kiểm tra quyền theo loại bài và vai trò
Trạng thái sau khi hoàn tất
Thành công: người dùng xem được chi tiết bài trong đúng phạm vi quyền; không có dữ liệu riêng nào bị lộ
Dữ liệu bài đăng không bị thay đổi
Tiêu chí chấp nhận
Chi tiết Android hiển thị tiêu đề, ảnh công khai, địa điểm và thời điểm nhặt. Dữ liệu Core chỉ gồm các trường công khai.
Người không có quyền không thấy ghi chú riêng, câu trả lời của yêu cầu nhận đồ, phản hồi riêng, thông tin liên hệ và dữ liệu gốc chưa che
Câu hỏi xác minh không hiển thị công khai trên chi tiết bài
Khách và người dùng đã đăng nhập đều xem được chi tiết bài ở mức công khai
Khách thực hiện thao tác yêu cầu định danh thì được chuyển đến UC02
Sau khi đăng nhập, hệ thống kiểm tra quyền theo loại bài và vai trò
