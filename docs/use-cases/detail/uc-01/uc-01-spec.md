# UC-01 · Đăng ký và xác thực email

**Đặc tả 0.3 · Phạm vi triển khai đã duyệt**

## Phạm vi APK Android online

APK online gửi đăng ký qua Core, nhận 202 rồi chờ email xác thực. Người dùng mở liên kết hoặc dán liên kết vào APK. Sau khi Core trả 204, APK cho chuyển sang đăng nhập như mô tả bên dưới. [Kiến trúc Android](../../../project-overview.md#đăng-ký-xác-thực-email-và-đăng-nhập-trên-android-online)

## Phạm vi APK Android

APK gửi đăng ký đến Core và chuyển sang màn kiểm tra email khi nhận `202`. Worker gửi thư xác thực để người dùng kích hoạt tài khoản. [Màn đăng ký](../../../../apps/mobile/src/features/auth/AuthScreen.tsx)

## Mục tiêu, phạm vi và nguồn

Khách tạo tài khoản bằng email và mật khẩu. Core chỉ cho tài khoản dùng chức năng yêu cầu đăng nhập sau khi email được xác thực và phiên hợp lệ được cấp theo UC02.

- **Tác nhân chính** là Khách chưa đăng nhập. Mobile nhận thao tác của khách, Core quản lý tài khoản và quyền, Worker gửi thư qua nhà cung cấp email theo luồng liên quan UC20.
- **Phạm vi** gồm đăng ký, kiểm tra hộp thư, mở liên kết, gửi lại, xử lý lỗi và kiểm tra điều kiện cấp phiên. UC02 sở hữu luồng đăng nhập đầy đủ.
- **Nguồn nghiệp vụ** là yêu cầu “review và cập nhật uc-01” trong hội thoại, gồm Luồng chính bước 1–5, mục Luồng phụ và ngoại lệ và sáu tiêu chí chấp nhận theo thứ tự trong yêu cầu. Bản này đặt ID cho bước, nhánh và SCN để truy vết trong tài liệu.
- **Hợp đồng** là [Core REST `/api/v1`](../../../api/core/v1/openapi.yaml) phiên bản `1.0.0`, commit nền `00a9b3d` cùng diff UC01 trong checkout. File [accounts.yaml](../../../api/core/v1/paths/accounts.yaml) tại lúc soạn có SHA-256 `2da9686c98a429c0ee2524deee3055f023f108f00c0eb1bc51b45b3363e0c820`. Xem [ghi chú UC01](../../../api/core/v1-notes.md#uc01--đăng-ký-và-xác-thực-email), [phạm vi](../../../core-api/scope.md) và [quy tắc Core](../../../core-api/domain-rules.md).
- **UI** tham chiếu [UI guidelines 0.2](../../../design/ui-guidelines.md) (chờ duyệt), SHA-256 `776541b35a1d4016c771fa6f763bebb45789c180c19ceb0bdad67e892cc59372`. Kiến trúc và ranh giới theo [bối cảnh dự án](../../../../.agents/lost-and-found-context.md) tại `00a9b3d`.

<a name="main-flow"></a>
## Luồng chính

**Kích hoạt** khi khách chọn “Đăng ký”. **Điều kiện trước** gồm chưa đăng nhập và email chưa có tài khoản đối với luồng thành công. Core kiểm tra điều kiện duy nhất ở bước 2.

1. **Khách và Mobile.** Khách nhập email, mật khẩu ở [màn đăng ký](uc-01-ui.md#dang-ky), chọn “Đăng ký”, rồi Mobile gọi `registerAccount` và hiện [đang gửi](uc-01-ui.md#dang-ky-dang-gui).
2. **Core.** Chuẩn hóa email, kiểm duy nhất tại thời điểm ghi và lưu tài khoản chưa xác thực cùng việc gửi thư trong một giao dịch. Core trả `202` và `Location`. Mobile mở [màn kiểm tra email](uc-01-ui.md#kiem-tra-email) và chỉ thông báo yêu cầu đã tiếp nhận.
3. **Worker và dịch vụ email.** Worker xử lý việc gửi, thư chứa liên kết có hiệu lực 15 phút kể từ lúc Core cấp token. Khi thư đến, khách mở liên kết từ [ứng dụng email](uc-01-ui.md#mo-thu-xac-thuc). Đây là điểm chuyển ra ngoài và quay lại ứng dụng hoặc trang đích đã cấu hình.
4. **Mobile và Core.** Client đưa token vào body của `verifyAccountEmail`, hiện [đang xác thực](uc-01-ui.md#dang-xac-thuc). Với token hợp lệ còn hạn, Core tiêu thụ token một lần và kích hoạt tài khoản trong cùng giao dịch.
5. **Mobile.** Khi nhận `204`, hiện [xác thực thành công](uc-01-ui.md#xac-thuc-thanh-cong) và chuyển sang UC02 khi khách chọn “Đăng nhập”.

**Điều kiện sau** khi thành công là tài khoản hoạt động. Nếu chưa có lần xác thực thành công, tài khoản mới vẫn chưa hoạt động. Mở lại token đã dùng không làm mất trạng thái hoạt động. Bước 5 kết thúc UC01, việc cấp phiên thực hiện theo UC02.

<a name="alternative-flows"></a>
## Luồng thay thế

| Nhánh | Điểm rẽ và điều kiện | Kết quả và bước tiếp theo | SCN |
| --- | --- | --- | --- |
| A1 · Email trùng | Bước 2, email đã chuẩn hóa thuộc một tài khoản, kể cả khi một yêu cầu đồng thời vừa ghi thắng. | Core từ chối tạo tài khoản và không xếp việc gửi thư mới. `202` đưa khách tới cùng [màn kiểm tra email](uc-01-ui.md#kiem-tra-email). | `SCN-UC01-01` |
| A2 · Gửi lại | Sau bước 2 hoặc E1, khách yêu cầu gửi lại qua [màn gửi lại](uc-01-ui.md#gui-lai-email). | Mobile hiện [đang gửi lại](uc-01-ui.md#gui-lai-dang-gui). Core áp dụng hạn mức theo email đã chuẩn hóa. Dưới hạn mức, `202` đưa khách về [màn kiểm tra email](uc-01-ui.md#kiem-tra-email). Core chỉ xếp việc gửi liên kết mới cho tài khoản chưa xác thực. Tiếp tục tại bước 3 nếu thư đến. | `SCN-UC01-04`, `SCN-UC01-05` |

<a name="exception-flows"></a>
## Luồng ngoại lệ

| Nhánh | Điểm rẽ và điều kiện | Kết quả và bước tiếp theo | SCN |
| --- | --- | --- | --- |
| E1 · Liên kết hết hạn | Bước 4, token đã tới mốc 15 phút. | Core trả `410`, giữ tài khoản chưa xác thực. Mobile hiện [liên kết không còn hiệu lực](uc-01-ui.md#lien-ket-khong-hieu-luc) và cho sang A2. Nếu phản hồi `410` áp dụng cho token đã dùng, UI dùng cùng trạng thái. | `SCN-UC01-03`, `SCN-UC01-04` |
| E2 · Vượt hạn mức | A2, yêu cầu thứ tư cho cùng email trong cửa sổ 15 phút. | Core trả `429` cùng `Retry-After`, không xếp việc mới. Trạng thái [chờ gửi lại](uc-01-ui.md#gui-lai-bi-gioi-han) dùng thời gian từ header. | `SCN-UC01-05` |
| E3 · Gửi thư thất bại | Bước 3, Worker gặp lỗi gửi. | Worker thử lại tối đa ba lần sau lần đầu rồi ghi nhận thất bại nếu vẫn lỗi. Biên nhận vẫn là `received`. Khách ở [màn kiểm tra email](uc-01-ui.md#kiem-tra-email) có thể chọn A2. | `SCN-UC01-07` |
| E4 · Chưa xác thực | Khách thử đăng nhập trước bước 5 dù mật khẩu đúng. | Core không cấp phiên. `403` là một phản hồi API đã khai báo. Màn đăng nhập dùng [trạng thái từ chối chung](uc-01-ui.md#dang-nhap-bi-tu-choi) nếu API không cung cấp lý do phân biệt được. Các chức năng yêu cầu phiên vẫn bị chặn. | `SCN-UC01-06` |
| E5 · Dữ liệu không hợp lệ | Bước 1, bước 4 hoặc A2, dữ liệu không hợp lệ hoặc client đọc được `400`. | Giữ khách ở màn tương ứng với [lỗi đăng ký](uc-01-ui.md#dang-ky-du-lieu-loi), [lỗi nhập email](uc-01-ui.md#gui-lai-du-lieu-loi) hoặc [liên kết không hợp lệ](uc-01-ui.md#lien-ket-khong-hop-le). Khách sửa dữ liệu hoặc sang A2. | `SCN-UC01-08` |
| E6 · Tạm thời không thể hoàn tất | Bước 1, bước 4 hoặc A2 nhận `503` hay mất kết nối. | UI giữ bước và đưa ra lựa chọn thử lại tại [đăng ký](uc-01-ui.md#dang-ky-thu-lai), [xác thực](uc-01-ui.md#xac-thuc-thu-lai) hoặc [gửi lại](uc-01-ui.md#gui-lai-thu-lai). Khi mất kết nối, UI chỉ báo chưa nhận được kết quả vì Core có thể đã xử lý. Với xác thực, khách cũng có thể thử đăng nhập. | `SCN-UC01-08` |

Mobile chặn thao tác lặp khi yêu cầu đang chờ. Mobile chỉ áp dụng phản hồi cho lần gửi hiện hành của màn và dữ liệu tương ứng. Ví dụ, phản hồi `429` cho email cũ không vô hiệu hóa gửi lại cho email vừa đổi. Core bảo đảm trạng thái đúng khi nhiều thiết bị hoặc yêu cầu cùng xử lý.

## Tài liệu UI đi kèm

[UC-01 UI phiên bản 0.5](uc-01-ui.md) mô tả các màn, trạng thái và đường chuyển. Ảnh hộp thư minh họa điểm chuyển sang dịch vụ bên ngoài. Trạng thái đăng nhập thuộc màn UC02 và được dẫn vào UC01 để kiểm tra điều kiện cấp phiên.

## Bàn giao triển khai

| Thành phần | Trách nhiệm và hợp đồng |
| --- | --- |
| Mobile | Thu dữ liệu, điều hướng, hết hạn và lỗi theo phản hồi quan sát được. Mở liên kết qua điểm đích được cấu hình. Sau xác thực, chuyển khách sang UC02 để đăng nhập và nhận phiên do Core cấp. |
| Core · Đăng ký | `registerAccount` (`POST /api/v1/accounts`) dùng [RegistrationCredentials](../../../api/core/v1/components/schemas/RegistrationCredentials.yaml). `202` trả [EmailRequestStatus](../../../api/core/v1/components/schemas/EmailRequestStatus.yaml) và `Location`. Core giữ quy tắc duy nhất, trạng thái và ghi việc gửi thư bền vững. |
| Core · Xác thực | `verifyAccountEmail` (`POST /api/v1/email-verifications`) dùng [EmailToken](../../../api/core/v1/components/schemas/EmailToken.yaml). `204` xác nhận kích hoạt. `410` đưa tới đường gửi lại. |
| Core · Gửi lại và biên nhận | `requestVerificationEmail` (`POST /api/v1/email-verification-requests`) dùng [EmailRequest](../../../api/core/v1/components/schemas/EmailRequest.yaml). `getEmailRequestStatus` (`GET /api/v1/email-request-status/{requestId}`) trả biên nhận chung. `429` thuộc thao tác gửi lại và dùng `Retry-After`. |
| Core · Phiên | `createPasswordSession` (`POST /api/v1/auth/sessions`) thực thi điều kiện tài khoản hoạt động. Các operation yêu cầu `CoreSession` kiểm tra credential và quyền theo tài nguyên. |
| Worker và email | Worker thực hiện gửi từ việc đã lưu và ghi kết quả theo UC20. Người dùng quan sát thư trong hộp thư và kết quả kích hoạt sau khi mở liên kết. |

Tham chiếu response và payload mẫu nằm trong [accounts.yaml](../../../api/core/v1/paths/accounts.yaml) và [Problem](../../../api/core/v1/components/schemas/Problem.yaml). SEC bám các nghĩa vụ đã có gồm phản hồi chung, bảo mật credential, thời hạn và dùng token một lần, hạn mức gửi lại và điều kiện cấp phiên. PERF phân biệt thời điểm nhận `202` và lúc thư tới hộp thư. Baseline UC01 chưa có mục tiêu định lượng cho hai thời điểm này.

<a name="acceptance-scenarios"></a>
## Kịch bản nghiệm thu

| ID và nguồn | Tác nhân, điều kiện và thao tác | Tiêu chí đạt và lớp kiểm tra |
| --- | --- | --- |
| <a name="scn-uc01-01"></a>`SCN-UC01-01` · Tiêu chí 1, A1 | Hai khách dùng cùng email sau chuẩn hóa. Thử lần lượt và đồng thời. | `registerAccount` trả biên nhận `202` cùng dạng và `GET` giữ `received`. Core lưu đúng một tài khoản và một việc gửi ban đầu. SEC kiểm tính duy nhất và phản hồi chung. |
| <a name="scn-uc01-02"></a>`SCN-UC01-02` · Tiêu chí 2, bước 1–3 | Khách dùng email mới, biểu mẫu hợp lệ, hộp thư thử nghiệm và đồng hồ kiểm soát được. Gửi đăng ký và kiểm tra thư trong hộp thư. | `202` có `Location`, Core lưu trạng thái chưa xác thực, Worker gửi liên kết và hạn token đúng 15 phút từ khi cấp. Quan sát riêng mốc tiếp nhận và mốc thư tới, chưa có ngưỡng PERF. |
| <a name="scn-uc01-03"></a>`SCN-UC01-03` · Tiêu chí 3, bước 4–5 | Khách mở token ngay trước khi hết hạn, sau đó gửi lại cùng token. | `verifyAccountEmail` trả `204` ở lần hợp lệ, Core chuyển tài khoản sang hoạt động đúng một lần và UI hiện thành công. Lần gửi lại token bị từ chối, tài khoản vẫn hoạt động. SEC kiểm token dùng một lần. |
| <a name="scn-uc01-04"></a>`SCN-UC01-04` · Tiêu chí 4, E1 và A2 | Khách chưa xác thực mở token tại hoặc sau mốc 15 phút, sau đó xin gửi lại dưới hạn mức. | Xác thực trả `410`, tài khoản giữ trạng thái cũ, UI có lối gửi lại và request hợp lệ nhận `202`. SEC kiểm hạn token. |
| <a name="scn-uc01-05"></a>`SCN-UC01-05` · Tiêu chí 5, A2 và E2 | Khách vừa đăng ký, gửi bốn yêu cầu cho cùng email sau chuẩn hóa trong 15 phút. | Ba yêu cầu đầu `202`, yêu cầu thứ tư `429` kèm `Retry-After`, không tạo việc gửi thứ tư. Mobile cho phép thử lại theo header. SEC kiểm quota theo email và việc gửi ban đầu nằm ngoài quota. |
| <a name="scn-uc01-06"></a>`SCN-UC01-06` · Tiêu chí 6 và E4 | Khách dùng mật khẩu đúng khi chưa xác thực, thử chức năng cần phiên, sau đó xác thực và đăng nhập lại đủ điều kiện UC02. | Không nhận phiên và không truy cập được trước xác thực. Sau xác thực và đăng nhập hợp lệ, Core cấp phiên theo UC02 và chức năng được phép sử dụng theo quyền của phiên. SEC kiểm CoreSession. |
| <a name="scn-uc01-07"></a>`SCN-UC01-07` · Ngoại lệ gửi lỗi và ghi chú UC20 | Worker gặp lỗi gửi liên tục ở tài khoản chưa xác thực. | Tối đa ba lần thử lại sau lần đầu, ghi thất bại nếu cạn lượt, giữ `received` và trạng thái tài khoản. Khách vẫn có thể tự gửi lại theo quota. |
| <a name="scn-uc01-08"></a>`SCN-UC01-08` · Phản hồi `400` và `503`, E5 và E6 | Khách gửi dữ liệu sai hoặc gặp lỗi tạm thời tại một trong ba thao tác. Mobile đang ở màn tương ứng. | Mobile hiển thị lỗi gần thao tác hoặc dữ liệu liên quan. UI cho sửa hoặc thử lại, không xác nhận thành công khi chưa có kết quả phù hợp. Không áp dụng phản hồi cũ vào dữ liệu mới. |

## Điểm duyệt và kiểm chứng

- Tám SCN đủ để chuyển thành nhiệm vụ triển khai theo hợp đồng đang dùng. Thông báo riêng về email trùng cần quyết định của nhóm sản phẩm và API nếu muốn bổ sung. SCN-UC01-01 hiện kiểm tra biên nhận chung.
- Điểm đích của liên kết và hành vi khi ứng dụng chưa cài cần Mobile và hạ tầng chốt trước khi nghiệm thu trên thiết bị. SCN-UC01-02–04 có thể kiểm ở Core bằng hộp thư thử nghiệm, phần điều hướng thiết bị chờ cấu hình.
- Điểm mở liên kết trên thiết bị cần xác minh sau triển khai. Chưa có ngưỡng để kết luận đạt PERF. Các kịch bản cần backend và Worker thực để chứng minh trạng thái, lưu trữ và gửi email. Xem [nghiệm thu Core](../../../core-api/acceptance-tests.md#uc01).
- Kiểm tra bản 0.1 đã đối chiếu năm operation với bản hợp đồng được ghi ở trên, kiểm tám ID nghiệm thu, kiểm đường dẫn và anchor của hai tài liệu và rà soát bản render của 16 ảnh. Kiểm tra này diễn ra ở mức tài liệu và minh họa.
- Với đặc tả 0.2 và UI 0.4, đã đối chiếu sáu tiêu chí với tám SCN, so khớp năm operation với OpenAPI, kiểm tra đường dẫn hai chiều và rà soát bản hiển thị của cả 17 hình theo hướng dẫn UI 0.2. Phần kiểm thử trên thiết bị và backend vẫn chờ bản triển khai.
