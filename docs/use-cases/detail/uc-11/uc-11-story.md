# UC-11 · Story

Mục tiêu: Cho phép người dùng xem bảng tin gồm các bài đăng nhặt được đồ đang được công khai
Người thực hiện: Khách, Người dùng đã đăng nhập
Tiền điều kiện: Người dùng truy cập hệ thống
Sự kiện kích hoạt: Người dùng chọn chức năng “Bảng tin”
Luồng chính:
Người dùng truy cập bảng tin
Hệ thống truy xuất các bài đăng nhặt được đồ có trạng thái xử lý “Đang mở” và trạng thái hiển thị “Đang hiển thị”
Hệ thống sắp xếp bài đăng mới nhất lên trước
Hệ thống hiển thị danh sách bài đăng và hỗ trợ phân trang
Người dùng xem danh sách bài đăng
Luồng phụ và ngoại lệ:
Nếu không có bài đăng phù hợp, hệ thống hiển thị danh sách trống
Các bài đăng có trạng thái “Chờ xác nhận trao trả”, “Đã đóng”, “Đã trao trả”, “Đã ẩn” hoặc “Đã gỡ” không được hiển thị trên bảng tin công khai
Trạng thái sau khi hoàn tất: Bảng tin được hiển thị với các bài đăng đáp ứng điều kiện công khai
Tiêu chí chấp nhận:
Chỉ hiển thị bài đăng nhặt được đồ có trạng thái xử lý “Đang mở” và trạng thái hiển thị “Đang hiển thị”
Bài đăng mới nhất được ưu tiên hiển thị trước
Danh sách hỗ trợ phân trang
Không hiển thị các bài đăng không đáp ứng điều kiện công khai
Khách và người dùng đã đăng nhập đều có thể xem bảng tin
