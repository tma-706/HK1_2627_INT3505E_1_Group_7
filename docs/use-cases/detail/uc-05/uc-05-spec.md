# UC-05 · Đăng bài báo mất riêng tư

**Đặc tả 0.3 · Chờ duyệt** · 03/12/2026 · [Giao diện Mobile 0.3](uc-05-ui.md)

## Mục tiêu, phạm vi và nguồn

- Người dùng báo mất đồ để hệ thống đối sánh với bài báo nhặt. Tác giả là người dùng đã xác thực email, có phiên `CoreSession` hiệu lực và tài khoản đủ quyền đăng bài. Core xác định quyền sở hữu từ phiên.
- UC05 gồm nhập thông tin, chọn vùng mất, lưu và sửa nháp đã biết ID, gắn ảnh tùy chọn, xem trước riêng tư, lưu bài và bàn giao cho UC21. UC02 xử lý đăng nhập lại. UC08 đọc bài Lost chính chủ. UC11 và UC12 đọc dữ liệu công khai gồm bài Found đủ điều kiện. UC17 cần quyết định quyền tương tác riêng với bài Lost. Câu hỏi xác minh thuộc UC07 dành cho Found.
- Nguồn nghiệp vụ là yêu cầu **review và chỉnh sửa UC-05** ngày 01/12/2026 và quyết định sau đó của nhóm về việc bỏ danh mục đồ vật khỏi mọi UC. B1 là nhập tiêu đề, mô tả, thời gian và khu vực mất. B2 là ảnh tùy chọn. B3 là xem trước và xác nhận. B4 là lưu và đưa vào UC21. TC1 là kiểm dữ liệu theo trường. TC2 là bàn giao UC21. Bảng tin chỉ hiển thị Found. Bài Lost được lưu riêng để đối sánh. [Quyết định phạm vi](../../../core-api/scope.md#pham-vi-danh-muc)
- Nguồn kỹ thuật là [Core REST v1.0.0, OpenAPI 3.1.0](../../../api/core/v1/openapi.yaml) tại `ec79e0d14996602ce2a6fcf0c7344147d289b896` cùng diff UC05 chưa commit. Blob của [OpenAPI](../../../api/core/v1/openapi.yaml) là `0596e5fde78847623b323a08af6819980099d9a3`, [Posts](../../../api/core/v1/paths/posts.yaml) là `48a2b397c6f58036c47a378bcfe0f081778d45c0`, [Media](../../../api/core/v1/paths/media.yaml) là `4348a2656b7719d48dad9a063faa78de2d11b587` và [AI](../../../api/core/v1/paths/ai.yaml) là `937df2e9e021e08c8f53f9512c24c7c0c7becd93`. [Ghi chú API UC05](../../../api/core/v1-notes.md#uc05) · [Nghiệm thu Core UC05](../../../core-api/acceptance-tests.md#uc05)
- GEO dùng [GEO v1](../../../core-api/geo.md) blob `63a70a95cfe0cb54c75ab0fe3a1931f9eecb1b1b`. Ranh giới dịch vụ theo [bối cảnh dự án](../../../../.agents/lost-and-found-context.md) và `origin/implementation/infrastructure` tại `a30357e`. Giao diện theo [hướng dẫn UI 0.2 · Chờ duyệt](../../../design/ui-guidelines.md) blob `579a82cf46bafbfc40461766d27bae5c88c1ee13`.

## Luồng chính

**Kích hoạt.** Thành viên đủ quyền chọn **Đăng bài** trên [Bảng tin thành viên](../uc-11/uc-11-ui.md#bang-tin-thanh-vien), rồi chọn [Báo mất](uc-05-ui.md#chon-bao-mat).

1. **M1 · Tác giả và Mobile.** Tác giả nhập [thông tin đồ mất](uc-05-ui.md#thong-tin) gồm tiêu đề tối đa 100 ký tự, mô tả tối đa 2.000 ký tự và [khoảng ngày giờ mất](uc-05-ui.md#chon-thoi-gian). Mobile hiện yêu cầu đầu và cuối theo giờ thiết bị, gửi `occurredAt` và `occurredUntil` theo định dạng ngày giờ của hợp đồng. Hai mốc có thể bằng nhau. API vẫn nhận nháp chỉ có `occurredAt` để hỗ trợ client và bài cũ. [SCN-UC05-01](#scn-uc05-01)
2. **M2 · Tác giả, Mobile và Core.** Tác giả mở [Chọn khu vực mất](uc-05-ui.md#chon-vung), đặt tâm ở VNU Xuân Thủy, chỉnh bán kính theo mét và xác nhận. Mobile đưa vòng tròn vào [biểu mẫu vị trí và ảnh](uc-05-ui.md#vi-tri-va-anh). Mobile tạo nháp `type: lost` hoặc cập nhật nháp đã biết ID. Core kiểm vị trí và tự gán `areaId`. Hiện [đang lưu nháp](uc-05-ui.md#luu-nhap) đến khi xác nhận thành công. [SCN-UC05-02](#scn-uc05-02)
3. **M3 · Tác giả, Mobile, Core và Worker.** Tác giả có thể chọn tối đa 5 ảnh JPG, PNG hoặc WebP, mỗi ảnh tối đa 10.000.000 byte, qua [trình chọn ảnh hệ thống](uc-05-ui.md#chon-anh). Khi có `draftId`, Mobile xin grant cho từng ảnh, tải lên đích HTTPS trong grant, xác nhận upload và gắn ID của ảnh đã xác nhận vào nháp. Mobile hiển thị [tiến độ từng ảnh](uc-05-ui.md#anh-dang-xu-ly) và đọc trạng thái đến `ready`, hoặc cho xử lý lỗi theo E2. Worker kiểm tệp thực, bỏ EXIF/GPS và lưu bản dẫn xuất riêng. Trường hợp đăng với 0 ảnh đi theo A2. [SCN-UC05-03](#scn-uc05-03)
4. **M4 · Tác giả, Mobile và Core.** Tác giả chọn **Xem trước**. Mobile [đọc lại nháp chính chủ](uc-05-ui.md#tai-xem-truoc) và kiểm ảnh đang chọn đã `ready`. Trang [Xem trước riêng tư](uc-05-ui.md#xem-truoc) hiển thị tiêu đề, mô tả, thời gian, vùng mất đã xác nhận và ảnh được phép đọc qua URL có hạn. **Sửa thông tin** quay lại biểu mẫu. [SCN-UC05-04](#scn-uc05-04)
5. **M5 · Tác giả và Core.** Tác giả chọn **Xác nhận báo mất**. Mobile [khóa gửi lặp khi đang chờ](uc-05-ui.md#dang-xac-nhan), gọi `publishPostDraft` với body `{}`. Core kiểm lại quyền, vị trí, trạng thái nháp và ảnh hiện hành. Khi nhận `201`, Mobile hiện [Đã lưu bài báo mất](uc-05-ui.md#da-luu-bai). **Xem bài của tôi** mở chi tiết chính chủ theo `Location` qua UC08. **Về bảng tin** quay lại UC11. [SCN-UC05-05](#scn-uc05-05) · [SCN-UC05-06](#scn-uc05-06)

**Hậu điều kiện.** Một bài Lost được lưu trong PostgreSQL cùng một sự kiện outbox UC21 cho revision vừa ghi. `status: open` cho biết bài đang mở. `visibility: visible` cho biết bài chưa bị kiểm duyệt ẩn hoặc gỡ. Quyền đọc công khai được xác định thêm theo loại bài và chỉ cấp cho Found đủ điều kiện. Ảnh Lost ở kho đối tượng riêng và Core lưu tham chiếu tới ảnh. Worker tiếp nhận sau commit và Matching tạo gợi ý sau đó.

## Luồng thay thế

| ID | Điểm rẽ và điều kiện | Kết quả và bước tiếp theo |
| --- | --- | --- |
| A1 | M1–M2. Tác giả muốn lưu nháp trước khi chọn vùng mất. | Cho **Lưu nháp** khi tiêu đề, mô tả và thời điểm hợp lệ. Mobile hiện [Đã lưu nháp](uc-05-ui.md#nhap-da-luu) khi nhận phản hồi xác nhận. Tiếp tục sửa nháp đã biết ID. Khi bỏ vùng đã chọn, PATCH `location: null` để xóa vùng và mã khu vực. [SCN-UC05-01](#scn-uc05-01) · [SCN-UC05-02](#scn-uc05-02) |
| A2 | M3. Bỏ qua ảnh, hủy trình chọn, hoặc gỡ ảnh đã chọn. | Quay lại [Vị trí và ảnh](uc-05-ui.md#vi-tri-va-anh). Khi gỡ ảnh đã gắn, PATCH danh sách còn lại, gửi `[]` nếu gỡ hết. Kết quả đến sau của ảnh đã gỡ bị bỏ qua. Với 0 ảnh, tiếp tục M4. [SCN-UC05-03](#scn-uc05-03) · [SCN-UC05-10](#scn-uc05-10) |
| A3 | M2. GPS bị từ chối, hết thời gian, lỗi hoặc ngoài campus. Nền bản đồ có thể gián đoạn. | [Chọn vùng bằng tay](uc-05-ui.md#vi-tri-gian-doan) khi bản đồ còn dùng được. Nếu nền lỗi, [thử tải lại](uc-05-ui.md#ban-do-loi) hoặc quay về biểu mẫu. Giữ vùng đã xác nhận trước đó, nếu có. Mobile có thể lưu nháp theo A1 khi Core còn kết nối. [SCN-UC05-02](#scn-uc05-02) |
| A4 | M4. Tác giả chọn **Sửa thông tin**. | Trở lại [thông tin đồ mất](uc-05-ui.md#thong-tin) với cùng nháp. Khi nội dung, vùng hoặc danh sách ảnh thay đổi, lần xác nhận sau dùng bản xem trước vừa tải lại. [SCN-UC05-04](#scn-uc05-04) · [SCN-UC05-10](#scn-uc05-10) |

## Luồng ngoại lệ

| ID | Điểm rẽ và điều kiện | Kết quả và bước tiếp theo |
| --- | --- | --- |
| E1 | M1–M2. Dữ liệu thiếu, sai cấu trúc hoặc vi phạm quy tắc. | Với `400` hoặc `422` có `Problem.errors`, hiện [lỗi tại trường](uc-05-ui.md#can-sua-thong-tin) và giữ các trường còn lại. Nếu lỗi ở vùng mất, quay lại [Chọn khu vực mất](uc-05-ui.md#chon-vung). [SCN-UC05-01](#scn-uc05-01) · [SCN-UC05-02](#scn-uc05-02) |
| E2 | M3. Sai định dạng, vượt kích thước, vượt số ảnh, upload hết hạn hoặc Worker từ chối. | [Hiện lỗi cạnh ảnh hoặc nhóm ảnh](uc-05-ui.md#anh-can-sua). Tác giả chọn lại hoặc bỏ ảnh. Khi mất phản hồi xác nhận, đọc `getUploadStatus` trước khi thử lại. Grant hết hạn cần xin grant hợp lệ theo hợp đồng. [SCN-UC05-03](#scn-uc05-03) |
| E3 | M4–M5. Vùng chưa hợp lệ, ảnh chưa `ready` hoặc Core trả `422` cho dữ liệu vừa xác nhận. | Hiện [Chưa thể lưu bài](uc-05-ui.md#xem-truoc-bi-chan) và dẫn đến trường hoặc ảnh cần xử lý. Gọi lại M4 sau khi sửa. Yêu cầu bị từ chối ở Core giữ bài ở trạng thái nháp. [SCN-UC05-02](#scn-uc05-02) · [SCN-UC05-04](#scn-uc05-04) |
| E4 | M1–M5. Phiên thiếu hoặc hết hiệu lực, thiếu quyền thao tác hoặc tài nguyên nằm ngoài quyền. | `401` dẫn sang [Đăng nhập lại](uc-05-ui.md#phien-het-han) qua UC02. Đọc lại nháp đã biết ID khi cùng chủ thể xác thực lại. `403` vào [Không thể tiếp tục](uc-05-ui.md#khong-co-quyen). `404` từ tài nguyên riêng vào [Bản nháp không khả dụng](uc-05-ui.md#nhap-khong-kha-dung). Rời ngữ cảnh riêng và dọn dữ liệu khi mất quyền hoặc đổi chủ thể. [SCN-UC05-07](#scn-uc05-07) · [SCN-UC05-10](#scn-uc05-10) |
| E5 | M1–M4. Mất mạng hoặc `503` khi lưu nháp hoặc tải xem trước. | Giữ biểu mẫu trong ngữ cảnh tác giả và [thử lại bước bị gián đoạn](uc-05-ui.md#gian-doan). Đọc lại nháp trước khi ghi tiếp nếu đã có ID. Khi lần tạo đầu chưa trả ID, báo chưa xác nhận đã lưu và giữ dữ liệu nhập trong phiên. Q3 theo dõi khả năng đối soát. [SCN-UC05-08](#scn-uc05-08) |
| E6 | M5. Phản hồi bị mất, `503` hoặc `409` khiến tác giả chưa biết đã lưu bài hay chưa. | Hiện [Chưa xác nhận được kết quả](uc-05-ui.md#chua-ro-ket-qua). Nếu có `postId` hoặc `Location` đáng tin cậy, dùng UC08 để xác minh. Nếu thiếu ID, cho vào **Bài viết của tôi → Bài mất** để đối chiếu thủ công. Chỉ hiện kết quả thành công sau khi xác nhận đúng bài và giữ nguyên nháp khi đối soát. [SCN-UC05-05](#scn-uc05-05) · [SCN-UC05-09](#scn-uc05-09) |

**Yêu cầu đồng thời.** Mobile ràng buộc phản hồi với chủ thể, phiên, `draftId`, `uploadId` và lần chỉnh hiện hành. Dữ liệu đến sau khi rời màn, đổi phiên, đổi nháp, bỏ ảnh hoặc chỉnh lại biểu mẫu không được làm thay đổi trạng thái mới. Hai yêu cầu xác nhận cùng nháp được Core xử lý theo khóa giao dịch và quy tắc một bài mỗi nháp. [SCN-UC05-05](#scn-uc05-05) · [SCN-UC05-10](#scn-uc05-10)

## Giao diện đồng hành

[UC-05 UI 0.2 · Chờ duyệt](uc-05-ui.md) mô tả luồng **Thông tin → Xem trước → Kết quả** theo Q1. Bản xem trước và thông báo kết quả nêu rõ phạm vi riêng tư. Ngày giờ và ảnh đi qua giao diện hệ thống rồi trả về cùng nháp. GEO dùng mẫu vùng Lost ở VNU Xuân Thủy.

## Bàn giao triển khai

Mọi đường dẫn HTTP trong bảng dùng tiền tố `/api/v1`. Dùng [Problem](../../../api/core/v1/components/schemas/Problem.yaml) và các header theo hợp đồng.

Schema `PostDraftCreate` nhận nháp Lost thiếu `categoryId`. Core dùng mã nội bộ `uncategorized` cho trường vắng và tiếp tục nhận mã hợp lệ từ client cũ theo Q6. [PostDraftCreate](../../../api/core/v1/components/schemas/PostDraftCreate.yaml)

| Nghiệp vụ | Operation và hợp đồng | Ranh giới và dữ liệu |
| --- | --- | --- |
| Nháp và khu vực mất | `createPostDraft` · POST `/post-drafts`. `getMyPostDraft`, `updatePostDraft` · GET/PATCH `/post-drafts/{draftId}`. [PostDraftCreate](../../../api/core/v1/components/schemas/PostDraftCreate.yaml) · [LostPostLocation](../../../api/core/v1/components/schemas/LostPostLocation.yaml) · [Ví dụ gọi](../../../api/core/v1/paths/posts.yaml) | Mobile dùng `PostLocationPicker` với loại Lost. Core kiểm tài khoản, quyền tác giả và vùng, lưu lựa chọn theo xác nhận và gán `areaId`. Tâm và bán kính chỉ được đọc theo quyền riêng. |
| Ảnh | `createDraftPhotoUpload` · POST `/post-drafts/{draftId}/uploads` · `confirmUpload` · POST `/uploads/{uploadId}/confirmations` · `getUploadStatus` · GET `/uploads/{uploadId}`. [Grant và ví dụ](../../../api/core/v1/paths/media.yaml) · [UploadStatus](../../../api/core/v1/components/schemas/UploadStatus.yaml) | Mobile gửi tệp qua HTTPS tới kho private theo grant. Core ràng buộc chủ thể, mục đích, nháp và phiên bản object. Với ảnh Lost, dùng `CoreSession`. `202` là tiếp nhận xử lý ảnh và `200` khi xác nhận lặp trả trạng thái hiện hành. Worker kiểm kích thước thực, định dạng và checksum. URL xem ảnh riêng có thời hạn. |
| Xem trước và xác nhận | `getMyPostDraft` và `publishPostDraft` · POST `/post-drafts/{draftId}/publications`. [PublishPost](../../../api/core/v1/components/schemas/PublishPost.yaml) · [Ví dụ recordLost và 201](../../../api/core/v1/paths/posts.yaml) | Mobile dựng xem trước từ dữ liệu chính chủ. Gửi `{}` cho Lost. Core ghi bài và outbox trong cùng giao dịch. `201` có `Location` và `Cache-Control: no-store`. Bản nháp Lost có `verificationQuestions: []`. |
| Đọc và đối sánh | `getMyPost`, `listMyPosts` và `getMyPostLocation` thuộc UC08. `listMatchSuggestions` thuộc UC21. [MyPost](../../../api/core/v1/components/schemas/MyPost.yaml) · [UC21](../../../api/core/v1/paths/ai.yaml) · [Tích hợp](../../../core-api/integration-contracts.md#uc05--bàn-giao-bài-lost-cho-matching) | Worker bàn giao ID, revision và dữ liệu tối thiểu đã xử lý. Core kiểm lại quyền, trạng thái và revision trước khi áp dụng kết quả. Ứng viên Found chỉ trả cho tác giả Lost đủ quyền. Feed, tìm kiếm, chi tiết, ảnh và chia sẻ công khai chỉ phục vụ Found đủ điều kiện. |

**SEC.** Kiểm quyền chức năng và quyền theo đối tượng ở nháp, upload, bài, vị trí và kết quả UC21. Phản hồi dữ liệu riêng dùng `no-store`. Mẫu GPS chỉ dùng để di chuyển camera. Log, analytics và adapter AI bên thứ ba chỉ nhận dữ liệu đã cho phép. Văn bản gốc, ảnh gốc, URL ký và tọa độ riêng nằm ngoài dữ liệu gửi AI bên thứ ba.

**PERF.** Đo riêng từ thao tác xác nhận đến `201`, từ upload được tiếp nhận tới `ready` và từ commit tới Worker tiếp nhận UC21. Theo dõi độ tuổi sự kiện chờ và lỗi xử lý. Tải thử 0 ảnh và 5 ảnh, ghi rõ thiết bị, điều kiện mạng, cửa sổ đo và phân vị. Ngưỡng chấp nhận theo Q4.

## Kịch bản nghiệm thu

| ID | Thiết lập và thao tác | Điều kiện đạt | Nguồn, lớp và tiêu chí |
| --- | --- | --- | --- |
| <a name="scn-uc05-01"></a>SCN-UC05-01 | A tạo và sửa nháp với các biên 0/1/100/101 ký tự tiêu đề, 0/1/2.000/2.001 ký tự mô tả và thời điểm sai. | Core chấp nhận đúng biên. Lỗi gắn đúng trường. UI giữ trường hợp lệ. Đi hết luồng lưu nháp từ biểu mẫu chỉ có các trường UC05. Nháp có thể thiếu vùng mất. | M1, A1, E1, B1, TC1, phần kiểm trường Core UC05-01. Mobile, Posts. SEC kiểm đầu vào và quyền. Kiểm tích hợp lưu nháp theo Q6. |
| <a name="scn-uc05-02"></a>SCN-UC05-02 | A thử tâm trong, trên biên và ngoài campus. Thử bán kính bằng 0, ở mức cấu hình và vượt mức. Làm GPS từ chối và bản đồ lỗi. | Core chấp nhận tâm trong hoặc trên biên với bán kính hợp lệ. Vòng tròn có thể giao biên. GPS chỉ đổi camera. Nháp thiếu vùng lưu được, xác nhận nháp thiếu vùng trả `422` cho `location`. | M2, A1, A3, E1, E3, B1, GEO, Core UC05-01. Mobile, Core. SEC vị trí riêng. Nền thật theo Q2. |
| <a name="scn-uc05-03"></a>SCN-UC05-03 | A thử 0/5/6 ảnh, ảnh đúng 10 MB và vượt 1 byte, MIME giả, tệp hỏng, ID trùng hoặc sai nháp. Thử xác nhận upload lặp, hết hạn và gỡ ảnh đang xử lý. | Chỉ dùng ảnh hợp lệ của nháp, Worker ghi một tác vụ cho lượt xác nhận hợp lệ và báo lỗi theo ảnh. Bản `ready` đã loại EXIF/GPS. Ảnh đã gỡ không xuất hiện trong xem trước. | M3, A2, E2, B2, TC1, Core UC05-02. Mobile, Media, Worker, kho. SEC phạm vi grant và kiểm tệp thực. PERF giới hạn ảnh. |
| <a name="scn-uc05-04"></a>SCN-UC05-04 | A xem trước nháp có vùng và ảnh hợp lệ. Sửa vị trí hoặc gỡ ảnh rồi xem lại. Thử gọi xác nhận khi thiếu vùng hoặc ảnh chưa sẵn sàng. | Bản xem trước là bản hiện hành, URL ảnh riêng có hạn. Lỗi nghiệp vụ làm nút xác nhận bị chặn và yêu cầu trực tiếp sai điều kiện nhận `422`. Nháp Lost trả mảng câu hỏi rỗng. | M4, A4, E3, B3, Core UC05-02–03. Mobile, Posts, Media. SEC truy cập riêng và tính nhất quán. |
| <a name="scn-uc05-05"></a>SCN-UC05-05 | A xác nhận một nháp hợp lệ với `{}`. Gửi hai yêu cầu cạnh tranh rồi mô phỏng lỗi trước commit. | Một `201` với `Location` riêng và `no-store`, một `409` khi cạnh tranh. Có một bài và một sự kiện đúng revision. Giao dịch rollback để lại 0 bài và 0 sự kiện. | M5, E6, B4, TC2, Core UC05-03 và UC05-05. Mobile, Core, PostgreSQL. SEC quyền và giao dịch. |
| <a name="scn-uc05-06"></a>SCN-UC05-06 | A, B và khách đọc bài Lost vừa lưu và bài lịch sử mang `visibility: visible`. Thử feed, tìm kiếm, URL công khai cũ, ảnh, thao tác câu hỏi và phản hồi bằng ID. | Tác giả đọc chính chủ qua UC08. Công khai chỉ có Found, `type=lost` trả rỗng, đường dẫn công khai của Lost và tương tác ngoài quyền trả `404`. | M5, ghi chú riêng tư, Core UC05-03–04. Core, Gateway, Mobile. SEC che giấu tài nguyên và quyền đọc ảnh. |
| <a name="scn-uc05-07"></a>SCN-UC05-07 | Thử phiên thiếu, hết hạn, tài khoản thiếu quyền và tài khoản B đối với nháp, upload và bài của A. | `401` cho phiên thiếu hoặc sai, `403` cho phiên hợp lệ thiếu quyền chức năng, `404` cho tài nguyên ngoài quyền. UI chuyển đúng trạng thái và dọn dữ liệu khi mất quyền. | E4, tiền điều kiện, Core UC05-03. Mobile, Identity, Posts, Media. SEC phân quyền và cô lập phiên. |
| <a name="scn-uc05-08"></a>SCN-UC05-08 | Cắt mạng hoặc trả `503` khi lưu nháp lần đầu, cập nhật nháp biết ID và tải xem trước. | Thử lại đúng bước trong phiên. Nháp có ID được đối chiếu trước khi ghi. Khi thiếu ID, UI báo chưa xác nhận đã lưu và giữ dữ liệu đang nhập trong phiên. | E5, Q3. Mobile, Core. SEC dữ liệu theo phiên. |
| <a name="scn-uc05-09"></a>SCN-UC05-09 | Làm mất phản hồi sau xác nhận hoặc trả `409`. Thử cả khi đã và chưa biết ID bài. | UI hiện trạng thái chưa xác định, dùng chi tiết chính chủ nếu biết ID hoặc danh sách Bài mất để kiểm thủ công. Chỉ báo thành công với đúng bài đã lưu. | E6, Q3, B3–B4. Mobile, UC08, Core. SEC nhất quán và quyền đọc. |
| <a name="scn-uc05-10"></a>SCN-UC05-10 | Gỡ ảnh, sửa bản xem trước, mở nháp khác hoặc đăng nhập B rồi cho phản hồi cũ của A đến. | Chỉ kết quả đúng chủ thể, phiên, đối tượng và lần chỉnh được dùng. Nội dung, ảnh và điều hướng của A không xuất hiện trong ngữ cảnh mới. | A2, A4, E4, yêu cầu đồng thời. Mobile. SEC cô lập phiên và dữ liệu theo đối tượng. |
| <a name="scn-uc05-11"></a>SCN-UC05-11 | Làm Worker chậm, thử phát lại sự kiện, trả kết quả cũ và đọc gợi ý bằng tác giả Lost, tác giả Found và tài khoản khác. | `201` vẫn xác nhận bài và outbox khi Worker chưa xử lý. Giao lặp giữ ID, Core bỏ kết quả cũ và chỉ trả ứng viên Found cho tác giả Lost đủ quyền. Adapter chỉ nhận dữ liệu được phép. | B4, TC2, Core UC05-05, GEO, UC21. Core, Worker, Matching. SEC tối thiểu hóa và revision. |
| <a name="scn-uc05-12"></a>SCN-UC05-12 | Nhóm kiểm thử chạy hành trình với 0 và 5 ảnh, ghi thời gian xử lý ảnh, tới `201` và bàn giao UC21. | Có số đo theo từng chặng, mô tả cấu hình tải, tỷ lệ lỗi và tuổi sự kiện chờ. Ngưỡng đạt và môi trường đại diện chờ Q4. | B2–B4, PERF của đặc tả. Mobile, Core, Worker. Sẵn sàng thiết kế đo. |

<a name="diem-cho-duyet"></a>
<a name="scn-uc05-13"></a>
### SCN-UC05-13 · Khoảng giờ và dữ liệu cũ

Chọn ngày giờ đầu và cuối, thử mốc cuối sớm hơn, bằng và muộn hơn mốc đầu. Mobile cần lỗi tại mốc cuối và giữ phần đã nhập. Core trả `400 INVALID_DATE_RANGE` khi cặp mốc đảo, nhận hai mốc bằng nhau và giữ tương thích với request chỉ có `occurredAt`. Với nháp cũ, Mobile hiện điền mốc cuối bằng mốc đầu khi mở lại. Đọc bản xem trước và chi tiết chính chủ để kiểm mốc đầu/cuối. [Luồng Mobile](../../../../apps/mobile/src/features/posts/LostPostFlow.tsx) · [Schema tạo nháp](../../../api/core/v1/components/schemas/PostDraftCreate.yaml)

## Điểm chờ duyệt và tình trạng bằng chứng

| ID | Điểm cần chốt | Ảnh hưởng |
| --- | --- | --- |
| Q1 | Nhóm sản phẩm/UI duyệt luồng hai bước nhập và xem trước, các nhãn hành động, điểm vào ở Bảng tin và đường sang chi tiết chính chủ. SCR ID của các màn mới chờ xác nhận. | M1, M4–M5, UI 0.2. |
| Q2 | Nhóm sản phẩm/Core duyệt polygon, mức bán kính Lost tối đa, khung camera và UX GPS trên thiết bị. | Có thể thiết kế kiểm thử với GEO giả lập. Nghiệm thu bản đồ thật và biên cấu hình chờ GEO được duyệt. |
| Q3 | Nhóm Core/Mobile chốt khả năng tìm lại nháp khi mất phản hồi tạo đầu tiên và liên kết nháp → bài cho đối soát tự động. | Hợp đồng hiện dùng ID nháp đã biết và phương án kiểm thủ công qua UC08. SCN-UC05-08–09 có thể kiểm tra phương án này. |
| Q4 | Nhóm kiểm thử và AI chốt mục tiêu p95, cửa sổ, tải đại diện và môi trường cho xác nhận bài, xử lý ảnh và bàn giao UC21. | SCN-UC05-12 sẵn sàng thiết kế phép đo. Điều kiện đạt định lượng và chất lượng gợi ý thuộc nghiệm thu sau. |
| Q5 | Nhóm sản phẩm/Core chốt cơ chế cấp quyền tương tác với bài Lost riêng tư nếu UC17 cần mở lại luồng gửi phản hồi. | UC05 và các kiểm tra quyền công khai triển khai được theo hợp đồng hiện tại. Nghiệm thu hành vi mới của UC17 thuộc riêng UC17. |
| Q6 | Gói triển khai đã duyệt D1 để bỏ yêu cầu `categoryId` khỏi API tạo nháp Lost và dùng mã nội bộ cho trường vắng. | SCN-UC05-01 và tích hợp UI 0.2 với API tạo nháp. [Gói duyệt](../../runs/uc-05-0.2/approval.md) |

SCN-UC05-01 đến 11 dùng để thiết kế triển khai và kiểm thử theo giới hạn của gói duyệt. Nghiệm thu lưu riêng, luồng ảnh Lost, cổng đọc công khai và bàn giao UC21 cần chạy qua HTTPS Gateway, PostgreSQL và Worker. Minh họa 0.2 dùng dữ liệu tổng hợp. [Hồ sơ triển khai](../../runs/uc-05-0.2/run.json)
