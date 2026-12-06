# UC-15 0.3 · Bản ghi cập nhật giao diện

**06/12/2026 · Chờ duyệt đặc tả 0.3 và giao diện 0.2.** Nguồn thay đổi là yêu cầu ngày 06/12/2026 chuyển thao tác đọc sang vuốt xuống và dùng danh sách kiểu Messenger. Dùng bố cục và hành vi danh sách Tin nhắn của UC19 cùng Mobile staging tại `759bce7`. Các quy tắc phiên, thứ tự, trạng thái, quyền và cursor theo Core REST 1.0.0. [Đặc tả](../../detail/uc-15/uc-15-spec.md) · [Giao diện](../../detail/uc-15/uc-15-ui.md) · [Mẫu Tin nhắn UC19](../../detail/uc-19/uc-19-ui.md#inbox-ready) · [Hợp đồng](../../../api/core/v1/paths/interactions.yaml)

## Truy vết

- A2, E6 và SCN-UC15-06 kiểm hàng có thể chạm, thứ tự mới nhất trước, tải yêu cầu cũ khi cuộn, giữ vị trí, chống trùng ID, hết cursor và thử lại sau lỗi đọc.
- E4, E6 và SCN-UC15-07 kiểm cử chỉ ở màn gửi, danh sách và chi tiết yêu cầu, kể cả nội dung ngắn hoặc rỗng. Lượt đọc tự động sau `422` tiếp tục khi bộ câu hỏi đã thay đổi.
- Thay đổi thuộc đặc tả, mẫu giao diện và ảnh minh họa. Cử chỉ cần được kiểm trên bản Android đã triển khai thiết kế 0.2. Kết quả kiểm Core và Mobile của bản trước được lưu trong bản ghi 0.2. [Bản ghi trước](../uc-15-0.2/verification.md)

## Kiểm tra tài liệu và hình

Đã kiểm 216 liên kết cục bộ, 31 anchor giao diện và 27 PNG. Đã mở kiểm hình làm mới, nạp yêu cầu cũ, lỗi nạp thêm, lỗi đọc câu hỏi và lỗi đọc chi tiết. `git diff --check` đạt.
