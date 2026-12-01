# UC-09 · Story

Mục tiêu: Cho phép tác giả chỉnh sửa bài của mình mà không làm sai lệch nội dung đang được xác minh
Người thực hiện: Người dùng đã đăng nhập (tác giả bài)
Tiền điều kiện: Là tác giả bài; bài không ở trạng thái Bị ẩn/Đã gỡ
Sự kiện kích hoạt: Tác giả chọn "Sửa" trên bài.
Luồng chính
Tác giả chỉnh sửa các trường được phép (không đổi loại Lost/Found)
Hệ thống kiểm tra lại văn bản (UC23); ảnh thêm/thay xử lý theo UC24
Hệ thống lưu thay đổi và chạy lại đối sánh (UC21)
Luồng phụ và ngoại lệ
Bài đã có claim/phản hồi đang chờ hoặc đã chấp nhận: khóa danh mục, mô tả nhận dạng, thời gian, khu vực, ảnh liên quan
Bài Found đã có claim đầu tiên: khóa câu hỏi xác minh
Bài Bị ẩn/Đã gỡ: tác giả không tự đưa lại công khai
Người không phải tác giả: từ chối
Trạng thái sau khi hoàn tất: Bài được cập nhật và đối sánh lại
Tiêu chí chấp nhận
Không đổi được loại bài
Trường bị khóa không sửa được khi đã có tương tác
Sau khi lưu hợp lệ, UC21 chạy lại
