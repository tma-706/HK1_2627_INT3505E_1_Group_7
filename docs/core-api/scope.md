# Phạm vi triển khai Core API

Hợp đồng REST hiện hành để đối chiếu là [OpenAPI v1.0.0](../api/core/v1/openapi.yaml), với đường dẫn gốc `/api/v1`. Các use case dưới đây là phạm vi thiết kế. Với mỗi đợt, ghi các UC đã được xác nhận, phiên bản đặc tả, quyết định nghiệp vụ và kịch bản nghiệm thu tương ứng trước khi triển khai.

## Thứ tự bàn giao dự kiến

- Sprint 1. Đầu sprint chốt UC01–04 và email xác thực/bảo mật liên quan UC20. Giữa sprint chốt UC08 và UC11–14. Cuối sprint chuẩn bị UC05–07, UC09 và UC23–24 cho đợt đăng bài.
- Sprint 2. Đầu sprint chốt UC15–19 và phần lịch sử tương tác UC08. Giữa sprint chốt UC10 và thông báo hoạt động UC20. Cuối sprint chuẩn bị UC22 và UC26–30 cho đợt quản trị.
- Sprint 3. Chốt UC21 và UC25 trước tích hợp, rồi rà các luồng cần nghiệm thu.

## Đối chiếu trước khi triển khai

