# UC-07 · Giao diện câu hỏi xác minh

**Giao diện 0.2 · Chờ duyệt** · [Đặc tả UC-07 0.2](uc-07-spec.md) · 03/12/2026

Áp dụng [hướng dẫn Lost & Found UI 0.2 · Chờ duyệt](../../../design/ui-guidelines.md), blob `579a82cf46bafbfc40461766d27bae5c88c1ee13`. Màn nháp kế thừa bố cục [bước xác minh UC06](../uc-06/uc-06-ui.md#cau-hoi). Bộ hình là SVG chỉnh sửa được, dựng cục bộ theo khung 390 × 760 và dữ liệu mẫu về chiếc ví. SCR ID của bước UC06, màn sửa câu hỏi trên bài đã đăng và bảng chọn UC25 chưa được xác nhận. Các neo dưới đây định danh trạng thái.

## Kịch bản UX

| Ngữ cảnh | Hiển thị và chuyển tiếp |
| --- | --- |
| Tạo bài trong UC06 | [Đang tải](#dang-tai) → [Nhập câu hỏi](#cau-hoi-nhap). **Xem trước** lưu câu hỏi rồi [chuyển về UC06](#tiep-tuc-xem-truoc). Nếu UC06 cảnh báo câu dễ, nút **Sửa câu hỏi** mở lại biểu mẫu tại câu liên quan. |
| Sửa câu hỏi của bài đã đăng | [Đang tải](#dang-tai) → [Câu hỏi đã đăng](#cau-hoi-da-dang). **Lưu câu hỏi** → [Đang lưu](#dang-luu) → [Đã lưu](#da-luu). Mã khóa của Core đưa đến [Chỉ đọc](#da-khoa). |
| Chọn gợi ý UC25 | [Đang lấy](#goi-y-dang-tai) → [Gợi ý](#chon-goi-y) hoặc [Câu mẫu chung](#cau-mau-chung). Số chỗ còn trống quyết định số câu có thể chọn. Khi đủ ba câu, tác giả bỏ bớt câu trước khi thêm gợi ý. Nếu thất bại thì [thử lại hoặc nhập tay](#goi-y-gian-doan). |
| Lỗi dữ liệu và gián đoạn | [Lỗi tại câu](#cau-hoi-can-sua), [lỗi tải](#tai-gian-doan) hoặc [chưa rõ kết quả lưu](#luu-gian-doan). Giữ bản nhập trong ngữ cảnh tác giả còn quyền. |
| Phiên và quyền | [Đăng nhập lại](#phien-het-han) qua UC02 hoặc quay lại khi [thiếu quyền](#thieu-quyen) hay [tài nguyên không khả dụng](#khong-the-mo). |

**Hiển thị và điều hướng.** Mỗi câu có nhãn cố định, đếm ký tự và thao tác bỏ câu phù hợp số lượng hiện có. Khi thêm câu, chuyển tiêu điểm tới trường mới. Cho phép xuống dòng, cuộn khi bàn phím mở và tôn trọng cỡ chữ hệ thống. Nút chính nằm dưới nội dung và giữ vùng chạm tối thiểu 48 × 48. Nút quay lại của bảng gợi ý trả về cùng biểu mẫu. Nút quay lại khi sửa câu hỏi đã đăng mở chi tiết bài Found chính chủ. Nội dung câu hỏi chỉ nằm trong màn tác giả và luồng nhận đồ đủ điều kiện. [Điểm chờ duyệt](uc-07-spec.md#diem-cho-duyet)

## Minh họa

<a name="cau-hoi-nhap"></a>
### Nhập câu hỏi trong bản nháp

![Nhập câu hỏi trong bản nháp](ui/cau-hoi-nhap.svg)

**Màn cha** UC06 · **M1–M2, A2.** Thêm hoặc bỏ câu, mở gợi ý hay chọn **Xem trước** để lưu. [SCN-UC07-01](uc-07-spec.md#scn-uc07-01) · [SCN-UC07-08](uc-07-spec.md#scn-uc07-08)

<a name="cau-hoi-da-dang"></a>
### Chỉnh câu hỏi bài đã đăng

![Chỉnh câu hỏi bài đã đăng](ui/cau-hoi-da-dang.svg)

**Màn cha** Chi tiết bài Found chính chủ · **M1–M2.** Điền sẵn câu hỏi đã lưu. **Lưu câu hỏi** chỉ gửi danh sách câu hỏi. [SCN-UC07-01](uc-07-spec.md#scn-uc07-01)

<a name="dang-tai"></a>
### Đang tải câu hỏi

![Đang tải câu hỏi](ui/dang-tai.svg)

**Màn cha** UC06 hoặc chi tiết bài Found chính chủ · **M1.** Chờ dữ liệu của tài nguyên hiện tại. [SCN-UC07-07](uc-07-spec.md#scn-uc07-07)

<a name="dang-luu"></a>
### Đang lưu câu hỏi

![Đang lưu câu hỏi](ui/dang-luu.svg)

**Màn cha** UC06 hoặc chi tiết bài Found chính chủ · **M3.** Giữ bố cục, tạm dừng chỉnh và gửi lặp. [SCN-UC07-04](uc-07-spec.md#scn-uc07-04)

<a name="tiep-tuc-xem-truoc"></a>
### Tiếp tục kiểm bản xem trước

![Kiểm bản xem trước trong UC06](../uc-06/ui/kiem-tra-ban-xem.svg)

**Màn cha** UC06 · **M4.** Dùng lại màn kiểm xem trước sau khi lưu thành công. [Kết quả xem trước UC06](../uc-06/uc-06-ui.md#xem-truoc) · [SCN-UC07-08](uc-07-spec.md#scn-uc07-08)

<a name="da-luu"></a>
### Đã lưu câu hỏi

![Đã lưu câu hỏi](ui/da-luu.svg)

**Màn cha** Chi tiết bài Found chính chủ · **M4.** Hiện giá trị Core vừa xác nhận. **Quay lại** về chi tiết bài Found chính chủ. [SCN-UC07-01](uc-07-spec.md#scn-uc07-01)

<a name="goi-y-dang-tai"></a>
### Đang lấy gợi ý

![Đang lấy gợi ý](ui/goi-y-dang-tai.svg)

**Màn cha** UC07 · **A1.** Tác giả có thể quay lại biểu mẫu và giữ các câu đang nhập. [SCN-UC07-05](uc-07-spec.md#scn-uc07-05)

<a name="chon-goi-y"></a>
### Chọn câu gợi ý

![Chọn câu gợi ý](ui/chon-goi-y.svg)

**Màn cha** UC07 · **A1.** Ví dụ biểu mẫu còn một chỗ. Chọn câu rồi thêm vào biểu mẫu để chỉnh sửa trước khi lưu. [SCN-UC07-05](uc-07-spec.md#scn-uc07-05)

<a name="cau-mau-chung"></a>
### Chọn câu mẫu chung

![Chọn câu mẫu chung](ui/cau-mau-chung.svg)

**Màn cha** UC07 · **A1.** Phản hồi dự phòng dùng nhãn **Câu mẫu chung**. Cách chọn và lưu theo luồng gợi ý. [SCN-UC07-05](uc-07-spec.md#scn-uc07-05)

<a name="cau-hoi-can-sua"></a>
### Câu hỏi cần sửa

![Câu hỏi cần sửa](ui/cau-hoi-can-sua.svg)

**Màn cha** UC06 hoặc chi tiết bài Found chính chủ · **E1.** Hiện hướng dẫn ngay dưới trường hoặc cạnh nhóm câu hỏi. [SCN-UC07-01](uc-07-spec.md#scn-uc07-01)

<a name="phien-het-han"></a>
### Phiên hết hạn

![Phiên hết hạn](ui/phien-het-han.svg)

**Màn cha** UC06 hoặc chi tiết bài Found chính chủ · **E2.** Mở [Đăng nhập UC02](../uc-02/uc-02-ui.md#dang-nhap) rồi xác minh lại quyền trước khi quay về. [SCN-UC07-06](uc-07-spec.md#scn-uc07-06)

<a name="khong-the-mo"></a>
### Không thể mở câu hỏi

![Không thể mở câu hỏi](ui/khong-the-mo.svg)

**Màn cha** UC06 hoặc chi tiết bài Found chính chủ · **E2.** Với `404`, dùng cùng thông báo cho tài nguyên ngoài quyền và tài nguyên không tồn tại. [SCN-UC07-02](uc-07-spec.md#scn-uc07-02)

<a name="thieu-quyen"></a>
### Thiếu quyền thao tác

![Thiếu quyền thao tác](ui/thieu-quyen.svg)

**Màn cha** UC06 hoặc chi tiết bài Found chính chủ · **E2.** Với `403`, chỉ hiện thông báo về quyền thao tác và nút **Quay lại**. [SCN-UC07-02](uc-07-spec.md#scn-uc07-02)

<a name="da-khoa"></a>
### Câu hỏi đã khóa

![Câu hỏi đã khóa](ui/da-khoa.svg)

**Màn cha** Chi tiết bài Found chính chủ · **E3.** Chỉ đọc danh sách Core xác nhận. [SCN-UC07-03](uc-07-spec.md#scn-uc07-03)

<a name="tai-gian-doan"></a>
### Tải câu hỏi gián đoạn

![Tải câu hỏi gián đoạn](ui/tai-gian-doan.svg)

**Màn cha** UC06 hoặc chi tiết bài Found chính chủ · **E4.** **Thử tải lại** đọc cùng tài nguyên. [SCN-UC07-07](uc-07-spec.md#scn-uc07-07)

<a name="luu-gian-doan"></a>
### Chưa rõ kết quả lưu

![Chưa rõ kết quả lưu](ui/luu-gian-doan.svg)

**Màn cha** UC06 hoặc chi tiết bài Found chính chủ · **E4.** **Kiểm tra lần lưu** đọc lại danh sách. Khi hai bản khác nhau, Mobile hiển thị bản đang soạn và bản đã lưu trước khi tác giả chọn ghi tiếp. [SCN-UC07-07](uc-07-spec.md#scn-uc07-07)

<a name="doi-chieu-ban-luu"></a>
### So sánh bản đang soạn và bản đã lưu

![So sánh bản đang soạn và bản đã lưu](ui/doi-chieu-ban-luu.svg)

**Màn cha** UC06 hoặc chi tiết bài Found chính chủ · **E4.** Trở lại biểu mẫu để chỉnh hoặc lưu có chủ đích. [SCN-UC07-07](uc-07-spec.md#scn-uc07-07)

<a name="goi-y-gian-doan"></a>
### Chưa lấy được gợi ý

![Chưa lấy được gợi ý](ui/goi-y-gian-doan.svg)

**Màn cha** UC07 · **E5.** **Thử lại** hoặc **Tiếp tục nhập tay**. [SCN-UC07-05](uc-07-spec.md#scn-uc07-05)

**Kiểm chứng bản 0.1.** Đã kiểm 107 liên kết tương đối và tham chiếu ảnh của hai tài liệu. 17 SVG mới đúng khung 390 × 760, chữ nằm trong khung và đã xem bản dựng tổng hợp. Màn kiểm bản xem trước dùng lại hình UC06. Cần kiểm lại bàn phím, cuộn, phóng chữ và trình đọc màn hình trên thiết bị khi triển khai.

## Cảnh báo nguồn địa điểm

Khi nguồn cảnh báo là `publicLocationLabel`, Mobile hiện **địa điểm hiển thị** cạnh câu liên quan trong bản xem trước của tác giả. Giữ một hành động chính để tiếp tục, cho quay lại sửa câu hoặc nhãn. Minh họa hiện có dùng UI 0.2. [Cảnh báo trước công bố](../uc-06/uc-06-ui.md) · [Hướng dẫn UI 0.3](../../../design/ui-guidelines.md)
