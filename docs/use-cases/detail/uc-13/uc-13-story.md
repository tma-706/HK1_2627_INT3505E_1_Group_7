# UC-13 · Story

Mục tiêu: Người dùng xem chi tiết một bài đăng ở phạm vi công khai, không làm lộ thông tin riêng của các bên
Người thực hiện: Khách; Người dùng đã đăng nhập
Tiền điều kiện: Bài Found đang mở và hiển thị; khách có thể xem
Sự kiện kích hoạt: Người dùng chọn một bài đăng để xem chi tiết
Luồng chính
Người dùng chọn một bài đăng
Bài Found khi xuất bản phải có ít nhất một ảnh đã xử lý, tiêu đề, mô tả, vị trí và thời điểm nhặt. Từ Bảng tin và Tìm bài đăng, chi tiết trình bày tiêu đề, tất cả ảnh công khai theo thứ tự, khu vực ở mức được phép và thời điểm nhặt.
Luồng phụ và ngoại lệ
Người xem không có quyền với thông tin riêng: hệ thống không hiển thị ghi chú riêng, câu trả lời của yêu cầu nhận đồ, phản hồi riêng, thông tin liên hệ và dữ liệu gốc. Câu hỏi xác minh cũng không hiển thị vì không được công khai (UC07)
Khách thực hiện thao tác yêu cầu định danh: hệ thống chuyển Khách đến UC02. Sau khi đăng nhập, hệ thống kiểm tra quyền theo loại bài và vai trò
Trạng thái sau khi hoàn tất
Thành công: người dùng xem được chi tiết bài trong đúng phạm vi quyền; không có dữ liệu riêng nào bị lộ
Dữ liệu bài đăng không bị thay đổi
Tiêu chí chấp nhận
Chi tiết bài chỉ hiển thị bốn nội dung bài đăng trong luồng chính ở cả hai điểm vào.
Người không có quyền không thấy ghi chú riêng, câu trả lời của yêu cầu nhận đồ, phản hồi riêng, thông tin liên hệ và dữ liệu gốc
Câu hỏi xác minh không hiển thị công khai trên chi tiết bài
Khách và người dùng đã đăng nhập đều xem được chi tiết bài ở mức công khai
Khách thực hiện thao tác yêu cầu định danh thì được chuyển đến UC02
Sau khi đăng nhập, hệ thống kiểm tra quyền theo loại bài và vai trò

## Quyết định và trạng thái triển khai

`getPublicPost` đã trả bản công khai của Found Open + Visible. Màn Mobile mở từ cả bảng tin và tìm kiếm hiện dùng tiêu đề, các ảnh công khai, địa điểm và thời gian. Quyết định ngày 03/12/2026 áp dụng cùng bản rút gọn theo UC11 A4 cho cả hai điểm vào. Theo thiết kế, sau đăng nhập Mobile tải lại bài và tiếp tục UC15 khi Core cho phép. APK hiện chưa có hành động **Yêu cầu nhận đồ** trên màn chi tiết. Mục tiêu Mobile là p95 ≤ 2 giây theo điều kiện đo trong đặc tả. [Đặc tả đối chiếu](uc-13-spec.md) · [Giao diện](uc-13-ui.md)
