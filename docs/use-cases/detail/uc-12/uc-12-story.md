# UC-12 · Tìm bài báo nhặt công khai

**Story 0.5 · Chờ duyệt** · [Đặc tả](uc-12-spec.md) · [Giao diện 0.6](uc-12-ui.md) · [Bản thử đối chiếu](ui/index.html)

**Mục tiêu.** Khách và người dùng đã đăng nhập tìm được bài báo nhặt phù hợp với món đồ đang tìm bằng từ khóa, vùng trên bản đồ hoặc khoảng ngày nhặt đồ.

**Phạm vi cố định.** UC-12 chỉ tìm bài báo nhặt (`type=found`) có đồng thời trạng thái xử lý **Đang mở** và trạng thái hiển thị **Hiển thị**. Quy tắc áp dụng khi mở màn, tìm kiếm, dùng bộ lọc hoặc tải trang tiếp theo. Ba tiêu chí tùy chọn là từ khóa, vùng tìm kiếm và khoảng ngày.

**Điều kiện truy cập.** Màn tìm kiếm mở được cho cả khách và người dùng đã đăng nhập.

## Luồng chính

1. Người dùng mở màn **Tìm bài đăng**. Ô từ khóa mở trống và danh sách hiển thị trang đầu các bài báo nhặt đủ điều kiện. Hàng điều khiển theo thứ tự ô từ khóa, biểu tượng **Bộ lọc**, nút **Tìm** ngoài cùng bên phải.
2. Người dùng có thể nhập từ khóa rồi nhấn **Tìm**. Hệ thống dùng từ khóa đang nhập và bộ lọc đã áp dụng.
3. Nếu cần lọc, người dùng mở **Bộ lọc**. Màn hiển thị bản đồ phía trên và lịch phía dưới. Người dùng có thể chạm để đặt tâm vùng tròn, chỉnh thanh **Bán kính**, hoặc chọn trực tiếp ngày bắt đầu và kết thúc trên lịch. Khoảng ngày áp dụng cho ngày nhặt đồ ghi trong bài.
4. Người dùng nhấn **Xem kết quả** để áp dụng vùng và khoảng ngày đã chọn cùng từ khóa đang nhập. Bỏ trống một tiêu chí nghĩa là tìm trong toàn phạm vi của tiêu chí đó. Bỏ trống cả ba trả các bài báo nhặt đủ điều kiện theo từng trang.
5. Hệ thống hiển thị các bài báo nhặt khớp mọi tiêu chí đã áp dụng. Người dùng có thể nhấn **Xem thêm** khi còn trang hoặc chạm thẻ để mở chi tiết theo [UC-13](../uc-13/uc-13-story.md).

## Luồng phụ và ngoại lệ

- **Bỏ vùng** và **Bỏ ngày** xóa từng tiêu chí đang chỉnh. Quay lại từ màn lọc trước khi nhấn **Xem kết quả** giữ bộ lọc đã áp dụng.
- Khi mới chọn một mốc ngày, **Xem kết quả** nhắc chọn mốc còn lại hoặc bỏ khoảng ngày. Chọn hai lần cùng một ngày tạo khoảng tìm trong ngày đó.
- Khi kết quả rỗng, vùng kết quả chỉ hiển thị **Không tìm thấy bài phù hợp**. Khi tải lỗi, hệ thống giữ tiêu chí và hiện **Thử lại**.
- Tìm kiếm chỉ đọc dữ liệu bài đăng và hoạt động độc lập với đối sánh AI của UC-21.

## Tiêu chí chấp nhận

1. Mọi trang kết quả chỉ gồm bài báo nhặt công khai đồng thời **Đang mở** và **Hiển thị**. Dùng bài báo mất khớp cùng từ khóa để kiểm tra bài đó bị loại trên cả trang đầu và các trang tiếp theo. Kiểm tra tương tự với bài báo nhặt Chờ xác nhận trả đồ, Đã đóng, Đã trả, Bị ẩn hoặc Bị gỡ.
2. Dùng riêng hoặc kết hợp từ khóa, vùng tròn và khoảng ngày. Kết quả thỏa mọi tiêu chí đã áp dụng. Khi để trống cả ba, danh sách vẫn chỉ gồm bài báo nhặt đủ điều kiện.
3. Hàng điều khiển đặt nút **Tìm** ngoài cùng bên phải. Chạm biểu tượng lọc mở bản đồ và lịch đã hiển thị sẵn. Vòng tròn cập nhật khi đổi bán kính, còn lịch tô dải ngày sau khi chọn đủ hai mốc.
4. **Xem kết quả** áp dụng vùng và ngày cùng từ khóa đang nhập. Quay lại trước khi áp dụng giữ bộ lọc cũ. Khi kết quả rỗng, vùng kết quả chỉ hiện dòng **Không tìm thấy bài phù hợp**.
5. Khách và người dùng đã đăng nhập dùng cùng phạm vi kết quả công khai. Tìm kiếm hoạt động độc lập với UC-21.
