# UC‑03 · Đặt lại mật khẩu

**Đặc tả 0.2 · Chờ duyệt · 08/12/2026** · Phạm vi Core local của bản 0.1 đã duyệt ngày 28/11/2026.

## Mục tiêu, phạm vi và nguồn

- **Mục tiêu.** Khách chưa đăng nhập khôi phục quyền truy cập bằng hộp thư của email đã đăng ký. Mobile nhận thao tác, Core kiểm quyền đặt lại và Worker email gửi thư. Hai thao tác POST dùng quyền Guest. Token từ thư cấp quyền đặt lại cho tài khoản gắn với token.
- **Phạm vi.** Yêu cầu, gửi lại, mở liên kết, đặt mật khẩu mới và phục hồi khi gặp lỗi. UC02 sở hữu đăng nhập và cấp phiên. UC01 sở hữu xác thực email. Phạm vi local và các quyết định Q1–Q3 đã được duyệt. [Gói triển khai](../../runs/uc-03-0.1/approval.md)
- **Nguồn nghiệp vụ.** Yêu cầu “review và chỉnh sửa uc-03” trong hội thoại. M1–M5 bên dưới bám Luồng chính bước 1–5. TC1–TC6 chỉ sáu tiêu chí chấp nhận theo thứ tự trong yêu cầu. Các nhánh dẫn chiếu Luồng phụ và ngoại lệ.
- **Nguồn kỹ thuật.** [Core REST v1](../../../api/core/v1/openapi.yaml), `/api/v1`, phiên bản `1.0.0`, OpenAPI `3.1.0`, checkout tại `c5822ea` cùng [hợp đồng tài khoản sau duyệt](../../../api/core/v1/paths/accounts.yaml). Các bản đầu vào được ghim trong [run record](../../runs/uc-03-0.1/run.json). Áp dụng [ghi chú API UC03](../../../api/core/v1-notes.md#uc03), [bối cảnh dự án](../../../../.agents/lost-and-found-context.md) tại `c5822ea` và [kịch bản Core](../../../core-api/acceptance-tests.md#uc03).

**Triển khai hiện tại.** Core nhận yêu cầu và đổi mật khẩu qua REST. Worker gửi thư khi được chạy với cấu hình email phù hợp. Có thể nghiệm thu từ HTTP đến hộp thư kiểm thử, sau đó dùng token để gọi API đặt lại mật khẩu. Điểm vào trên màn đăng nhập, đích mở liên kết và biểu mẫu Mobile bên dưới là thiết kế. [Các route tài khoản](../../../api/core/v1/paths/accounts.yaml) · [Runbook staging](../../../core-api/render-staging.md#kiểm-tra-luồng-vận-hành)

<a name="main-flow"></a>
<a name="luồng-chính"></a>
## Luồng chính dự kiến trên Mobile

**Kích hoạt.** Khách chọn “Đặt lại mật khẩu”. Điểm vào đề xuất là [màn đăng nhập UC02](uc-03-ui.md#diem-vao-dang-nhap). **Điều kiện thành công.** Khách chưa đăng nhập, có tài khoản đủ điều kiện và truy cập được hộp thư đã đăng ký.

1. **M1 · Khách và Mobile.** Nhập email trên [màn yêu cầu](uc-03-ui.md#yeu-cau), chọn “Gửi yêu cầu”. Mobile gọi `requestPasswordReset` với email trong body và hiện [đang gửi](uc-03-ui.md#yeu-cau-dang-gui).
2. **M2 · Core, Mobile và Worker.** Core kiểm hạn mức theo email chuẩn hóa. Core ghi biên nhận và lượt tiếp nhận trong cùng giao dịch. Với tài khoản đủ điều kiện, giao dịch đồng thời cấp token và lưu việc gửi thư. Nhận `202` với trạng thái `received`, Mobile hiện [kiểm tra email](uc-03-ui.md#kiem-tra-email). Worker email gửi thư. Liên kết chứa token dùng một lần, có hiệu lực 30 phút kể từ lúc Core cấp. [SCN‑UC03‑01](#scn-uc03-01).
3. **M3 · Khách và Mobile.** Khách mở thư trong [ứng dụng email](uc-03-ui.md#mo-thu) rồi mở liên kết để vào [biểu mẫu mật khẩu mới](uc-03-ui.md#mat-khau-moi). Việc mở liên kết chưa tiêu thụ token. Đích mở liên kết trong từng môi trường thuộc Q1.
4. **M4 · Khách và Mobile.** Khách nhập mật khẩu mới và xác nhận. Mobile gọi `resetPassword` qua HTTPS với token và `newPassword` trong body rồi hiện [đang đặt lại](uc-03-ui.md#mat-khau-moi-dang-gui).
5. **M5 · Core và Mobile.** Core kiểm token khi xử lý, cập nhật mật khẩu và tiêu thụ token trong cùng giao dịch. Nhận `204`, Mobile xóa dữ liệu bí mật của luồng và hiện [đặt lại thành công](uc-03-ui.md#dat-lai-thanh-cong). Khách có thể chọn quay lại [đăng nhập UC02](../uc-02/uc-02-ui.md#dang-nhap) và nhập mật khẩu mới. [SCN‑UC03‑02](#scn-uc03-02).

**Sau thành công.** Mật khẩu mới có hiệu lực và token vừa dùng mất hiệu lực. **Sau khi Core từ chối hoặc giao dịch thất bại.** Mật khẩu đang có hiệu lực giữ nguyên. Khi Mobile chưa nhận được phản hồi, kết quả giao dịch có thể chưa xác định đối với Khách.

<a name="alternative-flows"></a>
## Luồng thay thế

- **A1 · Gửi lại tại M2.** Từ [kiểm tra email](uc-03-ui.md#kiem-tra-email), Khách chọn “Gửi lại email”. Mobile dùng email của biên nhận hiện hành và hiện [đang gửi lại](uc-03-ui.md#dang-gui-lai). Core bỏ các lượt đã đủ 15 phút, xem cửa sổ trống là lượt đầu và giữ nguyên phân loại của các lượt đã tiếp nhận còn trong cửa sổ. Core cho phép tối đa ba lượt gửi lại trong cửa sổ trượt theo email đã chuẩn hóa. Khi nhận `202`, quay về kiểm tra email. Khi nhận `429`, sang E2. [SCN‑UC03‑04](#scn-uc03-04).
- **A2 · Email chưa đăng ký hoặc tài khoản không đủ điều kiện tại M2.** Core áp dụng cùng hạn mức và phản hồi công khai. Với yêu cầu được tiếp nhận, Mobile hiện cùng [màn kiểm tra email](uc-03-ui.md#kiem-tra-email). Trường hợp này không tạo việc gửi thư. Khách có thể gửi lại hoặc quay về đăng nhập. [SCN‑UC03‑01](#scn-uc03-01).

<a name="exception-flows"></a>
## Luồng ngoại lệ

- **E1 · Token hết hạn hoặc đã dùng tại M5.** Tại hoặc sau phút thứ 30 từ lúc cấp, hoặc sau khi token đã được tiêu thụ, Core trả `410`. Mobile xóa token và mật khẩu đang nhập, hiện [liên kết không còn hiệu lực](uc-03-ui.md#lien-ket-khong-hieu-luc) và cho tạo yêu cầu mới tại M1. [SCN‑UC03‑03](#scn-uc03-03).
- **E2 · Vượt hạn mức tại M2 hoặc A1.** Core trả `429` với `Retry-After` và không tạo việc gửi. Mobile hiện [chờ gửi lại](uc-03-ui.md#cho-gui-lai) cho email tương ứng. Khi hết thời gian chờ, Khách có thể gửi lại hoặc sửa email và về M1. [SCN‑UC03‑04](#scn-uc03-04).
- **E3 · Worker gặp lỗi sau M2.** Worker thử lại tối đa ba lần sau lần gửi đầu theo UC20. Các lần thử dùng cùng việc gửi, token và mốc hết hạn, đồng thời nằm ngoài hạn mức của Khách. Khi hết lượt, Worker ghi nhận thất bại. Biên nhận vẫn là `received` và Khách tiếp tục ở [kiểm tra email](uc-03-ui.md#kiem-tra-email) để có thể dùng A1. [SCN‑UC03‑05](#scn-uc03-05).
- **E4 · Dữ liệu thiếu hoặc không hợp lệ tại M1, A1 hoặc M4.** Nếu xác định được lỗi trường email, Mobile hiện [lỗi email](uc-03-ui.md#email-can-sua) và cho sửa. Với `400` chung khi gửi yêu cầu, báo gần nút gửi bằng cùng trạng thái. Với dữ liệu đặt lại bị từ chối, hiện [không thể đặt lại](uc-03-ui.md#du-lieu-dat-lai-khong-hop-le), cho sửa mật khẩu hoặc tạo yêu cầu mới. Khi Mobile nhận [link thiếu token](uc-03-ui.md#lien-ket-thieu-token) tại M3, Khách có thể tạo yêu cầu mới tại M1. [SCN‑UC03‑06](#scn-uc03-06).
- **E5 · Tạm thời gián đoạn hoặc chưa nhận kết quả.** Nếu M1 hoặc A1 gặp `503` hay mất kết nối, Mobile hiện [thử lại yêu cầu](uc-03-ui.md#thu-lai-yeu-cau). Khách có thể sửa email hoặc thử lại qua hạn mức hiện hành. Nếu M4 gặp `503` hay mất kết nối, Mobile hiện [chưa xác nhận được kết quả](uc-03-ui.md#chua-ro-ket-qua). Khách có thể thử lại khi còn ngữ cảnh token hoặc sang UC02 để kiểm tra mật khẩu mới. Nếu lần thử lại nhận `410`, dùng E1. [SCN‑UC03‑06](#scn-uc03-06).

Mobile chặn gửi lặp khi một thao tác đang chờ. Phản hồi chỉ điều khiển màn khi còn đúng lần gửi hiện hành, đúng email hoặc token đang xử lý và đúng ngữ cảnh điều hướng. Phản hồi muộn cho email cũ không khóa thao tác của email mới. Core vẫn áp dụng giao dịch và hạn mức khi có yêu cầu đồng thời từ nhiều thiết bị. Không bước nào yêu cầu hoặc hiển thị mật khẩu hiện tại. [SCN‑UC03‑07](#scn-uc03-07).

## Giao diện

[UI UC‑03 phiên bản 0.2 · Phạm vi local đã duyệt](uc-03-ui.md) áp dụng [hướng dẫn UI Lost & Found 0.2 · Chờ duyệt](../../../design/ui-guidelines.md), SHA‑256 `776541b35a1d4016c771fa6f763bebb45789c180c19ceb0bdad67e892cc59372`. Hộp thư là điểm bàn giao ra ngoài ứng dụng. Trở lại Mobile qua đích nhận liên kết tương ứng với môi trường.

## Bàn giao triển khai

- **Mobile.** Nhận email và mật khẩu mới, gửi theo trạng thái, áp dụng `Retry-After` cho đúng email, giữ token trong ngữ cảnh đặt lại và bỏ token, mật khẩu khỏi log, telemetry và dữ liệu điều hướng sau khi rời luồng. Dùng `202` để hiện tiếp nhận và `204` để hiện thành công. Hai POST UC03 dùng kiểu từ bộ sinh kiểu Identity. [Bộ sinh kiểu Mobile](../../../../apps/mobile/generate-identity-types.mjs)
- **Core · Tiếp nhận.** `requestPasswordReset` tại `POST /api/v1/password-reset-requests` nhận [EmailRequest](../../../api/core/v1/components/schemas/EmailRequest.yaml). `202` trả [EmailRequestStatus](../../../api/core/v1/components/schemas/EmailRequestStatus.yaml) và `Location`. Có thể tra biên nhận chung qua `getEmailRequestStatus` tại `GET /api/v1/email-request-status/{requestId}`. Màn kiểm tra email không phụ thuộc vào polling. Core kiểm dữ liệu và ghi hạn mức, biên nhận và việc gửi cho tài khoản đủ điều kiện.
- **Core · Đặt lại.** `resetPassword` tại `POST /api/v1/password-resets` nhận [PasswordReset](../../../api/core/v1/components/schemas/PasswordReset.yaml). Core kiểm token đúng mục đích và đúng tài khoản, xử lý hết hạn hoặc đã dùng bằng `410` và đổi mật khẩu cùng tiêu thụ token. Xem [operation, header và ví dụ](../../../api/core/v1/paths/accounts.yaml) và [Problem](../../../api/core/v1/components/schemas/Problem.yaml).
- **Worker và hạ tầng.** Worker xử lý việc gửi đã lưu theo UC20. Hộp thư kiểm thử xác nhận thư đã đến. Hạ tầng và Mobile phối hợp cấu hình đích nhận liên kết và bảo vệ liên kết chứa token khỏi log và telemetry. API qua gateway dùng HTTPS.

Các tiêu chí SEC dưới đây bám nghĩa vụ trong hợp đồng và ghi chú UC03. PERF lấy lúc Mobile gửi yêu cầu làm mốc chung và ghi riêng thời gian đến `202` và đến lúc thư xuất hiện trong hộp thư kiểm thử. Chưa có mục tiêu định lượng đã duyệt.

## Kịch bản nghiệm thu

<a name="scn-uc03-01"></a>
### SCN‑UC03‑01 · Tiếp nhận chung và thư đến

Khách chưa đăng nhập gửi hai email mẫu, một của tài khoản đủ điều kiện có hộp thư kiểm thử và một chưa đăng ký. Đạt khi `requestPasswordReset` trả `202` với cùng cấu trúc, `Location`, `received` và cùng màn kiểm tra email cho cả hai. Tra `getEmailRequestStatus` thấy cùng trạng thái. Chỉ hộp thư đủ điều kiện nhận liên kết với hạn 30 phút từ lúc Core cấp. Đo hai mốc PERF. **Nguồn:** M1–M3, A2, TC1, hợp đồng tiếp nhận. **SEC:** phản hồi chung và bảo vệ token. **Lớp:** Mobile, Core, Worker, hộp thư.

<a name="scn-uc03-02"></a>
### SCN‑UC03‑02 · Đặt lại thành công

Khách có token còn hạn, chưa dùng, mở đích kiểm thử và nhập mật khẩu mới hợp lệ. Đạt khi Core chưa đổi mật khẩu lúc mở liên kết, `resetPassword` trả `204` rỗng khi gửi, Mobile hiện thành công và UC02 xác minh được mật khẩu mới trên tài khoản đủ điều kiện đăng nhập. Kiểm mật khẩu cũ đã mất hiệu lực bằng fixture đăng nhập phù hợp. **Nguồn:** M3–M5, TC2, TC6. **SEC:** giao dịch cập nhật và tiêu thụ token, ràng buộc tài khoản. **Lớp:** Mobile, Core và UC02. **Phụ thuộc:** Q1 và Q2 khi nghiệm thu tích hợp.

<a name="scn-uc03-03"></a>
### SCN‑UC03‑03 · Hết hạn, dùng lại và đồng thời

Khách gửi các token riêng ngay trước, đúng tại và sau mốc 30 phút với đồng hồ kiểm thử. Thử mở form trước hạn rồi gửi sau hạn. Gửi hai mật khẩu khác nhau đồng thời với cùng token còn hạn, rồi gửi lại token đã dùng. Đạt khi đúng một giao dịch đồng thời thành công, mật khẩu khớp giao dịch đó và các lần hết hạn hoặc đã dùng trả `410` kèm đường tạo yêu cầu mới trên Mobile. **Nguồn:** E1, TC3–TC4. **SEC:** hạn và dùng một lần. **Lớp:** Mobile, Core.

<a name="scn-uc03-04"></a>
### SCN‑UC03‑04 · Hạn mức gửi lại

Khách dùng các biến thể cho cùng email chuẩn hóa, gửi lượt đầu rồi bốn lượt gửi lại trong 15 phút. Kiểm email chưa đăng ký, hai thiết bị tại ngưỡng, mốc lượt đầu rời cửa sổ khi cả ba lượt gửi lại còn hạn và mốc một lượt gửi lại đủ 15 phút. Đạt khi ba lượt gửi lại đầu được tiếp nhận, lượt vượt ngưỡng nhận `429`, thời gian chờ khớp `Retry-After` làm tròn lên và không tạo việc gửi. Mobile mở lại thao tác khi hết chờ và giữ đúng email. **Nguồn:** A1, E2, TC5, ghi chú API. **SEC:** hạn mức nhất quán và phản hồi chung. **Lớp:** Mobile, Core.

<a name="scn-uc03-05"></a>
### SCN‑UC03‑05 · Worker thử lại khi lỗi

Người kiểm thử giả lập lỗi tạm thời rồi gửi được, sau đó giả lập lỗi liên tiếp đến hết lượt. Đạt khi Worker thử tối đa ba lần sau lần đầu với cùng việc gửi và token, không gia hạn token hay trừ lượt gửi lại của Khách. Hết lượt thì ghi thất bại nội bộ, biên nhận vẫn `received` và UI vẫn cho gửi lại theo hạn mức. **Nguồn:** E3 và ngoại lệ gửi email trong yêu cầu. **SEC:** phạm vi phản hồi công khai. **Lớp:** Worker, Core, Mobile.

<a name="scn-uc03-06"></a>
### SCN‑UC03‑06 · Dữ liệu lỗi, gián đoạn và phản hồi muộn

Khách gửi dữ liệu sai, gặp `503`, mất kết nối khi kết quả đặt lại có thể đã ghi, hoặc đổi email hay rời màn khi đang chờ. Đạt khi Client đưa đúng đường sửa hoặc thử lại, không báo thành công khi thiếu xác nhận, và bỏ phản hồi của ngữ cảnh cũ. Với lỗi giao dịch do bộ kiểm thử điều khiển, Core giữ mật khẩu và token như trước lần lỗi, hoặc rollback đồng thời biên nhận, lượt tiếp nhận, token và việc gửi nếu lỗi tại M2. **Nguồn:** E4–E5, trạng thái sau thất bại và ghi chú API. **SEC:** nhất quán khi lỗi và khi chạy đồng thời. **Lớp:** Mobile, Core.

<a name="scn-uc03-07"></a>
### SCN‑UC03‑07 · Bảo mật thông tin xác thực

Người kiểm thử xem các màn, phản hồi và log của luồng với fixture tổng hợp. Gửi mã biên nhận UC03 và token xác thực UC01 vào `resetPassword`. Đạt khi cả hai bị từ chối, mật khẩu giữ nguyên, API không trả mật khẩu hoặc token, Mobile không hỏi hay hiển thị mật khẩu hiện tại, log và telemetry không ghi mật khẩu, token hoặc liên kết chứa token. **Nguồn:** TC6, ngoại lệ bảo mật và hợp đồng đặt lại. **SEC:** bảo mật và giới hạn mục đích của credential. **Lớp:** Mobile, Core, Worker và gateway.

<a name="diem-can-duyet"></a>
## Quyết định đã duyệt và phần còn mở

- **Q1 · Liên kết local.** Từ đăng nhập UC02, Khách chọn đặt lại mật khẩu. Liên kết thử nghiệm dùng `campus-lost-found://reset-password`. Khi có phiên đang hoạt động, người dùng chủ động đăng xuất trước khi tiếp tục. Tên miền, trang đích khi chưa cài app và gửi thư môi trường thật cần nghiệm thu riêng.
- **Q2 · Điều kiện và mật khẩu.** Tài khoản đã xác thực và không có khóa quản trị đang hiệu lực được cấp và sử dụng token. Khóa đăng nhập tạm vẫn theo UC02. Mật khẩu mới có 15–128 ký tự Unicode, kiểm độ dài trước NFC và băm sau NFC.
- **Q3 · Token và phiên Identity.** Gửi lại giữ hạn riêng của liên kết trước. Reset thành công thu hồi các token reset khác và phiên Identity còn hiệu lực trong cùng giao dịch. Khi nhận `410` cho token đã thu hồi, Mobile dùng cùng trạng thái phục hồi của E1.

SCN‑UC03‑01 đến SCN‑UC03‑07 có tiêu chí để soạn kiểm thử theo hợp đồng. Nghiệm thu đầu cuối cần bản chạy, hộp thư kiểm thử, đồng hồ điều khiển và đích mở liên kết đã cấu hình. Xem [kết quả xác minh tài liệu](../../runs/uc-03-0.1/verification.md).
