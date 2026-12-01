# UC-07 0.1 · Gói duyệt triển khai 0.1

**Chờ duyệt · 01/12/2026** · [Hồ sơ và dấu vân tay đầu vào](run.json)

## Prompt A · Phạm vi

Triển khai **Thiết lập câu hỏi xác minh** cho SCN-UC07-01 đến SCN-UC07-08 trên Core và Mobile tại nhánh `implementation/core-api`, HEAD `87508c370c4a96a61d0a8105557d3ebcf0bb2f4c` cùng diff OpenAPI được ghim. Dùng đặc tả và UI 0.1, hướng dẫn UI 0.2, Core REST 1.0.0 và OpenAPI 3.1.0 dưới `/api/v1`. Giữ quyết định bỏ danh mục đồ vật. Tái sử dụng UC06 cho nháp và xem trước. Trong luồng sửa bài, chỉ bổ sung điểm vào phần câu hỏi cho bài Found chính chủ. Phạm vi claim và gợi ý theo D2–D3. Quyết định, rút, hết hạn, gửi lại claim, chat và giao diện UC15–16 thuộc các đợt tương ứng. [Đặc tả](../../uc-07.md) · [Giao diện](../../uc-07-ui.md)

| ID | Phương án đề xuất để duyệt |
| --- | --- |
| D1 · Giao diện và tín hiệu khóa | Dùng UI 0.1. GET chính chủ đọc bộ câu hỏi theo hợp đồng hiện tại. Sau `409 VERIFICATION_QUESTIONS_LOCKED`, Mobile dừng ghi/lấy gợi ý và đọc danh sách đã lưu để hiện chỉ đọc. Có thể ghi nhớ mã khóa trong ngữ cảnh hiện hành. Nếu cần hiện chỉ đọc ngay lần đầu mở bài từng có claim, yêu cầu riêng về tín hiệu API và duyệt thay đổi hợp đồng. Gợi ý chỉ chèn vào số chỗ còn trống. Khi mất phản hồi lưu, đọc đối chiếu trước khi cho gửi lại. |
| D2 · Tích hợp ghi claim | Triển khai `getClaimQuestions`, `submitClaim` và `getClaim` tối thiểu theo hợp đồng hiện có. `getClaim` phục vụ URI `Location` sau `201` và chỉ cho hai chủ thể có quyền đọc. Dùng giao dịch Postgres thật cho ghi claim và khóa câu hỏi. Dùng fixture vòng đời trong DB thử nghiệm riêng để xác nhận khóa vẫn giữ sau rút, hết hạn và bác, với kết quả đó được ghi rõ là bằng chứng trạng thái lưu trữ. |
| D3 · Gợi ý UC25 | Dùng hai endpoint đã đặc tả. Khi provider không khả dụng hoặc chưa cấu hình, trả câu mẫu chung với giá trị wire `categoryTemplate`. Dùng adapter kiểm soát được trong local để kiểm kết quả AI, revision đổi và claim đến muộn. Duyệt nhà cung cấp, dữ liệu được phép gửi và chất lượng production khi tích hợp UC25 đầy đủ. |
| D4 · Phép đo | Ghi thời lượng đọc, lưu và lấy gợi ý theo mẫu route. Kiểm được kết quả luồng và khả năng đo. Mục tiêu p95, tải đại diện và cửa sổ đo còn chờ quyết định. |

## Prompt B · Thiết kế và schema đề xuất

| SCN | Operation và hành vi |
| --- | --- |
| 01 | Tái dùng `getMyPostDraft` và `setDraftVerificationQuestions`, bổ sung `getPostVerificationQuestions` và `replacePostVerificationQuestions`. Cả hai PUT kiểm đủ 1–3 câu, 10–200 ký tự Unicode, bỏ đầu vào toàn khoảng trắng, NUL hoặc trường dư với `400`. Kiểm xong cả danh sách trước khi ghi. Trả câu theo thứ tự cùng ID. Câu thêm hoặc đổi nội dung trên bài đã đăng có ID mới. `publishPostDraft` tiếp tục kiểm đủ câu hỏi ở thời điểm xuất bản. |
| 02, 06 | Dùng Identity và quyền trên từng tài nguyên. Khách hoặc phiên hết hạn nhận `401`; thiếu quyền chức năng nhận `403`; ngoài quyền, tài nguyên vắng hoặc loại bài không phù hợp dùng lỗi che giấu theo hợp đồng. `getClaimQuestions` kiểm người gọi đủ điều kiện gửi claim cho Found Open và Visible. Giới hạn trường đọc trong DTO riêng, giữ câu hỏi ngoài phản hồi công khai. Mobile loại nội dung và phản hồi cũ khi đổi tài khoản, phiên hoặc tài nguyên. |
| 03, 04 | `submitClaim` đáp ứng hợp đồng hiện hành, gồm điều kiện bài nhận claim, một claim hoạt động trên mỗi người gửi và bài, giới hạn ba lượt trong 30 ngày trượt, và đúng một trả lời cho từng ID hiện hành. Mốc đúng 30 ngày rời cửa sổ trước khi tính lượt mới. Nếu PUT đổi ID trước, claim cũ trả `422`. Nếu claim đầu tiên ghi trước, PUT trả `409 VERIFICATION_QUESTIONS_LOCKED`. Lỗi ghi và rollback giữ trạng thái cũ. |
| 05 | `suggestVerificationQuestions` và `suggestPostVerificationQuestions` trả 3–5 đề xuất có thể kiểm chứng. Dùng mô tả công khai đã xử lý và ảnh đã che nếu có. Tái kiểm quyền, revision, điều kiện sửa và khóa trước khi trả. Gợi ý không ghi câu hỏi đã chọn. Mobile thêm câu vào trình soạn để tác giả xác nhận qua PUT. |
| 07 | Mobile giữ nội dung đang nhập trong phiên còn quyền. Khi kết quả PUT chưa rõ, đọc đúng tài nguyên. Nếu nội dung lưu khớp, dùng trạng thái mà GET đã xác nhận. Nếu khác, cho so sánh và chờ thao tác lưu có chủ đích. |
| 08 | Sau khi sửa câu trong nháp, tải lại bản xem trước UC06. Điều hướng từ cảnh báo đến câu theo `questionId` của danh sách hiện hành. Loại cảnh báo của revision cũ khỏi bản xem trước mới. |

