# UC-11 · Giao diện Bảng tin

**Giao diện 0.10 · Chờ duyệt** · [Đặc tả 0.8](uc-11-spec.md) · [Mở bản thử tương tác](ui/index.html)

Ngày 01/12/2026 người dùng chọn phương án A và xác nhận phạm vi bốn nội dung trên thẻ. Bản 0.8 áp dụng quyết định đó cho Bảng tin của khách và thành viên. Màn Bảng tin và điểm chuyển chi tiết dùng neo theo trạng thái trong khi chờ SCR ID.

Thanh điều hướng giữ thứ tự **Bảng tin · Đăng bài · Thông báo · Hồ sơ** và luôn hiện dưới vùng cuộn. Bảng tin được đánh dấu đang chọn. [Mẫu thanh điều hướng UC-04](../uc-04/ui/vao-ho-so.svg)

Áp dụng [hướng dẫn UI Lost & Found 0.2 · Chờ duyệt](../../../design/ui-guidelines.md), blob `a2d5012b272b52e93ce6cde0a226c67d29222f43`. Khung phương án A gốc được tạo cục bộ từ bố cục HTML với dữ liệu mẫu. Các khung trạng thái 390 × 754 được chụp từ bản thử HTML trên Chrome headless. Bản thử dùng tối đa ba bài mỗi trang và [ảnh mẫu ví và chìa khóa](ui/vat-pham.webp).

<a name="phuong-an-a"></a>
## Phương án A · Thẻ ảnh lớn

![Phương án A đã chọn](ui/phuong-an-a.png)

Bảng tin một cột dùng thẻ bo góc. Ảnh lớn nằm trên tiêu đề, vùng và thời gian ở dưới. Toàn bộ thẻ có thể chạm hoặc nhấn Enter để mở chi tiết. Mỗi thẻ chỉ hiển thị bốn nội dung sau.

1. **Tiêu đề** từ `title`.
2. **Ảnh** công khai đã xử lý từ toàn bộ mảng `photos`. Mobile hiển thị một ảnh toàn chiều rộng hoặc xếp nhiều ảnh thành lưới theo thứ tự trong mảng. Với hai ảnh, cả hai nằm cạnh nhau trên cùng hàng. Mobile dùng hình thay thế khi thiếu hoặc lỗi ảnh. Khung phương án A minh họa bài một ảnh.
3. **Vùng tìm thấy** theo tên khu vực công khai của `areaId`, kể cả mã lịch sử. Mobile ghép `publicLocationLabel` đã duyệt với tên khu vực khi có nhãn riêng. Dùng “Khu vực cũ” khi mã chưa có nhãn.
4. **Thời gian tìm thấy** từ `occurredAt`, trình bày theo giờ và ngày.

