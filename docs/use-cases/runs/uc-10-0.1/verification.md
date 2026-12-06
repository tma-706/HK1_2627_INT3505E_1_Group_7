# Bản ghi kiểm tra UC10 0.1

**07/12/2026 · Pending approval** · [Đặc tả](../../detail/uc-10/uc-10-spec.md) · [Minh họa UI](../../detail/uc-10/uc-10-ui.md)

## Nguồn

- Yêu cầu UC10 trong chat ngày 07/12/2026, luồng chính, luồng phụ, ngoại lệ và tiêu chí chấp nhận. Hai quyết định cùng ngày là dừng xác nhận từ 72 giờ và dùng luồng Báo cáo cho tranh chấp.
- Core REST 1.0.0, OpenAPI 3.1.0 trên `1d6274de9c1b98e857669b16d1b7a068b8398229` kèm diff UC10. Blob của bản làm việc: [Bài đăng](../../../api/core/v1/paths/posts.yaml) `e606a62f745d3e213aa6604dbd275cce4f9a63db`, [Thông báo và chat](../../../api/core/v1/paths/communication.yaml) `96e62ae1c4d6dce5da344d0fc1d5acf23c8a32b0`, [Báo cáo và Admin](../../../api/core/v1/paths/moderation.yaml) `e88f03a262a282749c4034373df57eb1b19836b3`, [Bàn giao API v1](../../../api/core/v1-notes.md) `03d4d574748c62167bc1eac34cf398b1941f8a26`.
- [Hướng dẫn UI](../../../design/ui-guidelines.md) 0.3, chờ duyệt, blob `ef20b8ed64ac38bf4664295b846a807b923a69a7`. Dùng mã Mobile tại `1d6274d` và mẫu màn chi tiết bài, hội thoại.

## Kết quả

- Kiểm liên kết và anchor trong đặc tả và tài liệu UI, đối chiếu đủ 9 operation của UC10 với OpenAPI, kiểm 9 ID SCN và mở xem 8 PNG. Minh họa là ảnh dựng cục bộ bằng dữ liệu mẫu, chiều rộng logic 390 cho mỗi khung.
- Luồng và tiêu chí Core/Worker dùng được để lập kế hoạch triển khai. SCN-UC10-02/05/07 còn vướng dữ liệu để nghiệm thu trọn vẹn phần Mobile. SCN-UC10-08 có thể thiết kế kiểm thử đến bước vào hàng đợi Admin; xử lý cuối chờ đặc tả.
- Kết quả thuộc rà soát tài liệu và ảnh. Kiểm Core HTTP với hai phiên, đồng hồ Worker, Android và khả năng tiếp cận thuộc đợt triển khai.

## Rà soát giao diện 0.2

- Mỗi màn hoặc trạng thái có anchor và ảnh riêng. Bản 0.2 dùng 21 ảnh tạm UC10 và 5 ảnh dùng lại từ UC08/UC19. Tám ảnh ghép của bản 0.1 được lưu trong thư mục `ui/` cạnh bản ghi này.
- Cập nhật đặc tả và minh họa phục hồi để người dùng vuốt xuống làm mới và đối chiếu kết quả. Phản hồi ghi thành công cập nhật trạng thái trên màn hiện tại. Kiểm cử chỉ, chỉ báo tiến trình và TalkBack trên Android khi triển khai.
