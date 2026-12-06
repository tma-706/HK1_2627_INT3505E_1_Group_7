# UC04 · Quản lý hồ sơ cá nhân

**Đặc tả 0.1 · Chờ duyệt** · [Giao diện 0.2 · Chờ duyệt](uc-04-ui.md)

## Mục tiêu, phạm vi và nguồn

- Người dùng đã xác thực email (UC01), có Internet, phiên còn hiệu lực (UC02) và tài khoản không bị khóa (UC27) có thể xem hồ sơ riêng, sửa tên hiển thị và ảnh đại diện, hoặc đổi mật khẩu. Email chỉ đọc. Người khác thấy tên và ảnh đã xử lý ở phần tác giả trên bài công khai. Admin tra cứu theo quyền riêng của UC27 và có audit. Thiết kế màn quản trị thuộc UC27.
- Mobile sở hữu biểu mẫu và điều hướng. Core sở hữu quyền và dữ liệu hồ sơ. Worker xử lý ảnh và gửi email bảo mật UC20. Đổi mật khẩu trong phiên và đặt lại mật khẩu UC03 là hai luồng riêng. Các tab bài đăng thuộc UC08.
- Nguồn nghiệp vụ là yêu cầu “review và chỉnh sửa uc-04” trong hội thoại. Mục “Luồng chính” của yêu cầu có bốn bước. TC1–TC10 bên dưới là mười tiêu chí chấp nhận theo thứ tự trong yêu cầu.
- Nguồn kỹ thuật gồm [OpenAPI 3.1.0, Core REST v1.0.0](../../../api/core/v1/openapi.yaml), [bản rà soát UC04](../../../api/core/v1-notes.md#uc04), [bối cảnh dự án](../../../../.agents/lost-and-found-context.md) và [kịch bản Core](../../../core-api/acceptance-tests.md#uc04). Bản hợp đồng áp dụng là working diff trên `a0ae66da90667f004e4bbb5136fcbdaf950cca46`. Git blob của `accounts.yaml` là `f0e8081b6d9facffab09142a216ba045bd526099`, của `media.yaml` là `cb59e0488a269de7d4c11393578f994cc6e3f171`, của ghi chú API là `2d798bd98b26fc811726b36b10bc1f62c29a2b0e`. Giao diện dùng [hướng dẫn UI 0.2 · Chờ duyệt](../../../design/ui-guidelines.md) tại cùng bản nền.

## Luồng chính

### H · Xem hồ sơ

**Kích hoạt.** Thành viên chọn “Hồ sơ” từ thanh điều hướng khi đã đáp ứng các điều kiện trên.

1. **H1 · Mobile.** Từ [điểm vào Hồ sơ trên bảng tin](uc-04-ui.md#vao-ho-so), mở [hồ sơ đang tải](uc-04-ui.md#ho-so-dang-tai) và gọi `getMyProfile` bằng phiên hiện hành.
2. **H2 · Core và Mobile.** Core lấy chủ tài khoản từ phiên. Khi nhận `200`, Mobile mở [hồ sơ của tôi](uc-04-ui.md#ho-so), hiển thị ảnh đại diện hoặc ảnh mặc định, tên và email chỉ đọc. Có thể sang C hoặc P. Hồ sơ chưa thay đổi. [SCN‑UC04‑01](#scn-uc04-01)

### C · Chỉnh sửa tên và ảnh

**Kích hoạt.** Chủ tài khoản chọn “Chỉnh sửa hồ sơ” sau H2.

1. **C1 · Người dùng và Mobile.** Mở [biểu mẫu chỉnh sửa](uc-04-ui.md#chinh-sua), nhập tên và/hoặc chọn ảnh. Khi chọn ảnh, Mobile mở [trình chọn ảnh hệ thống](uc-04-ui.md#chon-anh), rồi quay lại đúng bản nháp. Nếu người dùng đóng trình chọn, giữ bản nháp hiện tại.
2. **C2 · Mobile, Core, kho đối tượng và Worker.** Mobile bắt đầu [chuẩn bị ảnh](uc-04-ui.md#anh-dang-xu-ly) ngay khi chọn ảnh. `createAuxiliaryUpload` cấp quyền gắn với chính chủ và mục đích `avatar`. Mobile tải lên đích HTTPS trong grant, gọi `confirmUpload` và đọc `getUploadStatus`. Worker xác minh tệp JPEG, PNG hoặc WebP, tối đa 10.000.000 byte, checksum và khả năng giải mã. Trạng thái `ready` cho biết bản ảnh đã bỏ EXIF/GPS và Mobile hiện [ảnh sẵn sàng lưu](uc-04-ui.md#anh-san-sang) nếu người dùng chưa bấm Lưu. Ảnh chỉ xuất hiện trong hồ sơ sau C4. [SCN‑UC04‑03](#scn-uc04-03)
3. **C3 · Người dùng và Mobile.** Bấm “Lưu” và thấy [đang lưu hồ sơ](uc-04-ui.md#ho-so-dang-luu). Nếu ảnh đang xử lý, Mobile chờ đúng lượt upload của bản nháp rồi mới gửi một PATCH. Với tên đơn lẻ, gửi PATCH trực tiếp. Chỉ gửi các trường đã thay đổi.
4. **C4 · Core và Mobile.** Core kiểm lại phiên, trạng thái tài khoản, tên và quyền dùng ảnh tại lúc ghi. Core commit tên, tham chiếu ảnh và audit cùng nhau. Nhận `200`, Mobile trở về [hồ sơ đã cập nhật](uc-04-ui.md#ho-so-da-luu) với dữ liệu từ phản hồi và thông báo “Đã cập nhật hồ sơ”. Danh sách công khai có thể dùng tên mới và URL ảnh đã xử lý. [SCN‑UC04‑02](#scn-uc04-02) · [SCN‑UC04‑03](#scn-uc04-03) · [SCN‑UC04‑10](#scn-uc04-10)

### P · Đổi mật khẩu

**Kích hoạt.** Chủ tài khoản chọn “Đổi mật khẩu” sau H2.

1. **P1 · Người dùng và Mobile.** Tại [biểu mẫu mật khẩu](uc-04-ui.md#doi-mat-khau), nhập mật khẩu hiện tại, mật khẩu mới và xác nhận. Mobile che nội dung đã nhập, kiểm hai lần nhập mới khớp và gửi `currentPassword`, `newPassword` qua HTTPS khi hợp lệ. Trong lúc gọi `changeMyPassword`, hiện [đang đổi mật khẩu](uc-04-ui.md#mat-khau-dang-doi).
2. **P2 · Core.** Core kiểm phiên và trạng thái tài khoản, kiểm khóa thao tác, xác minh mật khẩu hiện tại và áp dụng chính sách mật khẩu mới của UC01. Core kiểm 15–128 ký tự Unicode lúc nhập và so sánh giá trị đã chuẩn hóa NFC với mật khẩu hiện tại.
3. **P3 · Core, Mobile và Worker.** Core commit hash mới, thu hồi các phiên khác, audit và việc gửi thư trong cùng giao dịch. Phiên đang gọi còn hiệu lực. Nhận `204`, Mobile xóa cả ba giá trị nhập và về [hồ sơ sau đổi mật khẩu](uc-04-ui.md#mat-khau-da-doi). Worker gửi [email bảo mật](uc-04-ui.md#email-bao-mat) qua UC20. Email là kết quả bất đồng bộ. Cơ chế đăng nhập UC02 dùng mật khẩu mới sau commit. [SCN‑UC04‑06](#scn-uc04-06) · [SCN‑UC04‑08](#scn-uc04-08)

## Luồng thay thế

- **A1 · Hủy tại C1–C2 hoặc P1.** Nếu có thay đổi chưa gửi, hiện [xác nhận bỏ thay đổi](uc-04-ui.md#huy-chinh-sua). “Tiếp tục chỉnh sửa” trở về biểu mẫu hiện hành. “Bỏ thay đổi” xóa bản nháp, bỏ theo dõi upload liên quan và về [hồ sơ](uc-04-ui.md#ho-so). Ảnh đã tải tạm vẫn nằm trong quản lý vòng đời của Media. Hủy điều hướng sau khi đã gửi chỉ rời màn, kết quả ghi thuộc Core. [SCN‑UC04‑04](#scn-uc04-04)
- **A2 · Hai thiết bị lưu tại C4.** Cả hai yêu cầu hợp lệ có thể thành công. Lần commit sau quyết định các trường yêu cầu đó gửi. Mobile dùng phản hồi của yêu cầu hiện hành và lấy lại dữ liệu khi mở lại hồ sơ. [SCN‑UC04‑05](#scn-uc04-05)
- **A3 · Xem từ bài công khai sau C4.** Khách hoặc thành viên thấy [tên và avatar tác giả](uc-04-ui.md#tac-gia-cong-khai) trong ngữ cảnh bài. Hồ sơ riêng giữ phạm vi H2. Admin có thể tra cứu qua thao tác UC27 với quyền riêng và audit. [SCN‑UC04‑01](#scn-uc04-01) · [SCN‑UC04‑08](#scn-uc04-08)

## Luồng ngoại lệ

- **E1 · Dữ liệu hồ sơ sai tại C2–C4.** Với `400` có lỗi tên, hiện [lỗi tên](uc-04-ui.md#ten-khong-hop-le). Tên rỗng, chỉ có khoảng trắng, dài hơn 50 ký tự hoặc chứa email, số điện thoại, số giấy tờ hay liên kết bị từ chối. Với tệp bị từ chối, hết hạn, xử lý thất bại hoặc ID ảnh bị Core từ chối (`404`/`409`), hiện [lỗi ảnh](uc-04-ui.md#anh-khong-hop-le) và cho chọn lại. Dùng lý do sẵn có và giữ tên đang sửa. Nếu tệp đang xử lý thì tiếp tục chờ, miễn là vẫn đúng bản nháp. Toàn bộ lần lưu liên quan giữ hồ sơ cũ khi bị từ chối. [SCN‑UC04‑02](#scn-uc04-02) · [SCN‑UC04‑03](#scn-uc04-03)
- **E2 · Mật khẩu cần sửa tại P1–P2.** Hai lần nhập mới không khớp thì hiện [lỗi xác nhận](uc-04-ui.md#xac-nhan-khong-khop) ngay ở Mobile. Với policy hoặc mật khẩu mới trùng, hiện [lỗi mật khẩu mới](uc-04-ui.md#mat-khau-moi-khong-hop-le). Mật khẩu hiện tại sai trước ngưỡng trả `422` và hiện [lỗi mật khẩu hiện tại](uc-04-ui.md#mat-khau-hien-tai-sai). Sửa trường liên quan và trở lại P1. [SCN‑UC04‑06](#scn-uc04-06) · [SCN‑UC04‑07](#scn-uc04-07)
- **E3 · Khóa đổi mật khẩu tại P2.** Core tính theo tài khoản, cửa sổ trượt 15 phút. Lần sai thứ năm tạo khóa 15 phút và trả `429`. Các lượt đang khóa nhận cùng mã kể cả với mật khẩu đúng và giữ nguyên mốc hết khóa. Mobile hiển thị [thời gian còn lại](uc-04-ui.md#doi-mat-khau-bi-khoa) theo `Retry-After`, cho về hồ sơ để sửa tên/ảnh, rồi cho thử lại khi hết hạn. [SCN‑UC04‑07](#scn-uc04-07)
- **E4 · Phiên hoặc quyền thay đổi tại H1, C2–C4 hoặc P2.** `401` đưa tới [phiên hết hiệu lực](uc-04-ui.md#phien-het-han), xóa giá trị mật khẩu và chuyển UC02 theo thao tác của người dùng. `403` đưa tới [không thể tiếp tục](uc-04-ui.md#khong-du-quyen). Mobile dùng thông báo chung vì phản hồi `FORBIDDEN` không phân biệt khóa và điều kiện khác. Lần ghi bị từ chối giữ dữ liệu cũ. [SCN‑UC04‑01](#scn-uc04-01) · [SCN‑UC04‑09](#scn-uc04-09)
- **E5 · Gián đoạn tại H1, C2–C4 hoặc P1–P3.** H1 dùng [tải hồ sơ thất bại](uc-04-ui.md#ho-so-tai-loi). C2 hoặc C4 có lỗi xác định trước lúc ghi dùng [thử lại lưu hồ sơ](uc-04-ui.md#ho-so-thu-lai). P có lỗi xác định trước lúc gửi dùng [thử lại đổi mật khẩu](uc-04-ui.md#mat-khau-thu-lai), chỉ giữ giá trị bí mật trong bộ nhớ khi biểu mẫu còn mở và phiên còn hợp lệ. Với kết quả ghi chưa rõ, dùng [kiểm tra lại hồ sơ](uc-04-ui.md#ho-so-chua-ro) để đọc dữ liệu hiện có trước khi quyết định gửi lại, hoặc [chưa xác nhận đổi mật khẩu](uc-04-ui.md#mat-khau-chua-ro) để người dùng chọn xác minh qua UC02. Một giao dịch thất bại giữ nguyên dữ liệu nghiệp vụ. [SCN‑UC04‑05](#scn-uc04-05) · [SCN‑UC04‑09](#scn-uc04-09)

Mobile chặn gửi lặp trong lúc chờ. Chỉ áp dụng phản hồi, trạng thái upload và bộ đếm khi còn đúng tài khoản, phiên, bản nháp, ảnh đang chọn và lượt gửi tương ứng. Thay ảnh hoặc bỏ bản nháp làm phản hồi cũ mất hiệu lực đối với màn hiện hành. Core vẫn sở hữu kết quả giao dịch đồng thời hoặc đã nhận trước khi Mobile rời màn.

## Bàn giao triển khai

- **Mobile và Core.** `getMyProfile` và `updateMyProfile` dùng `/me/profile`. Chỉ CoreSession hiện hành cấp chủ thể. Các schema `MyProfile` và `ProfileUpdate` quy định dữ liệu đọc và trường được sửa. API hỗ trợ `avatarUploadId: null` để xóa ảnh. Q1 quy định phạm vi giao diện. [Operations, schema và ví dụ tài khoản](../../../api/core/v1/paths/accounts.yaml)
- **Core, kho đối tượng và Worker.** `createAuxiliaryUpload` cấp grant, `confirmUpload` chốt object và nhận xử lý, `getUploadStatus` báo kết quả đủ điều kiện gắn ảnh. `202` là đã tiếp nhận xử lý. `ready` chỉ áp dụng ảnh hợp lệ đã xử lý, còn `rejected`, `expired` và `failed` dẫn đến E1 hoặc E5. AppealSession không có quyền upload avatar. [Operations, schema và ví dụ Media](../../../api/core/v1/paths/media.yaml)
- **Identity và UC20.** `changeMyPassword` dùng `PUT /me/password` với `PasswordChange`. `204` xác nhận commit và thu hồi phiên khác, còn gửi thư dùng Worker. Audit và telemetry loại thông tin xác thực, dữ liệu hồ sơ thô và URL upload đã ký. [Hợp đồng tài khoản](../../../api/core/v1/paths/accounts.yaml) · [Ghi chú SEC/PERF](../../../api/core/v1-notes.md#uc04)
- **Feed và quản trị.** `PublicPost.author` chỉ có tên và avatar tùy chọn. `listAdminAccounts` yêu cầu quyền tra cứu UC27 và audit trước khi trả dữ liệu. [Schema công khai](../../../api/core/v1/components/schemas/PublicPost.yaml) · [Hợp đồng quản trị](../../../api/core/v1/paths/moderation.yaml)

## Kịch bản chấp nhận

Các nhãn SEC/PERF dưới đây mô tả tiêu chí từ yêu cầu và ghi chú API. Kho nguồn hiện tại chưa có mã SEC/PERF riêng cho UC04. Dùng [bộ nghiệm thu Core UC04](../../../core-api/acceptance-tests.md#uc04) làm đối chiếu runtime.

<a name="scn-uc04-01"></a>
### SCN‑UC04‑01 · Chủ thể và dữ liệu hiển thị

Dùng hai tài khoản có phiên, một khách, một Admin có quyền và một Admin thiếu quyền. Mở hồ sơ, thử gửi ID khác và xem bài công khai. Đạt khi H2 chỉ hiện dữ liệu chủ phiên, email chỉ đọc, thao tác ngoài quyền bị từ chối, tác giả công khai chỉ có tên và avatar đã xử lý. Admin thiếu quyền nhận `403`. **Nguồn** H1–H2, A3, E4, TC1–TC2, Q3. **SEC** quyền theo phiên và giới hạn trường. **Lớp** Mobile, Core và feed.

<a name="scn-uc04-02"></a>
### SCN‑UC04‑02 · Kiểm tên hiển thị

Chủ tài khoản có phiên thử tên 1 và 50 ký tự, tên trống, toàn khoảng trắng, tên dài 51 ký tự, rồi từng loại dữ liệu bị cấm. Đạt khi `updateMyProfile` lưu và hiển thị tên hợp lệ, từ chối tên sai với lý do tại trường và giữ tên cũ. **Nguồn** C1, C3–C4, E1, TC3, Q4. **SEC** kiểm dữ liệu cá nhân. **Lớp** Mobile, Core.

<a name="scn-uc04-03"></a>
### SCN‑UC04‑03 · Vòng đời ảnh và lưu đồng thời tên

Chủ tài khoản tải mỗi định dạng hợp lệ, ảnh có GPS, tệp đúng trần và vượt 1 byte, tệp hỏng, MIME giả và checksum sai. Thử ID ảnh của người khác, ảnh chưa sẵn sàng và ảnh sai mục đích kèm tên hợp lệ. Đạt khi hồ sơ chỉ gắn ảnh `ready` đã bỏ EXIF/GPS. Mỗi lần bị từ chối giữ cả tên và ảnh cũ. **Nguồn** C2–C4, E1, TC4, TC9. **SEC** chủ sở hữu, giới hạn tệp và riêng tư ảnh. **Lớp** Mobile, Core, Worker và kho đối tượng.

<a name="scn-uc04-04"></a>
### SCN‑UC04‑04 · Hủy và phản hồi của bản nháp cũ

Chủ tài khoản chỉnh tên, đổi ảnh trong khi ảnh trước còn xử lý, đóng trình chọn ảnh và thử hai nút xác nhận hủy. Thử hủy biểu mẫu mật khẩu chứa dữ liệu. Đạt khi Mobile giữ dữ liệu khi tiếp tục, làm sạch khi bỏ thay đổi, bỏ trạng thái upload cũ và chỉ lưu theo bản nháp hiện hành. Hủy trước lúc gửi giữ hồ sơ và mật khẩu cũ. **Nguồn** C1–C3, P1, A1, ngoại lệ hủy, Q1. **SEC** dữ liệu tạm và ngữ cảnh phiên. **Lớp** Mobile và Media.

<a name="scn-uc04-05"></a>
### SCN‑UC04‑05 · Giao dịch và hai thiết bị

Dùng hai phiên cùng tài khoản, lưu trùng trường và lưu các trường khác nhau. Mô phỏng lỗi trước commit và mất phản hồi sau commit. Đạt khi lần commit sau thắng theo trường gửi, lỗi trước commit giữ tên/ảnh cũ, và Mobile chỉ báo thành công khi có dữ liệu xác nhận. Sau mất phản hồi, đọc lại trước khi gửi tiếp. **Nguồn** C4, A2, E5, TC9. **SEC** nguyên tử và nhất quán. **Lớp** Mobile, Core và DB.

<a name="scn-uc04-06"></a>
### SCN‑UC04‑06 · Đổi mật khẩu và thư bảo mật

Chủ tài khoản có hai phiên và hộp thư kiểm thử. Thử xác nhận lệch, 14/15/128/129 ký tự và mật khẩu trùng sau NFC, rồi đổi bằng dữ liệu hợp lệ. Đạt khi xác nhận lệch được chặn trên Mobile, Core thực thi chính sách, `204` giữ phiên đang gọi và phiên còn lại bị từ chối. Kiểm UC02 chấp nhận mật khẩu mới, từ chối mật khẩu cũ và hộp thư nhận email không chứa mật khẩu. **Nguồn** P1–P3, E2, TC5, TC7, Q2. **SEC** chính sách mật khẩu và vòng đời phiên. **Lớp** Mobile, Core, Worker và hộp thư.

<a name="scn-uc04-07"></a>
### SCN‑UC04‑07 · Khóa riêng thao tác đổi mật khẩu

Dùng hai phiên và đồng hồ kiểm thử. Thử bốn lần sai, lần sai thứ năm trong 15 phút, nhiều lượt đồng thời ở ngưỡng và mật khẩu đúng trước/đúng mốc hết khóa. Đạt khi bốn lần sai đầu trả `422`, lần thứ năm trả `429` với `Retry-After` 900 giây, yêu cầu bị chặn giữ nguyên mốc và tên/ảnh vẫn lưu được. Kiểm lần sai đã đủ 15 phút rời cửa sổ và đổi thành công xóa bộ đếm. **Nguồn** E2–E3, TC6. **SEC** hạn mức theo tài khoản và tính nhất quán đồng thời. **Lớp** Mobile và Core.

<a name="scn-uc04-08"></a>
### SCN‑UC04‑08 · Audit và dữ liệu bí mật

Người kiểm thử lưu hồ sơ, đổi mật khẩu và tra cứu bằng Admin có quyền với dữ liệu tổng hợp. Đạt khi mỗi cập nhật và truy cập quản trị có audit phù hợp, quyền đọc audit được kiểm, và các kho, log, telemetry, phản hồi cùng thư không lưu hoặc trả mật khẩu thô. Kiểm URL công khai trỏ bản avatar đã xử lý. **Nguồn** C4, P3, A3, TC7–TC8. **SEC** audit, lưu hash và lọc dữ liệu. **Lớp** Mobile, Core, Worker, DB và gateway.

<a name="scn-uc04-09"></a>
### SCN‑UC04‑09 · Phiên đổi trạng thái và phục hồi

Người kiểm thử làm phiên hết hạn, thu hồi hoặc khóa tài khoản giữa lúc mở và lưu. Mô phỏng lỗi tải, yêu cầu chưa gửi và mất phản hồi sau khi gửi ở cả C và P. Đạt khi `401` dẫn tới UC02, `403` hiện trạng thái quyền, lỗi xác định cho thử lại và mất phản hồi hiện trạng thái chưa rõ. Phiên cũ và phản hồi muộn không điều khiển màn mới. **Nguồn** E4–E5, ngoại lệ kết nối và phiên, TC1, TC9. **SEC** kiểm lại quyền và bảo vệ bản nháp. **Lớp** Mobile và Core.

<a name="scn-uc04-10"></a>
### SCN‑UC04‑10 · Thời gian phản hồi Lưu

Trên bản chạy có Mobile, Core và Worker, bấm Lưu khi sửa tên, ảnh và cả hai. Đo từ lúc bấm đến trạng thái kết quả cuối, tính thời gian upload/xử lý còn lại sau lúc bấm. Đạt khi p95 ≤ 3 giây ở cấu hình đại diện đã duyệt và có thời gian PATCH/Media riêng để phân tích. **Nguồn** C3–C4, TC10, Q5. **PERF** thời gian phản hồi thao tác Lưu. **Lớp** Mobile, Core, Worker và kho đối tượng.

<a name="diem-cho-duyet"></a>

## Điểm chờ duyệt và trạng thái bàn giao

- **Q1 · Mobile.** Đề xuất điểm vào từ tab Hồ sơ, chuẩn bị ảnh ngay khi chọn và xác nhận bỏ bản nháp trên cả hai biểu mẫu. Minh họa bao phủ thay ảnh và chưa có điều khiển xóa avatar. Nhóm Mobile và chủ UC duyệt C1–C3, A1, SCN‑UC04‑03/04.
- **Q2 · Identity và Worker.** Nội dung thư minh họa là bản nháp. Nhóm UC20 xác nhận người gửi, nội dung và cấu hình kiểm thử thư. Ảnh hưởng P3 và SCN‑UC04‑06/08.
- **Q3 · Quản trị.** Nếu cần đọc chi tiết hồ sơ riêng ngoài bản tra cứu UC27, chủ UC27 xác định phạm vi quyền và audit. SCN‑UC04‑01 hiện kiểm theo quyền tra cứu có trong hợp đồng.
- **Q4 · Core và chủ UC.** Các lớp dữ liệu bị cấm đã rõ. Các ca biên nhận diện số giấy tờ, số điện thoại, liên kết và dữ liệu tên cũ cần tập mẫu được thống nhất. SCN‑UC04‑02 có thể chuẩn bị fixture rõ ràng trước.
- **Q5 · Nghiệm thu hiệu năng.** Nhóm QA và vận hành chốt cửa sổ đo, phân bố ba nhóm thao tác, tải và mạng đại diện. SCN‑UC04‑10 đã có mốc đo và mục tiêu, đang chờ cấu hình để nghiệm thu.

SCN‑UC04‑01 đến SCN‑UC04‑09 sẵn sàng để soạn kiểm thử theo hợp đồng, với các phần mở nêu trong Q1–Q4. Chưa có kết quả chạy UC04 trên Mobile/Core/Worker. [Kết quả xác minh tài liệu và minh họa](../../runs/uc-04-0.1/verification.md)
