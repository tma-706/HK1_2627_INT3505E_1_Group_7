# UC-13 · Giao diện chi tiết bài nhặt

**Giao diện 0.6 · Chờ duyệt · 08/12/2026** · [Đặc tả 0.6](uc-13-spec.md) · [Hướng dẫn UI 0.3, chờ duyệt](../../../design/ui-guidelines.md)

Các trạng thái UC13 dùng chung màn **Chi tiết bài**. SCR ID chưa được cấp. Nút quay lại có vùng chạm 48 × 48 và nhãn theo điểm vào. Các thông báo tải, lỗi và quyền có nhãn đọc được bằng trình đọc màn hình. Minh họa dùng dữ liệu mẫu và ảnh vật phẩm từ bản thử UC11, dựng trong [HTML cục bộ](../../ui/uc-13/preview.html) và xuất PNG bằng Chrome ở khung 390 × 820. Đây là hình thiết kế tĩnh. Đăng nhập dùng minh họa hiện có của UC02.

## Kịch bản giao diện

- **M1–M3.** Chọn thẻ từ UC11 hoặc UC12 → [đang tải](#dang-tai) → [chi tiết Bảng tin](#chi-tiet) hoặc [chi tiết Tìm bài đăng](#chi-tiet-tim-kiem). Các ảnh hợp lệ xếp dọc theo thứ tự. Khi không còn ảnh hiển thị, dùng [bố cục phục hồi](#khong-co-anh). Kết quả đến muộn bị bỏ khi ngữ cảnh đã đổi.
- **A1–A2 · Staging.** Khách chọn **Gửi yêu cầu nhận đồ**, [đăng nhập](#sau-dang-nhap), rồi quay về bài. Tác giả mở danh sách duyệt. Thành viên khác chọn **Gửi yêu cầu nhận đồ** để sang [màn UC15](../uc-15/uc-15-ui.md#dang-tai), nơi tải câu hỏi và kiểm điều kiện gửi. Các hình kiểm quyền dưới đây thuộc phương án 0.5. [Luồng hiện tại](uc-13-spec.md#luồng-thay-thế)
- **E1–E3.** Bài ngoài phạm vi → [không còn khả dụng](#khong-kha-dung). Lỗi đọc bài → [tải lại bài](#tai-lai). Lỗi riêng ở bước kiểm quyền → [thử lại kiểm quyền](#loi-kiem-quyen). Các trạng thái chi tiết đều giữ đường quay lại điểm vào.

<a name="chi-tiet"></a>
## Chi tiết từ Bảng tin

![Chi tiết Bảng tin với ảnh, tiêu đề, nơi và giờ nhặt](../../ui/uc-13/chi-tiet.png)

Bốn nội dung theo UC11 A4. Mũi tên về trang đầu Bảng tin. Nút **Yêu cầu nhận đồ** dẫn đến đăng nhập hoặc màn gửi UC15 trên staging. [M3](uc-13-spec.md#luồng-chính) · [SCN-UC13-01](uc-13-spec.md#scn-uc13-01)

<a name="chi-tiet-tim-kiem"></a>
## Chi tiết từ Tìm bài đăng

![Chi tiết Tìm bài đăng với ảnh, tiêu đề, nơi và giờ nhặt](../../ui/uc-13/chi-tiet-tim-kiem.png)

Dùng cùng bốn nội dung như khi mở từ Bảng tin. **Quay lại kết quả** khôi phục tiêu chí, kết quả và vị trí đọc. [M3](uc-13-spec.md#luồng-chính) · [SCN-UC13-01](uc-13-spec.md#scn-uc13-01)

<a name="khong-co-anh"></a>
## Ảnh không thể hiển thị

![Chi tiết Tìm bài đăng không có vùng ảnh](../../ui/uc-13/khong-co-anh.png)

Bài Found mới cần ít nhất một ảnh công khai. Nếu ảnh lỗi khi tải hoặc gặp dữ liệu cũ có `photos: []`, nội dung bắt đầu ở tiêu đề và giữ điều hướng. [M3, E2](uc-13-spec.md#luồng-ngoại-lệ) · [SCN-UC13-01](uc-13-spec.md#scn-uc13-01) · [SCN-UC13-02](uc-13-spec.md#scn-uc13-02)

<a name="dang-tai"></a>
## Đang tải chi tiết

![Màn Chi tiết bài đang tải](../../ui/uc-13/dang-tai.png)

Giữ nút quay lại. Trình đọc màn hình nhận nhãn **Đang tải chi tiết bài**. Cùng trạng thái khi đọc lần đầu, thử lại hoặc tải lại sau đăng nhập. [M1](uc-13-spec.md#luồng-chính) · [SCN-UC13-02](uc-13-spec.md#scn-uc13-02)

<a name="khong-kha-dung"></a>
## Bài không còn khả dụng

![Thông báo Bài không còn khả dụng](../../ui/uc-13/khong-kha-dung.png)

Dùng khi chi tiết trả `404`. Bỏ bản chi tiết cũ, giữ nút quay lại và dừng ý định nhận đồ nếu có. [E1](uc-13-spec.md#luồng-ngoại-lệ) · [SCN-UC13-02](uc-13-spec.md#scn-uc13-02)

<a name="tai-lai"></a>
## Tải chi tiết không thành công

![Thông báo lỗi đọc chi tiết và nút Tải lại bài](../../ui/uc-13/tai-lai.png)

Khi lỗi mạng hoặc `503`, **Tải lại bài** mở lượt đọc mới cho cùng ID. [E2](uc-13-spec.md#luồng-ngoại-lệ) · [SCN-UC13-02](uc-13-spec.md#scn-uc13-02)

<a name="sau-dang-nhap"></a>
## Đăng nhập để yêu cầu nhận đồ

![Màn đăng nhập UC02 mở từ chi tiết bài](../uc-02/ui/dang-nhap-tu-bai.svg)

Minh họa tái sử dụng từ UC02, SCR ID chưa được cấp. Mobile giữ ngữ cảnh bài và hành động khi chuyển màn. Hủy đăng nhập thì quay lại chi tiết. Sau đăng nhập thành công, quay về chi tiết và tải bài bằng phiên mới. [Bàn giao UC02](../uc-02/uc-02-ui.md#dang-nhap-tu-bai) · [A1](uc-13-spec.md#luồng-thay-thế) · [SCN-UC13-03](uc-13-spec.md#scn-uc13-03)

<a name="kiem-quyen"></a>
## Đang kiểm tra quyền nhận đồ

![Trạng thái đang kiểm tra quyền nhận đồ](../../ui/uc-13/kiem-quyen.png)

Nút quay lại vẫn hoạt động. Sau khi người dùng rời màn, kết quả đến muộn không mở biểu mẫu. [A2](uc-13-spec.md#luồng-thay-thế) · [SCN-UC13-03](uc-13-spec.md#scn-uc13-03)

<a name="tiep-tuc-uc15"></a>
## Bàn giao biểu mẫu UC15

![Biểu mẫu nhận đồ minh họa với câu hỏi mẫu và nút gửi đang tắt](../../ui/uc-13/tiep-tuc-uc15.png)

SCR ID chưa được cấp. Hình minh họa điểm đến cho thành viên đủ quyền. Người dùng tự điền và gửi yêu cầu trong UC15, hoặc quay về chi tiết mà không gửi. Nội dung biểu mẫu mẫu dùng để đối chiếu bàn giao, chờ thiết kế UC15. [A2](uc-13-spec.md#luồng-thay-thế) · [SCN-UC13-03](uc-13-spec.md#scn-uc13-03)

<a name="khong-du-quyen"></a>
## Thao tác chưa khả dụng

![Chi tiết công khai còn hiển thị với thông báo Thao tác chưa khả dụng](../../ui/uc-13/khong-du-quyen.png)

Giữ phiên bản chi tiết của điểm vào nếu bài vẫn công khai. Vùng hành động hiện thông báo và không hiển thị câu hỏi. [A2](uc-13-spec.md#luồng-thay-thế) · [SCN-UC13-03](uc-13-spec.md#scn-uc13-03)

<a name="loi-kiem-quyen"></a>
## Kiểm quyền bị gián đoạn

![Chi tiết với thông báo chưa kiểm tra được quyền và nút Thử lại](../../ui/uc-13/loi-kiem-quyen.png)

Giữ bản chi tiết đã đọc và đặt **Thử lại** trong vùng hành động. Thử lại gọi đúng bước kiểm quyền khi bài, phiên và ý định còn khớp. [E3](uc-13-spec.md#luồng-ngoại-lệ) · [SCN-UC13-03](uc-13-spec.md#scn-uc13-03)
