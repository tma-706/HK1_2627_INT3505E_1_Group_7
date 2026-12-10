# UC-02 · Đăng nhập

**Đặc tả 0.4 · Chờ duyệt · 11/12/2026**

## Mục tiêu, phạm vi và nguồn

Khách và Admin đăng nhập bằng email và mật khẩu. Core cấp phiên theo tài khoản và xác định quyền trên từng thao tác. Trước khi nhận phiên, cả hai đều là người dùng chưa đăng nhập.

- **Phạm vi.** Đăng nhập trực tiếp, điều kiện cấp phiên, khóa đăng nhập tạm và quay lại thao tác đã chọn trên bài từ UC13. UC01 sở hữu đăng ký, xác thực và gửi lại email. UC27 hiện có API tra cứu tài khoản. UC15 sở hữu biểu mẫu và việc gửi tương tác. Thu hồi phiên và chi tiết các màn đích thuộc bàn giao Core và các UC tương ứng.
- **Nghiệp vụ.** Yêu cầu “review và chỉnh sửa uc-02” trong hội thoại, gồm bốn bước chính, năm ngoại lệ và sáu tiêu chí chấp nhận. Đặc tả này giữ thứ tự tiêu chí nguồn trong mục nghiệm thu. Các quyết định trước khi soạn nằm trong [ghi chú rà soát UC02](../../../api/core/v1-notes.md#uc02-login).
- **Hợp đồng.** [Core REST v1](../../../api/core/v1/openapi.yaml) tại `/api/v1`, `info.version` 1.0.0, OpenAPI 3.1.0, commit nền fbc3973 cùng diff rà soát UC02. Dấu vân tay các tệp đầu vào nằm trong [bản ghi soạn đặc tả](../../runs/uc-02-0.2/verification.md). Ranh giới lớp theo [bối cảnh dự án](../../../../.agents/lost-and-found-context.md) và [phạm vi Core](../../../core-api/scope.md).
- **Giao diện.** [UC02 UI 0.3](uc-02-ui.md) ghi ba lối từ Bảng tin theo mã Mobile ở `3fd9a99` cùng thay đổi cục bộ. Điểm vào từ UC01 là [email đã xác thực](../uc-01/uc-01-ui.md#xac-thuc-thanh-cong). [Điều hướng Bảng tin](../../../../apps/mobile/src/features/discovery/Feed.tsx#L189)

<a name="main-flow"></a>
**Môi trường.** Mobile đăng nhập qua Core HTTPS. Core kiểm trạng thái xác thực email và áp dụng cửa sổ khóa đăng nhập 15 phút. [Client Identity](../../../../apps/mobile/src/features/identity/identity-api.ts)

## Luồng chính

**Kích hoạt.** Người dùng chọn **Đăng nhập** trực tiếp hoặc từ UC01. Trên Bảng tin, khi chưa có phiên, bấm **Đăng bài**, **Tin nhắn** hoặc **Hồ sơ** đều mở cùng [màn đăng nhập ban đầu](uc-02-ui.md#dang-nhap). Với điểm vào từ chi tiết bài UC13, đi theo [A1](#a1-tu-chi-tiet-bai). **Điều kiện thành công.** Chưa đăng nhập, tài khoản đã xác thực email, hoạt động, không còn khóa và thông tin đăng nhập đúng.

1. **Người dùng và Mobile.** Nhập thông tin ở [màn đăng nhập](uc-02-ui.md#dang-nhap), bấm “Đăng nhập”. Mobile gửi email và mật khẩu trong body của `createPasswordSession`, hiện [đang đăng nhập](uc-02-ui.md#dang-nhap-dang-gui) và chặn gửi lặp khi đang chờ.
2. **Core.** Chuẩn hóa email theo UC01, kiểm khóa tạm, xác minh thông tin đăng nhập và kiểm trạng thái xác thực email, khóa quản trị. Core áp dụng các nhánh [E1–E5](#exception-flows) nếu yêu cầu bị từ chối hoặc chưa thể hoàn tất.
3. **Core.** Khi đủ điều kiện, trả 200 với phiên Bearer, chủ thể, vai trò member hoặc admin và hạn dùng. Core kiểm quyền chức năng và quyền theo đối tượng ở từng yêu cầu được bảo vệ.
4. **Mobile.** Khi còn đúng ngữ cảnh gửi, nhận phiên và chuyển đến [điểm vào của thành viên](uc-02-ui.md#vao-bang-tin) hoặc [điểm vào của Admin](uc-02-ui.md#vao-quan-tri). Khi đến từ UC13, tiếp tục tại A1.

**Điều kiện sau.** Thành công tạo phiên với quyền tương ứng. Nếu bị từ chối khi cấp phiên, người dùng vẫn chưa đăng nhập. Lần sai thứ năm đủ điều kiện tạo khóa tạm có hiệu lực 15 phút kể từ lần đó.

<a name="alternative-flows"></a>
## Luồng phụ

<a name="a1-tu-chi-tiet-bai"></a>
### A1 · Đăng nhập từ chi tiết bài

1. **Trước bước 1.** Khách đang xem [chi tiết bài công khai](uc-02-ui.md#chi-tiet-can-dang-nhap) và chọn một thao tác cần định danh. Mobile giữ ID bài ở ngữ cảnh điều hướng và mở [màn đăng nhập có ngữ cảnh quay lại](uc-02-ui.md#dang-nhap-tu-bai).
2. **Sau bước 3.** Mobile nhận phiên và [tải lại chi tiết](uc-02-ui.md#tai-lai-bai) qua getPublicPost. Điều kiện công khai vẫn là Open và Visible. Nếu bài không còn truy cập được hoặc tải lại lỗi, đi theo E6.
3. **Mobile và Core.** Người dùng quay về chi tiết bài Found. Tác giả có thể mở danh sách UC16. Thành viên khác chọn **Gửi yêu cầu nhận đồ** để mở UC15, nơi Core kiểm điều kiện khi tải câu hỏi và khi gửi. [UC13 A2](../uc-13/uc-13-spec.md#luồng-thay-thế)

**Điều kiện sau.** Người dùng có phiên và tới được luồng đích khi đủ quyền. Khi không tiếp tục được thao tác, phiên vừa cấp vẫn có thể dùng theo quyền của tài khoản. [SCN-UC02-05](#scn-uc02-05).

<a name="a2-gui-lai-xac-thuc"></a>
### A2 · Quay lại UC01

Từ màn [từ chối chung](uc-02-ui.md#dang-nhap-bi-tu-choi), người dùng có thể chủ động chọn “Gửi lại email xác thực”. Mobile mở [màn gửi lại của UC01](../uc-01/uc-01-ui.md#gui-lai-email). Đây là lựa chọn hỗ trợ cho cùng trạng thái từ chối. Người dùng có thể quay lại UC02 hoặc trở lại từ [màn xác thực thành công](../uc-01/uc-01-ui.md#xac-thuc-thanh-cong). Khi bàn giao sang UC01, Mobile bỏ mật khẩu khỏi ngữ cảnh điều hướng và chỉ dùng lại ngữ cảnh UC13 nếu người dùng quay về đúng luồng. [SCN-UC02-06](#scn-uc02-06).

<a name="exception-flows"></a>
## Luồng ngoại lệ

| Nhánh và điểm rẽ | Kết quả và đường tiếp tục | SCN |
| --- | --- | --- |
| E1 · Bước 1–2, dữ liệu thiếu hoặc sai định dạng | Mobile báo [lỗi dữ liệu](uc-02-ui.md#dang-nhap-du-lieu-loi) để sửa. Nếu yêu cầu tới Core, 400 không tăng chuỗi sai. Với lỗi 400 chung, đặt thông báo gần nút gửi. | [08](#scn-uc02-08) |
| E2 · Bước 2, email không khớp hoặc mật khẩu sai dưới ngưỡng | Core tính một lượt theo email chuẩn hóa và trả 401 `INVALID_CREDENTIALS` chung. Mobile [báo thông tin không đúng](uc-02-ui.md#dang-nhap-thong-tin-sai), giữ form để sửa và gửi lại. Email không khớp không tạo tài khoản. | [02](#scn-uc02-02) |
| E3 · Bước 2, lần sai thứ năm trong 15 phút hoặc đang khóa tạm | Core trả 429 `LOGIN_TEMPORARILY_LOCKED` kèm Retry-After. Mobile hiện [khóa tạm và thời gian chờ](uc-02-ui.md#dang-nhap-khoa-tam) cho email tương ứng. Lần thử trong lúc khóa giữ nguyên mốc hết khóa. Khi tới mốc thử lại, Mobile mở lại nút gửi. Core kiểm lại khóa ở lần gửi kế tiếp. Giao diện đề xuất thao tác thử lại khi Admin đã xác nhận mở khóa sớm. Hết khóa, mở đúng khóa qua UC27 hoặc đăng nhập thành công kết thúc chuỗi sai theo hợp đồng. | [03](#scn-uc02-03), [04](#scn-uc02-04), [07](#scn-uc02-07) |
| E4 · Bước 2, mật khẩu đúng, ngoài khóa tạm, tài khoản chưa xác thực hoặc còn khóa quản trị | Core trả 403 `FORBIDDEN` chung và không cấp phiên. Mobile dùng [từ chối chung](uc-02-ui.md#dang-nhap-bi-tu-choi). Người dùng có thể thử lại khi đủ điều kiện, hoặc chọn A2. Mở khóa tạm giữ nguyên hiệu lực của khóa quản trị. | [04](#scn-uc02-04), [06](#scn-uc02-06) |
| E5 · Bước 1–3, API trả 503 hoặc Mobile mất kết nối | Mobile hiện [chưa nhận được kết quả đăng nhập](uc-02-ui.md#dang-nhap-thu-lai) và cho người dùng chủ động thử lại. Mobile chỉ vào hệ thống khi đã nhận phiên cho lần gửi hiện hành. | [08](#scn-uc02-08) |
| E6 · A1.2–3, bài không còn công khai, tải lại lỗi hoặc thao tác không còn được phép | 404 từ `getPublicPost` → [bài không còn khả dụng](uc-02-ui.md#bai-khong-kha-dung). 503 hoặc mất kết nối khi tải lại → [thử tải lại bài](uc-02-ui.md#bai-thu-tai-lai) bằng phiên đã nhận. Khi bài vẫn công khai nhưng thao tác không còn phù hợp hoặc Core từ chối, quay lại [chi tiết và báo không thể tiếp tục](uc-02-ui.md#thao-tac-bi-tu-choi). | [05](#scn-uc02-05), [08](#scn-uc02-08) |

Mobile áp dụng phản hồi cho lần gửi, màn, email chuẩn hóa và đích điều hướng còn hiệu lực. Phản hồi đến muộn của email cũ không tác động đến form đang sửa của email mới. Mobile hủy hoặc bỏ qua yêu cầu cũ khi rời luồng. Core sở hữu thứ tự và tính nhất quán của bộ đếm và khóa khi có các lượt đồng thời.

## Giao diện đi kèm

[UC02 UI 0.3 · Chờ duyệt](uc-02-ui.md) ghi ba lối từ Bảng tin, màn đăng nhập, các trạng thái lỗi và đường quay lại chi tiết bài. Mobile chỉ hiện **Gửi lại email xác thực** trên màn đăng nhập sau phản hồi `403` theo A2. **Nhập liên kết xác thực** thuộc màn [Kiểm tra email của UC01](../uc-01/uc-01-ui.md#kiem-tra-email). [Quên mật khẩu?](../uc-03/uc-03-ui.md#diem-vao-dang-nhap) dẫn sang UC03.

## Bàn giao triển khai

| Lớp | Trách nhiệm và nguồn hợp đồng |
| --- | --- |
| Mobile | Thu credential, quản lý trạng thái form và điều hướng, xử lý 200, 400, 401, 403, 429, 503 và mất kết nối. Tính thời gian chờ từ `Retry-After` của yêu cầu tương ứng. Dùng phiên Bearer cho operation cần định danh, bỏ mật khẩu khỏi điều hướng và log. |
| Core · Cấp phiên | `createPasswordSession` (POST /auth/sessions) không yêu cầu Bearer đầu vào. Dùng [EmailAndPassword](../../../api/core/v1/components/schemas/EmailAndPassword.yaml), trả [Session](../../../api/core/v1/components/schemas/Session.yaml), lỗi theo [Problem](../../../api/core/v1/components/schemas/Problem.yaml). Lưu chuỗi sai và khóa nhất quán. Xem [operation và ví dụ](../../../api/core/v1/paths/accounts.yaml). |
| Core · Phiên và quyền | `getCurrentSession` (GET /auth/sessions/current) dùng [`CoreSession`](../../../api/core/v1/components/security-schemes.yaml), trả [SessionView](../../../api/core/v1/components/schemas/SessionView.yaml) để xác minh phiên khi cần. Core kiểm quyền chi tiết ở operation đích. Giữ `revokeCurrentSession` cho vòng đời phiên. |
| Core · UC13 | `getPublicPost` giữ bản công khai đã che. `getClaimQuestions` và `submitClaim` kiểm `CoreSession` và điều kiện áp dụng theo tài nguyên. [Chi tiết bài](../../../api/core/v1/paths/posts.yaml) · [Tương tác](../../../api/core/v1/paths/interactions.yaml) |
| Core · UC27 | Yêu cầu thiết kế `moderateAccount` quy định phiên Admin, thẩm quyền theo loại khóa và audit khi mở khóa tạm. Checkout hiện có tra cứu tài khoản. [Ghi chú hợp đồng UC02](../../../api/core/v1-notes.md#uc02-login) · [Phạm vi Core](../../../core-api/scope.md) |
| Gateway và Worker | Gateway giữ `/api/v1` qua HTTPS. Thông báo khóa trong phạm vi này xuất hiện đồng bộ trên Mobile từ 429. Gửi lại email theo A2 bàn giao sang Core và Worker của UC01. |

## Kịch bản nghiệm thu

Các số “tiêu chí” bên dưới trỏ tới sáu tiêu chí trong yêu cầu UC02. SEC bám nghĩa vụ trong [quy tắc nghiệp vụ](../../../core-api/domain-rules.md) và [ghi chú hợp đồng](../../../api/core/v1-notes.md#uc02-login). Các mốc PERF đề xuất đo ở Mobile. [Nghiệm thu Core](../../../core-api/acceptance-tests.md#uc02).

<a name="hoi-quy-ba-loi-vao"></a>
**Hồi quy ba lối từ Bảng tin · Mobile.** Khi chưa đăng nhập, lần lượt bấm **Đăng bài**, **Tin nhắn** và **Hồ sơ**. Mỗi lối phải mở cùng màn đăng nhập ban đầu, với hai nút xác thực được ẩn. Gửi thông tin đăng nhập của tài khoản thử chưa xác thực. Sau `403`, chọn **Gửi lại email xác thực** để sang UC01, rồi kiểm **Nhập liên kết xác thực** trên màn Kiểm tra email sau `202`. Thoát màn từ chối và mở lại đăng nhập qua một lối khác để kiểm trạng thái `403` cũ đã được xóa. [SCN-UC02-06](#scn-uc02-06) · [Ca Android](../../../../tests/e2e/android/support/android-uc.py#L161)

| SCN và nguồn | Người thực hiện, điều kiện và hành động | Kết quả đạt, lớp và tiêu chí áp dụng |
| --- | --- | --- |
| <a name="scn-uc02-01"></a>SCN-UC02-01 · Tiêu chí 1, bước 1–4 | Thành viên và Admin chưa đăng nhập, tài khoản đã xác thực và không khóa. Gửi thông tin đúng, sau đó gọi thao tác hợp quyền và thiếu quyền. | `createPasswordSession` trả 200 với vai trò và hạn đúng, Mobile chuyển đích đúng. `getCurrentSession` đọc đúng chủ thể bằng Bearer. Core từ chối thao tác ngoài quyền, kể cả Admin thiếu quyền chức năng. SEC credential qua HTTPS, phiên và phân quyền. PERF đo từ lúc gửi đến lúc Mobile nhận và áp dụng kết quả. |
| <a name="scn-uc02-02"></a>SCN-UC02-02 · Tiêu chí 2, E2 | Khách thử sai mật khẩu của email đã có tài khoản và thử email chưa đăng ký với body hợp lệ. | `createPasswordSession` trả 401 và cùng mã lỗi công khai trước ngưỡng. Core ghi đúng một lượt cho mỗi lần sai và không tạo tài khoản mới. Mobile hiện cùng lỗi. SEC phản hồi chung và chuẩn hóa. |
| <a name="scn-uc02-03"></a>SCN-UC02-03 · Tiêu chí 3, E3 | Khách sai năm lần liên tiếp trong 15 phút. Dùng đồng hồ kiểm soát thử lại với lượt cũ đã đủ 15 phút. | Bốn lần đầu 401, lần thứ năm trong cửa sổ trả 429 với `Retry-After` bằng 900 khi khóa vừa bắt đầu. Lượt đủ 15 phút rời cửa sổ trước khi tính lần mới. Mobile báo khóa và thời gian chờ đúng email. SEC cửa sổ và phản hồi chung. |
| <a name="scn-uc02-04"></a>SCN-UC02-04 · Tiêu chí 4, E3–E4 | Khách bị khóa tạm nhập đúng trước, đúng tại và sau hạn. Admin có và thiếu thẩm quyền thử mở khóa. Có fixture vừa khóa tạm vừa khóa quản trị. | Trước hạn trả 429, không dời mốc. Tại và sau hạn Core xét điều kiện lại. Admin đủ quyền chỉ mở đúng loại, có audit và xóa chuỗi sai tương ứng. Admin thiếu quyền bị từ chối. Khóa quản trị còn hiệu lực tiếp tục chặn cấp phiên. SEC quyền theo loại khóa và audit. |
| <a name="scn-uc02-05"></a>SCN-UC02-05 · Tiêu chí 5, A1, E6 | Khách chọn gửi yêu cầu từ chi tiết Found trên staging. Thử tài khoản tác giả, thành viên khác và bài bị đóng hoặc ẩn trong lúc đăng nhập. | Mobile quay lại đúng bài. Tác giả mở UC16. Thành viên khác mở UC15 bằng thao tác chủ động. Bài mất quyền công khai dùng trạng thái không khả dụng. SEC kiểm lại theo phiên và tài nguyên. |
| <a name="scn-uc02-06"></a>SCN-UC02-06 · Tiêu chí 6, A2, E4 | Khách nhập đúng mật khẩu trước khi xác thực, rồi hoàn tất UC01 và thử lại. Thử 403 của khóa quản trị để so sánh. | Trước xác thực, 403 chung, không cấp phiên và thao tác cần Bearer bị từ chối. Mobile có lựa chọn gửi lại theo UC01. Sau xác thực, khi đủ điều kiện UC02, Core cấp phiên. SEC điều kiện tài khoản và phản hồi chung 403. |
| <a name="scn-uc02-07"></a>SCN-UC02-07 · Tiêu chí 2–4, E2–E3 | Nhiều thiết bị gửi tại ngưỡng khóa cho cùng email với khác biệt hoa/thường. Thử chuỗi mới sau lần đăng nhập thành công. | Core dùng cùng khóa đếm, chỉ đặt một mốc bắt đầu khóa, không kéo dài khi có yêu cầu đến sau. Đăng nhập thành công cắt chuỗi trước đó. SEC tính nhất quán khi đồng thời. |
| <a name="scn-uc02-08"></a>SCN-UC02-08 · E1, E5, E6 và hợp đồng lỗi | Mobile gửi body lỗi, gặp 503 hoặc mất mạng, đổi email hay rời màn khi có phản hồi chậm. Sau khi nhận phiên, làm tải lại bài thất bại rồi thử lại. | 400 không tính lần sai. Mobile cho sửa hoặc thử đúng thao tác, bỏ kết quả cũ và không gửi đăng nhập lại khi chỉ lỗi tải bài. SEC đúng ngữ cảnh và bảo vệ credential. |

## Điểm duyệt và kiểm chứng

- Tám SCN có đầu vào và tiêu chí đạt để chuyển sang triển khai. Mobile hiện có điểm vào đăng nhập từ UC01. Nghiệm thu vận hành cần phiên thật, dữ liệu khóa có thể điều khiển và điều hướng UC13 trên ứng dụng.
- Nhóm sản phẩm và Mobile cần duyệt màn đích Admin/thành viên, câu chữ, nút thử lại sau khi Admin mở khóa sớm và việc giữ ngữ cảnh khi đi vòng qua UC01. Nếu sản phẩm cần thông báo khóa ngoài Mobile, cần chốt kênh và điều kiện gửi. Phần đo PERF có hai mốc đề xuất và chưa có ngưỡng định lượng.
- Xem [bản ghi rà soát, nguồn cố định và kiểm chứng](../../runs/uc-02-0.2/verification.md).