Áp dụng cho khách và thành viên trong M3. [SCN-UC11-08](uc-11-spec.md#scn-uc11-08) · [Hợp đồng Bảng tin](../../../api/core/v1/paths/posts.yaml#L1421)

## Kịch bản UX

- **Mở Bảng tin.** [Đang tải](#dang-tai) → [khách](#bang-tin-khach), [thành viên](#bang-tin-thanh-vien) hoặc [danh sách trống](#bang-tin-trong). Nếu thất bại, [thử lại trang đầu](#loi-tai-dau). Khi khách chọn Đăng bài, Thông báo hoặc Hồ sơ, bản thử hiển thị điểm vào [đăng nhập](../uc-02/uc-02-ui.md#dang-nhap) và [đăng ký](../uc-01/uc-01-ui.md#dang-ky). Với thành viên, Hồ sơ dẫn tới [Hồ sơ](../uc-04/uc-04-ui.md#ho-so), còn Đăng bài và Thông báo minh họa điểm chuyển sang UC-05/06 và UC-20.
- **Đọc thêm.** Cuộn gần cuối khi còn trang → [đang tải thêm](#dang-tai-them) → thêm bài vào danh sách hoặc [đã xem hết](#het-trang). Nếu thất bại, [thử tải thêm](#loi-tai-them). Nếu cursor bị từ chối, [tải lại từ đầu](#cursor-bi-tu-choi).
- **Làm mới.** Chạm biểu tượng **Bảng tin** ở góc dưới trái từ bất kỳ vị trí cuộn nào, hoặc [vuốt xuống ở đầu danh sách](#keo-cap-nhat) và thả khi thấy “Thả để cập nhật”. [Dải cập nhật](#dang-cap-nhat) xuất hiện phía trên nội dung. Thành công thay bằng trang đầu mới. [Lỗi cập nhật](#loi-cap-nhat) giữ nội dung và cho thử lại. Bàn phím và trình đọc màn hình có thể dùng nút Bảng tin.
- **Mở bài.** Chạm vào thẻ bài → [chi tiết bài được chọn](#mo-chi-tiet). Chạm biểu tượng mũi tên ở đầu màn để quay lại và làm mới trang đầu.

## Minh họa

<a name="bang-tin-khach"></a>
### Bảng tin cho khách

![Bảng tin cho khách](ui/bang-tin-khach.png)

**Màn** Bảng tin · **Bước** M3. Bài nhặt đủ điều kiện xuất hiện theo thứ tự Core trả về. Bốn mục điều hướng luôn xuất hiện, kể cả khi khách đang cuộn. [SCN-UC11-01](uc-11-spec.md#scn-uc11-01)

<a name="bang-tin-thanh-vien"></a>
### Bảng tin cho thành viên

![Bảng tin cho thành viên](ui/bang-tin-thanh-vien.png)

**Màn** Bảng tin · **Bước** M3. Thành viên đọc cùng dữ liệu công khai. Thanh dưới cùng giữ thứ tự Bảng tin, Đăng bài, Thông báo và Hồ sơ khi cuộn. [SCN-UC11-01](uc-11-spec.md#scn-uc11-01)

<a name="dang-tai"></a>
### Đang tải trang đầu

![Đang tải trang đầu](ui/dang-tai.png)

**Màn** Bảng tin · **Bước** M1. Giữ đầu trang và thanh điều hướng khi chờ phản hồi. [SCN-UC11-01](uc-11-spec.md#scn-uc11-01)

<a name="bang-tin-trong"></a>
### Bảng tin trống

![Bảng tin trống](ui/bang-tin-trong.png)

**Màn** Bảng tin · **Bước** A3. Trang đầu thành công và chưa có bài nhặt đủ điều kiện. Chạm lại biểu tượng Bảng tin hoặc vuốt xuống để làm mới. [SCN-UC11-04](uc-11-spec.md#scn-uc11-04)

<a name="dang-tai-them"></a>
### Đang tải thêm

![Đang tải thêm](ui/dang-tai-them.png)

**Màn** Bảng tin · **Bước** A1. Chỉ báo ở cuối vùng cuộn. Các bài đã tải và vị trí cuộn được giữ. [SCN-UC11-03](uc-11-spec.md#scn-uc11-03)

<a name="het-trang"></a>
### Đã xem hết

![Đã xem hết](ui/het-trang.png)

**Màn** Bảng tin · **Bước** A1. Khi cursor là `null`, hiện thông báo cuối danh sách và dừng tự tải. [SCN-UC11-03](uc-11-spec.md#scn-uc11-03)

<a name="bai-khong-co-anh"></a>
### Thẻ bài thiếu ảnh

[Xem các thẻ thiếu ảnh trong khung đã xem hết](#het-trang). Thẻ bắt đầu bằng tiêu đề, sau đó là vùng và thời gian tìm thấy. Người dùng vẫn có thể chạm toàn bộ thẻ để mở bài. [SCN-UC11-08](uc-11-spec.md#scn-uc11-08)

<a name="keo-cap-nhat"></a>
### Kéo xuống và thả để cập nhật

![Kéo xuống và thả để cập nhật](ui/keo-cap-nhat.png)

**Màn** Bảng tin · **Bước** A2. Kéo từ đầu danh sách. Qua ngưỡng, dải đổi thành “Thả để cập nhật”. Bản thử dùng 64 px để mô phỏng. [SCN-UC11-05](uc-11-spec.md#scn-uc11-05)

<a name="dang-cap-nhat"></a>
### Đang cập nhật

![Đang cập nhật](ui/dang-cap-nhat.png)

**Màn** Bảng tin · **Bước** A2. Chạm biểu tượng Bảng tin ở góc dưới trái hoặc thả sau khi vuốt đủ đều hiển thị dải cập nhật. Giữ nội dung cho đến khi nhận kết quả. [SCN-UC11-05](uc-11-spec.md#scn-uc11-05)

<a name="loi-tai-dau"></a>
### Lỗi tải trang đầu

![Lỗi tải trang đầu](ui/loi-tai-dau.png)

**Màn** Bảng tin · **Bước** E1–E2. Nút “Thử lại” tải trang đầu. [SCN-UC11-06](uc-11-spec.md#scn-uc11-06)

<a name="loi-tai-them"></a>
### Lỗi tải thêm

![Lỗi tải thêm](ui/loi-tai-them.png)

**Màn** Bảng tin · **Bước** E1. Giữ danh sách. “Thử tải thêm” gửi lại cursor hiện hành. [SCN-UC11-06](uc-11-spec.md#scn-uc11-06)

<a name="loi-cap-nhat"></a>
### Lỗi cập nhật

![Lỗi cập nhật](ui/loi-cap-nhat.png)

**Màn** Bảng tin · **Bước** E1. Dải lỗi ở đầu danh sách giữ nội dung trước đó và có nút “Thử lại”. [SCN-UC11-06](uc-11-spec.md#scn-uc11-06)

<a name="cursor-bi-tu-choi"></a>
### Cursor bị từ chối

![Cursor bị từ chối](ui/cursor-bi-tu-choi.png)

**Màn** Bảng tin · **Bước** E2. Giữ các bài đã hiển thị. “Tải lại bảng tin” bắt đầu từ trang đầu. [SCN-UC11-07](uc-11-spec.md#scn-uc11-07)

<a name="mo-chi-tiet"></a>
### Chuyển sang chi tiết

![Chuyển sang chi tiết](ui/mo-chi-tiet.png)

**Màn** Điểm chuyển UC-13 · **Bước** A4. Bản thử mở đúng bài đã chọn và hiển thị tiêu đề, tất cả ảnh công khai nếu có, khu vực và thời điểm nhặt. Chi tiết ẩn mô tả và thông tin người đăng. Biểu tượng mũi tên ở đầu màn có vùng chạm 48 × 48 và nhãn hỗ trợ “Quay lại bảng tin”. Ứng dụng chuyển `postId` sang UC-13 để đọc lại bài công khai. [SCN-UC11-08](uc-11-spec.md#scn-uc11-08)

## Phạm vi kiểm chứng

Bản thử 0.4 đã qua kiểm tra chạm biểu tượng, cử chỉ làm mới, phân trang, danh sách trống và các nhánh thử lại trên Edge headless.

Bản 0.6 đã được rà cả 13 khung SVG và kiểm trên Edge headless. Kiểm tra xác nhận các thẻ ẩn danh, hiển thị thời điểm nhặt đồ, mở đúng chi tiết khi chạm vào ảnh hoặc thông tin khu vực, hỗ trợ phím Enter và hiển thị đúng bài thiếu ảnh.

Bản 0.7 đã được kiểm trên Edge headless ở chiều rộng 320 px. Cả bốn mục luôn hiện khi cuộn, ba mục cần tài khoản dẫn khách tới điểm đăng nhập và chạm lại Bảng tin vẫn làm mới trang. Cả 13 khung SVG dùng cùng thứ tự và trạng thái đang chọn.

Bản 0.8 đã kiểm trên Chrome headless với khung 390 px và giao diện hẹp 320 px. Đã đối chiếu 13 khung trạng thái, nội dung thẻ, bài thiếu ảnh, chi tiết mở đúng bài, điểm đăng nhập của khách và thao tác phục hồi khi lỗi tải thêm hoặc cursor bị từ chối.

Các khung thể hiện bố cục và chuyển trạng thái dự kiến. Bản thử mô phỏng phản hồi tải và lỗi cục bộ. Cần kiểm trên Mobile với Core để xác nhận dữ liệu, vùng chạm, vuốt, vùng an toàn, cỡ chữ động và trình đọc màn hình. [Kịch bản nghiệm thu](uc-11-spec.md#kich-ban-nghiem-thu)
