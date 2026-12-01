# UC04 · Giao diện quản lý hồ sơ cá nhân

**UI 0.2 · Chờ duyệt** · [Đặc tả UC04 0.1](uc-04-spec.md)

Bản 0.2 ngày 29/11/2026 bo góc biểu tượng Bảng tin và Đăng bài, đồng thời căn dấu cộng vào giữa khung Đăng bài trên sáu hình có thanh điều hướng.

Áp dụng [hướng dẫn Lost & Found UI 0.2 · Chờ duyệt](../../../design/ui-guidelines.md). Chưa tìm thấy SCR ID trong nguồn hiện hành. Các hình ghi màn cha và dùng neo theo mục đích. Khung SVG 390 × 760 được dựng tại repo, dùng dữ liệu mẫu và bố cục mobile một cột. Trình chọn ảnh và hộp thư minh họa điểm chuyển giao sang ứng dụng hệ thống. Cần kiểm bàn phím, cỡ chữ động, vùng an toàn, trình đọc màn hình và trải nghiệm trên thiết bị thật.

## Kịch bản UX

- **Điểm vào.** [Bảng tin](#vao-ho-so) → [Đang tải hồ sơ](#ho-so-dang-tai) → [Hồ sơ của tôi](#ho-so). Gián đoạn thì [Tải hồ sơ gián đoạn](#ho-so-tai-loi) rồi tải lại. Vị trí tab Hồ sơ thuộc Q1.
- **Lưu hồ sơ.** [Chỉnh sửa hồ sơ](#chinh-sua) → [Chọn ảnh từ thiết bị](#chon-anh) → [Chuẩn bị ảnh đại diện](#anh-dang-xu-ly) → [Ảnh sẵn sàng lưu](#anh-san-sang) → [Đang lưu hồ sơ](#ho-so-dang-luu) → [Hồ sơ đã cập nhật](#ho-so-da-luu). Sửa tên đơn lẻ đi thẳng từ biểu mẫu tới đang lưu. Lỗi tên hoặc ảnh đưa người dùng về đúng trường hoặc thao tác sửa. Xác nhận hủy đưa về hồ sơ hoặc giữ biểu mẫu. Thay ảnh trước khi gửi chỉ theo dõi lượt mới.
- **Đổi mật khẩu.** [Đổi mật khẩu](#doi-mat-khau) → [Đang đổi mật khẩu](#mat-khau-dang-doi) → [Mật khẩu đã được đổi](#mat-khau-da-doi) → [Email bảo mật sau đổi mật khẩu](#email-bao-mat). Hộp thư là đích ngoài Mobile. Khi gặp lỗi tại trường, quay lại biểu mẫu. Khi khóa tạm, có thể về hồ sơ để sửa tên hoặc ảnh. Nội dung thư thuộc Q2.
- **Phục hồi.** Có trạng thái riêng cho phiên hết hiệu lực, thiếu quyền, lỗi xác định và kết quả ghi chưa rõ. Dùng [đăng nhập UC02](../uc-02/uc-02-ui.md#dang-nhap) khi cần xác thực lại. Mobile đọc hồ sơ trước khi gửi lại PATCH sau mất phản hồi.
- **Ngữ cảnh công khai.** [Tác giả trên bài công khai](#tac-gia-cong-khai) minh họa vùng tác giả. [Tra cứu Admin](uc-04-spec.md#scn-uc04-01) thuộc thiết kế UC27. [Điểm chờ duyệt](uc-04-spec.md#diem-cho-duyet)

## Minh họa

<a name="vao-ho-so"></a>
### Mở hồ sơ từ bảng tin

![Mở hồ sơ từ bảng tin](ui/vao-ho-so.svg)

**Màn cha** Bảng tin · **Bước** H1. Thanh điều hướng minh họa điểm vào đề xuất theo Q1. Chọn Hồ sơ để bắt đầu tải dữ liệu chính chủ. [SCN‑UC04‑01](uc-04-spec.md#scn-uc04-01).

<a name="ho-so-dang-tai"></a>
### Đang tải hồ sơ

![Đang tải hồ sơ](ui/ho-so-dang-tai.svg)

**Màn cha** Hồ sơ · **Bước** H1. Sau khi chọn tab Hồ sơ, giữ thanh điều hướng và hiện đang tải. `200` vào hồ sơ, gián đoạn vào tải lỗi. [SCN‑UC04‑01](uc-04-spec.md#scn-uc04-01).

<a name="ho-so"></a>
### Hồ sơ của tôi

![Hồ sơ của tôi](ui/ho-so.svg)

**Màn cha** Hồ sơ · **Bước** H2, A1. Email chỉ đọc. Chọn Chỉnh sửa hồ sơ hoặc Đổi mật khẩu để tiếp tục. [SCN‑UC04‑01](uc-04-spec.md#scn-uc04-01).

<a name="ho-so-tai-loi"></a>
### Tải hồ sơ gián đoạn

![Tải hồ sơ gián đoạn](ui/ho-so-tai-loi.svg)

**Màn cha** Hồ sơ · **Bước** E5. Thử lại gọi GET trong ngữ cảnh phiên hiện hành. Có thể quay về bảng tin qua thanh điều hướng. [SCN‑UC04‑09](uc-04-spec.md#scn-uc04-09).

<a name="chinh-sua"></a>
### Chỉnh sửa hồ sơ

![Chỉnh sửa hồ sơ](ui/chinh-sua.svg)

**Màn cha** Chỉnh sửa hồ sơ · **Bước** C1. Sửa tên, chọn ảnh hoặc lưu bản nháp. Quay lại khi có thay đổi mở hộp xác nhận. [SCN‑UC04‑02](uc-04-spec.md#scn-uc04-02).

<a name="chon-anh"></a>
### Chọn ảnh từ thiết bị

![Chọn ảnh từ thiết bị](ui/chon-anh.svg)

**Màn cha** Trình chọn ảnh hệ thống · **Bước** C1. Chọn một ảnh rồi trở lại biểu mẫu. Đóng trình chọn giữ bản nháp cũ. Đây là điểm bàn giao cho trình chọn hệ thống. [SCN‑UC04‑04](uc-04-spec.md#scn-uc04-04).

<a name="anh-dang-xu-ly"></a>
### Chuẩn bị ảnh đại diện

![Chuẩn bị ảnh đại diện](ui/anh-dang-xu-ly.svg)

**Màn cha** Chỉnh sửa hồ sơ · **Bước** C2. Hiện ảnh đã chọn và trạng thái đang xử lý. Có thể chọn ảnh khác trước khi bấm Lưu. Lượt cũ hết hiệu lực đối với biểu mẫu. [SCN‑UC04‑03](uc-04-spec.md#scn-uc04-03).

<a name="anh-san-sang"></a>
### Ảnh sẵn sàng lưu

![Ảnh sẵn sàng lưu](ui/anh-san-sang.svg)

**Màn cha** Chỉnh sửa hồ sơ · **Bước** C2–C3. Upload đã `ready`. Nếu chưa bấm Lưu, Mobile tiếp tục hiển thị bản nháp và chờ người dùng xác nhận. [SCN‑UC04‑03](uc-04-spec.md#scn-uc04-03).

<a name="ho-so-dang-luu"></a>
### Đang lưu hồ sơ

![Đang lưu hồ sơ](ui/ho-so-dang-luu.svg)

**Màn cha** Chỉnh sửa hồ sơ · **Bước** C3. Chặn gửi lặp. Nếu upload chưa ready, trạng thái chờ bao gồm phần xử lý còn lại. Chỉ gửi một PATCH khi đủ điều kiện. [SCN‑UC04‑10](uc-04-spec.md#scn-uc04-10).

<a name="ho-so-da-luu"></a>
### Hồ sơ đã cập nhật

![Hồ sơ đã cập nhật](ui/ho-so-da-luu.svg)

**Màn cha** Hồ sơ · **Bước** C4. Sau `200`, trở về hồ sơ với tên và ảnh từ phản hồi. [SCN‑UC04‑03](uc-04-spec.md#scn-uc04-03).

<a name="ten-khong-hop-le"></a>
### Tên hiển thị cần sửa

![Tên hiển thị cần sửa](ui/ten-khong-hop-le.svg)

**Màn cha** Chỉnh sửa hồ sơ · **Bước** E1. Hiện lý do ở trường tên và giữ bản nháp. Minh họa một lý do trong số các lỗi được hợp đồng quy định. [SCN‑UC04‑02](uc-04-spec.md#scn-uc04-02).

<a name="anh-khong-hop-le"></a>
### Ảnh đại diện cần chọn lại

![Ảnh đại diện cần chọn lại](ui/anh-khong-hop-le.svg)

**Màn cha** Chỉnh sửa hồ sơ · **Bước** E1. Hiện lý do ảnh lỗi gần phần chọn ảnh. Giữ tên đang sửa và cho chọn tệp khác trước khi lưu. [SCN‑UC04‑03](uc-04-spec.md#scn-uc04-03).

<a name="huy-chinh-sua"></a>
### Xác nhận bỏ thay đổi

![Xác nhận bỏ thay đổi](ui/huy-chinh-sua.svg)

**Màn cha** Hồ sơ hoặc đổi mật khẩu · **Bước** A1. Hộp thoại dùng khi quay lại với bản nháp chưa gửi. Tiếp tục sửa giữ bản nháp. Bỏ thay đổi đưa về hồ sơ. [SCN‑UC04‑04](uc-04-spec.md#scn-uc04-04).

<a name="ho-so-thu-lai"></a>
### Có thể thử lưu lại hồ sơ

![Có thể thử lưu lại hồ sơ](ui/ho-so-thu-lai.svg)

**Màn cha** Chỉnh sửa hồ sơ · **Bước** E5. Dùng khi yêu cầu chưa gửi hoặc Core xác nhận lưu thất bại. Giữ bản nháp và cho thử lại. [SCN‑UC04‑09](uc-04-spec.md#scn-uc04-09).

<a name="ho-so-chua-ro"></a>
### Chưa biết hồ sơ đã được lưu

![Chưa biết hồ sơ đã được lưu](ui/ho-so-chua-ro.svg)

**Màn cha** Chỉnh sửa hồ sơ · **Bước** E5. Kiểm tra hồ sơ gọi GET và hiển thị dữ liệu hiện tại. Giữ bản nháp để người dùng quyết định gửi lại nếu cần. [SCN‑UC04‑05](uc-04-spec.md#scn-uc04-05).

<a name="doi-mat-khau"></a>
### Đổi mật khẩu

![Đổi mật khẩu](ui/doi-mat-khau.svg)

**Màn cha** Đổi mật khẩu · **Bước** P1. Ba trường nhập được che. Chỉ gửi mật khẩu hiện tại và mới khi xác nhận khớp. [SCN‑UC04‑06](uc-04-spec.md#scn-uc04-06).

<a name="mat-khau-dang-doi"></a>
### Đang đổi mật khẩu

![Đang đổi mật khẩu](ui/mat-khau-dang-doi.svg)

**Màn cha** Đổi mật khẩu · **Bước** P1. Giữ bố cục và chặn gửi lặp trong lúc chờ Core. [SCN‑UC04‑06](uc-04-spec.md#scn-uc04-06).

<a name="xac-nhan-khong-khop"></a>
### Xác nhận mật khẩu không khớp

![Xác nhận mật khẩu không khớp](ui/xac-nhan-khong-khop.svg)

**Màn cha** Đổi mật khẩu · **Bước** E2. Lỗi tại trường xác nhận, cho sửa tại chỗ. [SCN‑UC04‑06](uc-04-spec.md#scn-uc04-06).

<a name="mat-khau-moi-khong-hop-le"></a>
### Mật khẩu mới cần sửa

![Mật khẩu mới cần sửa](ui/mat-khau-moi-khong-hop-le.svg)

**Màn cha** Đổi mật khẩu · **Bước** E2. Hiện lý do chính sách hoặc trùng mật khẩu hiện tại ở trường mới. [SCN‑UC04‑06](uc-04-spec.md#scn-uc04-06).

<a name="mat-khau-hien-tai-sai"></a>
### Mật khẩu hiện tại sai

![Mật khẩu hiện tại sai](ui/mat-khau-hien-tai-sai.svg)

**Màn cha** Đổi mật khẩu · **Bước** E2. Lỗi tại trường hiện tại sau `422`, cho nhập lại khi chưa bị khóa thao tác. [SCN‑UC04‑07](uc-04-spec.md#scn-uc04-07).

<a name="doi-mat-khau-bi-khoa"></a>
### Đổi mật khẩu bị khóa tạm

![Đổi mật khẩu bị khóa tạm](ui/doi-mat-khau-bi-khoa.svg)

**Màn cha** Đổi mật khẩu · **Bước** E3. Tính thời gian chờ theo `Retry-After`. Có thể về hồ sơ để chỉnh tên hoặc ảnh. Mở lại nút khi hết mốc chờ. [SCN‑UC04‑07](uc-04-spec.md#scn-uc04-07).

<a name="mat-khau-thu-lai"></a>
### Có thể thử đổi mật khẩu lại

![Có thể thử đổi mật khẩu lại](ui/mat-khau-thu-lai.svg)

**Màn cha** Đổi mật khẩu · **Bước** E5. Dùng khi biết yêu cầu chưa gửi. Giữ giá trị bí mật trong bộ nhớ khi biểu mẫu còn mở và phiên còn hợp lệ. [SCN‑UC04‑09](uc-04-spec.md#scn-uc04-09).

<a name="mat-khau-chua-ro"></a>
### Chưa xác nhận đã đổi mật khẩu

![Chưa xác nhận đã đổi mật khẩu](ui/mat-khau-chua-ro.svg)

**Màn cha** Đổi mật khẩu · **Bước** E5. Thông báo kết quả chưa rõ. Người dùng có thể chủ động sang UC02 để kiểm mật khẩu mới hoặc quay lại hồ sơ. [SCN‑UC04‑09](uc-04-spec.md#scn-uc04-09).

<a name="mat-khau-da-doi"></a>
### Mật khẩu đã được đổi

![Mật khẩu đã được đổi](ui/mat-khau-da-doi.svg)

**Màn cha** Hồ sơ · **Bước** P3. Sau `204`, về hồ sơ cùng phiên đang dùng và xóa dữ liệu biểu mẫu. Gửi thư chạy riêng sau commit. [SCN‑UC04‑06](uc-04-spec.md#scn-uc04-06).

<a name="email-bao-mat"></a>
### Email bảo mật sau đổi mật khẩu

![Email bảo mật sau đổi mật khẩu](ui/email-bao-mat.svg)

**Màn cha** Ứng dụng email · **Bước** P3. Điểm bàn giao UC20. Dữ liệu minh họa và nội dung thư chờ duyệt theo Q2. Thư không yêu cầu nhập hay hiển thị mật khẩu. [SCN‑UC04‑08](uc-04-spec.md#scn-uc04-08).

<a name="phien-het-han"></a>
### Phiên hết hiệu lực

![Phiên hết hiệu lực](ui/phien-het-han.svg)

**Màn cha** Hồ sơ hoặc biểu mẫu · **Bước** E4. Xóa mật khẩu đang nhập và đóng ngữ cảnh phiên cũ. Nút Đăng nhập dẫn vào UC02. [SCN‑UC04‑09](uc-04-spec.md#scn-uc04-09).

<a name="khong-du-quyen"></a>
### Thao tác không khả dụng

![Thao tác không khả dụng](ui/khong-du-quyen.svg)

**Màn cha** Hồ sơ hoặc biểu mẫu · **Bước** E4. Dùng thông báo chung của `403`. Quay lại điểm còn được phép. Phiên còn hiệu lực có thể gặp trạng thái này khi tài khoản bị khóa hoặc chưa xác thực. [SCN‑UC04‑01](uc-04-spec.md#scn-uc04-01).

<a name="tac-gia-cong-khai"></a>
### Tác giả trên bài công khai

![Tác giả trên bài công khai](ui/tac-gia-cong-khai.svg)

**Màn cha** Chi tiết bài · **Bước** A3. Minh họa ngữ cảnh UC13. Chỉ hiển thị tên và avatar nếu có ở vùng tác giả. [SCN‑UC04‑01](uc-04-spec.md#scn-uc04-01).
