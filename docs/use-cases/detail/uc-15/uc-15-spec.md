# UC-15 · Gửi yêu cầu nhận đồ

**Đặc tả 0.4 · Chờ duyệt · 08/12/2026** · [Giao diện 0.3](uc-15-ui.md)

## Mục tiêu và phạm vi

Người tin mình là chủ món đồ trả lời câu hỏi về đặc điểm nhận dạng để tác giả bài đối chiếu và quyết định ở UC16. Tác nhân chính là thành viên có phiên hợp lệ, đã xác thực email và có quyền thực hiện thao tác. Khách có thể bắt đầu từ UC13 và đăng nhập qua UC02. UC07 cung cấp bộ câu hỏi. UC20 xử lý thông báo sau khi Core ghi yêu cầu. Rút yêu cầu, sửa câu trả lời trên cùng yêu cầu và nhận phản hồi cho bài Lost thuộc các phần vòng đời riêng.

Nguồn nghiệp vụ là Mục tiêu, Tiền điều kiện, Luồng chính, Luồng phụ và ba tiêu chí chấp nhận trong yêu cầu ngày 06/12/2026. Các quyết định cùng ngày giữ đích là **bài nhặt (Found)**, hiển thị đủ **1–3 câu xác minh đã lưu** theo UC07 0.2, và dùng điểm chuyển từ chi tiết sang màn gửi của **Mobile staging**. Nguồn kỹ thuật là Core REST 1.0.0 tại `759bce7`, gồm diff rà soát UC15, và mã Mobile staging HTTPS tại cùng revision. [Phạm vi và quy tắc](../../../core-api/scope.md#ánh-xạ-uc-sang-operationid) · [UC07 0.2](../uc-07/uc-07-spec.md) · [Bản ghi kiểm chứng](../../runs/uc-15-0.2/verification.md)

**Tiền điều kiện.** Bài Found đang mở (`open`), hiển thị (`visible`), có bộ câu hỏi xác minh và không có lượt trao trả đang hoạt động. Tương tác đã kết thúc vẫn thuộc lịch sử. Người gửi khác tác giả, chưa có claim đang chờ trên bài và còn lượt của chính mình trên bài đó.

**Điểm nối UC10.** Khi tác giả chọn một người, bài tạm ngừng nhận claim mới. Claim đang chờ khác còn hợp lệ hiện **Đang chờ kết quả trao trả**, kèm hạn và thông báo ở chi tiết. Nếu một bên hủy trước hạn, claim còn hợp lệ trở lại **Chờ duyệt**. Nếu trao trả hoàn tất hoặc đến hạn mà vẫn được giữ chờ, claim hết hiệu lực và hiện lý do. Sau khi hủy hoặc hết hạn, bài có thể nhận claim mới theo quota hiện hành. Các trạng thái đích này cần cập nhật hợp đồng đọc và Mobile. [UC10](../uc-10/uc-10-spec.md) · [Thiết kế](../uc-10/uc-10-ui.md#chon-nguoi)

**Kích hoạt.** Thành viên chọn **Gửi yêu cầu nhận đồ** từ [chi tiết bài nhặt](uc-15-ui.md#chi-tiet-bai).

<a name="luong-chinh"></a>
## Luồng chính

1. **M1 · Mobile và Core.** Mobile mở màn **Gửi yêu cầu nhận đồ**, hiện [đang tải](uc-15-ui.md#dang-tai) và gọi `getClaimQuestions` cho đúng bài và phiên ngay trong màn này. Core kiểm điều kiện và trả `200` với bộ câu hỏi hiện hành theo thứ tự đã lưu. Mobile hiện [biểu mẫu](uc-15-ui.md#bieu-mau) có một ô nhập cho mỗi câu. GET bị từ chối hoặc gián đoạn đi E1, E2 hoặc E6 tại màn gửi. [SCN-UC15-01](#scn-uc15-01) · [SCN-UC15-02](#scn-uc15-02)
2. **M2 · Thành viên và Mobile.** Nhập đủ nội dung cho mỗi câu rồi chọn [Gửi yêu cầu](uc-15-ui.md#san-sang-gui). Mobile bỏ khoảng trắng đầu cuối, gửi `submitClaim` với một câu trả lời theo mỗi `questionId`, hiện [đang gửi](uc-15-ui.md#dang-gui) và chặn bấm lặp. Core kiểm lại quyền, trạng thái bài, claim đang chờ, bộ ID và hạn mức. [SCN-UC15-01](#scn-uc15-01) · [SCN-UC15-03](#scn-uc15-03)
3. **M3 · Core và Mobile.** Core ghi claim `pending`, câu trả lời, một lượt gửi và sự kiện `newClaim` cho tác giả trong cùng giao dịch. Claim đầu tiên ghi thành công khóa câu hỏi. Core trả `201` với claim và `Location`. Mobile hiện [đang chờ chủ bài duyệt](uc-15-ui.md#cho-duyet) và cho vào lịch sử ở A2. [SCN-UC15-01](#scn-uc15-01)

**Hậu điều kiện.** Yêu cầu đã lưu, người gửi đọc được kết quả và tác giả có thể duyệt ở UC16. Core đã xếp sự kiện cho tác giả. Thời điểm tác giả thấy thông báo thuộc nghiệm thu UC20. [Tích hợp Core](../../../core-api/integration-contracts.md)

<a name="luong-thay-the"></a>
## Luồng thay thế

- **A1 · Khách chọn nhận đồ trước M1.** Mở [đăng nhập UC02](uc-15-ui.md#dang-nhap). Khi có phiên, tải lại [đúng bài](uc-15-ui.md#chi-tiet-bai) và dùng quyền tác giả để hiển thị thao tác gửi hoặc duyệt. Nếu có nút gửi, thành viên chọn **Gửi yêu cầu nhận đồ** trên chi tiết để vào M1. Nếu hủy, kết thúc ý định gửi. Nếu bài bị ẩn hoặc gỡ, theo [không còn khả dụng ở UC13](../uc-13/uc-13-ui.md#khong-kha-dung). [SCN-UC15-02](#scn-uc15-02)
- **A2 · Xem yêu cầu đã gửi từ màn gửi.** Chọn **Yêu cầu của tôi** từ biểu mẫu, biên nhận ở M3 hoặc E5. Mobile gọi `listMyClaims` với `role=sent`. Hiện [đang tải](uc-15-ui.md#lich-su-dang-tai), [danh sách mới nhất trước](uc-15-ui.md#lich-su) hoặc [trống](uc-15-ui.md#lich-su-trong). Cuộn gần cuối tự [nạp yêu cầu cũ](uc-15-ui.md#lich-su-dang-tai-them) nếu có cursor. Nối theo `claimId` và giữ vị trí đọc. [Vuốt xuống](uc-15-ui.md#lich-su-vuot-xuong) ở đầu danh sách để lấy dữ liệu mới. Chạm hàng để [tải](uc-15-ui.md#chi-tiet-dang-tai) và [mở chi tiết](uc-15-ui.md#chi-tiet-yeu-cau) bằng `getClaim`. Chi tiết cũng hỗ trợ vuốt xuống. Quay lại từ chi tiết về danh sách, rồi về biểu mẫu của bài. Lỗi đọc đi E6. [SCN-UC15-05](#scn-uc15-05) · [SCN-UC15-06](#scn-uc15-06)
- **A3 · Quay lại trước khi xác nhận tại M1–M2.** Từ [màn gửi](uc-15-ui.md#san-sang-gui), nút quay lại và Back Android về bài đang xem. Nội dung đang nhập tồn tại trong lần mở màn. Nếu rời màn khi POST đang xử lý, kết quả ghi phải được xác minh qua A2 ở lần mở kế tiếp. [SCN-UC15-07](#scn-uc15-07)

<a name="luong-ngoai-le"></a>
## Luồng ngoại lệ

- **E1 · Phiên hoặc quyền không hợp lệ tại M1–M2.** `401` khi thiếu hoặc hết phiên ở [GET](uc-15-ui.md#phien-het-han) hoặc [POST](uc-15-ui.md#phien-het-han-khi-gui). `403` khi phiên thiếu quyền chức năng ở [GET](uc-15-ui.md#thieu-quyen) hoặc [POST](uc-15-ui.md#thieu-quyen-khi-gui). Bài của chính người gửi, bài ngoài phạm vi, bài ẩn hoặc gỡ và ID vắng dùng `404 RESOURCE_NOT_FOUND` ở [GET](uc-15-ui.md#khong-kha-dung) hoặc [POST](uc-15-ui.md#khong-kha-dung-khi-gui). Quay lại chi tiết, hoặc qua UC02 để tiếp tục khi cần phiên mới. [SCN-UC15-02](#scn-uc15-02) · [SCN-UC15-03](#scn-uc15-03)
- **E2 · Bài hoặc claim đổi tại M1–M2.** `409 ACTIVE_CLAIM_OR_POST_UNAVAILABLE` áp dụng khi người gửi đã có claim đang chờ hoặc bài hiển thị đã ngừng nhận claim, kể cả bài đã chấp nhận claim khác. GET cũng dùng mã này khi bài thiếu câu hỏi hoặc tài khoản đã hết lượt. Mobile hiện [lỗi đọc](uc-15-ui.md#xung-dot-khi-doc) hoặc [lỗi gửi](uc-15-ui.md#xung-dot-khi-gui). Người dùng có thể về bài hoặc vào A2 để xem yêu cầu đang chờ. [SCN-UC15-03](#scn-uc15-03) · [SCN-UC15-04](#scn-uc15-04)
- **E3 · Hết lượt tại M2.** Mỗi cặp tài khoản–bài có tối đa 3 lượt ghi thành công trong 30 ngày trượt. POST còn đáp ứng các điều kiện khác nhưng đã hết lượt trả [`429 CLAIM_ATTEMPT_LIMIT`](uc-15-ui.md#het-luot) với `Retry-After` tính đến lúc lượt cũ nhất đủ 30 ngày, làm tròn lên theo giây. Claim bị từ chối, rút hoặc hết hạn vẫn tính trong cửa sổ. Lượt đủ 30 ngày rời cửa sổ trước khi xét yêu cầu mới. Thành viên có thể thử khi bài và người gửi lại đủ điều kiện. [SCN-UC15-04](#scn-uc15-04)
- **E4 · Dữ liệu hoặc câu hỏi đổi tại M2.** Body sai cấu trúc nhận [`400`](uc-15-ui.md#du-lieu-bi-tu-choi). Với body đúng cấu trúc, tập `questionId` thiếu, trùng hoặc không khớp bộ hiện hành nhận `422 BUSINESS_RULE_VIOLATION`, mã trường `CLAIM_QUESTIONS_CHANGED` tại `answers`. Mobile tự [lấy câu hỏi hiện hành](uc-15-ui.md#cau-hoi-dang-tai-lai), hiện [bộ câu hỏi mới](uc-15-ui.md#cau-hoi-thay-doi), giữ nội dung cho ID vẫn còn và chờ người dùng gửi lại ở M2. Nếu lượt đọc này gián đoạn, đi E6. [SCN-UC15-05](#scn-uc15-05)
- **E5 · Chưa rõ đã ghi ở M2–M3.** Mất kết nối, hết thời gian hoặc `503` ở POST hiện [chưa rõ kết quả](uc-15-ui.md#chua-ro). Dừng nhập và gửi lại tại màn này. Thành viên dùng A2 để đối chiếu yêu cầu trước khi thử lại. Kết quả đóng màn, hủy request hoặc một trang lịch sử chưa có mục khớp chưa đủ để biết giao dịch đã commit hay chưa. Core chỉ tính lượt và ghi sự kiện khi claim được ghi thành công. [SCN-UC15-05](#scn-uc15-05)
- **E6 · Đọc gián đoạn tại M1, A2 hoặc E4.** Vuốt xuống từ đầu vùng nội dung để thử lại [câu hỏi](uc-15-ui.md#loi-tai), [danh sách](uc-15-ui.md#lich-su-gian-doan) hoặc [chi tiết yêu cầu](uc-15-ui.md#chi-tiet-gian-doan). Sau [lỗi đọc yêu cầu cũ](uc-15-ui.md#lich-su-loi-tai-them), giữ kết quả đã nhận, tạm dừng tự nạp và thử đúng cursor khi vuốt. Cursor hết hiệu lực thì dùng trang đầu. Lỗi phiên và quyền dùng trạng thái E1. [SCN-UC15-06](#scn-uc15-06) · [SCN-UC15-07](#scn-uc15-07)

## Bàn giao triển khai

- **Mobile staging HTTPS.** `AppNavigator` kiểm tác giả và mở màn tương ứng. `ClaimForm`, `ClaimList` và `ClaimDetail` dùng API claim. Chỉ áp dụng kết quả cho đúng lần mở màn, tài khoản/phiên, `postId`, `claimId` hoặc cursor tương ứng. Khi đổi ngữ cảnh, yêu cầu đang chờ bị ngừng ở client. Core vẫn có thể đã ghi POST. Các SCN nghiệp vụ dùng đích staging HTTPS. [Điều hướng](../../../../apps/mobile/src/AppNavigator.tsx) · [Mobile](../../../../apps/mobile/src/features/claims/ClaimChatFlow.tsx)
- **Core HTTP.** `getClaimQuestions` trả [VerificationQuestions](../../../api/core/v1/components/schemas/VerificationQuestions.yaml). `submitClaim` nhận [ClaimAnswerSubmission](../../../api/core/v1/components/schemas/ClaimAnswerSubmission.yaml) và trả [Claim](../../../api/core/v1/components/schemas/Claim.yaml). `listMyClaims` trả [MyClaimPage](../../../api/core/v1/components/schemas/MyClaimPage.yaml) theo phiên và vai trò. `getClaim` giới hạn theo cặp tài nguyên và quyền người gửi hoặc tác giả tương ứng. Dùng `CoreSession`, `Cache-Control: no-store` và `Problem` theo hợp đồng. [Operation, mã lỗi và ví dụ](../../../api/core/v1/paths/interactions.yaml) · [Ghi chú v1](../../../api/core/v1-notes.md#uc15--gửi-yêu-cầu-nhận-đồ)
- **PostgreSQL và xử lý nền.** Core tuần tự hóa nghiệp vụ ghi theo bài, tính lượt qua lịch sử `claimSubmitted` và khóa câu hỏi cùng lần commit đầu. Giao dịch ghi sự kiện `newClaim` vào outbox cho tác giả. Sự kiện cần được xử lý trước khi thông báo xuất hiện ở UC20. Hợp đồng có `withdrawClaim` và `resubmitClaimAnswers`. Hai route vòng đời này chưa đăng ký trong Core ở revision rà soát. [Handler giao dịch](../../../../apps/core/src/modules/claims/verification-claims.ts) · [Quy tắc nghiệp vụ](../../../core-api/domain-rules.md#vòng-đời-và-tính-nhất-quán)
- **SEC và PERF.** Kiểm phiên, quyền theo tài nguyên, giới hạn dữ liệu công khai, loại token, câu hỏi và câu trả lời khỏi log. Kiểm chống ghi lặp và tính quota tại Core. Đo riêng từ chạm tới khi thấy câu hỏi, từ chạm gửi tới khi thấy kết quả, và từ commit tới khi có thông báo cho tác giả. Theo dõi độ trễ HTTP của hai operation, lỗi và lượt hết thời gian theo mẫu đường dẫn. Nguồn UC15 chưa chốt ngưỡng cho ba phép đo. [Quy tắc Core](../../../core-api/domain-rules.md) · [Nghiệm thu](../../../core-api/acceptance-tests.md)

## Kịch bản nghiệm thu

<a name="scn-uc15-01"></a>
### SCN-UC15-01 · Gửi thành công với một và ba câu

**Thành viên · Mobile, GET/POST và PostgreSQL.** Trên hai bài Found đủ điều kiện có một và ba câu, mở biểu mẫu, thử để trống một ô, rồi điền đủ và gửi. Đạt khi thứ tự khớp GET, ô thiếu giữ nút gửi tắt, POST trả `201` với `Location` và `pending`, Mobile hiện biên nhận, và dữ liệu có một claim, một lượt và một `newClaim` đúng tác giả cho mỗi bài. Kiểm khóa câu hỏi sau claim đầu tiên. **Nguồn** M1–M3, Luồng chính, quyết định 1–3 câu và UC07. **SEC** Kiểm quyền, dữ liệu và tính nhất quán giao dịch. **PERF** Đo thời gian tải và gửi riêng.

<a name="scn-uc15-02"></a>
### SCN-UC15-02 · Phiên và quyền theo bài

**Khách, thành viên, tác giả và tài khoản bị từ chối · Mobile, UC02/13 và Core.** Thử đăng nhập thành công, hủy, đăng nhập bằng tác giả, phiên sai hoặc hết hiệu lực, chuyển tài khoản, bài Lost, ẩn, gỡ và ID vắng. Đạt khi Mobile đọc lại đúng bài sau đăng nhập, thành viên chạm gửi để mở màn UC15 rồi mới gọi GET câu hỏi, và tác giả không có hành động gửi. Gọi trực tiếp bằng tài khoản ngoài quyền phải nhận lỗi theo E1. API công khai loại câu hỏi và câu trả lời. Đối chiếu lỗi chung cho ID vắng và bài ngoài quyền. **Nguồn** M1, A1, E1, Tiền điều kiện, tiêu chí tự gửi và quyết định điểm chuyển ngày 06/12. **SEC** Phiên, quyền theo tài nguyên và phạm vi dữ liệu.

<a name="scn-uc15-03"></a>
### SCN-UC15-03 · Gửi trùng và bài đổi trạng thái

**Hai phiên cùng tài khoản, tác giả và thành viên · Mobile, POST và PostgreSQL.** Thử bấm lặp tại màn, rồi gửi hai POST đồng thời cho cùng cặp tài khoản–bài. Thử đóng, ẩn hoặc chấp nhận claim khác sau khi đã tải câu hỏi. Đạt khi một lần ghi thắng, một lượt được tính, một sự kiện được xếp và lần gửi thua nhận lỗi theo trạng thái hiện hành. Nếu bài mất quyền công khai, kiểm `404`. **Nguồn** M2, E1–E2, tiêu chí một claim hoạt động. **SEC** Kiểm lại và khóa khi ghi.

<a name="scn-uc15-04"></a>
### SCN-UC15-04 · Hạn mức và đúng biên 30 ngày

**Thành viên · GET/POST, PostgreSQL, Mobile.** Ghi ba claim hợp lệ cùng cặp tài khoản–bài, lần lượt đưa claim về trạng thái đã từ chối, đã rút hoặc hết hạn bằng fixture phù hợp. Thử ngay trước và tại mốc lượt đầu đủ 30 ngày bằng đồng hồ hoặc dữ liệu thời gian kiểm soát. Đạt khi GET trước biên trả `409`, POST hợp lệ trả `429` với `Retry-After` dương đúng mốc, sau biên nhận lượt mới. Đối chiếu tài khoản khác và bài khác có quota riêng. Mobile hiện lỗi hết lượt khi nhận POST `429`. **Nguồn** E2–E3 và tiêu chí lượt thứ tư. **SEC/PERF** Hạn mức theo tài nguyên và chủ thể.

<a name="scn-uc15-05"></a>
### SCN-UC15-05 · Dữ liệu cũ và phục hồi sau mất phản hồi

**Tác giả và thành viên · Mobile, GET/POST, lịch sử và PostgreSQL.** Thử body sai, rồi đổi câu hỏi trước lần ghi đầu tiên và gửi bằng ID cũ. Đạt khi Core trả lỗi theo E4, không ghi lượt, Mobile tải lại và người dùng chủ động xác nhận bộ mới. Làm mất phản hồi của một POST đã commit và một POST chưa ghi. Đạt khi Mobile báo chưa rõ, không tự gửi lại, mở đúng lịch sử cho tài khoản và chỉ xác nhận thành công khi tìm thấy yêu cầu tương ứng. **Nguồn** E4–E5, A2, UC07 và điều kiện ghi của Core. **SEC** Tính nhất quán và dữ liệu đúng phiên. **PERF** Thời gian phục hồi đo riêng.

<a name="scn-uc15-06"></a>
### SCN-UC15-06 · Lịch sử và chi tiết theo quyền

**Người gửi, người ngoài và tác giả · Mobile, `listMyClaims`, `getClaim`.** Thử danh sách trống, cuộn danh sách nhiều trang, nạp thêm lỗi, cursor sai và cặp bài–claim sai. Đạt khi mục cũ tự nối đúng thứ tự, giữ vị trí, không trùng ID và dừng khi hết cursor. Khi nạp thêm lỗi, vuốt xuống thử đúng lượt đọc, còn cursor hết hiệu lực thì đọc trang đầu. Kiểm danh sách chỉ có yêu cầu đã gửi của phiên, chi tiết hiện đúng câu trả lời theo quyền và Back về đúng điểm vào. **Nguồn** A2, E6, hợp đồng đọc và quyết định thiết kế giao diện 0.2. **SEC** Quyền theo tài nguyên và phân trang.

<a name="scn-uc15-07"></a>
### SCN-UC15-07 · Thử lại, rời màn và khả năng tiếp cận

**Thành viên · Android staging và test double.** Làm GET thất bại rồi vuốt xuống trên vùng nội dung rỗng hoặc ngắn. Đổi bài, thoát hoặc đổi phiên khi GET/POST còn chờ. Giả lập phản hồi cũ đến sau khi mở lại. Đạt khi lỗi có nhãn, vuốt hoặc hành động tương đương trong TalkBack thử đúng lượt GET, và phản hồi cũ không thay màn mới hay gửi thêm claim. Dùng TalkBack, cỡ chữ lớn và bàn phím mở để đọc từng câu, thao tác nút gửi và Back. **Nguồn** M1–M3, A3, E6, hướng dẫn UI 0.3 và giao diện UC15 0.2. **SEC** Ngữ cảnh phản hồi. **PERF** Thời gian phục hồi đọc.

## Trạng thái bàn giao

- **Điểm chuyển UC13 → UC15.** Quyết định ngày 06/12/2026 dùng Mobile staging cho A1, M1, E1–E2 và SCN-UC15-02. UC13 0.5 mô tả phương án trước đây với GET ở chi tiết bài. Luồng hiện hành để nghiệm thu nhận đồ được ghi trong UC15 0.2. [UC13 A2](../uc-13/uc-13-spec.md#luồng-thay-thế) · [Màn staging](../../../../apps/mobile/src/AppNavigator.tsx)
- **Phản hồi sau POST.** Staging giữ biểu mẫu sau một số lỗi phiên/quyền, dùng thông báo chung cho `400` và `409`, và chưa hiển thị mốc `Retry-After`. SCN-02/03/04 xác minh từ chối tại Core, còn hành vi ẩn dữ liệu sau khi mất quyền và đường đăng nhập lại từ biểu mẫu cần rà trong bước duyệt UI. Lịch sử hiện dùng trạng thái, giờ gửi và chi tiết câu trả lời để đối chiếu. Cần kiểm thao tác nhận diện đúng mục khi có nhiều yêu cầu gần nhau.
- **Nghiệm thu.** SCN-01–07 có tiêu chí kiểm và minh họa. Cử chỉ vuốt và danh sách theo kiểu Tin nhắn là yêu cầu của thiết kế 0.2. Cần bản Android triển khai thiết kế này để nghiệm thu các cử chỉ ở SCN-06/07. Các ca tranh chấp và biên quota cần Core thật, còn việc giao thông báo thuộc UC20. [Bản ghi thiết kế 0.3](../../runs/uc-15-0.3/verification.md) · [Bằng chứng Core và Mobile 0.2](../../runs/uc-15-0.2/verification.md)
