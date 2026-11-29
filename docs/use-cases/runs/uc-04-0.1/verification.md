# UC04 · Xác minh gói đặc tả 0.1

**Ngày 28/11/2026 · Chờ duyệt**

Đầu vào là yêu cầu UC04 trong hội thoại, Core REST v1.0.0 với working diff trên `a0ae66da90667f004e4bbb5136fcbdaf950cca46` và hướng dẫn UI 0.2 cùng bản nền. Các mã Git blob của hợp đồng được ghim trong [đặc tả UC04](../../uc-04.md). [Giao diện 0.1](../../uc-04-ui.md)

- Kiểm liên kết Markdown, neo duy nhất, ảnh nhúng và đường dẫn hai chiều giữa luồng, SCN và minh họa. Đủ 10 SCN truy về TC1–TC10. Mỗi trạng thái UI có tham chiếu từ đặc tả và đường trở lại SCN.
- Bundle và phân giải hợp đồng Core REST v1 bằng Redocly đã cài trong repo. Đối chiếu 9 operation UC04, các phản hồi chính và `Retry-After` của khóa đổi mật khẩu. Chi tiết hành vi nằm trong [ghi chú Core](../../../api/core/v1-notes.md#uc04).
- Kiểm XML, khung 390 × 760 và biên chữ của 28 ảnh SVG. Render cục bộ qua WPF để rà bố cục và nội dung. Trình chọn ảnh, hộp thư và dữ liệu nhân vật là minh họa.
- Nghiệm thu runtime cần Mobile, Core, Worker và kho đối tượng, hai phiên cho cùng tài khoản, Admin có và thiếu quyền, đồng hồ điều khiển và hộp thư kiểm thử. Hiệu năng còn chờ cấu hình đo Q5. [Kịch bản nghiệm thu Core UC04](../../../core-api/acceptance-tests.md#uc04)
