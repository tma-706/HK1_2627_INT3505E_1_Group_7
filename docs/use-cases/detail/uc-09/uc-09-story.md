# UC-09 · Story

Mục tiêu: Cho phép tác giả chỉnh sửa bài của mình mà không làm sai lệch nội dung đang được xác minh
Người thực hiện: Người dùng đã đăng nhập (tác giả bài)
Tiền điều kiện: Có phiên hợp lệ và là tác giả bài
Sự kiện kích hoạt: Tác giả chọn "Sửa" trên bài.
Luồng chính
Tác giả chỉnh sửa các trường được phép (không đổi loại Lost/Found). Bản sửa Found hợp lệ giữ đủ tiêu đề, mô tả, vị trí, thời điểm nhặt và ít nhất một ảnh đã xử lý.
Hệ thống kiểm tra lại văn bản theo UC23. Ảnh thêm hoặc thay phải qua xử lý tệp. [Che ảnh tự động UC24](../uc-24/uc-24-sequence.md) thuộc đợt sau và bắt đầu khi tác giả chọn **Xem trước**.
Hệ thống lưu thay đổi và chạy lại đối sánh (UC21)
Luồng phụ và ngoại lệ
Bài đã có claim/phản hồi đang chờ hoặc đã chấp nhận: khóa mô tả nhận dạng, thời gian, khu vực, ảnh liên quan
Bài Found đã có claim đầu tiên: khóa câu hỏi xác minh
Bài Bị ẩn/Đã gỡ: bản sửa giữ nguyên quyết định hiển thị
Người không phải tác giả: từ chối
Trạng thái sau khi hoàn tất: Bài được cập nhật và đối sánh lại
Tiêu chí chấp nhận
Không đổi được loại bài
Trường bị khóa không sửa được khi đã có tương tác
Bản sửa Found bỏ ảnh cuối cùng bị từ chối, giữ nguyên revision đang dùng
Sau khi lưu hợp lệ, UC21 chạy lại

## Trạng thái triển khai và điểm chờ duyệt

Core hiện có luồng riêng để đọc và thay câu hỏi xác minh của bài Found trước claim đầu tiên. Chỉnh nội dung bài đã đăng, vị trí hoặc ảnh theo revision vẫn thuộc thiết kế v1. Khi triển khai, giữ bản đang công khai đến lúc revision mới đủ điều kiện, và áp dụng điều kiện khóa trước khi ghi. Cần chốt trường được sửa theo trạng thái bài và phạm vi khóa đối với nhãn địa điểm. [UC07](../uc-07/uc-07-spec.md) · [Hợp đồng Posts](../../../api/core/v1/paths/posts.yaml)
