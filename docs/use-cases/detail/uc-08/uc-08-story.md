# UC-08 · Story

Mục tiêu: Cho phép người dùng xem danh sách bài đăng mất/nhặt do mình tạo, theo dõi claim/phản hồi mới và trạng thái xử lý của bài đăng.
Người thực hiện: Người mất đồ, Người nhặt
Tiền điều kiện: Người dùng đã đăng nhập vào hệ thống
Sự kiện kích hoạt: Người dùng chọn chức năng “Bài viết của tôi”
Luồng chính:
Người dùng truy cập chức năng “Bài viết của tôi”
Hệ thống truy xuất danh sách bài mất/nhặt do người dùng tạo
Hệ thống hiển thị danh sách kèm số lượng claim/phản hồi mới
Hệ thống hiển thị trạng thái xử lý (Open, Pending Return Confirmation, Closed, Returned) và trạng thái hiển thị (Visible, Hidden, Removed) riêng biệt
Người dùng chọn bài đăng để xem chi tiết và lịch sử tương tác thuộc quyền truy cập của mình
Luồng phụ và ngoại lệ:
Nếu người dùng chưa có bài đăng, hệ thống hiển thị danh sách trống
Nếu người dùng truy cập bài đăng không thuộc quyền của mình, hệ thống từ chối truy cập và không tiết lộ dữ liệu
Trạng thái sau khi hoàn tất: Danh sách bài đăng, trạng thái và lịch sử tương tác được hiển thị theo đúng quyền truy cập của người dùng
Tiêu chí chấp nhận:
Hiển thị đúng các bài mất/nhặt do người dùng tạo
Hiển thị số lượng claim/phản hồi mới của từng bài
Hiển thị chính xác hai nhóm trạng thái riêng biệt
Cho phép xem chi tiết và lịch sử tương tác thuộc quyền truy cập
Không tiết lộ dữ liệu của người dùng khác
