# UC08 · Giao diện Bài viết của tôi

**UI 0.3 · Chờ duyệt** · [Đặc tả UC08 0.4](uc-08-spec.md)

Phạm vi phê duyệt gồm luồng giao diện và 26 khung minh họa. [Ghi nhận phê duyệt](uc-08-spec.md#diem-cho-duyet)

Áp dụng [hướng dẫn Lost & Found UI 0.2 · Chờ duyệt](../../../design/ui-guidelines.md), blob `579a82cf46bafbfc40461766d27bae5c88c1ee13`. SCR-02 và SCR-03 tham chiếu SRS tại `f32e7c6e`. Màn chi tiết trong UC08 dùng neo theo mục đích vì chưa có SCR ID. Các khung SVG cục bộ kích thước 390 × 760 dùng dữ liệu mẫu và mẫu thành phần từ UC04. Figma cần xác thực lại. Minh họa tĩnh thể hiện bố cục và nội dung. Vùng an toàn, cỡ chữ động, cuộn, vùng chạm và trình đọc màn hình cần kiểm trên Mobile.

Bộ đếm **Chờ duyệt** chỉ hiện số mục tác giả có thể xét. Các mục **Đang chờ kết quả trao trả** vẫn xem được trong danh sách tương tác. Cách hiển thị hai trạng thái thuộc [thiết kế UC10](../uc-10/uc-10-ui.md#chon-nguoi).

## Kịch bản UX

- **Mở và đổi tab.** [Hồ sơ](#ho-so-mo-bai) → [Đang tải](#scr-03-dang-tai) → [Bài mất](#scr-03-bai-mat), [Bài nhặt](#scr-03-bai-nhat) hoặc [Tab rỗng](#scr-03-rong). Nếu tải trang đầu thất bại, [Thử lại](#scr-03-loi) trong tab hiện tại. Tên màn và hai tab trong phạm vi bài đăng thuộc [Q1](uc-08-spec.md#diem-cho-duyet).
- **Phân trang và làm mới.** Cuộn tới cuối khi còn cursor để [Tải thêm bài](#scr-03-tai-them) hoặc kéo xuống để [Làm mới](#scr-03-lam-moi). [Lỗi tải thêm](#scr-03-loi-tai-them) và [lỗi làm mới](#scr-03-loi-lam-moi) giữ các mục hiện hành và cho thử lại. [Cursor không hợp lệ](#cursor-khong-hop-le) đưa về cách tải lại trang đầu.
- **Chi tiết.** Chọn một bài → [Đang tải chi tiết](#chi-tiet-dang-tai) → [Đang tải lịch sử](#lich-su-dang-tai) → [Chi tiết có lịch sử](#chi-tiet-lich-su) hoặc [Lịch sử rỗng](#lich-su-rong). [Tải thêm lịch sử](#lich-su-tai-them) giữ chi tiết và các sự kiện đã hiện. [Lỗi chi tiết](#chi-tiet-loi) và [Lỗi lịch sử](#lich-su-loi) có thao tác phục hồi theo vùng. Nút quay lại đưa người dùng về tab đã chọn.
- **Quyền và phiên.** Bài ngoài quyền hoặc không tồn tại cùng vào [Bài viết không khả dụng](#bai-khong-kha-dung). Phiên thiếu quyền chức năng vào [Không thể truy cập](#khong-co-quyen). Phiên không còn hiệu lực vào [Đăng nhập lại](#phien-het-han) rồi chuyển sang [đăng nhập UC02](../uc-02/uc-02-ui.md#dang-nhap). Sau khi đăng nhập, trở về danh sách của phiên hiện hành.

## Minh họa

<a name="ho-so-mo-bai"></a>
### Mở bài viết từ Hồ sơ

![Mở bài viết từ Hồ sơ](ui/ho-so-mo-bai.svg)

**Màn** Hồ sơ · SCR-02 trong SRS · **Bước** M1. Chọn “Bài viết của tôi” để mở tab Bài mất. Điểm vào thuộc Q1. [SCN-UC08-01](uc-08-spec.md#scn-uc08-01)

<a name="scr-03-dang-tai"></a>
### Đang tải trang đầu

![Đang tải trang đầu](ui/scr-03-dang-tai.svg)

**Màn** SCR-03 · Bài viết của tôi · **Bước** M1, A1. Giữ tab đang chọn. Thành công chuyển sang danh sách có nội dung hoặc rỗng. [SCN-UC08-01](uc-08-spec.md#scn-uc08-01) · [SCN-UC08-08](uc-08-spec.md#scn-uc08-08)

<a name="scr-03-bai-mat"></a>
### Tab Bài mất

![Tab Bài mất](ui/scr-03-bai-mat.svg)

**Màn** SCR-03 · Bài viết của tôi · **Bước** M3, A1, A4. Hai trường trạng thái có nhãn riêng. Chọn một bài để xem chi tiết hoặc đổi sang Bài nhặt. [SCN-UC08-01](uc-08-spec.md#scn-uc08-01) · [SCN-UC08-02](uc-08-spec.md#scn-uc08-02) · [SCN-UC08-03](uc-08-spec.md#scn-uc08-03)

<a name="scr-03-bai-nhat"></a>
### Tab Bài nhặt

![Tab Bài nhặt](ui/scr-03-bai-nhat.svg)

**Màn** SCR-03 · Bài viết của tôi · **Bước** M3, A1, A4. Bài bị ẩn hoặc gỡ vẫn hiện với tác giả. Ví dụ có cả 1 và 0 yêu cầu nhận đồ chờ duyệt. [SCN-UC08-01](uc-08-spec.md#scn-uc08-01) · [SCN-UC08-02](uc-08-spec.md#scn-uc08-02) · [SCN-UC08-03](uc-08-spec.md#scn-uc08-03)

<a name="scr-03-rong"></a>
### Tab chưa có bài

![Tab chưa có bài](ui/scr-03-rong.svg)

**Màn** SCR-03 · Bài viết của tôi · **Bước** A1. Trang đầu rỗng. Tab Bài mất dùng nội dung tương ứng. Đổi tab hoặc kéo xuống để làm mới. [SCN-UC08-01](uc-08-spec.md#scn-uc08-01)

<a name="scr-03-tai-them"></a>
### Đang tải trang tiếp theo

![Đang tải trang tiếp theo](ui/scr-03-tai-them.svg)

**Màn** SCR-03 · Bài viết của tôi · **Bước** A2. Giữ các bài đã tải. Khi hết cursor, vùng tải thêm biến mất. [SCN-UC08-05](uc-08-spec.md#scn-uc08-05)

<a name="scr-03-lam-moi"></a>
### Đang làm mới danh sách

![Đang làm mới danh sách](ui/scr-03-lam-moi.svg)

**Màn** SCR-03 · Bài viết của tôi · **Bước** A2. Giữ dữ liệu của tab trong lúc tải. Trang đầu mới thay danh sách sau khi thành công. [SCN-UC08-05](uc-08-spec.md#scn-uc08-05) · [SCN-UC08-08](uc-08-spec.md#scn-uc08-08)

<a name="scr-03-loi"></a>
### Lỗi tải trang đầu

![Lỗi tải trang đầu](ui/scr-03-loi.svg)

**Màn** SCR-03 · Bài viết của tôi · **Bước** E4. Giữ tiêu đề và tab đang chọn. Thử lại tải trang đầu của tab đó. [SCN-UC08-07](uc-08-spec.md#scn-uc08-07)

<a name="scr-03-loi-tai-them"></a>
### Lỗi tải thêm bài

![Lỗi tải thêm bài](ui/scr-03-loi-tai-them.svg)

**Màn** SCR-03 · Bài viết của tôi · **Bước** E4. Giữ danh sách hiện có. Thử lại trang tiếp theo với cursor còn hợp lệ. [SCN-UC08-07](uc-08-spec.md#scn-uc08-07)

<a name="scr-03-loi-lam-moi"></a>
### Lỗi làm mới danh sách

![Lỗi làm mới danh sách](ui/scr-03-loi-lam-moi.svg)

**Màn** SCR-03 · Bài viết của tôi · **Bước** E4. Giữ danh sách hiện có. Thử lại lấy trang đầu của tab đang chọn. [SCN-UC08-07](uc-08-spec.md#scn-uc08-07)

<a name="cursor-khong-hop-le"></a>
### Tải lại sau lỗi cursor danh sách

![Tải lại sau lỗi cursor danh sách](ui/cursor-khong-hop-le.svg)

**Màn** SCR-03 · Bài viết của tôi · **Bước** E5. Tải lại từ trang đầu của đúng tab. [SCN-UC08-05](uc-08-spec.md#scn-uc08-05)

<a name="scr-03-khong-mo-duoc"></a>
### Không thể mở danh sách

![Không thể mở danh sách](ui/scr-03-khong-mo-duoc.svg)

**Màn** SCR-03 · Bài viết của tôi · **Bước** E5. Dùng khi truy vấn trang đầu bị từ chối. Quay lại Hồ sơ để mở bằng truy vấn mới. [SCN-UC08-07](uc-08-spec.md#scn-uc08-07)

<a name="chi-tiet-dang-tai"></a>
### Đang tải chi tiết

![Đang tải chi tiết](ui/chi-tiet-dang-tai.svg)

**Màn** Chi tiết bài viết · Chưa có SCR ID · **Bước** M4. Chờ kết quả của bài vừa chọn. Có thể quay lại danh sách. [SCN-UC08-04](uc-08-spec.md#scn-uc08-04) · [SCN-UC08-08](uc-08-spec.md#scn-uc08-08)

<a name="lich-su-dang-tai"></a>
### Chi tiết đã tải, lịch sử đang tải

![Chi tiết đã tải, lịch sử đang tải](ui/lich-su-dang-tai.svg)

**Màn** Chi tiết bài viết · Chưa có SCR ID · **Bước** M4. Chi tiết đã được phép hiển thị. Trang lịch sử đầu tiếp tục tải trong cùng màn. [SCN-UC08-04](uc-08-spec.md#scn-uc08-04)

<a name="chi-tiet-lich-su"></a>
### Chi tiết và lịch sử tương tác

![Chi tiết và lịch sử tương tác](ui/chi-tiet-lich-su.svg)

**Màn** Chi tiết bài viết · Chưa có SCR ID · **Bước** M5. Nhãn lịch sử lấy từ loại sự kiện và thời điểm. Quay lại giữ tab và vị trí cuộn trong phiên. [SCN-UC08-02](uc-08-spec.md#scn-uc08-02) · [SCN-UC08-03](uc-08-spec.md#scn-uc08-03) · [SCN-UC08-04](uc-08-spec.md#scn-uc08-04)

<a name="lich-su-rong"></a>
### Chưa có sự kiện tương tác

![Chưa có sự kiện tương tác](ui/lich-su-rong.svg)

**Màn** Chi tiết bài viết · Chưa có SCR ID · **Bước** A3. Trang đầu lịch sử rỗng. Tiêu đề, trạng thái và bộ đếm chi tiết vẫn hiển thị. [SCN-UC08-04](uc-08-spec.md#scn-uc08-04)

<a name="lich-su-tai-them"></a>
### Đang tải thêm lịch sử

![Đang tải thêm lịch sử](ui/lich-su-tai-them.svg)

**Màn** Chi tiết bài viết · Chưa có SCR ID · **Bước** A2. Giữ sự kiện đã hiển thị, nối trang tiếp sau khi có dữ liệu hợp lệ. [SCN-UC08-05](uc-08-spec.md#scn-uc08-05)

<a name="lich-su-loi"></a>
### Lỗi tải lịch sử

![Lỗi tải lịch sử](ui/lich-su-loi.svg)

**Màn** Chi tiết bài viết · Chưa có SCR ID · **Bước** E4. Giữ phần chi tiết và thử lại trang lịch sử đầu. [SCN-UC08-07](uc-08-spec.md#scn-uc08-07)

<a name="lich-su-loi-tai-them"></a>
### Lỗi tải thêm lịch sử

![Lỗi tải thêm lịch sử](ui/lich-su-loi-tai-them.svg)

**Màn** Chi tiết bài viết · Chưa có SCR ID · **Bước** E4. Giữ chi tiết và các sự kiện đã tải. Thử lại trang lịch sử tiếp theo. [SCN-UC08-07](uc-08-spec.md#scn-uc08-07)

<a name="lich-su-cursor-khong-hop-le"></a>
### Tải lại lịch sử sau lỗi cursor

![Tải lại lịch sử sau lỗi cursor](ui/lich-su-cursor-khong-hop-le.svg)

**Màn** Chi tiết bài viết · Chưa có SCR ID · **Bước** E5. Tải lại lịch sử từ trang đầu của đúng bài. Giữ chi tiết hiện có. [SCN-UC08-05](uc-08-spec.md#scn-uc08-05)

<a name="lich-su-khong-mo-duoc"></a>
### Không thể mở lịch sử

![Không thể mở lịch sử](ui/lich-su-khong-mo-duoc.svg)

**Màn** Chi tiết bài viết · Chưa có SCR ID · **Bước** E5. Dùng khi truy vấn lịch sử trang đầu bị từ chối. Giữ chi tiết và tải lại lịch sử bằng truy vấn mới. [SCN-UC08-07](uc-08-spec.md#scn-uc08-07)

<a name="chi-tiet-loi"></a>
### Lỗi tải chi tiết

![Lỗi tải chi tiết](ui/chi-tiet-loi.svg)

**Màn** Chi tiết bài viết · Chưa có SCR ID · **Bước** E4. Thử lại khi lỗi mạng hoặc dịch vụ. Mũi tên quay lại về danh sách. [SCN-UC08-07](uc-08-spec.md#scn-uc08-07)

<a name="chi-tiet-khong-mo-duoc"></a>
### Không thể mở chi tiết

![Không thể mở chi tiết](ui/chi-tiet-khong-mo-duoc.svg)

**Màn** Chi tiết bài viết · Chưa có SCR ID · **Bước** E5. Dùng khi tham số chi tiết bị từ chối. Về danh sách để chọn lại bài. [SCN-UC08-07](uc-08-spec.md#scn-uc08-07)

<a name="bai-khong-kha-dung"></a>
### Bài viết không khả dụng

![Bài viết không khả dụng](ui/bai-khong-kha-dung.svg)

**Màn** Chi tiết bài viết · Chưa có SCR ID · **Bước** E3. Dùng cùng nội dung cho bài ngoài quyền và ID không tồn tại. Nút Về danh sách tải lại tab đang xem. [SCN-UC08-06](uc-08-spec.md#scn-uc08-06)

<a name="khong-co-quyen"></a>
### Không thể truy cập

![Không thể truy cập](ui/khong-co-quyen.svg)

**Màn** SCR-03 hoặc chi tiết bài · **Bước** E2. Dùng thông báo chung cho thiếu quyền chức năng. Quay về màn trước đủ quyền. [SCN-UC08-06](uc-08-spec.md#scn-uc08-06)

<a name="phien-het-han"></a>
### Phiên không còn hiệu lực

![Phiên không còn hiệu lực](ui/phien-het-han.svg)

**Màn** SCR-03 hoặc chi tiết bài · **Bước** E1. Xóa nội dung của phiên cũ. Nút Đăng nhập chuyển sang UC02, sau đó tải lại cho phiên hiện hành. [SCN-UC08-06](uc-08-spec.md#scn-uc08-06) · [SCN-UC08-08](uc-08-spec.md#scn-uc08-08)


<a name="chi-tiet-vi-tri-rieng"></a>
## Chi tiết · Vị trí riêng

**Màn** Chi tiết bài viết · Chưa có SCR ID · **Bước** A5, E6. Sau khi chi tiết mở thành công, “Xem vị trí riêng” mở một vùng trong cùng màn và tải theo yêu cầu. Hiện trạng thái chờ trong vùng đó. Found hiện vĩ độ và kinh độ của điểm; Lost hiện vĩ độ và kinh độ của tâm cùng bán kính theo mét. Bài lịch sử thiếu tọa độ hiện “Bài này chưa có vị trí đã xác nhận”. Khi lỗi tạm thời, cho thử lại trong vùng và giữ phần chi tiết, lịch sử. Với lỗi quyền hoặc phiên, dùng các trạng thái E1–E3 hiện có. Đóng vùng vị trí hoặc rời bài sẽ xóa dữ liệu của vùng. [SCN-UC08-10](uc-08-spec.md#scn-uc08-10) · [GEO v1](../../../core-api/geo.md)

![Các trạng thái của vùng vị trí riêng](ui/chi-tiet-vi-tri-rieng.svg)

Minh họa cục bộ phần bổ sung 0.2 dùng dữ liệu tổng hợp và kiểu trình bày của màn chi tiết hiện có. Các khung 0.1 đã duyệt vẫn là nguồn cho phần chi tiết và lịch sử. Cần kiểm cuộn, cỡ chữ động và trình đọc màn hình trên Mobile. [Hồ sơ phê duyệt 0.1](../../runs/uc-08-0.1/approval.md)

## Hiển thị giờ Lost

Danh sách dùng mốc đầu để giữ thẻ gọn. Chi tiết hiện cả hai mốc khi `occurredUntil` có giá trị. Với bài cũ giữ hiển thị một mốc. Bộ hình hiện tại dùng UI 0.2. [Hướng dẫn UI 0.3](../../../design/ui-guidelines.md)
