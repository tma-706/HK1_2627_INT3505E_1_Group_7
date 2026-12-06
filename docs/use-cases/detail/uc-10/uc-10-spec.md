# UC10 · Đóng bài và xác nhận trao trả

**Đặc tả 0.2 · Pending approval · 07/12/2026** · [UI 0.2](uc-10-ui.md) · [Bản ghi kiểm tra](../../runs/uc-10-0.1/verification.md)

## Mục tiêu, phạm vi và nguồn

Kết thúc vòng đời bài Lost hoặc Found khi tác giả đóng bài hoặc hai bên xác nhận đã trao trả. Tác giả và đối tác đã được chấp nhận trong đúng tương tác Lost (UC18) hoặc Found (UC16) là hai bên trao trả. Tác giả có thêm quyền đóng bài thông thường và mở lại. Admin có quyền xem danh sách cần xử lý theo phân quyền của Core.

- **R1:** Yêu cầu UC10 ngày 07/12/2026, luồng trao trả và tiêu chí hai xác nhận, nhắc 24/48 giờ. Quyết định cùng ngày dừng xác nhận từ mốc 72 giờ.
- **R2:** Luồng phụ của UC10 về lý do đóng, mở lại trong 7 ngày, hủy song phương và chat chỉ đọc UC19.
- **R3:** Yêu cầu còn chờ sau 7 ngày vào danh sách Admin; quyết định cùng ngày dùng luồng Báo cáo hiện có cho tranh chấp.
- **Bản nền:** Core REST v1 `1d6274d` kèm diff UC10 trong checkout, OpenAPI 3.1.0, API 1.0.0 dưới `/api/v1`. [Hợp đồng](../../../api/core/v1/openapi.yaml) · [Bàn giao v1](../../../api/core/v1-notes.md) · [Quy tắc vòng đời](../../../core-api/domain-rules.md) · [Phạm vi](../../../core-api/scope.md) · [Tiêu chí nghiệm thu](../../../core-api/acceptance-tests.md)
- **Phụ thuộc:** UC08 mở chi tiết bài của tác giả; UC16/18 xác lập tương tác đủ điều kiện; UC19 cung cấp hội thoại; UC20 hiển thị thông báo; UC22/26 tiếp nhận và quản lý báo cáo. [Sơ đồ gốc](uc-10-sequence.md) là tài liệu tham khảo. Đặc tả này dùng các quyết định và hợp đồng đã rà ngày 07/12.

## Luồng chính

**Tiền điều kiện.** Phiên còn hiệu lực, email đã xác thực, tài khoản đủ quyền theo chính sách khóa. Bài đang `open` và có tương tác đã chấp nhận. Người thao tác là tác giả hoặc đối tác của chính tương tác đó.

