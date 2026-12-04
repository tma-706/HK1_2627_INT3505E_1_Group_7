# UC-05 · Giao diện đăng bài báo mất

**Giao diện 0.3 · Chờ duyệt** · 03/12/2026 · [Đặc tả UC-05 0.3](uc-05-spec.md)

Áp dụng [hướng dẫn UI Lost & Found 0.2 · Chờ duyệt](../../../design/ui-guidelines.md), blob `579a82cf46bafbfc40461766d27bae5c88c1ee13`. Khung SVG cục bộ 390 × 760 dùng dữ liệu tổng hợp, [ảnh ví mẫu từ UC11](../uc-11/ui/vat-pham.webp) và sơ đồ GEO mô phỏng. Khung có thể chỉnh trực tiếp trong SVG. SCR ID các màn mới chờ xác nhận. Điểm trở về danh sách bài mất thuộc SCR-03 của UC08. [Điểm chờ duyệt](uc-05-spec.md#diem-cho-duyet)

## Kịch bản UX

| Điểm vào hoặc màn | Trạng thái và bước tiếp theo |
| --- | --- |
| Bảng tin và loại bài | Từ [Bảng tin thành viên](../uc-11/uc-11-ui.md#bang-tin-thanh-vien) chọn **Đăng bài** → [Báo mất](#chon-bao-mat) → [Thông tin](#thong-tin). **Báo nhặt** mở UC06. **Về bảng tin** từ màn kết quả mở UC11. |
| Nhập thông tin | Nhập tiêu đề và mô tả. Chọn [mốc đầu và cuối](#chon-thoi-gian), sau đó chọn khu vực mất. Hủy bộ chọn giữ giá trị trước đó. Lỗi hiển thị [ngay dưới trường](#can-sua-thong-tin). |
| Khu vực mất | [Chọn tâm và bán kính](#chon-vung) rồi quay lại [Khu vực và ảnh](#vi-tri-va-anh). Khi [GPS gián đoạn](#vi-tri-gian-doan), vẫn đặt tâm bằng tay nếu nền có sẵn. Khi [lỗi nền](#ban-do-loi), cho thử lại hoặc quay về giữ vùng đã xác nhận. Chạm ngoài khuôn viên hiển thị lời nhắc trong vùng bản đồ và khôi phục tâm hợp lệ gần nhất. |
| Lưu nháp | **Lưu nháp** → [Đang lưu](#luu-nhap) → [Đã lưu](#nhap-da-luu) hoặc [gián đoạn](#gian-doan). Tên nút và lời báo phản ánh dữ liệu đã được Core xác nhận. |
| Tải ảnh | [Khu vực và ảnh](#vi-tri-va-anh) → [trình chọn ảnh hệ thống](#chon-anh) → cùng biểu mẫu. Ảnh đợi có ID nháp trước khi xin grant. Hiện trạng thái [đang xử lý](#anh-dang-xu-ly), [sẵn sàng](#anh-da-san-sang) hoặc [cần sửa](#anh-can-sua) bên cạnh từng tệp. Có thể bỏ ảnh và tiếp tục với 0 ảnh. |
| Xem trước | [Đang tải](#tai-xem-truoc) → [Xem trước riêng tư](#xem-truoc), [xem trước với 0 ảnh](#xem-truoc-khong-anh) hoặc [Chưa thể lưu](#xem-truoc-bi-chan). Ảnh chưa sẵn sàng có lối quay lại vùng ảnh. Vùng chưa hợp lệ có nút mở bộ chọn khu vực. Lỗi kết nối dùng [trạng thái thử lại](#gian-doan) với lời báo theo bước. |
| Xác nhận | **Xác nhận báo mất** → [Đang xác nhận](#dang-xac-nhan) → [Đã lưu bài](#da-luu-bai) hoặc [Chưa xác nhận được kết quả](#chua-ro-ket-qua). Khi đã lưu, **Xem bài của tôi** mở chi tiết UC08. Khi chưa rõ và thiếu ID bài, **Kiểm tra bài của tôi** mở [SCR-03 → Bài mất](../uc-08/uc-08-ui.md#scr-03-bai-mat) để đối chiếu. |
| Phiên và quyền | [Phiên hết hiệu lực](#phien-het-han) dẫn sang [đăng nhập UC02](../uc-02/uc-02-ui.md#dang-nhap) rồi kiểm lại ngữ cảnh. Thiếu quyền chức năng vào [Không thể tiếp tục](#khong-co-quyen). Tài nguyên ngoài quyền hoặc không tồn tại vào [Bản nháp không khả dụng](#nhap-khong-kha-dung). |

**Hiển thị và điều hướng.** Chỉ báo chờ luôn kèm chữ. Thông báo lỗi nằm cạnh trường, ảnh hoặc nút cần thao tác. Dữ liệu riêng nằm trong ngữ cảnh tác giả. Màn xem trước ghi rõ “Chỉ bạn có thể xem bài báo mất”. Bố cục dùng một cột, nút chính theo từng bước và lối quay lại. Quay về biểu mẫu giữ mục đã xác nhận. Trình chọn hệ thống, safe area, bàn phím, cỡ chữ động, vùng chạm và trình đọc màn hình cần kiểm trên thiết bị.

## Minh họa

<a name="chon-bao-mat"></a>
### Chọn Báo mất

![Chọn Báo mất](ui/chon-bao-mat.svg)

**Màn** Đăng bài · **Bước hoặc nhánh** M1. Từ Bảng tin, chọn Báo mất để mở biểu mẫu Lost. Báo nhặt dẫn đến UC06. [SCN-UC05-01](uc-05-spec.md#scn-uc05-01)

<a name="thong-tin"></a>
### Thông tin đồ mất

![Thông tin đồ mất](ui/thong-tin.svg)

**Màn** Báo mất · **Bước hoặc nhánh** M1, A4. Giữ nhãn trường phía trên giá trị. Cuộn đến khu vực và ảnh. Xem trước dùng dữ liệu của lần lưu hiện hành. [SCN-UC05-01](uc-05-spec.md#scn-uc05-01) · [SCN-UC05-04](uc-05-spec.md#scn-uc05-04) · [SCN-UC05-10](uc-05-spec.md#scn-uc05-10)

<a name="can-sua-thong-tin"></a>
### Thông tin cần sửa

![Thông tin cần sửa](ui/can-sua-thong-tin.svg)

**Màn** Báo mất · **Bước hoặc nhánh** E1. Ví dụ lỗi tiêu đề còn trống. Đưa tiêu điểm đến trường lỗi và giữ các trường hợp lệ. [SCN-UC05-01](uc-05-spec.md#scn-uc05-01) · [SCN-UC05-02](uc-05-spec.md#scn-uc05-02)

<a name="chon-thoi-gian"></a>
### Chọn ngày và giờ mất

![Chọn ngày và giờ mất](ui/chon-thoi-gian.svg)

**Màn** Thời điểm mất · **Bước hoặc nhánh** M1. Hình cũ minh họa một mốc. Bản Mobile hiện có hai hàng Từ và Đến, mỗi hàng mở lịch và giờ trong ứng dụng. Khi mở nháp cũ, hai hàng khởi tạo cùng thời điểm. Hủy giữ giá trị trước đó. [SCN-UC05-01](uc-05-spec.md#scn-uc05-01)

<a name="chon-vung"></a>
### Chọn tâm và bán kính

![Chọn tâm và bán kính](ui/chon-vung.svg)

**Màn** Chọn khu vực mất · **Bước hoặc nhánh** M2, E1. Chạm chọn tâm trong campus, chỉnh bán kính rồi xác nhận. 60 m là dữ liệu minh họa. Quay lại giữ vùng đã xác nhận trước đó. [SCN-UC05-02](uc-05-spec.md#scn-uc05-02)

<a name="vi-tri-gian-doan"></a>
### GPS gián đoạn

![GPS gián đoạn](ui/vi-tri-gian-doan.svg)

**Màn** Chọn khu vực mất · **Bước hoặc nhánh** A3. Khi GPS bị từ chối, hết thời gian hoặc ngoài campus, chọn tay nếu bản đồ còn dùng được. [SCN-UC05-02](uc-05-spec.md#scn-uc05-02)

<a name="ban-do-loi"></a>
### Nền bản đồ chưa tải được

![Nền bản đồ chưa tải được](ui/ban-do-loi.svg)

**Màn** Chọn khu vực mất · **Bước hoặc nhánh** A3. Thử tải lại nền. Quay về biểu mẫu giữ vùng đã xác nhận hoặc lưu nháp để bổ sung vị trí sau. [SCN-UC05-02](uc-05-spec.md#scn-uc05-02)

<a name="vi-tri-va-anh"></a>
### Khu vực và ảnh

![Khu vực và ảnh](ui/vi-tri-va-anh.svg)

**Màn** Báo mất · **Bước hoặc nhánh** M2–M3, A2. Khu vực đã xác nhận có thể chỉnh lại. Thêm, hủy hoặc gỡ ảnh theo từng mục. Có thể xem trước với 0 ảnh. [SCN-UC05-02](uc-05-spec.md#scn-uc05-02) · [SCN-UC05-03](uc-05-spec.md#scn-uc05-03) · [SCN-UC05-10](uc-05-spec.md#scn-uc05-10)

<a name="luu-nhap"></a>
### Đang lưu nháp

![Đang lưu nháp](ui/luu-nhap.svg)

**Màn** Báo mất · **Bước hoặc nhánh** M2. Mobile giữ bố cục và khóa gửi lặp. Khi có phản hồi thành công, hiển thị xác nhận nháp. [SCN-UC05-01](uc-05-spec.md#scn-uc05-01) · [SCN-UC05-08](uc-05-spec.md#scn-uc05-08)

<a name="nhap-da-luu"></a>
### Đã lưu nháp

![Đã lưu nháp](ui/nhap-da-luu.svg)

**Màn** Báo mất · **Bước hoặc nhánh** A1. Chỉ báo đã lưu khi Core xác nhận. Nháp thiếu vùng có thể tiếp tục sửa nếu đã biết ID. [SCN-UC05-01](uc-05-spec.md#scn-uc05-01) · [SCN-UC05-02](uc-05-spec.md#scn-uc05-02) · [SCN-UC05-08](uc-05-spec.md#scn-uc05-08)

<a name="chon-anh"></a>
### Chọn ảnh từ thiết bị

![Chọn ảnh từ thiết bị](ui/chon-anh.svg)

**Màn** Chọn ảnh · **Bước hoặc nhánh** M3, A2. Minh họa điểm chuyển vào trình chọn ảnh hệ thống. Chọn hoặc hủy đều về cùng biểu mẫu. Mobile kiểm số ảnh khi nhận kết quả. [SCN-UC05-03](uc-05-spec.md#scn-uc05-03)

<a name="anh-dang-xu-ly"></a>
### Ảnh đang xử lý

![Ảnh đang xử lý](ui/anh-dang-xu-ly.svg)

**Màn** Báo mất · **Bước hoặc nhánh** M3. Hiển thị tiến độ từng ảnh. Sau tiếp nhận, đọc trạng thái đến ready. Tác giả có thể sửa thông tin trong khi chờ. [SCN-UC05-03](uc-05-spec.md#scn-uc05-03) · [SCN-UC05-10](uc-05-spec.md#scn-uc05-10)

<a name="anh-da-san-sang"></a>
### Ảnh đã sẵn sàng

![Ảnh đã sẵn sàng](ui/anh-da-san-sang.svg)

**Màn** Báo mất · **Bước** M3. Sau `ready`, ảnh đã xử lý có thể xem trước riêng tư hoặc gỡ khỏi nháp. [SCN-UC05-03](uc-05-spec.md#scn-uc05-03)

<a name="anh-can-sua"></a>
### Ảnh cần xử lý lại

![Ảnh cần xử lý lại](ui/anh-can-sua.svg)

**Màn** Báo mất · **Bước hoặc nhánh** E2. Chỉ lỗi cạnh ảnh hoặc nhóm ảnh. Chọn lại, bỏ ảnh hoặc tiếp tục theo trạng thái của lượt upload. [SCN-UC05-03](uc-05-spec.md#scn-uc05-03)

<a name="tai-xem-truoc"></a>
### Đang tải bản xem trước

![Đang tải bản xem trước](ui/tai-xem-truoc.svg)

**Màn** Báo mất · **Bước hoặc nhánh** M4. Đọc nháp chính chủ của lần chỉnh hiện hành và kiểm trạng thái ảnh. Khóa xác nhận khi dữ liệu đang tải. [SCN-UC05-04](uc-05-spec.md#scn-uc05-04) · [SCN-UC05-10](uc-05-spec.md#scn-uc05-10)

<a name="xem-truoc"></a>
### Xem trước riêng tư

![Xem trước riêng tư](ui/xem-truoc.svg)

**Màn** Báo mất · **Bước hoặc nhánh** M4–M5, A4. Chỉ tác giả xem dữ liệu và ảnh có hạn. Sửa thông tin quay lại cùng nháp. Xác nhận gửi đúng nội dung đang xem. [SCN-UC05-04](uc-05-spec.md#scn-uc05-04) · [SCN-UC05-05](uc-05-spec.md#scn-uc05-05) · [SCN-UC05-10](uc-05-spec.md#scn-uc05-10)

<a name="xem-truoc-khong-anh"></a>
### Xem trước bài không có ảnh

![Xem trước bài không có ảnh](ui/xem-truoc-khong-anh.svg)

**Màn** Báo mất · **Nhánh** A2. Trang xem trước hiển thị dữ liệu dạng chữ khi tác giả chọn 0 ảnh. Có thể xác nhận khi các trường bắt buộc đã đạt. [SCN-UC05-03](uc-05-spec.md#scn-uc05-03) · [SCN-UC05-04](uc-05-spec.md#scn-uc05-04)

<a name="xem-truoc-bi-chan"></a>
### Chưa thể lưu bài

![Chưa thể lưu bài](ui/xem-truoc-bi-chan.svg)

**Màn** Báo mất · **Bước hoặc nhánh** E3. Nêu lý do cần xử lý và dẫn đến đúng khu vực hoặc ảnh. Minh họa yêu cầu bổ sung vùng mất. [SCN-UC05-02](uc-05-spec.md#scn-uc05-02) · [SCN-UC05-04](uc-05-spec.md#scn-uc05-04)

<a name="dang-xac-nhan"></a>
### Đang xác nhận báo mất

![Đang xác nhận báo mất](ui/dang-xac-nhan.svg)

**Màn** Báo mất · **Bước hoặc nhánh** M5. Giữ thông tin tác giả đã xem và khóa thao tác xác nhận lặp trong lúc chờ Core trả kết quả. [SCN-UC05-05](uc-05-spec.md#scn-uc05-05) · [SCN-UC05-09](uc-05-spec.md#scn-uc05-09)

<a name="da-luu-bai"></a>
### Đã lưu bài báo mất

![Đã lưu bài báo mất](ui/da-luu-bai.svg)

**Màn** Báo mất · **Bước hoặc nhánh** M5. Hiện khi đã xác nhận đúng bài. Nút chính mở bài chính chủ. Quay về Bảng tin là lựa chọn phụ. [SCN-UC05-05](uc-05-spec.md#scn-uc05-05) · [SCN-UC05-06](uc-05-spec.md#scn-uc05-06) · [SCN-UC05-11](uc-05-spec.md#scn-uc05-11)

<a name="phien-het-han"></a>
### Đăng nhập lại

![Đăng nhập lại](ui/phien-het-han.svg)

**Màn** Báo mất · **Bước hoặc nhánh** E4. Phiên hết hiệu lực chuyển sang UC02. Khi xác thực lại, Mobile kiểm quyền và đọc nháp đã biết ID cho cùng tác giả. [SCN-UC05-07](uc-05-spec.md#scn-uc05-07) · [SCN-UC05-10](uc-05-spec.md#scn-uc05-10)

<a name="khong-co-quyen"></a>
### Không thể tiếp tục

![Không thể tiếp tục](ui/khong-co-quyen.svg)

**Màn** Báo mất · **Bước hoặc nhánh** E4. Phiên còn hiệu lực nhưng thiếu quyền chức năng. Rời ngữ cảnh riêng và quay lại. [SCN-UC05-07](uc-05-spec.md#scn-uc05-07) · [SCN-UC05-10](uc-05-spec.md#scn-uc05-10)

<a name="nhap-khong-kha-dung"></a>
### Bản nháp không khả dụng

![Bản nháp không khả dụng](ui/nhap-khong-kha-dung.svg)

**Màn** Báo mất · **Bước hoặc nhánh** E4. Dùng cùng trạng thái cho ID vắng hoặc ngoài quyền. Quay lại khi nháp không khả dụng. [SCN-UC05-07](uc-05-spec.md#scn-uc05-07)

<a name="gian-doan"></a>
### Lưu nháp gián đoạn

![Lưu nháp gián đoạn](ui/gian-doan.svg)

**Màn** Báo mất · **Bước hoặc nhánh** E5. Giữ phần nhập trong phiên. Thay thông báo theo bước gián đoạn như lưu nháp hoặc tải xem trước. [SCN-UC05-08](uc-05-spec.md#scn-uc05-08)

<a name="chua-ro-ket-qua"></a>
### Chưa xác nhận được kết quả

![Chưa xác nhận được kết quả](ui/chua-ro-ket-qua.svg)

**Màn** Báo mất · **Bước hoặc nhánh** E6. Đối chiếu chi tiết nếu có ID đáng tin cậy. Khi chưa có ID, mở Bài viết của tôi ở tab Bài mất. Chỉ báo thành công khi xác minh đúng bài. [SCN-UC05-05](uc-05-spec.md#scn-uc05-05) · [SCN-UC05-09](uc-05-spec.md#scn-uc05-09)
