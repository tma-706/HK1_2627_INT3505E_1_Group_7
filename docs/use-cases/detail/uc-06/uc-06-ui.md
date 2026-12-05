# UC-06 · Giao diện đăng bài báo nhặt

**Giao diện 0.4 · Chờ duyệt** · [Đặc tả UC-06 0.4](uc-06-spec.md) · 03/12/2026

Áp dụng [hướng dẫn Lost & Found UI 0.2 · Chờ duyệt](../../../design/ui-guidelines.md), blob `579a82cf46bafbfc40461766d27bae5c88c1ee13`. Minh họa SVG cục bộ 390 × 760 dùng màu và chữ của dự án, [ảnh ví mẫu từ UC11](../uc-11/ui/vat-pham.webp) và sơ đồ khuôn viên tổng hợp. Các màn mới chưa có SCR ID được xác nhận. Neo ASCII dưới đây định danh từng trạng thái. [Điểm chờ duyệt](uc-06-spec.md#diem-cho-duyet)

## Kịch bản UX

| Màn hoặc điểm chuyển | Trạng thái và cách đi tiếp |
| --- | --- |
| Điểm vào và biểu mẫu | Từ [Bảng tin thành viên](../uc-11/uc-11-ui.md#bang-tin-thanh-vien) chọn **Đăng bài**, rồi [Báo nhặt](#chon-bao-nhat). Điền [Thông tin](#thong-tin) rồi cuộn tới [vị trí, ảnh và ghi chú](#vi-tri-va-anh). Trường cần sửa có [lỗi và lời hướng dẫn](#can-sua-thong-tin). **Lưu nháp** cho thấy [đang lưu](#luu-nhap), [đã lưu](#nhap-da-luu) hoặc [lưu gián đoạn](#gian-doan). |
| Thời gian và bảo quản | Trình chọn ngày giờ hệ thống đưa giá trị trở lại sau xác nhận. Hai lựa chọn bảo quản là **Đang giữ** và **Đã gửi cơ quan chức năng**. Đóng các vùng chọn sẽ giữ giá trị trước đó. |
| Điểm nhặt | [Đặt ghim và xác nhận](#chon-diem) để quay lại biểu mẫu. Khi GPS bị từ chối, chậm hoặc ngoài vùng thì [chọn tay](#vi-tri-gian-doan). Khi nền lỗi, vùng bản đồ hiện **Thử tải lại bản đồ** và giữ ghim đã xác nhận nếu có. Chạm ngoài vùng hiện hướng dẫn chọn điểm trong khuôn viên. |
| Ảnh | [Chọn ảnh](#chon-anh) chuyển sang trình chọn hệ thống. Khi quay lại, [theo dõi xử lý](#anh-dang-xu-ly) và có thể đi tiếp tới câu hỏi. Nếu lỗi, [chọn lại hoặc bỏ ảnh](#anh-can-sua). Xem trước hiển thị tất cả bản ảnh `ready` theo thứ tự đã chọn. Nháp có thể thiếu ảnh. Nút **Đăng bài** chỉ bật khi có ít nhất một ảnh đã xử lý và các điều kiện khác đạt. |
| Câu hỏi | [Đặt câu hỏi](#cau-hoi) rồi chọn **Xem trước**. [Câu hỏi sai](#cau-hoi-can-sua) có lỗi bên dưới. Từ cảnh báo về sửa, Mobile đưa tiêu điểm tới câu liên quan và tải lại bản xem trước sau khi lưu. |
| Xem trước | [Đang kiểm](#kiem-tra-ban-xem) cho tới khi có kết quả cho dữ liệu hiện hành. Tác giả có thể [che văn bản thủ công](#che-van-ban) và xem dữ liệu gốc trong luồng riêng. Khi thiếu điều kiện thì hiện [Chưa thể đăng](#xem-truoc-bi-chan). Khi đủ điều kiện thì hiện [đã kiểm](#xem-truoc) hoặc [cảnh báo tư vấn](#xem-truoc-canh-bao). |
| Xuất bản | **Đăng bài** → [Đang đăng](#dang-dang) → [Đã đăng](#da-dang) khi đã xác nhận kết quả. **Xem bài của tôi** mở chi tiết UC08. **Về bảng tin** mở UC11. Nếu mất phản hồi, [đối chiếu kết quả](#chua-ro-ket-qua) qua bài chính chủ. |
| Phiên và gián đoạn | [Phiên hết hiệu lực](#phien-va-quyen) dẫn sang [đăng nhập UC02](../uc-02/uc-02-ui.md#dang-nhap). Thiếu quyền hoặc tài nguyên không khả dụng chỉ cho quay lại. Lỗi lưu nháp hoặc xem trước có [thông báo và cách phục hồi](#gian-doan). |

**Quy tắc hiển thị.** Thẻ bài công khai và thông báo riêng cho tác giả nằm ở hai vùng riêng. Cảnh báo câu hỏi dễ ghi rõ câu và nguồn công khai, với **Sửa câu hỏi** và **Đăng bài**. Thông báo chặn nêu phần cần chỉnh và khóa nút đăng. Icon đi kèm nhãn chữ. Nghiệm thu thiết bị thật cần kiểm vùng chạm, bàn phím, cỡ chữ động, safe area, trình đọc màn hình và luồng qua màn hệ thống.

## Minh họa

<a name="chon-bao-nhat"></a>
### Chọn loại bài đăng

![Chọn loại bài đăng](ui/chon-bao-nhat.svg)

**Màn cha** Đăng bài · **Bước hoặc nhánh** M1. **Báo nhặt** mở biểu mẫu Found. **Báo mất** chuyển sang UC05. [SCN-UC06-01](uc-06-spec.md#scn-uc06-01)

<a name="thong-tin"></a>
### Nhập thông tin đồ nhặt

![Nhập thông tin đồ nhặt](ui/thong-tin.svg)

**Màn cha** Thông tin · **Bước hoặc nhánh** M1–M2. Chọn thời gian và cách bảo quản. Cuộn tiếp đến vị trí và ảnh. [SCN-UC06-01](uc-06-spec.md#scn-uc06-01)

<a name="can-sua-thong-tin"></a>
### Thông tin cần sửa

![Thông tin cần sửa](ui/can-sua-thong-tin.svg)

**Màn cha** Thông tin · **Bước hoặc nhánh** E1. Hình minh họa tiêu đề còn trống. Giữ các giá trị còn lại và đưa tiêu điểm đến trường cần sửa. [SCN-UC06-01](uc-06-spec.md#scn-uc06-01)

<a name="vi-tri-va-anh"></a>
### Vị trí, ảnh và ghi chú riêng

![Vị trí, ảnh và ghi chú riêng](ui/vi-tri-va-anh.svg)

**Màn cha** Thông tin · **Bước hoặc nhánh** M1–M3, A2. Ghi chú có nhãn **Chỉ bạn có thể xem**. Ảnh có thể gỡ theo từng mục. [SCN-UC06-02](uc-06-spec.md#scn-uc06-02) · [SCN-UC06-03](uc-06-spec.md#scn-uc06-03) · [SCN-UC06-08](uc-06-spec.md#scn-uc06-08)

<a name="chon-diem"></a>
### Chọn điểm nhặt

![Chọn điểm nhặt](ui/chon-diem.svg)

**Màn cha** Chọn điểm nhặt · **Bước hoặc nhánh** M2. Ghim được đưa về biểu mẫu sau xác nhận. GPS dời camera. Core kiểm vùng khi ghi. [SCN-UC06-02](uc-06-spec.md#scn-uc06-02)

<a name="vi-tri-gian-doan"></a>
### GPS gián đoạn

![GPS gián đoạn](ui/vi-tri-gian-doan.svg)

**Màn cha** Chọn điểm nhặt · **Bước hoặc nhánh** A5. Khi có nền bản đồ, tiếp tục đặt ghim bằng tay. Nếu nền gián đoạn, thử lại hoặc quay về biểu mẫu với lựa chọn đã xác nhận. [SCN-UC06-02](uc-06-spec.md#scn-uc06-02)

<a name="luu-nhap"></a>
### Đang lưu nháp

![Đang lưu nháp](ui/luu-nhap.svg)

**Màn cha** Thông tin · **Bước hoặc nhánh** M2. Mobile chặn gửi lặp khi đang chờ. Khi lưu bằng **Tiếp tục**, phản hồi thành công dẫn tới Xác minh. [SCN-UC06-01](uc-06-spec.md#scn-uc06-01)

<a name="nhap-da-luu"></a>
### Đã lưu nháp

![Đã lưu nháp](ui/nhap-da-luu.svg)

**Màn cha** Thông tin · **Bước hoặc nhánh** A1. Đã nhận định danh hoặc xác nhận cập nhật nháp. Có thể bổ sung vị trí và câu hỏi trong ngữ cảnh nháp hiện hành. [SCN-UC06-01](uc-06-spec.md#scn-uc06-01) · [SCN-UC06-02](uc-06-spec.md#scn-uc06-02)

<a name="chon-anh"></a>
### Chọn ảnh từ thiết bị

![Chọn ảnh từ thiết bị](ui/chon-anh.svg)

**Màn cha** Trình chọn ảnh hệ thống · **Bước hoặc nhánh** M3, A2. Hình minh họa điểm chuyển. Sau khi chọn hoặc hủy, trở lại nháp đang chỉnh. [SCN-UC06-03](uc-06-spec.md#scn-uc06-03)

<a name="anh-dang-xu-ly"></a>
### Ảnh đang xử lý

![Ảnh đang xử lý](ui/anh-dang-xu-ly.svg)

**Màn cha** Thông tin · **Bước hoặc nhánh** M3. Theo dõi lượt upload của từng ảnh. Phản hồi `202` xác nhận đã tiếp nhận xử lý. Khi `ready`, ảnh có thể dùng trong xem trước. [SCN-UC06-03](uc-06-spec.md#scn-uc06-03)

<a name="anh-can-sua"></a>
### Ảnh cần xử lý lại

![Ảnh cần xử lý lại](ui/anh-can-sua.svg)

**Màn cha** Thông tin · **Bước hoặc nhánh** E2. Ví dụ tệp lớn hơn 10 MB. Khi sai định dạng, hết hạn hoặc xử lý thất bại, vùng lỗi nêu lý do và cho chọn lại hoặc bỏ ảnh. [SCN-UC06-03](uc-06-spec.md#scn-uc06-03)

<a name="cau-hoi"></a>
### Đặt câu hỏi xác minh

![Đặt câu hỏi xác minh](ui/cau-hoi.svg)

**Màn cha** Xác minh · **Bước hoặc nhánh** M4, A3. Nhập 1–3 câu. **Xem trước** lưu danh sách câu hỏi hiện hành. Khi mở từ cảnh báo, đưa tiêu điểm đến câu cần sửa. [SCN-UC06-04](uc-06-spec.md#scn-uc06-04) · [SCN-UC06-05](uc-06-spec.md#scn-uc06-05)

<a name="cau-hoi-can-sua"></a>
### Câu hỏi cần sửa

![Câu hỏi cần sửa](ui/cau-hoi-can-sua.svg)

**Màn cha** Xác minh · **Bước hoặc nhánh** E1, E3. Hình minh họa câu hỏi còn trống. Nếu sai số lượng thì hiện hướng dẫn cạnh danh sách. Giữ các câu còn lại. [SCN-UC06-04](uc-06-spec.md#scn-uc06-04)

<a name="kiem-tra-ban-xem"></a>
### Đang chuẩn bị bản xem trước

![Đang chuẩn bị bản xem trước](ui/kiem-tra-ban-xem.svg)

**Màn cha** Xem trước · **Bước hoặc nhánh** M5. Core chuẩn bị bản che văn bản. Mobile đợi các bản ảnh đã chuẩn hóa và tải cảnh báo cho bản hiện hành khi đủ điều kiện. [SCN-UC06-05](uc-06-spec.md#scn-uc06-05) · [SCN-UC06-11](uc-06-spec.md#scn-uc06-11)

<a name="che-van-ban"></a>
### Che văn bản thủ công

![Che văn bản thủ công](ui/che-van-ban.svg)

**Màn cha** Xem trước · **Bước hoặc nhánh** A4. Chỉnh bản công khai. **Xem nội dung gốc** gọi operation chính chủ. Đóng vùng đó để trở lại bộ chỉnh hiện hành. **Lưu bản che** yêu cầu Core kiểm lại. [SCN-UC06-06](uc-06-spec.md#scn-uc06-06) · [SCN-UC06-08](uc-06-spec.md#scn-uc06-08)

<a name="xem-truoc-bi-chan"></a>
### Chưa thể đăng

![Chưa thể đăng](ui/xem-truoc-bi-chan.svg)

**Màn cha** Xem trước · **Bước hoặc nhánh** E3. Chọn tác vụ ứng với lý do chặn. Nếu lỗi ở vị trí hoặc câu hỏi, nút sửa dẫn về đúng bước. [SCN-UC06-04](uc-06-spec.md#scn-uc06-04) · [SCN-UC06-06](uc-06-spec.md#scn-uc06-06)

<a name="xem-truoc"></a>
### Bản xem trước đã kiểm

![Bản xem trước đã kiểm](ui/xem-truoc.svg)

**Màn cha** Xem trước · **Bước hoặc nhánh** M5–M6. Ảnh xếp dọc theo thứ tự đã chọn. Cuộn để xem toàn bộ ảnh cùng thông tin sẽ công khai. Minh họa dùng nháp một ảnh. Có thể quay lại sửa hoặc đăng. [SCN-UC06-05](uc-06-spec.md#scn-uc06-05)

<a name="xem-truoc-canh-bao"></a>
### Xem trước có cảnh báo câu hỏi dễ

![Xem trước có cảnh báo câu hỏi dễ](ui/xem-truoc-canh-bao.svg)

**Màn cha** Xem trước · **Bước hoặc nhánh** A3. Ảnh và mô tả cho thấy màu ví. **Sửa câu hỏi** quay lại Xác minh. **Đăng bài** vẫn khả dụng khi đủ điều kiện. [SCN-UC06-05](uc-06-spec.md#scn-uc06-05)

<a name="dang-dang"></a>
### Đang đăng

![Đang đăng](ui/dang-dang.svg)

**Màn cha** Xem trước · **Bước hoặc nhánh** M6. Giữ bản xem trước đã xác nhận và khóa nút gửi lặp. [SCN-UC06-07](uc-06-spec.md#scn-uc06-07)

<a name="da-dang"></a>
### Đã đăng bài

![Đã đăng bài](ui/da-dang.svg)

**Màn cha** Kết quả đăng · **Bước hoặc nhánh** M6. Thấy hai trạng thái của bài đã xác nhận. Có thể mở chi tiết chính chủ hoặc trở về Bảng tin. [SCN-UC06-07](uc-06-spec.md#scn-uc06-07)

<a name="phien-va-quyen"></a>
### Phiên hết hiệu lực hoặc thiếu quyền

![Phiên hết hiệu lực hoặc thiếu quyền](ui/phien-va-quyen.svg)

**Màn cha** Bước đang mở · **Bước hoặc nhánh** E4. Hình minh họa `401`. Với `403`, hiện thao tác hiện không được phép. Với `404`, hiện tài nguyên không khả dụng. Hai trường hợp sau quay lại bước trước và xóa dữ liệu đã mất quyền. [SCN-UC06-08](uc-06-spec.md#scn-uc06-08)

<a name="gian-doan"></a>
### Lưu hoặc tải dữ liệu bị gián đoạn

![Lưu hoặc tải dữ liệu bị gián đoạn](ui/gian-doan.svg)

**Màn cha** Bước đang mở · **Bước hoặc nhánh** E5. Hình minh họa lỗi lúc lưu nháp. Đọc trước nếu biết định danh. Khi chưa biết định danh, giữ dữ liệu nhập và báo chưa rõ kết quả theo Q3. [SCN-UC06-09](uc-06-spec.md#scn-uc06-09)

<a name="chua-ro-ket-qua"></a>
### Chưa rõ kết quả đăng

![Chưa rõ kết quả đăng](ui/chua-ro-ket-qua.svg)

**Màn cha** Kết quả đăng · **Bước hoặc nhánh** E6. Nếu chưa có định danh bài, mở tab **Bài nhặt** trong UC08 để đối chiếu thủ công. Nếu có định danh đã xác nhận, mở chi tiết chính chủ. [SCN-UC06-10](uc-06-spec.md#scn-uc06-10)

## Bổ sung cho Địa điểm hiển thị

Trong [Thông tin](#thong-tin), đặt nhãn tùy chọn gần thông tin khu vực và báo lỗi ngay tại trường. Trong [bản xem trước](#xem-truoc), hiện nhãn đã xử lý, và cho sửa ngay ở [Che văn bản thủ công](#che-van-ban). Nếu bỏ nhãn, dùng tên khu vực. Ghim chính xác và ghi chú riêng giữ trong phần tác giả. Bộ hình hiện tại dùng UI 0.2 và chưa minh họa trường nhãn. [Hướng dẫn 0.3](../../../design/ui-guidelines.md) · [SCN-UC06-13](uc-06-spec.md#scn-uc06-13)