1. **M1.** Tác giả mở chi tiết từ **Bài của tôi** hoặc một trong hai bên vào từ hội thoại của tương tác. Người thao tác chọn **Đã trao trả** và xác nhận khởi tạo. [Điểm vào và xác nhận](uc-10-ui.md#bat-dau)
2. **M2.** Core kiểm lại quyền và trạng thái. `closePost` với `returnedViaApp` lưu xác nhận đầu tiên và chuyển bài sang `pendingReturnConfirmation` trong cùng thao tác. Trả yêu cầu kèm `startedAt`, `confirmationDueAt` và `needsReviewAt`. Người khởi tạo thấy đang chờ bên kia. [Đang chờ](uc-10-ui.md#cho-xac-nhan)
3. **M3.** Hệ thống nhắc bên còn lại ở từng mốc 24 và 48 giờ tính từ `startedAt` nếu yêu cầu còn chờ tại mốc đó. Bên còn lại mở yêu cầu từ hội thoại hoặc thông báo nếu xác định được ngữ cảnh bài, xem hạn rồi chọn **Xác nhận đã nhận hoặc trao đồ**. [Nhắc và xác nhận](uc-10-ui.md#cho-xac-nhan)
4. **M4.** Trước mốc 72 giờ, `confirmPostReturn` chấp nhận xác nhận của bên còn lại trên đúng yêu cầu đang chờ. Core chuyển yêu cầu sang `confirmed` và bài sang `returned`, trả bài đã trao trả và `activeReturnRequestId: null`. Mobile cập nhật màn đang xem theo kết quả Core; UC19 chuyển sang chỉ đọc. [Hoàn tất và chat](uc-10-ui.md#ket-qua)

## Luồng thay thế

| Nhánh | Điểm rẽ và điều kiện | Kết quả và bước tiếp |
| --- | --- | --- |
| A1 · Đóng thông thường | Tại M1, tác giả chọn **Đóng bài** và chọn đã tìm thấy bằng cách khác, đăng nhầm hoặc không còn nhu cầu. | Core kiểm tác giả qua `closePost`. Bài `closed`, chat chỉ đọc. Quay lại chi tiết cùng bài. [Đóng bài](uc-10-ui.md#dong-mo-bai) · SCN-UC10-06 |
| A2 · Mở lại | Sau A1, tác giả chọn **Mở lại bài** trong 7 ngày kể từ lần đóng hiện hành, khi bài chưa có tương tác được chấp nhận và visibility khác `hidden` và `removed`. | `reopenPost` trả `open`; Mobile cập nhật chi tiết từ phản hồi. Thao tác không dùng cho bài đã trao trả. [Mở lại](uc-10-ui.md#dong-mo-bai) · SCN-UC10-07 |
| A3 · Hủy song phương | Sau M2, từng bên ghi ý kiến của mình trên yêu cầu còn chờ qua `setMyReturnCancellation`. | Nếu thiếu hai ý kiến đồng ý, bài giữ trạng thái chờ. Khi đủ, yêu cầu thành `cancelled`, bài về `open`; Mobile cập nhật màn hiện tại từ phản hồi. [Hủy trao trả](uc-10-ui.md#huy-trao-tra) · SCN-UC10-05 |
| A4 · Tranh chấp | Từ yêu cầu trao trả, một trong hai bên dùng luồng **Báo cáo**. | `reportPost` nhận `reason: other` và `returnRequestId`; trả biên nhận. Admin xem yêu cầu ngay qua danh sách cần xử lý. Trạng thái bài và yêu cầu giữ nguyên khi gửi báo cáo. [Báo cáo và Admin](uc-10-ui.md#bao-cao) · SCN-UC10-08 |

## Luồng ngoại lệ

| Nhánh | Điểm rẽ và điều kiện | Kết quả và phục hồi |
| --- | --- | --- |
| E1 · Hết hạn | Tại M3/M4, đồng hồ Core đạt hoặc vượt `confirmationDueAt` và yêu cầu còn chờ. | Xác nhận trả `409 RETURN_CONFIRMATION_CONFLICT`. Mobile hướng dẫn vuốt xuống để làm mới và hiển thị đã hết hạn sau khi đối chiếu trạng thái. Từ `needsReviewAt`, yêu cầu còn chờ xuất hiện trong danh sách Admin, bài vẫn chờ. [Hết hạn](uc-10-ui.md#het-han) · SCN-UC10-03/04 |
| E2 · Trạng thái thay đổi | M1–M4 hoặc A1–A3, Core phát hiện thao tác xung đột với trạng thái hiện hành. | Dùng phản hồi xung đột của operation; người dùng vuốt xuống để làm mới đúng bài và yêu cầu rồi tiếp tục với hành động còn hợp lệ. Xác nhận và đồng thuận hủy đồng thời chỉ có một kết quả cuối. Kết quả của màn cũ không ghi đè ngữ cảnh bài, yêu cầu hoặc phiên mới. [Vuốt xuống để làm mới](uc-10-ui.md#phuc-hoi) · SCN-UC10-05/09 |
| E3 · Quyền hoặc dữ liệu | Bất kỳ bước nào có phiên mất hiệu lực, thiếu quyền, ID không khớp hoặc dữ liệu gửi sai. | `401` dẫn về đăng nhập, `403` hiện giới hạn truy cập, `404` hiện mục không khả dụng mà không tiết lộ dữ liệu riêng tư, `400` hiện lỗi cạnh thao tác hoặc trường liên quan. [Phục hồi](uc-10-ui.md#phuc-hoi) · SCN-UC10-09 |
| E4 · Mạng hoặc dịch vụ | Lượt đọc hoặc ghi bị gián đoạn hoặc trả `503`. | Người dùng vuốt xuống để làm mới khi lượt đọc lỗi. Khi chưa rõ kết quả ghi, giữ dữ liệu đã nhập và dùng cùng cử chỉ để đối chiếu trạng thái hoặc biên nhận trước khi cho gửi lại. [Phục hồi](uc-10-ui.md#phuc-hoi) · SCN-UC10-09 |

## Bàn giao triển khai

| Lớp | Trách nhiệm và hợp đồng |
| --- | --- |
| Mobile | Dựa vào dữ liệu phiên, quyền và trạng thái từ Core để trình bày; hiển thị giờ địa phương có ngày và giờ, khóa gửi lặp trong lúc chờ. Giữ ngữ cảnh bài/yêu cầu khi chuyển từ chi tiết, hội thoại hoặc Báo cáo. Các thao tác đa tài khoản và lịch nhắc thuộc đường Core HTTP. APK dùng SQLite offline chưa có nguồn trạng thái chung cho hai phía. |
| Core | `closePost` dùng `ClosePost → ClosureResult`; `getReturnRequest` trả `ReturnRequest`; `confirmPostReturn` và `setMyReturnCancellation` dùng `ReturnConfirmation` và `ReturnCancellation`, cùng trả `PostLifecycle` như `reopenPost`. Kiểm phiên, quan hệ `postId`–`requestId`–`interactionId`, vai trò và thời gian ngay khi ghi. Cập nhật yêu cầu và bài nhất quán. [Routes và ví dụ](../../../api/core/v1/paths/posts.yaml) |
| Worker / thông báo | Mốc do Core tính từ `startedAt`; xử lý lại lịch mà không tạo thêm nhắc cho cùng yêu cầu và mốc. Bên nhận đọc sự kiện `returnReminder` qua `listMyNotifications`. Đo thời điểm thông báo được tạo và xuất hiện qua API riêng với thời gian HTTP; chưa có ngưỡng độ trễ được chốt. [Thông báo và chat](../../../api/core/v1/paths/communication.yaml) |
| Báo cáo / Admin | `reportPost` mở rộng với `ReturnDisputeReport`; `getMyReportReceipt` giới hạn người gửi; `listPendingReturnReviews` kiểm quyền Admin. Kiểm báo cáo lặp theo bên và yêu cầu; tranh chấp không tính vào ngưỡng ẩn bài công khai. [Hợp đồng kiểm duyệt](../../../api/core/v1/paths/moderation.yaml) |

## Kịch bản nghiệm thu

| ID | Thiết lập, thao tác và điều kiện đạt | Operation hoặc lớp | Nguồn / tiêu chí |
| --- | --- | --- | --- |
| SCN-UC10-01 | Với cả Found và Lost đủ điều kiện, chạy từng biến thể tác giả hoặc đối tác khởi tạo. Sau lượt đầu bài còn chờ. Bên khởi tạo không thể tự hoàn tất. Bên kia xác nhận trước 72 giờ thì bài đã trao trả, yêu cầu đã xác nhận và chat chỉ đọc. | Core, Mobile, UC19 | R1/R2 · Quyền tài nguyên, tính nguyên tử |
| SCN-UC10-02 | Giả lập đồng hồ trước và tại 24/48 giờ. Kiểm đúng bên cần xác nhận nhận một nhắc ở mỗi mốc còn chờ, kể cả chạy lịch lặp; yêu cầu kết thúc trước một mốc không phát nhắc ở mốc đó. | Worker, `listMyNotifications` | R1 · Cách ly người nhận, trễ theo mốc và số nhắc trùng |
| SCN-UC10-03 | Tài khoản đối tác gửi xác nhận tại đúng 72 giờ và sau đó. Cả hai lượt trên yêu cầu còn chờ trả 409, trạng thái giữ nguyên. | `confirmPostReturn`, Mobile | R1 · Biên thời gian Core |
| SCN-UC10-04 | Với yêu cầu chờ và chưa tranh chấp, kiểm trước và tại ngày thứ 7. Mục xuất hiện từ mốc 7 ngày với Admin có quyền; bài vẫn chờ. | `listPendingReturnReviews` | R3 · Thời gian, quyền Admin |
| SCN-UC10-05 | Một bên đồng ý hoặc bên kia chưa đồng ý thì bài vẫn chờ. Hai bên đồng ý thì yêu cầu hủy, bài mở. Cho xác nhận chạy đồng thời với lượt đồng ý thứ hai và kiểm chỉ một kết quả cuối. | `setMyReturnCancellation`, Core, Mobile | R1/R2 · Quyền ghi ý kiến, cạnh tranh giao dịch |
| SCN-UC10-06 | Thử cả ba lý do đóng bằng tài khoản tác giả và bằng đối tác. Chỉ tác giả đóng được và chat chuyển chỉ đọc nếu có hội thoại. | `closePost`, UC19 | R2 · Quyền theo vai trò |
| SCN-UC10-07 | Tác giả mở bài đủ điều kiện trước khi hết 7 ngày. Thử quá hạn, đã từng có tương tác được chấp nhận, Hidden/Removed, Returned và người ngoài. Chỉ trường hợp đủ điều kiện chuyển sang mở. | `reopenPost`, Mobile | R2 · Quyền, trạng thái và hiển thị |
| SCN-UC10-08 | Một bên gửi tranh chấp đúng yêu cầu, kể cả Lost riêng tư. Có biên nhận, Admin thấy ngay và bài giữ nguyên. Thử báo cáo lặp, người ngoài và ID sai bài; kiểm cách ly dữ liệu và ngưỡng ẩn công khai. | `reportPost`, `getMyReportReceipt`, Admin | R3 · Quyền tài nguyên, chống ghi lặp |
| SCN-UC10-09 | Thử mất phiên, mất quyền, sai dữ liệu, phản hồi chậm trên màn cũ và mất phản hồi sau khi ghi. UI bỏ phản hồi sai ngữ cảnh, không lộ dữ liệu riêng và cho vuốt xuống để đối chiếu kết quả trước khi thử ghi lại. | Core, Mobile | R1–R3 · Bảo vệ phiên và dữ liệu, phục hồi lỗi |

**Điểm cần chốt để nghiệm thu UI.** `ReturnRequest` chưa cung cấp vai trò theo người xem hoặc ý kiến hủy của từng bên. `PostLifecycle` chưa trả căn cứ xác định quyền mở lại. Thông báo chỉ có ID yêu cầu trong khi lượt đọc yêu cầu cần cả ID bài. Những thiếu hụt này ảnh hưởng M3, A2, A3 và phần UI của SCN-UC10-02/05/07: cần nguồn chiếu hoặc cách điều hướng có đủ ngữ cảnh trước khi nghiệm thu các hành động tương ứng. Hàng đợi có thể nghiệm thu bằng API; xử lý cuối của Admin và giao diện quản trị thực tế chờ đặc tả. Các SCN trên là tiêu chí dự kiến; chưa chạy luồng UC10 trên Core hoặc Android.
