# UC-14 · Giao diện chia sẻ bài đăng

**Giao diện 0.2 · Đã duyệt · 03/12/2026** · [Đặc tả hiện hành](uc-14-spec.md) · [Hướng dẫn UI 0.3, chờ duyệt](../../../design/ui-guidelines.md)

Phê duyệt ngày 03/12/2026 áp dụng cho tài liệu phiên bản 0.2. Các quyết định sản phẩm được ghi ở mục còn mở của đặc tả vẫn cần xác nhận riêng. [Bản ghi phê duyệt](../../runs/uc-14-0.2/verification.md#phê-duyệt)

Màn **Chi tiết bài** kế thừa UC13. SCR ID của màn này và đích mở liên kết chưa được cấp. Hệ điều hành liệt kê các ứng dụng có thể nhận liên kết. Ứng dụng được chọn quản lý các bước chia sẻ tiếp theo. Hình dựng từ [HTML cục bộ](../../ui/uc-14/preview.html), xuất PNG 390 × 820 bằng Chrome, dùng lại [ảnh vật phẩm mẫu UC11](../uc-11/ui/vat-pham.webp). Bảng chia sẻ là sơ đồ bàn giao. Màn đích minh họa bố cục đề xuất dùng chung cho lúc duyệt web hoặc app. Trên bản tích hợp, cần kiểm vùng chạm 48 × 48, chữ lớn, nhãn quay lại và thông báo trạng thái qua trình đọc màn hình.

## Kịch bản giao diện

- **Người gửi.** [Chi tiết](#chi-tiet-chia-se) → [đang lấy liên kết](#dang-lay-lien-ket) → [bảng chia sẻ](#bang-chia-se) → chọn ứng dụng. Đóng bảng hoặc trở về từ ứng dụng đã chọn sẽ về chi tiết. `404` chuyển [không khả dụng](#nguon-khong-kha-dung). Lỗi tạm thời chuyển [thử lại](#loi-chia-se).
- **Người nhận.** Từ kênh ngoài → [đang mở bài](#dang-mo-bai) → [chi tiết công khai](#dich-cong-khai). Nếu ảnh thiếu hoặc lỗi tạm thời, giữ [bản văn bản](#dich-khong-anh). Nếu URL ảnh trả `404`, đọc lại bài. `404` khi đọc bài chuyển [không khả dụng](#dich-khong-kha-dung), lỗi tạm thời chuyển [tải lại](#dich-tai-lai), còn URL sai hoặc `400` chuyển [liên kết không hợp lệ](#lien-ket-khong-hop-le).

<a name="chi-tiet-chia-se"></a>
## Chi tiết bài · Chia sẻ

![Chi tiết bài với nút Chia sẻ ở đầu màn](../../ui/uc-14/chi-tiet-chia-se.png)

SCR ID chưa cấp. Khách và thành viên có cùng thao tác **Chia sẻ**. Vị trí ở đầu màn giữ hành động nhận đồ của UC13 và chờ chủ sản phẩm duyệt. Khi hủy hoặc trở lại từ kênh ngoài, khôi phục cùng chi tiết và đường quay về Bảng tin hoặc Tìm bài đăng. [M1 và M3](uc-14-spec.md#luồng-chính) · [A1](uc-14-spec.md#luồng-thay-thế) · [SCN-UC14-01](uc-14-spec.md#scn-uc14-01)

<a name="dang-lay-lien-ket"></a>
## Chi tiết bài · Đang lấy liên kết

![Chi tiết với nhãn Đang lấy liên kết](../../ui/uc-14/dang-lay-lien-ket.png)

Dùng màn chi tiết đang hoạt động. Giữ đường quay lại trong lúc Core đọc bài. Kết quả hợp lệ mở bảng chia sẻ một lần. Nếu người dùng đã rời chi tiết, bỏ phản hồi. [M1–M2](uc-14-spec.md#luồng-chính) · [SCN-UC14-01](uc-14-spec.md#scn-uc14-01) · [SCN-UC14-04](uc-14-spec.md#scn-uc14-04)

<a name="bang-chia-se"></a>
## Bàn giao sang bảng chia sẻ hệ điều hành

![Bảng chia sẻ hệ thống minh họa các ứng dụng có thể nhận liên kết](../../ui/uc-14/bang-chia-se.png)

Bề mặt hệ điều hành, không có SCR ID của ứng dụng. Chỉ chuyển URL. Người dùng chọn một ứng dụng trong danh sách hệ điều hành cung cấp rồi tiếp tục chia sẻ tại đó. TikTok, Messenger và Gmail là ví dụ minh họa. Danh sách thực tế tùy thiết bị và các ứng dụng hỗ trợ nhận URL. Đóng bảng trả về chi tiết. [M3](uc-14-spec.md#luồng-chính) · [A1](uc-14-spec.md#luồng-thay-thế) · [SCN-UC14-01](uc-14-spec.md#scn-uc14-01)

<a name="nguon-khong-kha-dung"></a>
## Chi tiết bài · Không còn khả dụng

![Trạng thái không còn khả dụng dùng chung từ UC13](../../ui/uc-13/khong-kha-dung.png)

Tái sử dụng màn UC13, SCR ID chưa cấp. Khi Core trả `404` lúc lấy liên kết, bỏ nội dung chi tiết đã hiển thị và cho quay về điểm vào. [E1](uc-14-spec.md#luồng-ngoại-lệ) · [SCN-UC14-03](uc-14-spec.md#scn-uc14-03)

<a name="loi-chia-se"></a>
## Chi tiết bài · Chưa chia sẻ được liên kết

![Thông báo lỗi và nút Thử lại tại chi tiết](../../ui/uc-14/loi-chia-se.png)

Giữ chi tiết đang xem nếu đọc liên kết gặp lỗi tạm thời hoặc bảng chia sẻ không mở được. **Thử lại** lấy lại liên kết cho cùng bài. [E2](uc-14-spec.md#luồng-ngoại-lệ) · [SCN-UC14-04](uc-14-spec.md#scn-uc14-04)

<a name="dang-mo-bai"></a>
## Đích liên kết · Đang mở bài

![Đích liên kết hiển thị Đang mở bài và nút quay lại](../../ui/uc-14/dang-mo-bai.png)

Đích thử nghiệm chưa có SCR ID. Giữ cách rời đích của bề mặt triển khai. Chờ kết quả kiểm tra công khai mới dùng dữ liệu bài. [M4](uc-14-spec.md#luồng-chính) · [SCN-UC14-02](uc-14-spec.md#scn-uc14-02)

<a name="dich-cong-khai"></a>
## Đích liên kết · Chi tiết công khai

![Bài báo nhặt với ảnh, tiêu đề, nơi và thời điểm nhặt](../../ui/uc-14/dich-cong-khai.png)

Đề xuất hiện bốn nội dung theo UC13. Người nhận có thể rời đích bằng điều hướng của web hoặc app. Chủ sản phẩm cần duyệt bề mặt, nội dung, điều hướng và quy tắc xem trước nếu hỗ trợ. [M5](uc-14-spec.md#luồng-chính) · [SCN-UC14-02](uc-14-spec.md#scn-uc14-02)

<a name="dich-khong-anh"></a>
## Đích liên kết · Ảnh không hiển thị

![Chi tiết công khai ở dạng văn bản khi thiếu ảnh](../../ui/uc-14/dich-khong-anh.png)

Giữ tiêu đề, nơi và thời điểm nhặt khi bài đủ điều kiện công khai mà thiếu ảnh hoặc ảnh lỗi tạm thời. Khi URL ảnh trả `404`, dùng kết quả đọc lại bài để quyết định bố cục hiện hành. [A2](uc-14-spec.md#luồng-thay-thế) · [SCN-UC14-02](uc-14-spec.md#scn-uc14-02) · [SCN-UC14-03](uc-14-spec.md#scn-uc14-03)

<a name="dich-khong-kha-dung"></a>
## Đích liên kết · Bài không còn khả dụng

![Thông báo chung Bài không còn khả dụng](../../ui/uc-14/dich-khong-kha-dung.png)

Dùng cùng thông báo cho mọi `404` khi mở hoặc đọc lại bài. Bỏ nội dung bài khỏi màn. Cách rời đích và cách hiểu bước 20 của sơ đồ chờ chủ sản phẩm xác nhận. [E1](uc-14-spec.md#luồng-ngoại-lệ) · [SCN-UC14-03](uc-14-spec.md#scn-uc14-03)

<a name="dich-tai-lai"></a>
## Đích liên kết · Chưa mở được bài

![Thông báo lỗi tạm thời và nút Tải lại bài](../../ui/uc-14/dich-tai-lai.png)

Lỗi mạng hoặc `503` cho phép **Tải lại bài** với cùng ID hoặc rời đích. [E2](uc-14-spec.md#luồng-ngoại-lệ) · [SCN-UC14-04](uc-14-spec.md#scn-uc14-04)

<a name="lien-ket-khong-hop-le"></a>
## Đích liên kết · Liên kết không hợp lệ

![Thông báo Liên kết không hợp lệ](../../ui/uc-14/lien-ket-khong-hop-le.png)

Dùng khi không đọc được mã bài từ URL hoặc Core trả `400`. Người nhận có thể rời đích. [E3](uc-14-spec.md#luồng-ngoại-lệ) · [SCN-UC14-04](uc-14-spec.md#scn-uc14-04)
