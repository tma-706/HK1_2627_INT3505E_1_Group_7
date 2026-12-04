# UC-03 · Story

Mục tiêu: Khách khôi phục quyền truy cập tài khoản bằng quy trình đặt lại mật khẩu qua email
Người thực hiện: Khách
Tiền điều kiện: Chưa đăng nhập; đã có tài khoản và truy cập được hộp thư của email đã đăng ký
Sự kiện kích hoạt: Khách chọn đặt lại mật khẩu
Luồng chính
Khách nhập email đã đăng ký và gửi yêu cầu đặt lại mật khẩu
Hệ thống gửi email chứa liên kết đặt lại mật khẩu, dùng một lần và có hiệu lực 30 phút
Khách mở liên kết trong thời hạn
Khách nhập mật khẩu mới
Hệ thống cập nhật mật khẩu và vô hiệu liên kết
Luồng phụ và ngoại lệ
Gửi lại email: tối đa 3 lần sau yêu cầu đầu trong 15 phút. Lần gửi lại thứ tư bị từ chối
Liên kết quá 30 phút hoặc đã sử dụng: không đặt lại được, hệ thống yêu cầu tạo yêu cầu đặt lại mới
Gửi email lỗi: hệ thống thử lại tối đa 3 lần (UC20)
Mọi bước: hệ thống không tiết lộ mật khẩu hiện tại
Trạng thái sau khi hoàn tất
Thành công: mật khẩu mới có hiệu lực, liên kết hết hiệu lực
Thất bại: mật khẩu hiện tại giữ nguyên
Tiêu chí chấp nhận
Khách yêu cầu đặt lại mật khẩu thì hệ thống gửi email chứa liên kết có hiệu lực 30 phút
Mở liên kết còn hạn và nhập mật khẩu mới thì mật khẩu được cập nhật
Liên kết chỉ dùng được một lần; dùng lại thì bị từ chối và phải tạo yêu cầu đặt lại mới
Liên kết quá 30 phút thì không đặt lại được và phải tạo yêu cầu đặt lại mới
Gửi lại tối đa 3 lần trong 15 phút, tính riêng lượt yêu cầu đầu. Lần gửi lại thứ tư bị từ chối
Hệ thống không hiển thị mật khẩu hiện tại ở bất kỳ bước nào
