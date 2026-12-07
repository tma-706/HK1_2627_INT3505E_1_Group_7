# UC16 0.3 · Bản ghi cập nhật giao diện

**07/12/2026 · Đặc tả 0.3 và giao diện 0.2 chờ duyệt.** Nguồn thay đổi là yêu cầu trong chat về vuốt xuống để làm mới và danh sách kiểu Messenger tự tải thêm khi cuộn. Cơ sở là thiết kế UC16 0.1, mẫu Tin nhắn của UC19 0.5 và Mobile staging tại `8b6f26c`. [Đặc tả](../../detail/uc-16/uc-16-spec.md) · [Giao diện](../../detail/uc-16/uc-16-ui.md) · [Mẫu UC19](../../detail/uc-19/uc-19-ui.md#quy-tac-hien-thi) · [Bản ghi 0.2](../uc-16-0.2/verification.md)

## Truy vết

- M1 và A2 dùng hàng chạm được, tự nối trang khi còn cursor và vuốt xuống ở đầu vùng nội dung. E4 bao phủ lỗi trang đầu, lỗi trang sau, lỗi chi tiết và cursor hết hiệu lực. SCN-UC16-06 kiểm vị trí cuộn, trùng ID, tải chồng, lỗi đọc và thao tác tương đương của TalkBack.
- Thiết kế dùng thứ tự, quyền và cursor hiện có của `listPostClaims`. Chi tiết tiếp tục dùng `getClaim` và `getPostVerificationQuestions`. Luồng đọc lại sau quyết định giữ bước đối chiếu với Core. [Hợp đồng tương tác](../../../api/core/v1/paths/interactions.yaml)
- Bản này cập nhật đặc tả, giao diện và ảnh minh họa. Kiểm cử chỉ, hiệu năng cuộn và TalkBack cần bản Android triển khai giao diện 0.2.

## Kết quả kiểm

Đã kiểm 210 liên kết cục bộ và anchor, 27 PNG UC16 và 2 ảnh dùng lại từ UC19. Đã mở kiểm hình danh sách, tự tải thêm, làm mới, lỗi tải thêm, lỗi chi tiết, làm mới chi tiết và hộp xác nhận. `git diff --check` đạt.