**Schema và migration đề xuất.** Tái dùng `draft_verification_questions` và `published_verification_questions` từ migration 009. Bổ sung migration 011 sau 010 và nối `db/init-local.sql` cho lớp lưu claim. Dùng `post_interactions` từ 007 cho bản chiếu tương tác và ghi sự kiện `claimSubmitted` trong giao dịch nếu Core dùng phép chiếu này cho UC08. Giữ nhất quán giữa claim, câu trả lời và dấu mốc lượt hợp lệ. Ràng buộc câu trả lời với claim, bài và câu hỏi tương ứng. Chỉ cấp vai trò ghi Core quyền tối thiểu trên dữ liệu mới. Vai trò đọc công khai chỉ dùng phép chiếu công khai. Lưu dấu khóa bền vững theo bài cùng giao dịch ghi claim đầu tiên. Hai luồng dùng cùng thứ tự khóa dựa trên hàng bài Found. Dấu khóa độc lập với trạng thái claim. Khi nâng cấp, dùng bản ghi claim lịch sử đã xác thực để đặt dấu khóa. Nếu gặp dữ liệu lịch sử chưa rõ nguồn nhưng ảnh hưởng quyền sửa, đưa ca đó vào nghiệm thu migration trước khi mở ghi. Giữ schema OpenAPI đang ghim. [Quy tắc Core](../../../core-api/domain-rules.md) · [Migrations](../../../../db/migrations)

## Prompt C · Phạm vi bảo mật đề xuất

| Tiêu chí | SR | Nguồn và lý do |
| --- | --- | --- |
| SEC-UC07-01 | SR-UC07-01 | M1–M3, E2, SCN-02/06. Quyền phiên và quyền theo nháp, bài, claim phải được Core kiểm riêng. |
| SEC-UC07-02 | SR-UC07-02 | Tiêu chí riêng tư, SCN-02. Câu hỏi và câu trả lời chỉ xuất hiện trong phản hồi riêng được phép. |
| SEC-UC07-03 | SR-UC07-03 | M2–M3, E1, SCN-01. Core xác thực toàn bộ danh sách và chỉ nhận trường thuộc schema. |
| SEC-UC07-04 | SR-UC07-04 | E3, SCN-03/04 và hợp đồng claim. Phân xử hai thao tác cùng bài trong giao dịch, khóa bền vững sau claim đầu tiên. |
| SEC-UC07-05 | SR-UC07-05 | A1, E3/E5, SCN-05. Gợi ý chỉ dùng dữ liệu đã duyệt và kết quả chỉ còn hiệu lực theo quyền và revision hiện hành. |
| SEC-UC07-06 | SR-UC07-06 | E2/E4, SCN-06/07. Mobile cô lập dữ liệu và phản hồi theo ngữ cảnh, đối chiếu khi mất phản hồi. |
| SEC-UC07-07 | SR-UC07-07 | A2, SCN-08, UC06. Cảnh báo xem trước theo đúng revision và ID câu hỏi, nằm trong luồng tác giả. |

## Prompt D · Sinh mã sau duyệt

Core dùng Node.js 22 LTS, TypeScript, Fastify, `pg` và migration SQL có thứ tự. Đăng ký route tại `apps/core/src/api.ts`, tái dùng Identity, module Posts, Claim và các phép chiếu hiện có theo quyền sở hữu nghiệp vụ. Giữ `application/problem+json`, mã lỗi và header như hợp đồng. Dùng tách biệt dòng đọc riêng và công khai. Log theo mẫu route, mã trạng thái và thời lượng. Loại token, câu hỏi, câu trả lời, ghi chú riêng, tọa độ riêng và dữ liệu ảnh gốc khỏi log, telemetry và payload AI theo quy tắc được duyệt. [Bối cảnh nhóm](../../../../.agents/lost-and-found-context.md) · [Hợp đồng Core](../../../api/core/v1/openapi.yaml)

