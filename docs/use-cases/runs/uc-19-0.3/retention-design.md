# UC-19 · Quyết định xóa vật lý còn mở

Người yêu cầu đã chọn giữ hạn tối đa 12 tháng. Ở mốc này, API ngừng trả lịch sử, tin riêng lẻ và cặp xác minh của phiên hội thoại đã hết hạn. Mốc đọc đồng bộ và việc xóa khỏi kho dữ liệu là hai điều kiện nghiệm thu riêng.

Job chạy theo lịch chỉ có thể xác nhận xóa sau khi giao dịch commit. Khi DB hoặc Worker ngừng hoạt động, lịch chạy không bảo đảm xóa ở mốc thời gian. Cần quyết định phạm vi của “xóa vật lý” gồm dữ liệu trực tuyến, bản sao, WAL và bản sao lưu. Cần quy định hành vi nếu bài mở lại sau hạn. Không công bố tính năng lưu giữ là đã đạt trước khi có thiết kế được duyệt cho các trường hợp này.

Phương án cần đánh giá là bắt đầu xóa trước hạn với khoảng dự phòng được duyệt và kiểm tra liên tục đến lúc giao dịch commit. Phương án này có thể rút ngắn thời gian đương sự đọc lịch sử và vẫn có thể bị chặn bởi sự cố kéo dài, nên cần quyết định riêng về thời lượng được đọc và mức gián đoạn phải chịu được. Hạn chế truy cập và xóa nội dung hiệu lực về mật mã có thể bổ sung biện pháp này nếu chính sách cho phép. Hai biện pháp đó không tự chứng minh bản sao vật lý đã được xóa.

Khi có quyết định, kiểm trên stack dùng riêng với đồng hồ có thể điều khiển, dữ liệu cũ, bài đóng rồi mở lại, job chạy lặp, gián đoạn dài và phục hồi backup. Đối chiếu nội dung tin, ghi chú báo cáo, biên nhận, sự kiện và dữ liệu nguồn UC15–16 theo chính sách từng loại. Giữ báo cáo thời gian thực tế và truy vấn chứng minh dữ liệu đã bị xóa theo revision.
