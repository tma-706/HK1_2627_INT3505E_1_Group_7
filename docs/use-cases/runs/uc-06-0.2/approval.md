# UC-06 0.2 · Gói duyệt triển khai 0.1

**Chờ duyệt · 01/12/2026** · [Run record và dấu vân tay đầu vào](run.json)

## Prompt A · Phạm vi

Triển khai **Đăng bài báo nhặt** trên Mobile, Core và Worker tại nhánh `implementation/core-api`, từ `c5970bea22cb9eac1c3f10f32a92a3c267481270` và diff hợp đồng đã ghim. Căn cứ UC-06 và UI 0.2, hướng dẫn UI 0.2, OpenAPI 3.1.0, Core REST 1.0.0 dưới `/api/v1`. SCN-UC06-01–11 thuộc phạm vi triển khai với giới hạn D1–D4. SCN-UC06-12 thuộc thiết kế phép đo. [Đặc tả](../../uc-06.md) · [Giao diện](../../uc-06-ui.md) · [Đầu vào đã ghim](inputs/)

Mobile theo luồng **Thông tin → Xác minh → Xem trước** và gửi Found với `categoryId` vắng. Core gán `uncategorized` theo hợp đồng hiện hành. Các yêu cầu Found cũ gửi ID danh mục hợp lệ vẫn được nhận. Phiên CoreSession dùng chung với UC01–04. Gồm ghi nháp chính chủ, GEO Found, 0–5 ảnh, 1–3 câu hỏi, che văn bản/ảnh, cảnh báo câu hỏi dễ, xuất bản và đối chiếu qua Bài viết của tôi. Phạm vi UC21 là ghi sự kiện bền vững để bàn giao. Các UC05, UC09, UC15–16, UC25 và xử lý kết quả Matching theo phạm vi riêng. [Bản đồ operation](inputs/scope.md) · [Ghi chú hợp đồng](inputs/v1-notes.md)

### Các quyết định kèm phạm vi duyệt

| ID | Phương án đề xuất để duyệt | Phần còn cần xác nhận hoặc bằng chứng |
| --- | --- | --- |
| D1 · UI, GEO và khôi phục | Dùng UI 0.2 ba bước và `PostLocationPicker`; dùng cấu hình GEO tổng hợp cho local. Khi mất phản hồi mà đã biết ID nháp, đọc nháp chính chủ. Khi mất phản hồi xuất bản mà chưa biết ID bài, mở tab Bài nhặt của UC08 để người dùng đối chiếu. | Polygon/camera chính thức, GPS và Google Maps trên thiết bị, phục hồi bản nháp thiếu ID và liên kết tra cứu tự động nháp → bài tiếp tục theo Q2–Q3. Gói này dùng các đường đọc đã có. |
| D2 · Phục vụ ảnh đã xuất bản | Bổ sung hợp đồng đọc ảnh dẫn xuất `GET /api/v1/posts/{postId}/photos/{imageId}`, operation đề xuất `getPublicPostPhoto`. Trả `200 image/webp`, `404` chung khi bài/ảnh không còn công khai, `503` khi kho tạm lỗi. Áp dụng `Cache-Control: no-store`; chỉ đọc object dẫn xuất của ảnh thuộc revision công khai, bài `open` và `visible`. `PublicPhoto.url` trỏ qua Gateway HTTPS. Quyền xem ảnh riêng trên bài ẩn tiếp tục theo phạm vi chính chủ. | Trong hợp đồng hiện tại, `PublicPhoto.url` có kiểu URI và chưa có operation phục vụ byte ảnh bài đăng. Duyệt D2 đồng thời cho phép cập nhật OpenAPI trước khi nối đường chạy. |
| D3 · AI, che và giới hạn chứng minh | Dùng kiểm tra nội bộ cho văn bản và adapter xử lý có thể thay thế cho ảnh/cảnh báo. Trên local dùng dữ liệu tổng hợp và kết quả mô phỏng có kiểm soát để xác nhận luồng và bằng chứng. Khi lớp phát hiện không khả dụng, chuyển sang che thủ công. Core/Worker chỉ đánh dấu đạt khi có đủ bằng chứng cho bản che hiện hành, ảnh đã render lại và phần rủi ro bắt buộc đã được kiểm. Khi thiếu bằng chứng, trạng thái giữ ở bước cần xử lý. | Phương án chọn và đánh giá detector ảnh/OCR, bộ ca kiểm cảnh báo từ ảnh, tín hiệu chất lượng, quyền dữ liệu của nhà cung cấp và SLO còn mở theo Q4. Local kiểm nghiệp vụ bằng fixture và kiểm tra việc chặn, bằng chứng production cần detector đã được duyệt. |
| D4 · Upload và bàn giao UC21 | Dùng kho object private có versioning và các thời hạn cấu hình hiện có của hạ tầng local. Dùng chung một handler điều phối mục đích cho đường xác nhận/trạng thái đang được avatar sử dụng. Ghi outbox UC21 trong cùng giao dịch xuất bản, payload tối thiểu có ID bài và revision. | Worker hậu xử lý ảnh thuộc gói này. Kết nối Matching thật thuộc UC21, checkout chưa có tiến trình consumer UC21. Mốc lưu giữ production của media theo quyết định riêng. |