Mobile dùng Expo/React Native, TypeScript, kiểu từ OpenAPI và phiên Core hiện có. Nối UC06 và phần sửa câu hỏi của bài Found chính chủ. Nginx giữ `/api/v1`. Dùng tài khoản và nội dung tổng hợp trong local. Bảo toàn thay đổi hiện có của UC khác và các tệp performance. AI local theo D3. Giữ các route và mã nền của UC06, feed, hồ sơ và Bài viết của tôi.

## Prompt E · Audit độc lập

Đánh giá từng SR trên đúng revision và ghi nguồn, bằng chứng build/code/runtime, điều kiện đã quan sát, trạng thái `met`, `unmet` hoặc `not_evaluable` và phần còn thiếu. Bằng chứng là kiểm tra quyền và hành vi phòng thủ bằng tài khoản tổng hợp qua giao diện nghiệp vụ hoặc suite của repo.

| SR | Bằng chứng cần có |
| --- | --- |
| SR-UC07-01 | Kiểm phiên và quyền tại Core. So sánh tác giả, người có quyền claim, người gửi claim, khách và người ngoài phạm vi. Xác nhận `401`, `403` và `404` theo hợp đồng. `getClaim` kiểm đồng thời ID bài và ID claim, đọc giới hạn cho hai chủ thể. |
| SR-UC07-02 | Đối chiếu DTO/feed/search/detail, cache và cấu hình log. Câu hỏi xuất hiện trong API riêng được phép, trả lời chỉ thuộc các chủ thể claim, phản hồi riêng có `no-store`. Dữ liệu công khai và log không chứa nội dung mẫu riêng. |
| SR-UC07-03 | Kiểm hai PUT với biên Unicode và số lượng, mảng sai, trường ngoài schema và rollback danh sách. Đối chiếu IDs và thứ tự, kiểm bản xuất bản thiếu câu bằng suite UC06. |
| SR-UC07-04 | Kiểm PostgreSQL với hai thứ tự ghi trong SCN-04 và ca claim lỗi trong SCN-03. Quan sát đúng `409` hoặc `422`, khóa đặt cùng lần ghi đầu, giữ khóa qua các trạng thái kết thúc, và giới hạn claim theo hợp đồng. |
| SR-UC07-05 | Kiểm payload adapter, nguồn mẫu chung, loại kết quả stale sau revision đổi hoặc claim được ghi, và điều kiện Core kiểm lại ngay trước trả gợi ý. Xác nhận UC25 chỉ trả đề xuất, việc lưu đi qua PUT. |
| SR-UC07-06 | Kiểm Mobile khi đổi phiên/tài nguyên và khi mất phản hồi PUT. Dữ liệu riêng và phản hồi muộn không sang tài khoản khác. Reload đối chiếu trước khi cho gửi lại. |
| SR-UC07-07 | Kiểm từ chỉnh câu đến xem trước UC06, bám đúng ID và revision hiện hành. Cảnh báo dành riêng cho tác giả và được đọc lại sau khi thay câu. |

## Prompt F · Sửa và nghiệm thu

Ghi revision ứng viên đầu và đóng băng kết quả first pass đủ 7 SR trước khi sửa. Ghi mỗi sửa chữa theo ID có bằng chứng, thay đổi tối thiểu, revision trước/sau, kiểm tra và tái audit SR chịu ảnh hưởng. Tối đa 10 lượt bắt đầu trong phạm vi đã duyệt. Lượt bổ sung cần được phê duyệt. Nghiệm thu cuối và audit dùng cùng revision. [Quy trình](../../../../.agents/skills/run-secure-aidlc/references/workflow.md)

Sau duyệt, chạy build Core, lint/bundle, sinh kiểu và typecheck Mobile, migration sạch/nâng cấp, hồi quy các suite UC06, UC08, feed và Identity phù hợp. Nghiệm thu API qua Gateway trên stack local với PostgreSQL và tài khoản tổng hợp, kiểm Mobile trên thiết bị hoặc giả lập khi môi trường hỗ trợ. Phân biệt smoke mock, trạng thái vòng đời từ fixture và bằng chứng từ giao dịch thật. Ghi riêng các kiểm tra bị chặn, phần kiểm trên thiết bị chưa chạy và bằng chứng AI production còn mở.

**Tiền kiểm.** Redocly Core bundle thành công, xác nhận 9 operation UC07 đều dùng CoreSession. Lint có 0 lỗi và 3 cảnh báo về license và ví dụ tạo nháp. `git diff --check -- docs` đạt. Tiền kiểm này thuộc hợp đồng đầu vào. Bằng chứng triển khai chờ ứng viên sau duyệt.
