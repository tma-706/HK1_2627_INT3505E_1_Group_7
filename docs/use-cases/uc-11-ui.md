# UC-11 · Giao diện Bảng tin

**Giao diện 0.7 · Chờ duyệt** · [Đặc tả 0.5](uc-11.md) · [Mở bản thử tương tác](ui/uc-11/index.html)

Bố cục dùng lại `uc-11-v2` giao diện 0.3 từ bản sao khôi phục. Bảng tin một cột giữ tên **Lost & Found**, ảnh lớn theo từng bài và thanh điều hướng cố định. Nội dung mẫu chỉ gồm bài nhặt được đồ. Không có SCR ID được xác nhận cho màn Bảng tin và điểm chuyển chi tiết. Dùng neo theo trạng thái.

Giao diện 0.5 dùng logo kính lúp trắng trên ô xanh bo góc theo ảnh tham chiếu của người dùng.

Thẻ bài trong giao diện 0.6 chỉ hiện tiêu đề, ảnh nếu có, khu vực công khai và thời điểm nhặt đồ. Ô thời gian dùng `occurredAt`. Người đăng ẩn danh trên thẻ và trong chi tiết mẫu. Toàn bộ thẻ là vùng mở chi tiết và có thể kích hoạt bằng bàn phím.

Giao diện 0.7 dùng thanh điều hướng bốn mục của mẫu UC-04 theo thứ tự **Bảng tin · Đăng bài · Thông báo · Hồ sơ**. Thanh luôn hiện dưới vùng cuộn đối với cả khách và thành viên. Bảng tin được đánh dấu đang chọn. [Mẫu thanh điều hướng UC-04](ui/uc-04/vao-ho-so.svg)

Áp dụng [hướng dẫn UI Lost & Found 0.2 · Chờ duyệt](../design/ui-guidelines.md), blob `579a82cf46bafbfc40461766d27bae5c88c1ee13`. Các khung SVG 430 × 850 được cập nhật từ khung cục bộ của v2. Ảnh ví và chìa khóa là [ảnh mẫu ImageGen từ v2](ui/uc-11/vat-pham.webp) và được nhúng trong SVG. Bản thử HTML dùng dữ liệu mẫu, hai bài mỗi trang và bộ chọn trạng thái ngoài màn điện thoại.

## Kịch bản UX

