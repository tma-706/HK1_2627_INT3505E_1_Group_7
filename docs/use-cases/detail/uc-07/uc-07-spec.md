# UC-07 · Thiết lập câu hỏi xác minh

**Đặc tả 0.2 · Chờ duyệt** · [Giao diện 0.2](uc-07-ui.md) · 03/12/2026

## Mục tiêu, phạm vi và nguồn

- Tác giả bài Found đặt câu hỏi về đặc điểm có thể kiểm chứng trực tiếp trên đồ vật. Người gửi yêu cầu nhận đồ trả lời ở UC15. Tác giả tự đối chiếu câu trả lời ở UC16.
- UC07 bao gồm đọc và lưu câu hỏi trong nháp UC06 hoặc bài Found đã đăng, cùng nhánh tùy chọn UC25. UC06 sở hữu cảnh báo câu hỏi dễ và xuất bản. Core chỉ nhận nội dung câu hỏi ở UC07. Giữ quyết định bỏ danh mục đồ vật.
- Nguồn nghiệp vụ là yêu cầu rà soát UC-07 ngày 01/12/2026, bước 1–3, nhánh UC25 và ba tiêu chí về đáp án, quyền riêng và khóa sau claim đầu tiên. Bản rà soát trước khi soạn có blob `1b325eac22069f5320b5eb26548aba14605eccca`.
- Nguồn kỹ thuật là [Core REST 1.0.0 · OpenAPI 3.1.0](../../../api/core/v1/openapi.yaml) từ `87508c370c4a96a61d0a8105557d3ebcf0bb2f4c` cùng diff rà soát UC07. Blob tham chiếu là `e0d006167fcffa4ccbce6a27880457d522992519` cho OpenAPI, `a01b5a35b0ee188cb47afef46ccc1b72e3e9a7c5` cho Posts, `09f941abcb40fb09203168a05c5f858b2a6a695a` cho AI, `d42703dd88537cd7c8648fb4132fe23629787377` cho Interactions và `f7d89bbc0c06c966de04787b72c019dc7a5b4d2b` cho schema ghi. [Bàn giao API](../../../api/core/v1-notes.md#uc07) · [Phạm vi nhóm](../../../core-api/scope.md#pham-vi-danh-muc)

**Điều kiện.** Tác giả có phiên hợp lệ, đã xác thực email và có quyền với nháp hoặc bài Found của mình. Bài đã đăng chỉ cho sửa nếu chưa từng ghi nhận claim thành công.

## Luồng chính

1. **M1 · Mobile.** UC06 mở bước xác minh sau khi có `draftId`. Với bài Found đã đăng, tác giả mở **Sửa câu hỏi xác minh** từ chi tiết trong Bài của tôi. Hiện [Đang tải](uc-07-ui.md#dang-tai) nếu cần đọc `getMyPostDraft` hoặc `getPostVerificationQuestions`, rồi mở [Câu hỏi trong nháp](uc-07-ui.md#cau-hoi-nhap) hoặc [Câu hỏi trong bài đã đăng](uc-07-ui.md#cau-hoi-da-dang). [SCN-UC07-02](#scn-uc07-02)
2. **M2 · Tác giả.** Nhập, thêm hoặc bỏ câu tại [biểu mẫu](uc-07-ui.md#cau-hoi-nhap). Giữ 1–3 câu tự luận, mỗi câu tối đa 200 ký tự Unicode. Ưu tiên dấu hiệu riêng có thể kiểm tra trực tiếp. Có thể mở UC25 qua **Gợi ý câu hỏi**. [SCN-UC07-01](#scn-uc07-01)
3. **M3 · Mobile và Core.** Chọn **Xem trước** trong UC06 hoặc **Lưu câu hỏi** trên bài đã đăng. Mobile hiện [Đang lưu](uc-07-ui.md#dang-luu), gửi toàn bộ danh sách bằng đúng PUT và chặn gửi lặp tại màn. Core kiểm quyền tác giả, loại bài, dữ liệu và khóa trước khi ghi. [SCN-UC07-01](#scn-uc07-01) · [SCN-UC07-04](#scn-uc07-04)
4. **M4 · Mobile.** Sau `200`, giữ danh sách và ID vừa trả theo đúng tài nguyên. Nháp chuyển sang [kiểm bản xem trước UC06](uc-07-ui.md#tiep-tuc-xem-truoc). Bài đã đăng hiện [Đã lưu câu hỏi](uc-07-ui.md#da-luu) rồi cho quay lại chi tiết bài Found chính chủ. [SCN-UC07-01](#scn-uc07-01)

**Hậu điều kiện.** Nháp hoặc bài có danh sách riêng tư vừa lưu. Người đủ điều kiện gửi claim đọc qua UC15. Feed, tìm kiếm và chi tiết công khai bỏ câu hỏi. UC06 vẫn kiểm đủ 1–3 câu hợp lệ khi xuất bản.

## Luồng thay thế

| ID | Điểm rẽ | Kết quả và bước tiếp theo |
| --- | --- | --- |
| A1 | M2. Chọn **Gợi ý câu hỏi**. | [Đang lấy gợi ý](uc-07-ui.md#goi-y-dang-tai) rồi mở [Chọn câu gợi ý](uc-07-ui.md#chon-goi-y). Chọn 1 hoặc nhiều câu trong số chỗ còn trống, hoặc đóng để giữ nguyên danh sách. **Thêm câu đã chọn** đưa câu vào biểu mẫu M2 để tác giả chỉnh và lưu. Lựa chọn này chưa ghi vào Core. AI không khả dụng có thể trả [câu mẫu chung](uc-07-ui.md#cau-mau-chung). [SCN-UC07-05](#scn-uc07-05) |
| A2 | M4. Bản xem trước UC06 có cảnh báo câu hỏi dễ. | Từ [cảnh báo UC06](../uc-06/uc-06-ui.md#xem-truoc-canh-bao), chọn **Sửa câu hỏi xác minh** để quay lại [biểu mẫu nháp](uc-07-ui.md#cau-hoi-nhap) và tập trung vào câu có cảnh báo theo `questionId`. Sau khi lưu, kiểm lại bản xem trước. [SCN-UC07-08](#scn-uc07-08) |

## Luồng ngoại lệ

| ID | Điểm rẽ | Kết quả và bước tiếp theo |
| --- | --- | --- |
| E1 | M2–M3. Sai số câu, độ dài hoặc cấu trúc. | [Câu hỏi cần sửa](uc-07-ui.md#cau-hoi-can-sua) hiển thị lỗi theo câu hoặc theo nhóm nếu phản hồi chỉ có trường `questions`. Giữ nội dung để sửa ở M2. Dữ liệu đã lưu giữ nguyên. [SCN-UC07-01](#scn-uc07-01) |
| E2 | M1–M3 hoặc A1. Core trả `401`, `403` hoặc `404`. | [Phiên hết hạn](uc-07-ui.md#phien-het-han) chuyển UC02. Chỉ mở lại sau khi đọc lại đúng tài nguyên bằng phiên của cùng tài khoản và được cấp quyền. [Thiếu quyền](uc-07-ui.md#thieu-quyen) và [Tài nguyên không khả dụng](uc-07-ui.md#khong-the-mo) cho quay lại. Xóa nội dung riêng khỏi màn khi đổi tài khoản hoặc mất quyền. [SCN-UC07-02](#scn-uc07-02) · [SCN-UC07-06](#scn-uc07-06) |
| E3 | M3 hoặc A1 trên bài đã đăng. Core trả `409 VERIFICATION_QUESTIONS_LOCKED`. | Ngừng sửa và lấy gợi ý. Đọc lại qua GET chính chủ rồi hiển thị [Câu hỏi đã khóa](uc-07-ui.md#da-khoa) với bản đã lưu. Khi chưa đọc lại được, giữ thông báo khóa và xử lý lỗi đọc theo E2 hoặc E4. [SCN-UC07-03](#scn-uc07-03) · [SCN-UC07-04](#scn-uc07-04) |
| E4 | M1 tải lỗi, M3 có xung đột khác mã khóa, lỗi mạng hoặc `503`. | Lỗi đọc mở [Thử tải lại](uc-07-ui.md#tai-gian-doan). Lỗi ghi mở [Kiểm tra lần lưu](uc-07-ui.md#luu-gian-doan). Giữ bản đang soạn trong phiên tác giả và đọc đối chiếu bản đã lưu theo ID trước khi thử ghi lại. Báo kết quả rõ ràng khi bản đọc xác nhận nội dung đã lưu. Nếu chưa khớp, mở [So sánh hai bản](uc-07-ui.md#doi-chieu-ban-luu) trước khi ghi lại. [SCN-UC07-07](#scn-uc07-07) |
| E5 | A1. Gợi ý lỗi mạng, `503` hoặc `409` do dữ liệu đã thay đổi. | [Chưa lấy được gợi ý](uc-07-ui.md#goi-y-gian-doan) giữ các câu đang nhập. Với xung đột, yêu cầu gợi ý lại theo revision hiện hành đã được đọc. Có thể đóng để tiếp tục nhập tay qua M2. [SCN-UC07-05](#scn-uc07-05) · [SCN-UC07-06](#scn-uc07-06) |

**Phản hồi đến muộn.** Mobile đối chiếu tài khoản, phiên, `draftId` hoặc `postId`, lần mở màn và lần yêu cầu. Kết quả cũ không đổi nội dung hoặc điều hướng ở ngữ cảnh mới. Kiểm sức chứa còn lại trước khi chèn gợi ý. Khi rời màn trong lúc lưu, lần mở tiếp theo tải lại bản đã lưu.

## Bàn giao triển khai

| Phần | Hợp đồng và trách nhiệm |
| --- | --- |
| Nháp, bài và câu hỏi | Mobile dùng `getMyPostDraft`, `getPostVerificationQuestions` và hai PUT tương ứng. Hai PUT nhận `VerificationQuestionWrite` và trả `VerificationQuestions`. Core kiểm toàn bộ trước khi ghi, giữ thứ tự và cấp `questionId` mới cho câu thêm hoặc đổi nội dung trên bài đã đăng. `publishPostDraft` kiểm danh sách cùng các điều kiện UC06. |
| Claim và khóa | Core tuần tự hóa `replacePostVerificationQuestions` với `submitClaim` trên cùng bài. Claim đầu tiên ghi thành công khóa bộ câu hỏi trong giao dịch. Claim dùng bộ ID cũ trả `422` nếu PUT đã đổi câu trước. Claim lỗi chưa khóa. Tác giả vẫn đọc được sau khi claim kết thúc. |
| Gợi ý UC25 | Mobile gọi `suggestVerificationQuestions` hoặc `suggestPostVerificationQuestions`. Core dùng mô tả đã xử lý và ảnh đã xử lý nếu có, kiểm lại quyền, revision và khóa trước khi trả. Mobile hiển thị nguồn câu mẫu với nhãn **Câu mẫu chung**. Phản hồi `200` chỉ cung cấp đề xuất. |
| SEC và PERF | Kiểm `CoreSession` và quyền theo tài nguyên. Phản hồi riêng dùng `no-store`. Loại nội dung câu hỏi và trả lời khỏi log, telemetry. Đo riêng thời gian đọc, lưu, lấy gợi ý và thời gian từ khi chạm đến khi Mobile hiển thị kết quả. Dùng giới hạn 1–3 câu lưu và 3–5 gợi ý theo hợp đồng. |

[Posts](../../../api/core/v1/paths/posts.yaml) · [Interactions](../../../api/core/v1/paths/interactions.yaml) · [AI](../../../api/core/v1/paths/ai.yaml) · [Schema ghi](../../../api/core/v1/components/schemas/VerificationQuestionWrite.yaml) · [Schema đọc](../../../api/core/v1/components/schemas/VerificationQuestions.yaml)

## Kịch bản nghiệm thu

| ID | Tác nhân, điều kiện và thao tác | Điều kiện đạt và truy vết |
| --- | --- | --- |
| <a name="scn-uc07-01"></a>SCN-UC07-01 | Tác giả trên nháp và bài chưa có claim lưu 1 hoặc 3 câu với biên 1 và 200 ký tự, rồi thử 0 hoặc 4 câu, câu rỗng hoặc dài 201 ký tự, toàn khoảng trắng, NUL và body thêm đáp án. | Dữ liệu hợp lệ trả `200`, có ID và đúng thứ tự. Lỗi trả `400` nếu gửi trực tiếp, dữ liệu đã lưu giữ nguyên, UI chỉ chỗ sửa. Core không lưu đáp án mẫu hay chấm điểm. M2–M4, E1, tiêu chí đáp án, Core UC07-01. SEC validation, PERF giới hạn đầu vào. |
| <a name="scn-uc07-02"></a>SCN-UC07-02 | Tác giả, khách, người ngoài quyền và người đủ điều kiện claim đọc cùng bài Found. Thử bài Lost và ba API công khai. | API chính chủ bảo vệ quyền đọc/ghi, API claim chỉ trả người đủ điều kiện, dữ liệu công khai bỏ câu hỏi, phản hồi riêng có `no-store`. M1, E2, tiêu chí riêng tư, Core UC07-02. SEC phiên và tài nguyên. |
| <a name="scn-uc07-03"></a>SCN-UC07-03 | Gửi claim lỗi rồi thử sửa. Sau đó ghi claim đầu tiên và thử sửa trước và sau khi rút, hết hạn hoặc bác claim. | Lần lỗi chưa khóa. Khi Core trả mã khóa, Mobile hiện bản đã lưu ở chế độ chỉ đọc. E3, tiêu chí khóa, Core UC07-03. SEC kiểm trạng thái phía Core. |
| <a name="scn-uc07-04"></a>SCN-UC07-04 | Tác giả sửa câu hỏi cùng lúc người khác gửi claim với ID cũ. Kiểm cả hai thứ tự ghi. | Claim thắng thì PUT trả `409`. PUT thắng và đổi ID thì claim trả `422`. Bộ câu hỏi và claim nhất quán. M3, E3, tiêu chí khóa, Core UC07-04. SEC tính nhất quán giao dịch. |
| <a name="scn-uc07-05"></a>SCN-UC07-05 | Tác giả mở UC25 cho nháp và bài đủ quyền. Thử chọn gợi ý, đóng bảng, AI lỗi, revision đổi và bài nhận claim trong khi chờ. | Chỉ thay biểu mẫu khi xác nhận chọn. Câu mẫu chung hiện đúng nguồn, gợi ý lỗi vẫn cho nhập tay, kết quả cũ hoặc bài đã khóa bị từ chối. A1, E3, E5, Core UC07-05. SEC dữ liệu đã che và kiểm lại quyền, PERF thời gian gợi ý. |
| <a name="scn-uc07-06"></a>SCN-UC07-06 | Hết phiên, chuyển tài khoản hoặc chuyển sang bài khác khi đang đọc, lưu hoặc lấy gợi ý. | Core từ chối khi mất quyền và Mobile bỏ kết quả muộn. UC02 chỉ trả về đúng tài khoản và tài nguyên được cấp quyền lại. E2, E5, tiêu chí riêng tư. SEC phạm vi phiên. |
| <a name="scn-uc07-07"></a>SCN-UC07-07 | Giả lập lỗi đọc và mất phản hồi ghi, cả khi Core đã ghi và khi chưa ghi. | Đọc lỗi có thể thử lại. Lưu chưa rõ kết quả được đối chiếu bằng GET, chưa tự gửi lại PUT hay báo thành công khi chưa xác nhận. E4, bước lưu. PERF đo riêng trải nghiệm phục hồi. |
| <a name="scn-uc07-08"></a>SCN-UC07-08 | Nháp báo cảnh báo câu hỏi dễ theo ID trong UC06. Tác giả quay lại sửa và xem trước. | Mobile đưa tiêu điểm tới câu tương ứng, đọc lại kết quả xem trước cho danh sách mới. A2, UC06 M5/A3 và UC06-02. SEC tách nội dung tác giả khỏi bản công khai. |

<a name="diem-cho-duyet"></a>
## Điểm chờ duyệt

- **Nhóm sản phẩm và API.** GET chính chủ hiện trả danh sách câu hỏi, chưa có chỉ báo khóa. Thiết kế 0.1 chỉ xác nhận khóa khi Core trả mã khóa hoặc Mobile đã xác nhận mã đó trong ngữ cảnh hiện hành. Nếu cần chỉ đọc ngay lần mở đầu, cần chốt tín hiệu API cho M1 và SCN-UC07-03.
- **Nhóm Mobile.** Hành vi chọn gợi ý theo số chỗ còn trống và đối chiếu bản đã lưu khi mất phản hồi là thiết kế 0.1 chờ duyệt, áp dụng A1, E4 và SCN-UC07-05/07.
- **Nhóm Core và QA.** Các SCN đã đủ điều kiện thiết kế kiểm thử. Nghiệm thu thao tác sửa câu hỏi trên bài đã đăng, UC25, quyền và tranh chấp claim phụ thuộc bản triển khai. Chưa có SLO được chốt cho đọc, lưu hoặc gợi ý. Phiên bản này kiểm tài liệu, liên kết và minh họa tĩnh.

[Kịch bản Core UC07](../../../core-api/acceptance-tests.md#uc07)

## Nhãn địa điểm và cảnh báo trước công bố

UC06 dùng nhãn địa điểm đã che làm một nguồn của cảnh báo `VERIFICATION_QUESTION_TOO_EASY`. Chỉ tác giả thấy mã cảnh báo và trường liên quan. Kiểm cùng revision ở [SCN-UC06-13](../uc-06/uc-06-spec.md#scn-uc06-13) và ca Found có nhãn làm lộ đặc điểm. Route đọc và thay câu hỏi sau khi đăng đã có. UC25 hiện trả gợi ý dự phòng trong cấu hình Core mặc định.
