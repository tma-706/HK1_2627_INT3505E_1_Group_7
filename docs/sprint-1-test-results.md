# Kết quả kiểm thử Sprint 1

Ngày 02/12/2026 · Nhánh `acceptance/sprint-1` · Commit [`c4b44dcfabea5198bc3e44f7650ccacf72ea579b`](https://github.com/tma-706/HK1_2627_INT3505E_1_Group_7/commit/c4b44dcfabea5198bc3e44f7650ccacf72ea579b).

Cả ba workflow GitHub Actions đều đạt trên bản tích hợp Worker và Infrastructure tại SHA nêu trên. Kết quả migration ở đây là bằng chứng của Sprint 1. Báo cáo xác minh cục bộ cho 012–014 nằm trong mô hình dữ liệu. [Xác minh migration 012–014](core-api/data-model.md#thay-đổi-từ-011-đến-014)

## Core API

- Unit đạt **54/54**, không có test lỗi.
- Contract đạt khi đối chiếu phản hồi HTTP của Core với OpenAPI trên PostgreSQL.
- Spectral đạt kiểm tra quy tắc thiết kế API.

[Lượt chạy Core API](https://github.com/tma-706/HK1_2627_INT3505E_1_Group_7/actions/runs/46786609259)

## Sprint 1 Integration

Đạt **11/11 nhóm** ở chế độ `acceptance` trên stack HTTPS và database mới.

1. Hợp đồng HTTP và database mới, gồm schema, fixture, TLS hostname và CORS.
2. UC01–03 — Đăng ký, xác minh email, đăng nhập, phiên và đặt lại mật khẩu.
3. UC04 — Hồ sơ, avatar và phân quyền.
4. UC05–06 — Nháp Found/Lost, xử lý ảnh qua Worker, xuất bản và đọc bài.
5. UC07 — Câu hỏi xác minh và khóa sửa khi có yêu cầu nhận đồ đầu tiên.
6. UC08 — Đọc bài của chủ sở hữu, số lượng, lịch sử và phân trang.
7. UC08 — Dữ liệu vị trí riêng tư và cách ly vai trò.
8. UC11 — Bảng tin công khai, thay đổi trạng thái và ràng buộc cursor.
9. UC12 — Tìm kiếm công khai, biên ngày và phân trang.
10. Worker mail — Thử lại khi Mailpit ngừng, gửi đúng một thư khi phục hồi và chuyển `DEAD` sau 4 lần thử khi lỗi kéo dài.
11. Migration — Nâng cấp từ phiên bản 009 và chạy lại migration trên database riêng.

[Lượt chạy Sprint 1 Integration](https://github.com/tma-706/HK1_2627_INT3505E_1_Group_7/actions/runs/46786609476)

## Sprint 1 Performance

Identity baseline hoàn thành **60/60 lượt đo**, tỷ lệ lỗi **0%**, với 5 lượt làm nóng và 1 luồng tuần tự. Khoảng đo kéo dài **58,02 giây**, ghi nhận **180 lượt gọi Core API** và **632 lượt gọi Mailpit**. Tốc độ quan sát được là **3,10 yêu cầu Core/giây** và **1,03 luồng tài khoản/giây**.

![Biểu đồ thanh ngang so sánh p50 và p95 của bốn chỉ số độ trễ, đơn vị mili giây](sprint-1-performance.png)

Các giá trị dưới đây tính bằng mili giây. Mỗi chỉ số có 60 mẫu đo. Các phân vị dùng phương pháp nearest rank.

- **Đăng ký → HTTP 202** — p50 245,1, p95 268,7, khoảng 237,5–281,5 ms.
- **Đăng ký → thấy thư** — p50 743,8, p95 797,5, khoảng 296,6–818,0 ms.
- **HTTP 202 → thấy thư** — p50 492,3, p95 547,1, khoảng 55,1–555,6 ms.
- **Đăng nhập → HTTP 200** — p50 245,6, p95 260,1, khoảng 237,4–269,3 ms.

Mốc thấy thư là lần đầu runner quan sát được thư trong Mailpit. Runner đợi 50 ms giữa các lần hỏi chưa thấy thư. Hai chỉ số thấy thư dùng hai mốc bắt đầu khác nhau và không cộng dồn. Bước xác minh email được thực hiện trong mọi lượt. Các số đo phản ánh baseline tải thấp trong CI. UC01 và UC02 hiện chưa có ngưỡng PERF định lượng.

[Lượt chạy Sprint 1 Performance](https://github.com/tma-706/HK1_2627_INT3505E_1_Group_7/actions/runs/46786609382) · [Artifact identity-baseline](https://github.com/tma-706/HK1_2627_INT3505E_1_Group_7/actions/runs/46786609382/artifacts/15560062163)
