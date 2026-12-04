# UC-12 · Giao diện tìm bài báo nhặt

**Giao diện 0.7 · Chờ duyệt** · [Story 0.5](uc-12-story.md) · [Đặc tả 0.6](uc-12-spec.md) · [Mở bản thử](ui/index.html)

Nguồn đối chiếu là [bản thử HTML](ui/index.html) và [logic tương tác](ui/preview.js). UC-12 chỉ hiển thị bài báo nhặt công khai đang mở và đang hiển thị trên mọi trang. Từ khóa, vùng tròn và khoảng ngày là ba tiêu chí tùy chọn. Bố cục A áp dụng [hướng dẫn UI 0.2](../../../design/ui-guidelines.md) và dùng lại [ảnh mẫu UC-11](../uc-11/ui/vat-pham.webp).

<a name="phuong-an-a"></a>
## Màn tìm kiếm

![Ô từ khóa, biểu tượng lọc và nút Tìm ngoài cùng bên phải](ui/phuong-an-a.png)

Màn **Tìm bài đăng** mở với ô từ khóa trống và trang đầu bài báo nhặt đủ điều kiện. Hàng điều khiển lần lượt là ô từ khóa, biểu tượng **Bộ lọc** và nút **Tìm** ngoài cùng bên phải. **Tìm** dùng từ khóa đang nhập cùng vùng và khoảng ngày đã áp dụng. Biểu tượng lọc có nhãn hỗ trợ đọc màn hình và chỉ đếm hai nhóm vùng, khoảng ngày. [M1–M4](uc-12-spec.md#luồng-chính)

<a name="bo-loc"></a>
## Màn lọc khi chưa chọn tiêu chí

![Bản đồ nằm trên phần khoảng thời gian](ui/bo-loc.png)

Màn **Bộ lọc** hiển thị bản đồ ở trên và lịch chọn ngày ở dưới, trong cùng vùng cuộn. **Xem kết quả** cố định ở đáy và áp dụng vùng, ngày cùng từ khóa đang nhập. Vùng và khoảng ngày có thể để trống riêng hoặc đồng thời. Nút quay lại hoặc phím Escape hủy các chỉnh sửa chưa áp dụng. [M2](uc-12-spec.md#luồng-chính)

<a name="chon-khu-vuc"></a>
### Chọn tâm và bán kính

![Vùng tròn và thanh bán kính dưới bản đồ](ui/chon-khu-vuc.png)

Chạm bản đồ để đặt tâm. Vòng tròn xuất hiện cùng thanh **Bán kính** và số mét. Kéo thanh để xem vòng thay đổi ngay. Chạm điểm khác sẽ chuyển tâm và giữ bán kính đang chọn. **Bỏ vùng** đưa bộ lọc vị trí về trạng thái trống. Thao tác bàn phím trong bản thử dùng Enter để đặt tâm, phím mũi tên để dịch tâm và thanh trượt để đổi bán kính. Giá trị khởi tạo là 25 m, thanh trượt có khoảng 5–100 m và bước 5 m. Mobile giới hạn tâm trong hoặc trên biên campus. Khi chạm ngoài campus, nhắc chọn tâm trong khuôn viên và giữ tâm cũ. [SCN-UC12-07](uc-12-spec.md#scn-uc12-07)

<a name="tam-ngoai-campus"></a>
### Chạm ngoài khuôn viên

![Lời nhắc chọn tâm trong khuôn viên và vòng tròn giữ nguyên](ui/tam-ngoai-campus.png)

Chạm ngoài campus giữ nguyên tâm và bán kính đã chọn. Người dùng có thể chạm lại trong vùng hoặc bỏ vùng. [E5](uc-12-spec.md#luồng-ngoại-lệ) · [SCN-UC12-07](uc-12-spec.md#scn-uc12-07)

<a name="chon-thoi-gian"></a>
### Lịch chọn khoảng ngày

![Lịch tháng tô ngày đầu, ngày cuối và các ngày giữa](ui/chon-thoi-gian.png)

Dùng nút tháng trước hoặc tháng sau để di chuyển trên lịch. Chạm trực tiếp ngày bắt đầu và ngày kết thúc. Lịch tô hai mốc và các ngày nằm giữa. Chọn được qua nhiều tháng hoặc chạm cùng một ngày hai lần để tìm trong ngày đó. Chọn ngày sớm hơn ở lần hai sẽ sắp lại hai mốc. Nếu mới chọn ngày đầu, **Xem kết quả** nhắc chọn ngày cuối hoặc bỏ khoảng ngày. **Bỏ ngày** trả tiêu chí thời gian về trống. [SCN-UC12-02](uc-12-spec.md#scn-uc12-02)

<a name="da-loc"></a>
## Kết quả đã lọc

![Danh sách kết quả và biểu tượng hiển thị số tiêu chí](ui/da-loc.png)

Mỗi thẻ bài báo nhặt dùng tiêu đề, tất cả ảnh công khai theo thứ tự nếu có, nhãn khu vực công khai và thời điểm nhặt. Khi có kết quả với vòng tròn, vùng kết quả ghi **Kết quả theo khu vực công khai gần đúng**. **Xem thêm** xuất hiện khi còn trang và giữ nguyên từ khóa, vùng, khoảng ngày cùng phạm vi bài báo nhặt. [A3](uc-12-spec.md#luồng-phụ)

<a name="dang-tim"></a>
### Đang tìm

![Thông báo đang tìm](ui/dang-tim.png)

Thông báo “Đang tìm bài…” nằm trong vùng kết quả khi mở màn, tìm lại hoặc áp dụng bộ lọc. Khi phản hồi đến, chuyển sang kết quả, trang rỗng hoặc lỗi. [M2](uc-12-spec.md#luồng-chính)

<a name="khong-co-ket-qua"></a>
### Không có kết quả

![Dòng thông báo Không tìm thấy bài phù hợp](ui/khong-co-ket-qua.png)

Vùng kết quả chỉ hiển thị dòng **Không tìm thấy bài phù hợp**. [SCN-UC12-05](uc-12-spec.md#scn-uc12-05)

<a name="loi-tai"></a>
### Lỗi tải kết quả

![Thông báo lỗi tải với nút thử lại](ui/loi-tai.png)

Lỗi tải giữ tiêu chí và cung cấp nút **Thử lại**. [SCN-UC12-06](uc-12-spec.md#scn-uc12-06)

<a name="mo-chi-tiet"></a>
### Mở chi tiết

![Điểm chuyển sang chi tiết công khai](ui/mo-chi-tiet.png)

Chạm thẻ để chuyển đúng bài sang UC-13. Bản thử minh họa bằng hộp thoại và giữ màn tìm kiếm khi đóng. [A4](uc-12-spec.md#luồng-phụ)

<a name="khoang-ngay-loi"></a>
### Chưa chọn ngày kết thúc

![Lịch yêu cầu chọn ngày kết thúc](ui/khoang-ngay-loi.png)

Nhấn **Xem kết quả** khi mới chọn một ngày sẽ đưa tiêu điểm tới lời nhắc. Chọn ngày kết thúc hoặc **Bỏ ngày**, rồi áp dụng lại. [E1](uc-12-spec.md#luồng-ngoại-lệ) · [SCN-UC12-02](uc-12-spec.md#scn-uc12-02)

<a name="dang-tai-them"></a>
### Đang tải thêm

![Giữ danh sách và vô hiệu hóa thao tác tải thêm đang chờ](ui/dang-tai-them.png)

Chạm **Xem thêm** giữ danh sách và đổi trạng thái nút thành **Đang tải thêm…**. Khi có kết quả, nối bài vào cuối. Nếu hết trang, ẩn thao tác tải thêm. [A3](uc-12-spec.md#luồng-phụ)

<a name="loi-tai-them"></a>
### Lỗi tải thêm

![Lỗi trang tiếp theo với danh sách và nút thử lại](ui/loi-tai-them.png)

Giữ danh sách và tiêu chí. **Thử lại** tải lại trang đang lỗi. [E2](uc-12-spec.md#luồng-ngoại-lệ) · [SCN-UC12-06](uc-12-spec.md#scn-uc12-06)

<a name="cursor-bi-tu-choi"></a>
### Cần tải lại kết quả từ đầu

![Giữ danh sách với lựa chọn tải lại từ đầu](ui/cursor-bi-tu-choi.png)

Khi Core từ chối lượt tải tiếp vì cursor không còn hợp lệ, **Tải lại từ đầu** gửi truy vấn trang đầu với cùng tiêu chí. [E2](uc-12-spec.md#luồng-ngoại-lệ) · [SCN-UC12-06](uc-12-spec.md#scn-uc12-06)

<a name="ban-do-loi"></a>
### Bản đồ chưa tải được

![Bộ lọc với bản đồ lỗi, nút tải lại và lịch](ui/ban-do-loi.png)

Giữ vùng đã chọn. **Tải lại bản đồ** khôi phục thao tác đặt tâm. **Bỏ vùng** xóa riêng vùng trong bản nháp để có thể tiếp tục bằng từ khóa hoặc ngày. Nhánh phục hồi chờ duyệt. [E3](uc-12-spec.md#luồng-ngoại-lệ) · [SCN-UC12-07](uc-12-spec.md#scn-uc12-07)

<a name="vung-khong-hop-le"></a>
### Cần kiểm tra vùng đã áp dụng

![Màn kết quả hướng dẫn mở bộ lọc để sửa vùng](ui/vung-khong-hop-le.png)

Nếu vùng đã gửi cần kiểm tra lại, Mobile giữ tiêu chí và cho **Mở bộ lọc** để sửa hoặc bỏ vùng. Nhánh phục hồi chờ duyệt. [E5](uc-12-spec.md#luồng-ngoại-lệ)

<a name="bai-khong-kha-dung"></a>
### Chi tiết công khai không còn khả dụng

![Thông báo bài này không còn khả dụng với nút quay lại](ui/bai-khong-kha-dung.png)

Khi UC13 trả trạng thái không còn khả dụng, **Quay lại kết quả** trở về truy vấn và vị trí đọc trước đó. Hình minh họa điểm chuyển sang UC13. [E4](uc-12-spec.md#luồng-ngoại-lệ)

## Phạm vi bản thử

Màn tìm và màn lọc UC12 chưa có mã SCR trong nguồn hiện hành. Trạng thái dùng anchor ASCII theo mục đích. Điểm đến UC13 cũng chưa có mã SCR trong Story. [Phạm vi UC13](../uc-13/uc-13-story.md)

Ảnh xuất từ bản thử HTML cục bộ ở khung 390 × 760. Dữ liệu mẫu dùng điểm đại diện tiểu khu tổng hợp trên sơ đồ campus minh họa. Bản thử tìm theo tiêu đề mẫu, phân trang cục bộ và mở lịch ở tháng 11/2026. Lỗi tải, lỗi bản đồ, cursor và chi tiết không khả dụng được mô phỏng. Quy đổi múi giờ, khoảng cách theo hợp đồng, phân quyền và hiệu năng cần nghiệm thu với dữ liệu tích hợp. [Bàn giao triển khai](uc-12-spec.md#bàn-giao-triển-khai)

## Đối chiếu với Mobile

Hàng tìm kiếm ưu tiên từ khóa, nút lọc có nhãn hỗ trợ và chỉ báo số nhóm đã áp dụng. Giữ một thao tác **Xem kết quả** cho cả vùng và ngày. Kết quả có thể hiển thị nhãn địa điểm Found đã duyệt cùng tên khu vực. Bộ hình HTML hiện có dùng UI 0.2. [Hướng dẫn UI 0.3](../../../design/ui-guidelines.md)
