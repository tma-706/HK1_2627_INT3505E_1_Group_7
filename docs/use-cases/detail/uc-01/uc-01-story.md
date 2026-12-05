# UC-01 · Story

Mục tiêu: Khách tạo tài khoản bằng email và mật khẩu, và chỉ dùng được chức năng yêu cầu đăng nhập sau khi xác thực email thành công
Người thực hiện: Khách
Tiền điều kiện: Chưa đăng nhập; email chưa có tài khoản
Sự kiện kích hoạt: Khách chọn "Đăng ký"
Luồng chính
Khách nhập email, mật khẩu và gửi đăng ký
Hệ thống chuẩn hóa email và kiểm tra email là duy nhất
Hệ thống tạo tài khoản chưa xác thực và gửi email chứa liên kết xác thực, hiệu lực 15 phút kể từ khi Core cấp token
Khách mở liên kết trong thời hạn
Hệ thống xác thực thành công; tài khoản trở thành tài khoản hoạt động
Luồng phụ và ngoại lệ
Email đã tồn tại: Core giữ tài khoản hiện có và trả cùng biên nhận `202` như khi đăng ký hợp lệ
Gửi lại email xác thực: tối đa 3 lần trong 15 phút; vượt giới hạn thì từ chối
Liên kết hết hạn tại mốc 15 phút kể từ khi Core cấp token. Khách có thể yêu cầu gửi lại.
Gửi email lỗi: hệ thống thử lại tối đa 3 lần (UC20)
Tài khoản chưa xác thực: không được xem là tài khoản hoạt động, không dùng được chức năng yêu cầu đăng nhập
Trạng thái sau khi hoàn tất
Thành công: tài khoản đã xác thực và hoạt động
Chưa xác thực hoặc thất bại: không phải tài khoản hoạt động
Tiêu chí chấp nhận
Email sau khi chuẩn hóa là duy nhất. Yêu cầu trùng trả biên nhận `202` và giữ nguyên số tài khoản.
Đăng ký hợp lệ thì hệ thống gửi email xác thực, liên kết có hiệu lực 15 phút kể từ khi Core cấp token
Mở liên kết còn hạn thì tài khoản được xác thực
Từ mốc hết hạn, Core trả `410` và giữ tài khoản ở trạng thái chưa xác thực.
Gửi lại tối đa 3 lần trong 15 phút; lần thứ 4 bị từ chối
Tài khoản chưa xác thực không dùng được chức năng yêu cầu đăng nhập
