# UC31 · Hủy ghép cặp

**Phiên bản 0.1 · Chờ duyệt tài liệu · 12/12/2026**

## Mục tiêu và phạm vi

Người mất hoặc người nhặt chủ động kết thúc một cặp đang hoạt động từ danh sách Tin nhắn hoặc trong hội thoại. Một bên xác nhận là đủ. Bài đăng vẫn mở, các cặp khác giữ nguyên và lịch sử của cặp bị hủy chuyển sang chỉ đọc cho cả hai bên.

Nguồn hành vi là quyết định trong chat ngày 12/12/2026. Đối chiếu vòng đời trao trả ở [UC10](../uc-10/uc-10-spec.md), quyền đọc hội thoại ở [UC19](../uc-19/uc-19-spec.md) và baseline Core/Mobile `3fd9a990`. [Thiết kế Mobile 0.1](uc-31-ui.md) và [OpenAPI v1](../../../api/core/v1/paths/communication.yaml) mô tả trạng thái đích.

## Luồng chính

1. **M1.** Một bên có phiên hợp lệ mở [Tin nhắn](uc-31-ui.md#danh-sach) và nhấn giữ hàng hội thoại còn quyền hủy. Mobile mở menu **Hủy ghép cặp**. SCN-UC31-01.
2. **M2.** Người dùng chọn thao tác và [xác nhận hủy](uc-31-ui.md#xac-nhan). Mobile gửi `cancelConversationMatch` theo ID hội thoại và khóa nút trong lúc chờ.
3. **M3.** Core kiểm quyền và trạng thái tại thời điểm ghi. Cùng một giao dịch, Core kết thúc đúng cặp, làm hết hiệu lực yêu cầu trao trả đang chờ thuộc cặp này và chuyển hội thoại sang chỉ đọc. Bài `open` vẫn mở. Nếu bài đang `pendingReturnConfirmation` vì yêu cầu của chính cặp này, bài trở về `open`. SCN-UC31-03.
4. **M4.** Core trả `200` và hội thoại đã cập nhật. Mobile hiển thị [Đã hủy ghép cặp · Chỉ đọc](uc-31-ui.md#chi-doc). Bên còn lại thấy cùng kết quả khi tải lại danh sách hoặc hội thoại. Core chặn gửi tiếp từ cả hai bên. SCN-UC31-01, SCN-UC31-04.

## Luồng thay thế

- **A1 · Trong hội thoại.** Tại M1, người dùng mở [menu góc phải trong chat](uc-31-ui.md#hoi-thoai), chọn **Hủy ghép cặp** rồi tiếp tục từ M2. Sau thành công, Mobile ở lại hội thoại và bỏ ô soạn tin. SCN-UC31-01.
- **A2 · Quay lại.** Tại M2, đóng hộp thoại hoặc chọn **Quay lại** để trở về màn nguồn. Mobile không gửi yêu cầu. SCN-UC31-02.
- **A3 · Từ chối trong luồng trao trả.** **Không phải đồ của tôi** và **Từ chối** áp dụng cùng quy tắc kết thúc cặp ở M3. Hai nút thuộc luồng trao trả và giữ điều kiện theo vai trò của luồng đó. SCN-UC31-03.

## Ngoại lệ

- **E1 · Quyền.** Core trả `401` khi thiếu phiên hợp lệ, `403` khi tài khoản thiếu quyền chức năng và cùng `404` cho tài nguyên vắng hoặc người ngoài. Mobile hiển thị [phản hồi tương ứng](uc-31-ui.md#loi). SCN-UC31-05.
- **E2 · Trạng thái đổi.** Nếu bài đã đóng hoặc trao trả thành công trước khi hủy và cặp chưa hủy, Core trả `409 STATE_CONFLICT`. Nếu cặp đã hủy, gọi lại trả `200` với trạng thái hiện tại. Mobile [tải lại dữ liệu](uc-31-ui.md#loi). SCN-UC31-06.
- **E3 · Lỗi kết nối.** Tại M2–M3, Mobile giữ màn nguồn, [báo lỗi và cho tải lại hoặc thử lại](uc-31-ui.md#loi). Trạng thái chỉ đọc lấy từ phản hồi Core. SCN-UC31-06.

## Bàn giao và nghiệm thu

Core sở hữu quyền ghi, vòng đời cặp và thời điểm bắt đầu chỉ đọc. Áp dụng thời hạn lịch sử UC19 từ thời điểm hủy, giữ quyền đọc cho đúng hai bên. Mobile dùng `canCancelMatch` ở danh sách và chi tiết, mặc định ẩn khi trường vắng. Gửi tin sau khi hủy trả `409 STATE_CONFLICT`. Core đăng ký route trong module hội thoại và lưu mốc hủy qua migration 021. Nghiệm thu thao tác trên thiết bị Android theo các SCN Mobile.

- **SCN-UC31-01 · M1–M4, A1.** Mobile và Core HTTP. Thử cả hai vai trò tại cả hai điểm vào trên các cặp hoạt động. Đạt khi thao tác trả `200`, bài mở, hai bên đọc được lịch sử, cặp khác không đổi.
- **SCN-UC31-02 · A2.** Mobile. Đóng hộp thoại từ mỗi điểm vào. Đạt khi giữ nguyên màn nguồn và không phát sinh PUT.
- **SCN-UC31-03 · M3, A3.** Core và dữ liệu. Hủy với yêu cầu trao trả đang chờ và kiểm tra hai nhánh từ chối. Đạt khi chỉ cặp đích kết thúc, yêu cầu của nó hết hiệu lực, bài mở và yêu cầu cũ không thể hoàn tất.
- **SCN-UC31-04 · M4.** Core HTTP và Mobile. Hai bên đọc và thử gửi sau hủy. Đạt khi lịch sử còn hạn đọc được, ô soạn ẩn, gửi trả `409` và không thêm tin hoặc sự kiện. Kiểm tra theo mốc lưu lịch sử UC19.
- **SCN-UC31-05 · E1.** Core HTTP. Thử thiếu phiên, tài khoản bị chặn và người ngoài. Đạt khi lời gọi bị từ chối theo hợp đồng, phản hồi không lộ tài nguyên ngoài quyền và dữ liệu không đổi.
- **SCN-UC31-06 · E2–E3.** Core HTTP, dữ liệu và Mobile. Cho hủy cạnh tranh với hoàn tất trao trả, thử gửi lặp và mô phỏng mất phản hồi. Đạt khi chỉ có một kết quả thắng, hủy lặp trả cùng trạng thái và Mobile có thể đồng bộ lại.

Phân trang và giới hạn tải lịch sử theo UC19. Chưa có ngưỡng độ trễ riêng cho UC31.