- **Mở Bảng tin.** [Đang tải](#dang-tai) → [khách](#bang-tin-khach), [thành viên](#bang-tin-thanh-vien) hoặc [danh sách trống](#bang-tin-trong). Nếu thất bại, [thử lại trang đầu](#loi-tai-dau). Khi khách chọn Đăng bài, Thông báo hoặc Hồ sơ, bản thử hiển thị điểm vào [đăng nhập](uc-02-ui.md#dang-nhap) và [đăng ký](uc-01-ui.md#dang-ky). Với thành viên, Hồ sơ dẫn tới [Hồ sơ](uc-04-ui.md#ho-so), còn Đăng bài và Thông báo minh họa điểm chuyển sang UC-05/06 và UC-20.
- **Đọc thêm.** Cuộn gần cuối khi còn trang → [đang tải thêm](#dang-tai-them) → thêm bài vào danh sách hoặc [đã xem hết](#het-trang). Nếu thất bại, [thử tải thêm](#loi-tai-them). Nếu cursor bị từ chối, [tải lại từ đầu](#cursor-bi-tu-choi).
- **Làm mới.** Chạm biểu tượng **Bảng tin** ở góc dưới trái từ bất kỳ vị trí cuộn nào, hoặc [vuốt xuống ở đầu danh sách](#keo-cap-nhat) và thả khi thấy “Thả để cập nhật”. [Dải cập nhật](#dang-cap-nhat) xuất hiện phía trên nội dung. Thành công thay bằng trang đầu mới. [Lỗi cập nhật](#loi-cap-nhat) giữ nội dung và cho thử lại. Bàn phím và trình đọc màn hình có thể dùng nút Bảng tin.
- **Mở bài.** Chạm vào thẻ bài → [chi tiết bài được chọn](#mo-chi-tiet). Chọn “Về bảng tin” để quay lại và làm mới trang đầu.

## Minh họa

<a name="bang-tin-khach"></a>
### Bảng tin cho khách

![Bảng tin cho khách](ui/uc-11/bang-tin-khach.svg)

**Màn** Bảng tin · **Bước** M3. Bài nhặt đủ điều kiện xuất hiện theo thứ tự Core trả về. Bốn mục điều hướng luôn xuất hiện, kể cả khi khách đang cuộn. [SCN-UC11-01](uc-11.md#scn-uc11-01)

<a name="bang-tin-thanh-vien"></a>
### Bảng tin cho thành viên

![Bảng tin cho thành viên](ui/uc-11/bang-tin-thanh-vien.svg)

**Màn** Bảng tin · **Bước** M3. Thành viên đọc cùng dữ liệu công khai. Thanh dưới cùng giữ thứ tự Bảng tin, Đăng bài, Thông báo và Hồ sơ khi cuộn. [SCN-UC11-01](uc-11.md#scn-uc11-01)

<a name="dang-tai"></a>
### Đang tải trang đầu

![Đang tải trang đầu](ui/uc-11/dang-tai.svg)

**Màn** Bảng tin · **Bước** M1. Giữ đầu trang và thanh điều hướng khi chờ phản hồi. [SCN-UC11-01](uc-11.md#scn-uc11-01)

<a name="bang-tin-trong"></a>
### Bảng tin trống

![Bảng tin trống](ui/uc-11/bang-tin-trong.svg)

**Màn** Bảng tin · **Bước** A3. Trang đầu thành công và chưa có bài nhặt đủ điều kiện. Chạm lại biểu tượng Bảng tin hoặc vuốt xuống để làm mới. [SCN-UC11-04](uc-11.md#scn-uc11-04)

<a name="dang-tai-them"></a>
### Đang tải thêm

![Đang tải thêm](ui/uc-11/dang-tai-them.svg)

**Màn** Bảng tin · **Bước** A1. Chỉ báo ở cuối vùng cuộn. Các bài đã tải và vị trí cuộn được giữ. [SCN-UC11-03](uc-11.md#scn-uc11-03)

<a name="het-trang"></a>
### Đã xem hết

![Đã xem hết](ui/uc-11/het-trang.svg)

**Màn** Bảng tin · **Bước** A1. Khi cursor là `null`, hiện thông báo cuối danh sách và dừng tự tải. [SCN-UC11-03](uc-11.md#scn-uc11-03)

<a name="keo-cap-nhat"></a>
### Kéo xuống và thả để cập nhật

![Kéo xuống và thả để cập nhật](ui/uc-11/keo-cap-nhat.svg)

**Màn** Bảng tin · **Bước** A2. Kéo từ đầu danh sách. Qua ngưỡng, dải đổi thành “Thả để cập nhật”. Bản thử dùng 64 px để mô phỏng. [SCN-UC11-05](uc-11.md#scn-uc11-05)

<a name="dang-cap-nhat"></a>
### Đang cập nhật

![Đang cập nhật](ui/uc-11/dang-cap-nhat.svg)

**Màn** Bảng tin · **Bước** A2. Chạm biểu tượng Bảng tin ở góc dưới trái hoặc thả sau khi vuốt đủ đều hiển thị dải cập nhật. Giữ nội dung cho đến khi nhận kết quả. [SCN-UC11-05](uc-11.md#scn-uc11-05)

<a name="loi-tai-dau"></a>
### Lỗi tải trang đầu

![Lỗi tải trang đầu](ui/uc-11/loi-tai-dau.svg)

**Màn** Bảng tin · **Bước** E1–E2. Nút “Thử lại” tải trang đầu. [SCN-UC11-06](uc-11.md#scn-uc11-06)

<a name="loi-tai-them"></a>
### Lỗi tải thêm

![Lỗi tải thêm](ui/uc-11/loi-tai-them.svg)

**Màn** Bảng tin · **Bước** E1. Giữ danh sách. “Thử tải thêm” gửi lại cursor hiện hành. [SCN-UC11-06](uc-11.md#scn-uc11-06)

<a name="loi-cap-nhat"></a>
### Lỗi cập nhật

![Lỗi cập nhật](ui/uc-11/loi-cap-nhat.svg)

**Màn** Bảng tin · **Bước** E1. Dải lỗi ở đầu danh sách giữ nội dung trước đó và có nút “Thử lại”. [SCN-UC11-06](uc-11.md#scn-uc11-06)

<a name="cursor-bi-tu-choi"></a>
### Cursor bị từ chối

![Cursor bị từ chối](ui/uc-11/cursor-bi-tu-choi.svg)

**Màn** Bảng tin · **Bước** E2. Giữ các bài đã hiển thị. “Tải lại bảng tin” bắt đầu từ trang đầu. [SCN-UC11-07](uc-11.md#scn-uc11-07)

<a name="mo-chi-tiet"></a>
### Chuyển sang chi tiết

![Chuyển sang chi tiết](ui/uc-11/mo-chi-tiet.svg)

**Màn** Điểm chuyển UC-13 · **Bước** A4. Bản thử mở đúng bài đã chọn và hiển thị tiêu đề, ảnh nếu có, khu vực, thời điểm nhặt và mô tả của bài. Người đăng giữ ẩn danh. Ứng dụng chuyển `postId` sang UC-13 để đọc lại bài công khai. [SCN-UC11-08](uc-11.md#scn-uc11-08)

## Phạm vi kiểm chứng

Bản thử 0.4 đã qua kiểm tra chạm biểu tượng, cử chỉ làm mới, phân trang, danh sách trống và các nhánh thử lại trên Edge headless.

Bản 0.6 đã được rà cả 13 khung SVG và kiểm trên Edge headless. Kiểm tra xác nhận các thẻ ẩn danh, hiển thị thời điểm nhặt đồ, mở đúng chi tiết khi chạm vào ảnh hoặc thông tin khu vực, hỗ trợ phím Enter và hiển thị đúng bài thiếu ảnh.

Bản 0.7 đã được kiểm trên Edge headless ở chiều rộng 320 px. Cả bốn mục luôn hiện khi cuộn, ba mục cần tài khoản dẫn khách tới điểm đăng nhập và chạm lại Bảng tin vẫn làm mới trang. Cả 13 khung SVG dùng cùng thứ tự và trạng thái đang chọn.

Các khung thể hiện bố cục và chuyển trạng thái dự kiến. Bản thử mô phỏng phản hồi tải và lỗi cục bộ. Cần kiểm trên Mobile với Core để xác nhận dữ liệu, vùng chạm, vuốt, vùng an toàn, cỡ chữ động và trình đọc màn hình. [Kịch bản nghiệm thu](uc-11.md#kich-ban-nghiem-thu)