## Prompt B · Thiết kế và schema đề xuất

| Kịch bản | Operation và hành vi cần triển khai |
| --- | --- |
| SCN-01–02 · Nháp và GEO | `createPostDraft`, `getMyPostDraft`, `updatePostDraft`. Tách nháp khỏi dữ liệu đã đăng, cho phép thiếu vị trí và câu hỏi khi lưu. Kiểm trường bắt buộc, giới hạn Unicode theo schema và quyền tác giả. Core kiểm điểm hữu hạn trong hoặc trên biên campus, gán `areaId`, lưu tọa độ riêng. Biên ngoài vùng trả `422` theo hợp đồng. GPS chỉ di chuyển camera. |
| SCN-03 · Upload | `createDraftPhotoUpload`, `confirmUpload`, `getUploadStatus`, `setPhotoRedactionRegions`. Ảnh JPG/PNG/WEBP tối đa 10.000.000 byte và tối đa 5 ảnh. Grant theo một object, chủ thể, nháp, mục đích, nội dung và thời hạn. Lặp cùng khóa cùng dữ liệu giữ kết quả, dữ liệu khác trả `409`. Chốt đúng version nguồn và duy nhất một job khi xác nhận. `202` có `Location` theo dõi, xác nhận lặp trả `200` với trạng thái hiện hành. Worker kiểm dữ liệu thực, kích thước giải mã, kiểu ảnh, hash, loại EXIF/GPS và làm phẳng vùng che trước khi `ready`. |
| SCN-04 · Xác minh | `setDraftVerificationQuestions` thay toàn bộ danh sách 1–3 câu, mỗi câu 10–200 ký tự. Ghi và trả ID theo thứ tự, Core kiểm nháp Found chính chủ và nháp còn chỉnh được. Publish kiểm lại số lượng và tính hợp lệ bên trong giao dịch. |
| SCN-05–06 · Che và cảnh báo | `createDraftTextRedactionReview`, `getDraftTextRedactionReview`, `setDraftManualRedaction`, `getDraftOriginalText`, đường che ảnh. Gắn bản xem trước hiện hành với revision và phiên bản bản dẫn xuất. Phân biệt trạng thái chưa kiểm và mảng cảnh báo rỗng. Cảnh báo theo câu hỏi và trường công khai, kèm tùy chọn sửa hoặc đăng khi đáp ứng điều kiện bắt buộc. Ghi chú, tọa độ riêng và nội dung gốc nằm ngoài dữ liệu gửi AI bên thứ ba. |
| SCN-07 · Xuất bản | `publishPostDraft` khóa nháp trong giao dịch, tái kiểm quyền, revision bản xem, số câu, GEO và ảnh thuộc nháp hiện hành. `201` trả bài `open`/`visible` và `Location` tới chi tiết chính chủ. Một nháp tạo đúng một bài, một bộ câu hỏi đã chốt và một outbox event. Thao tác tranh chấp sau khi bài đã tạo trả `409`. `422` trả lỗi theo trường đối với điều kiện xuất bản chưa đạt. |
| SCN-08 · Quyền và riêng tư | Tái sử dụng Identity thật. Phiên không hợp lệ trả `401` có Bearer challenge, phiên thiếu quyền chức năng trả `403` và tài nguyên ngoài quyền hoặc vắng trả `404` chung. Dùng `Problem` và `no-store` theo hợp đồng. GET công khai và luồng adapter chỉ đọc trường được phép. DTO riêng và ghi chú chỉ cho tác giả theo quyền. |
| SCN-09–11 · Phục hồi và ngữ cảnh | Mobile giữ dữ liệu nhập trong đúng ngữ cảnh phiên. Kiểm phản hồi theo phiên, nháp, review/upload và lượt chỉnh. Bỏ phản hồi đến muộn sau khi đổi nội dung hoặc phiên. Đối chiếu trạng thái đã biết qua GET và xử lý kết quả chưa rõ qua D1, giữ nguyên tính duy nhất của việc xuất bản. |
| SCN-12 · Đo lường | Thiết kế điểm đo lần lượt từ chấp nhận upload đến `ready`, xem trước, từ **Đăng bài** đến `201`, và thời gian ghi/bàn giao outbox. Lấy mẫu 0/5 ảnh, tách thời gian chờ thao tác che thủ công. Mục tiêu tải, p95 và cửa sổ đo theo Q4. |

