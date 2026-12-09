# UC-07 · Story

Mục tiêu: Giúp tác giả bài nhặt thiết lập câu hỏi để kiểm chứng quyền sở hữu của người gửi claim
Người thực hiện: Người dùng đã đăng nhập (tác giả bài nhặt)
Tiền điều kiện: Đang tạo nháp Found hoặc sửa câu hỏi trên bài Found của mình trước claim đầu tiên
Sự kiện kích hoạt: Bước tạo câu hỏi trong UC06 (UC06 «include» UC07)
Luồng chính
Tác giả nhập 1–3 câu hỏi tự luận, mỗi câu tối đa 200 ký tự, về đặc điểm có thể kiểm chứng trực tiếp trên đồ vật
Hệ thống kiểm tra số lượng và độ dài
Hệ thống lưu câu hỏi, không công khai; không lưu đáp án đúng
Luồng phụ và ngoại lệ
Tác giả chọn "Gợi ý câu hỏi": chuyển UC25 (extend)
Ít hơn 1 hoặc nhiều hơn 3 câu, hoặc sai độ dài: báo lỗi
Bài đã nhận claim đầu tiên: khóa, không cho sửa câu hỏi
Trạng thái sau khi hoàn tất: Bài Found có 1–3 câu hỏi xác minh, ẩn với người không có quyền
Tiêu chí chấp nhận
Hệ thống không lưu hay tự chấm đáp án
Câu hỏi không hiển thị công khai
Sửa câu hỏi bị chặn sau claim đầu tiên
