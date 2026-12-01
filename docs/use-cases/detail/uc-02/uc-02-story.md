# UC-02 · Story

Mục tiêu: Người dùng đăng nhập bằng email và mật khẩu; hệ thống xác định quyền truy cập theo vai trò và quyền hạn của tài khoản
Người thực hiện: Khách và Admin, đều chưa đăng nhập
Tiền điều kiện: Chưa đăng nhập; đã có tài khoản đã xác thực (UC01)
Sự kiện kích hoạt: Người dùng chọn "Đăng nhập", hoặc Khách thực hiện thao tác yêu cầu định danh và được chuyển đến UC02 (UC13)
Luồng chính
Người dùng nhập email, mật khẩu và gửi
Hệ thống kiểm tra tài khoản không đang bị khóa và thông tin đúng
Hệ thống xác định quyền truy cập theo vai trò và quyền hạn của tài khoản
Người dùng vào hệ thống với quyền tương ứng
Luồng phụ và ngoại lệ
Sai email hoặc mật khẩu: đăng nhập thất bại, tính một lần sai
Sai 5 lần liên tiếp trong 15 phút: khóa đăng nhập tạm thời 15 phút và thông báo cho người dùng
Tài khoản đang bị khóa: không đăng nhập được cho đến khi hết thời gian khóa hoặc Admin mở khóa theo thẩm quyền (UC27)
Đến từ UC13: sau đăng nhập, hệ thống kiểm tra quyền theo loại bài và vai trò
Tài khoản chưa xác thực: không dùng được chức năng yêu cầu đăng nhập (UC01)
Trạng thái sau khi hoàn tất
Thành công: người dùng đã đăng nhập với quyền theo tài khoản
Thất bại: chưa đăng nhập; sai đủ 5 lần thì tài khoản bị khóa 15 phút
Tiêu chí chấp nhận
Thông tin đúng và tài khoản không bị khóa thì đăng nhập thành công, quyền theo vai trò và quyền hạn
Sai thông tin thì không đăng nhập được và tính một lần sai
Sai 5 lần liên tiếp trong 15 phút thì khóa 15 phút và người dùng được thông báo
Tài khoản đang bị khóa thì không đăng nhập được, kể cả nhập đúng, cho đến khi hết thời gian khóa hoặc được Admin mở khóa
Khách thao tác cần định danh thì được chuyển đến UC02; sau đăng nhập hệ thống kiểm tra quyền theo loại bài và vai trò
Tài khoản chưa xác thực không dùng được chức năng yêu cầu đăng nhập