**Migration đề xuất.** Thêm migration kế tiếp từ 008, giữ chuỗi nâng cấp và cập nhật `db/init-local.sql`. Dùng bảng nháp thuộc `identity_accounts`, revision riêng, điểm nullable và mã hệ thống. Tạo phần lưu câu hỏi theo thứ tự và review ghim revision, upload/ảnh đính kèm theo quyền nháp với nguồn và rendition bất biến, job ảnh có lease, câu hỏi đã chốt, liên kết duy nhất từ nháp sang bài và outbox duy nhất theo loại sự kiện và revision. Khi xuất bản tái dùng `posts`, `posts.private_note` và `published_post_locations`. Dùng ràng buộc DB cho tính duy nhất và khóa nháp theo giao dịch cho các kiểm tra chéo. Vai trò feed chỉ đọc bản chiếu công khai và ảnh dẫn xuất. Giữ nguyên bản ghi lịch sử và quyền đọc hiện có. [Quy tắc Core](../../../core-api/domain-rules.md) · [Migration hiện tại](../../../../db/migrations)

## Prompt C · Phạm vi bảo mật đề xuất

| Tiêu chí | SR tương ứng | Nguồn và lý do chọn |
| --- | --- | --- |
| SEC-UC06-01 | SR-UC06-01 | E4, SCN-08 và CoreSession. Thao tác riêng phụ thuộc phiên, tài khoản và quyền chức năng. |
| SEC-UC06-02 | SR-UC06-02 | TC2, SCN-02/08 và quy tắc Core. Nháp, tài liệu gốc và ảnh riêng thuộc đúng tác giả. |
| SEC-UC06-03 | SR-UC06-03 | SCN-01/02/04 và hợp đồng. Core chịu trách nhiệm kiểm biên và điều kiện xuất bản. |
| SEC-UC06-04 | SR-UC06-04 | SCN-03/06, UC24. Grant và bản dẫn xuất ràng buộc với đúng nháp, nội dung và version. |
| SEC-UC06-05 | SR-UC06-05 | EX1–EX3, SCN-05/06/11. Chốt bản che hiện hành trước khi công khai và chỉ dùng dữ liệu công khai khi cảnh báo. |
| SEC-UC06-06 | SR-UC06-06 | TC3, SCN-07/10, D4. Bảo toàn tính duy nhất và sự kiện sau khi giao dịch thành công. |
| SEC-UC06-07 | SR-UC06-07 | TC2, SCN-02/08, D2–D3. Dữ liệu gốc, ghi chú và tọa độ riêng cần hạn chế theo lớp nhận. |
| SEC-UC06-08 | SR-UC06-08 | SCN-09–11, D1. Phản hồi muộn và lỗi mạng cần được cô lập đúng ngữ cảnh. |

## Prompt D · Sinh mã sau duyệt

Core dùng Node.js 22 LTS, TypeScript, Fastify và `pg`. Đăng ký từ `apps/core/src/api.ts`, chạy công việc ảnh từ `apps/core/src/worker.ts`. Tái dùng Identity, `modules/media/storage.ts`, nguyên tắc Media của `modules/profile`, các luồng My Posts/Feed và kiểm GEO hiện có. Dùng ảnh mẫu, metadata và tài khoản tổng hợp trong local. Worker dùng sharp với giới hạn đầu vào đã kiểm. Route xác nhận và đọc trạng thái upload dùng một bộ điều phối theo mục đích và quyền tải, giữ hành vi avatar và chế độ fixture legacy. Mô hình DB/role theo B. [Bối cảnh nhóm](../../../../.agents/lost-and-found-context.md)

Mobile dùng Expo/RN, TypeScript, sinh kiểu theo OpenAPI và gọi qua Nginx giữ `/api/v1`. Tái dùng điểm vào, phiên và điều hướng hiện có của Mobile. Đo và ghi log bằng mẫu route, trạng thái và thời lượng. Loại nội dung nháp, dữ liệu ảnh gốc, vị trí chính xác, ghi chú, token và dữ liệu grant khỏi log. Tách ranh giới nhận yêu cầu, xử lý nền và hiển thị. Bảo toàn thay đổi GEO và các công việc có sẵn trên checkout. Chỉ áp dụng migration, sửa API D2 và sinh mã khi duyệt gói này.

## Prompt E · Audit độc lập

