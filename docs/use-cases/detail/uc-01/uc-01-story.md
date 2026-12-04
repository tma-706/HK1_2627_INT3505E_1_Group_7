# UC-01 · Story

Mục tiêu: Khách tạo tài khoản bằng email và mật khẩu, và chỉ dùng được chức năng yêu cầu đăng nhập sau khi xác thực email thành công
Người thực hiện: Khách
Tiền điều kiện: Chưa đăng nhập; email chưa có tài khoản
Sự kiện kích hoạt: Khách chọn "Đăng ký"
Luồng chính
Khách nhập email, mật khẩu và gửi đăng ký
Hệ thống chuẩn hóa email và kiểm tra email là duy nhất
Hệ thống tạo tài khoản chưa xác thực và gửi email chứa liên kết xác thực, hiệu lực 15 phút
Khách mở liên kết trong thời hạn
Hệ thống xác thực thành công; tài khoản trở thành tài khoản hoạt động
Luồng phụ và ngoại lệ
Email đã tồn tại: giữ tài khoản cũ, không gửi thêm thư đăng ký và trả cùng dạng biên nhận như yêu cầu đăng ký mới
Gửi lại email xác thực: tối đa 3 lần trong 15 phút; vượt giới hạn thì từ chối
Liên kết quá 15 phút: không xác thực được, Khách phải yêu cầu gửi lại
Gửi email lỗi: hệ thống thử lại tối đa 3 lần (UC20)
Tài khoản chưa xác thực: không được xem là tài khoản hoạt động, không dùng được chức năng yêu cầu đăng nhập
Trạng thái sau khi hoàn tất
Thành công: tài khoản đã xác thực và hoạt động
Chưa xác thực hoặc thất bại: không phải tài khoản hoạt động
Tiêu chí chấp nhận
Email sau khi chuẩn hóa là duy nhất. Hai yêu cầu trùng email nhận cùng dạng biên nhận và chỉ tạo một tài khoản
Đăng ký hợp lệ thì hệ thống gửi email xác thực, liên kết có hiệu lực 15 phút
Mở liên kết còn hạn thì tài khoản được xác thực
Liên kết quá 15 phút thì không xác thực được
Gửi lại tối đa 3 lần trong 15 phút; lần thứ 4 bị từ chối
Tài khoản chưa xác thực không dùng được chức năng yêu cầu đăng nhập