- UC01–04, UC27 và UC29. Chốt phương thức đăng nhập v1, chuẩn hóa email, chính sách mật khẩu, thời hạn và thu hồi phiên, credential giới hạn cho khiếu nại.
- UC05–06, UC09, UC12 và UC21. Hợp đồng vị trí theo [quy tắc VNU Xuân Thủy](#quy-tac-vi-tri-vnu-xuan-thuy). Các tham số đối sánh chờ thực nghiệm.
- UC05–09, UC17, UC23–24 và UC29. Chốt hạn upload/xác nhận, định dạng/tối đa cho từng mục đích, điều kiện công bố revision và quyền truy cập bản gốc.
- UC10 và UC15–19. Chốt cửa sổ quota, thời điểm xử lý tương tác chờ, điều kiện hủy/xác nhận muộn và lỗi khi trạng thái thay đổi giữa hai thao tác. Baseline chat là REST. Đặc tả kênh realtime cần nghiệm thu riêng khi vào phạm vi.
- UC20, UC22 và UC26–30. Chốt điều kiện gửi thông báo, quy tắc báo cáo hợp lệ, quyền audit, lưu bằng chứng và lịch ngày làm việc.
- UC21 và UC25. Chốt điều kiện tạo, làm mới và loại đề xuất, cách chấm điểm khi thiếu ảnh và trường hợp dùng câu hỏi mẫu.

Xem [quy tắc nghiệp vụ](domain-rules.md) và [tiêu chí nghiệm thu](acceptance-tests.md) cho từng cụm. Khi chốt một thay đổi, cập nhật operation, schema, ví dụ và ánh xạ `x-use-cases` liên quan cùng nhau.

<a name="quy-tac-vi-tri-vnu-xuan-thuy"></a>

## Quy tắc vị trí VNU Xuân Thủy

Các quyết định dưới đây áp dụng cho đợt đầu. [OpenAPI hiện hành](../api/core/v1/openapi.yaml) mô tả giao diện HTTP của thiết kế.

1. **Phạm vi địa lý.** Chỉ nhận vị trí tại cơ sở VNU Xuân Thủy. Core sở hữu cấu hình vùng phục vụ và danh sách mã khu vực. Nhóm sản phẩm duyệt phạm vi, nhóm Core cập nhật cấu hình có phiên bản. V1 dùng một khu vực công khai cho bài mới là VNU Xuân Thủy. Mã khu vực cũ vẫn dùng được khi đọc và lọc bài cũ. Google Maps cung cấp nền để đối chiếu khung hiển thị. Core kiểm vùng phục vụ theo cấu hình của dự án. Giá trị khung bản đồ, vùng kiểm tra và bán kính tối đa xác định khi thử màn chọn vị trí.
2. **Cách chọn.** Khu vực Xuân Thủy được chọn sẵn. Tác giả xác nhận một ghim đối với Found hoặc tâm và bán kính vùng nghi ngờ đối với Lost trước khi xuất bản. GPS thiết bị là tùy chọn, chỉ đưa camera đến gần vị trí trong khu vực sau khi người dùng chủ động yêu cầu. Ghim vẫn do tác giả xác nhận. Tìm địa chỉ hoặc địa danh và nhập địa điểm ngoài campus nằm ngoài phạm vi đợt đầu.
3. **Ý nghĩa dữ liệu.** `areaId` là mã ổn định của khu vực công khai và vẫn bắt buộc trên bản chiếu bài đã xuất bản. Với bài mới, Core gán mã từ vùng đã kiểm. Client gửi `location` khi ghi vị trí. Ghim Found là điểm nhặt do tác giả khai báo, có thể ước lượng. Tâm và bán kính Lost thể hiện vùng nghi ngờ. Tác giả xác nhận giá trị được lưu và chỉ sửa khi bài còn cho phép sửa trường nhận dạng. Core kiểm tính hợp lệ và phạm vi.
4. **Quyền riêng tư.** Feed, tìm kiếm, chi tiết và trang chia sẻ chỉ dùng mã và tên khu vực công khai. Mức khái quát là cả cơ sở Xuân Thủy. Tọa độ đã xác nhận và bán kính thuộc dữ liệu riêng của revision. Tác giả đọc qua bề mặt chính chủ. Core/Worker tin cậy có thể dùng dữ liệu đó để tạo tín hiệu khoảng cách cho Matching nội bộ khi thực nghiệm. GPS thiết bị, tọa độ và bán kính riêng không xuất hiện trong DTO công khai, giải thích gợi ý, thông báo hay log. Không lưu mẫu GPS phục vụ điều khiển camera.
5. **Ngoại lệ.** Nếu GPS bị từ chối, không định vị được hoặc kết quả nằm ngoài campus, giữ camera ở Xuân Thủy và cho chọn ghim thủ công. Kết quả tìm địa danh không phải điều kiện của luồng vì v1 chưa có chức năng này. Nếu mất mạng hoặc Maps không phản hồi, giữ lựa chọn đã có trong biểu mẫu và cho thử lại. Nếu Core còn truy cập được, cho lưu nháp thiếu tọa độ. Nếu Core cũng mất kết nối, giữ biểu mẫu đang mở và báo chưa lưu. Bài mới thiếu vị trí hợp lệ chưa được xuất bản. Bài cũ thiếu tọa độ vẫn đọc và lọc theo `areaId`. Sửa trường khác của bài cũ giữ nguyên vị trí hiện hành.
6. **Vòng đời và khóa sửa.** Nháp có thể chưa có vị trí. Khi xuất bản, Core kiểm điểm Found và tâm Lost nằm trong vùng phục vụ. Vùng tròn Lost có thể giao qua biên, phạm vi phục vụ vẫn là campus. Core ghi vị trí cùng revision đạt điều kiện công khai. Khi sửa, dữ liệu vị trí mới đi cùng revision đang sửa. Feed, chi tiết và chia sẻ tiếp tục đọc revision đã xuất bản đến khi revision mới đạt kiểm tra và được ghi nhận. Nếu có claim hoặc phản hồi đang chờ hay đã chấp nhận, khóa mọi trường vị trí nhận dạng, gồm `areaId`, ghim, tâm và bán kính. Core kiểm lại khóa trong giao dịch ghi và trả `409 IDENTIFICATION_FIELDS_LOCKED` nếu xung đột. Giữ nguyên thời điểm công khai và quyết định ẩn/gỡ khi sửa.
7. **Tìm kiếm và đối sánh.** `GET /api/v1/posts?areaId=…` so khớp chính xác mã khu vực công khai trong revision hiện hành. Bỏ bộ lọc để xem mọi bài đủ điều kiện Open + Visible, gồm bài cũ. Mã lịch sử lọc đúng các bài có mã đó. V1 chưa có bộ lọc bán kính công khai. Với UC21, V4 mô tả khoảng cách từ điểm Found đến vùng Lost, bằng 0 khi điểm nằm trong vùng. Dữ liệu thiếu tọa độ có tín hiệu khoảng cách chưa xác định. Cùng mã khu vực chỉ hỗ trợ giải thích “cùng khu vực”, còn nhãn “gần” cần tiêu chí riêng được đối chiếu và duyệt. Giữ trọng số khu vực **20/100** theo [API AI](../api/core/v1/paths/ai.yaml#L12). Cách tính điểm vị trí, xử lý thiếu dữ liệu và ngưỡng “gần” chờ thực nghiệm và phê duyệt.

## Ánh xạ UC sang operationId

Tra ngược mỗi operation qua `x-use-cases` trong đặc tả. Một operation có thể phục vụ nhiều UC.

| Use case | Operation |
| --- | --- |
| UC01 · Register Account | `registerAccount`, `verifyAccountEmail`, `requestVerificationEmail`, `getEmailRequestStatus`, `createPasswordSession` (kiểm tra điều kiện trước khi cấp phiên) |
| [UC02 · Login](../use-cases/uc-02.md) | `createPasswordSession`, `getCurrentSession`, `revokeCurrentSession`, `moderateAccount`, `getPublicPost` (quay lại bài từ UC13) |
| [UC03 · Reset Password](../use-cases/uc-03.md) | `requestPasswordReset`, `getEmailRequestStatus` (tra cứu biên nhận chung), `resetPassword` |
| [UC04 · Manage Personal Profile](../use-cases/uc-04.md) | `getMyProfile`, `updateMyProfile`, `changeMyPassword`, `createAuxiliaryUpload`, `confirmUpload`, `getUploadStatus`, `getPublicAvatar`, `listPublicPosts` và `getPublicPost` (tác giả công khai), `listAdminAccounts` (tra cứu có audit theo UC27) |
| UC05 · Create Lost Post | `createPostDraft`, `getMyPostDraft`, `updatePostDraft`, `publishPostDraft`, `createDraftTextRedactionReview`, `getDraftTextRedactionReview`, `setDraftManualRedaction`, `getDraftOriginalText`, `createDraftPhotoUpload`, `confirmUpload`, `getUploadStatus`, `listCategories` |
| UC06 · Create Found Post | `createPostDraft`, `getMyPostDraft`, `updatePostDraft`, `publishPostDraft`, `setDraftVerificationQuestions`, `createDraftTextRedactionReview`, `getDraftTextRedactionReview`, `setDraftManualRedaction`, `getDraftOriginalText`, `createDraftPhotoUpload`, `confirmUpload`, `getUploadStatus`, `listCategories` |
| UC07 · Set Verification Questions | `getMyPostDraft`, `publishPostDraft`, `setDraftVerificationQuestions`, `replacePostVerificationQuestions`, `getPostVerificationQuestions`, `updatePost`, `getClaimQuestions`, `suggestVerificationQuestions` |
| [UC08 · View My Posts](../use-cases/uc-08.md) | `listMyPosts`, `getMyPost`, `getMyPostLocation`, `listMyPostInteractionHistory` |
| UC09 · Edit Post | `getMyPostLocation`, `replacePostVerificationQuestions`, `getPostVerificationQuestions`, `updatePost`, `createPostTextRedactionReview`, `getPostTextRedactionReview`, `setPostManualRedaction`, `getPostOriginalText`, `createPostPhotoUpload`, `confirmUpload`, `getUploadStatus` |
| UC10 · Close Post | `closePost`, `reopenPost`, `getReturnRequest`, `confirmPostReturn`, `setMyReturnCancellation`, `listMyNotifications`, `listPendingReturnReviews` |
| UC11 · View News Feed | `listPublicPosts` |
| UC12 · Search and Filter Posts | `listPublicPosts`, `listCategories` |
| UC13 · View Post Detail | `getPublicPost`, `createPasswordSession` (chuyển sang UC02 khi thao tác cần định danh) |
| UC14 · Share Post | `getPublicPost` |
| UC15 · Submit Claim | `getClaimQuestions`, `submitClaim`, `listMyClaims`, `getClaim`, `withdrawClaim`, `resubmitClaimAnswers` |
| UC16 · Review Claim | `listPostClaims`, `listMyClaims`, `getClaim`, `decideClaim` |
| UC17 · Respond to Lost Post | `submitFinderResponse`, `listMyFinderResponses`, `getFinderResponse`, `updateFinderResponse`, `withdrawFinderResponse`, `createAuxiliaryUpload`, `confirmUpload`, `getUploadStatus` |
| UC18 · Review Finder Response | `listFinderResponses`, `getFinderResponse`, `decideFinderResponse` |
| UC19 · Chat with Counterpart | `decideClaim`, `decideFinderResponse`, `listConversations`, `getConversation`, `listMessages`, `sendMessage`, `getMessage`, `reportMessage`, `getMyReportReceipt` |
| UC20 · View Notifications | `decideClaim`, `decideFinderResponse`, `sendMessage`, `listMyNotifications`, `setNotificationReadState`, `getNotificationPreferences`, `updateNotificationPreferences`, `decideModerationAppeal`, `changeMyPassword` (tạo việc gửi email bảo mật) |
| UC21 · Generate and View AI Match Suggestions | `publishPostDraft`, `updatePost`, `listMyNotifications`, `listMatchSuggestions`, `setMatchFeedback` |
| UC22 · Report Post | `listMyNotifications`, `reportPost`, `getMyReportReceipt`, `decideReportedPost` |
| UC23 · Mask Sensitive Text | `publishPostDraft`, `updatePost`, `createDraftTextRedactionReview`, `getDraftTextRedactionReview`, `setDraftManualRedaction`, `getDraftOriginalText`, `createPostTextRedactionReview`, `getPostTextRedactionReview`, `setPostManualRedaction`, `getPostOriginalText` |
| UC24 · Mask Sensitive Image Regions | `publishPostDraft`, `updatePost`, `createDraftPhotoUpload`, `createPostPhotoUpload`, `confirmUpload`, `getUploadStatus`, `setPhotoRedactionRegions` |
| UC25 · Suggest Verification Questions | `suggestVerificationQuestions` |
| UC26 · Review Reported Post | `listMyNotifications`, `reportPost`, `listReportedPosts`, `getReportedPostCase`, `decideReportedPost`, `getReportedPostDecision`, `moderateAccount` |
| UC27 · Manage User Accounts | `listAdminAccounts`, `listAccountViolations`, `moderateAccount`, `getAccountModerationAction` |
| UC28 · Manage Item Categories | `listCategories`, `createCategory`, `getAdminCategory`, `updateCategory`, `confirmCategoryMapping` |
| UC29 · Submit Moderation Appeal | `createAuxiliaryUpload`, `createAppealEvidenceUpload`, `confirmUpload`, `getUploadStatus`, `exchangeAppealCredential`, `submitModerationAppeal`, `getMyModerationAppeal` |
| UC30 · Review Moderation Appeal | `listMyNotifications`, `getReportedPostDecision`, `listAccountViolations`, `getAccountModerationAction`, `submitModerationAppeal`, `getMyModerationAppeal`, `listModerationAppeals`, `getModerationAppeal`, `decideModerationAppeal`, `getModerationAppealDecision` |