Auditor đánh giá từng SR là `met`, `unmet` hoặc `not_evaluable` trên revision được chỉ định. Mỗi hàng có nguồn, bằng chứng code hoặc kết quả chạy, và phần còn thiếu. Dùng tài khoản và tệp tổng hợp trong môi trường local, thao tác qua đường nghiệp vụ bình thường và fixture của suite.

| SR | Bằng chứng cần có |
| --- | --- |
| SR-UC06-01 | Đối chiếu các route và điều kiện Identity. Runtime kiểm phiên của tác giả, hết hạn/thiếu và tài khoản thiếu quyền chức năng. Xác nhận `401` kèm challenge và `403` đúng hợp đồng. |
| SR-UC06-02 | Rà chủ thể và quan hệ nháp/review/upload ở service và DB. Dùng tài khoản A/B bình thường để xác nhận chỉ A đọc/sửa nháp của A, cùng lỗi `404` cho tài nguyên ngoài quyền/vắng, và header riêng tư. |
| SR-UC06-03 | Rà schema, quy tắc bỏ `categoryId`, độ dài nội dung, số câu/ảnh, GEO và điều kiện xuất bản trên server. Dùng ca biên thuộc SCN; kiểm đúng lỗi nghiệp vụ và bài vẫn ở nháp khi dữ liệu chưa đạt. |
| SR-UC06-04 | Rà chính sách cấp grant, mục đích, thời hạn, idempotency, version nguồn, SHA-256, định dạng và giới hạn giải mã. Kiểm hành vi upload/xác nhận lặp, sửa/gỡ ảnh, job ảnh và loại bỏ EXIF/GPS. Xác nhận chỉ ảnh dẫn xuất hợp lệ trở thành `ready`, avatar vẫn hoạt động. |
| SR-UC06-05 | Dùng ca kiểm SCN-05/06 để quan sát cảnh báo đúng câu và nguồn, phân biệt vắng trường và mảng rỗng, bản đã sửa vẫn cần kiểm lại, AI lỗi mở che thủ công, và bản che chưa đạt không được đăng. Ghi rõ nếu bằng chứng chỉ từ adapter cục bộ hoặc kết quả mô phỏng. |
| SR-UC06-06 | Rà transaction, khóa và ràng buộc DB. Kiểm hai lượt đăng đồng thời của cùng tác giả, trả `201`/`409`, chỉ một published post và một outbox event. Kiểm rollback duy trì nhất quán và payload chỉ gồm trường đã duyệt. |
| SR-UC06-07 | Đối chiếu DTO chính chủ/công khai, nguồn đọc byte ảnh, nhật ký và dữ liệu gửi adapter. Kiểm dữ liệu mẫu riêng chỉ hiện đúng quyền, ảnh thuộc bản công khai hiện hành và đọc bị từ chối sau khi ẩn bài. |
| SR-UC06-08 | Kiểm Mobile đổi phiên, nháp, nội dung và ảnh khi đang chờ. Kiểm tình huống mất phản hồi lưu/xuất bản, thử lại theo ngữ cảnh và điều hướng đúng UC08. Chỉ xác nhận thành công khi có căn cứ. |

## Prompt F · Sửa và nghiệm thu

Ghi revision đầu và đóng băng bảng first-pass đủ 8 SR trước khi sửa. Mỗi lần sửa có ID, lỗi quan sát được, SR bị ảnh hưởng, revision trước/sau, bản sửa tối thiểu và kiểm tra lại. Tối đa 10 lượt bắt đầu, lượt bổ sung cần duyệt. Auditor dùng GPT-6.1 Terra, reasoning medium cho first pass, tái audit và audit cuối. Hoàn tất khi các kiểm tra runtime được duyệt và audit cuối dùng cùng ứng viên. [Quy trình](../../../../.agents/skills/run-secure-aidlc/references/workflow.md)

**Kiểm tra sau duyệt.** Build Core, lint/bundle, sinh kiểu, typecheck Mobile, migration sạch và nâng cấp, hồi quy GEO/Identity/Profile/Media/Feed/My Posts, kiểm UC06 qua HTTPS Gateway trên stack local có PostgreSQL, Worker và kho object private. Kiểm Mobile trên thiết bị/giả lập khi có khả năng. Dùng mock cho định tuyến và schema. Tách bằng chứng qua detector/Matching mô phỏng khỏi kết quả tích hợp production.

**Tiền kiểm.** Đã lint và bundle OpenAPI, đối chiếu 13 operation UC06 và chạy GEO 6/6 trên checkout hiện tại. Docker CLI chưa truy cập được Docker Desktop Linux Engine do Windows từ chối quyền named pipe. Xem `run.json` để biết trạng thái tiền kiểm Mobile và bước tiếp theo. Bằng chứng này thuộc đầu vào để chuẩn bị gói, nghiệm thu UC06 còn chờ ứng viên.
