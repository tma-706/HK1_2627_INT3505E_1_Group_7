# Phạm vi triển khai Core API

Hợp đồng REST hiện hành để đối chiếu là [OpenAPI v1.0.0](../api/core/v1/openapi.yaml), với đường dẫn gốc `/api/v1`. Xem [sơ đồ và hành trình sản phẩm](../project-overview.md#use-case) để đọc các UC theo nhóm nghiệp vụ. Với mỗi đợt, ghi các UC đã được xác nhận, phiên bản đặc tả, quyết định nghiệp vụ và kịch bản nghiệm thu tương ứng trước khi triển khai.

<a name="pham-vi-danh-muc"></a>

## Quyết định phạm vi · Danh mục đồ vật

Ngày 01/12/2026, nhóm xác nhận bỏ tính năng danh mục đồ vật khỏi dự án. Phạm vi này áp dụng cho UC, giao diện và tiêu chí nghiệm thu. Các operation danh mục cùng trường `categoryId` trong OpenAPI v1 là bề mặt hợp đồng kế thừa. Khi trường vắng lúc lưu nháp mới, Core có giá trị mặc định `uncategorized`. Mã khu vực `areaId` thuộc GEO và tiếp tục được dùng để mô tả và lọc vị trí.

## Trạng thái triển khai tại checkout 03/12/2026

Core có xác thực, hồ sơ, nháp và xuất bản Found/Lost, câu hỏi xác minh, một phần claim, bài chính chủ, feed, tìm kiếm, chi tiết và trang web chia sẻ. Các nhóm sửa bài đã đăng, trao trả, phản hồi Lost, chat, inbox, Matching và phần lớn quản trị còn thuộc thiết kế v1. Công bố ghi sự kiện UC21 cùng giao dịch. Consumer Matching và việc trả đề xuất chờ tích hợp. [Ghi chú v1](../api/core/v1-notes.md#trạng-thái-đăng-ký-operation)

Luồng chia sẻ liên kết qua Core có hợp đồng và test riêng. [Đặc tả UC-14](../use-cases/detail/uc-14/uc-14-spec.md)

### Phần triển khai cho demo staging

Core xử lý danh sách và quyết định claim Found (UC15–UC16) cùng các operation đọc hội thoại, đọc lịch sử và gửi tin văn bản REST (UC19). Ở baseline Core hiện hành, duyệt claim, vô hiệu các claim chờ khác và mở hội thoại diễn ra trong một giao dịch. Core ghi sự kiện thông báo vào outbox cho UC20. Gửi thông báo, phản hồi Lost, báo cáo tin nhắn và dọn lịch sử hết hạn cần các luồng riêng.

APK staging dùng HTTPS với Core. [Runbook staging](render-staging.md)

## Thứ tự bàn giao dự kiến

- Sprint 1. Đầu sprint chốt UC01–04 và email xác thực/bảo mật liên quan UC20. Giữa sprint chốt UC08 và UC11–14. Cuối sprint chuẩn bị UC05–07, UC09 và UC23–24 cho đợt đăng bài.
- Sprint 2. Đầu sprint chốt UC15–19 và phần lịch sử tương tác UC08. Giữa sprint chốt UC10 và thông báo hoạt động UC20. Cuối sprint chuẩn bị UC22, UC26–27 và UC29–30 cho đợt quản trị.
- Sprint 3. Chốt UC21 và UC25 trước tích hợp, rồi rà các luồng cần nghiệm thu.

## Đối chiếu trước khi triển khai

- UC01–04, UC27 và UC29. Chốt phương thức đăng nhập v1, chuẩn hóa email, chính sách mật khẩu, thời hạn và thu hồi phiên, credential giới hạn cho khiếu nại.
- UC05–06, UC08–09, UC11–14 và UC21. Áp dụng [GEO v1](geo.md) và kế hoạch tích hợp theo sprint bên dưới. Chốt thông số campus, UX và lưu giữ theo điều kiện rollout của GEO.
- UC05–09, UC17, UC23–24 và UC29. Chốt hạn upload/xác nhận, định dạng/tối đa cho từng mục đích, điều kiện công bố revision và quyền truy cập bản gốc.
- UC10 và UC15–19. Chốt cửa sổ quota và thời điểm xử lý tương tác chờ. Thiết kế đích UC10 ngày 08/12 dùng hạn 7 ngày từ lúc chọn, nhắc khi còn 24 và 12 giờ, và mỗi bên có thể hủy cuộc trao trả. Tranh chấp dùng luồng Báo cáo. [UC10](../use-cases/detail/uc-10/uc-10-spec.md) Baseline chat là REST. Đặc tả kênh realtime cần nghiệm thu riêng khi vào phạm vi.
- UC20, UC22, UC26–27 và UC29–30. Chốt điều kiện gửi thông báo, quy tắc báo cáo hợp lệ, quyền audit, lưu bằng chứng và lịch ngày làm việc.
- UC21 và UC25. Chốt điều kiện tạo, làm mới và loại đề xuất, cách chấm điểm khi thiếu ảnh và trường hợp dùng câu hỏi mẫu.

Xem [quy tắc nghiệp vụ](domain-rules.md) và [tiêu chí nghiệm thu](acceptance-tests.md) cho từng cụm. Khi chốt một thay đổi, cập nhật operation, schema, ví dụ và ánh xạ `x-use-cases` liên quan cùng nhau.

<a name="quy-tac-vi-tri-vnu-xuan-thuy"></a>

## Tích hợp GEO v1 theo đợt bàn giao

Dùng [GEO v1](geo.md) làm nguồn chung. Mỗi UC tiếp nhận phần liên quan ở thời điểm bàn giao.

- **Sprint 1, giữa sprint.** UC08 đọc vị trí riêng của revision hiện hành qua `getMyPostLocation`. UC11–14 dùng mã khu vực công khai; UC12 lọc chính xác cả mã cũ và ràng buộc cursor theo bộ lọc. Ghi rõ điều kiện Open + Visible cho feed, chi tiết và chia sẻ.
- **Sprint 1, cuối sprint.** UC05–06 tích hợp lưu nháp, chọn điểm/vùng và kiểm vị trí khi xuất bản. UC09 hỗ trợ thay vị trí theo revision, giữ dữ liệu lịch sử khi bỏ trường và áp dụng khóa nhận dạng. UC07 và UC23–24 giữ liên kết với cùng revision khi kiểm điều kiện xuất bản. Nạp dữ liệu khu vực và chạy migration trước khi bật ghi vị trí.
- **Sprint 2.** UC15–18 duy trì khóa trường nhận dạng theo vòng đời claim/phản hồi. Các luồng thông báo, kiểm duyệt và khiếu nại giữ giới hạn truy cập GEO theo vai trò.
- **Sprint 3.** UC21 dùng tín hiệu GEO nội bộ theo [quy tắc Matching](geo.md#quyền-riêng-tư-lưu-giữ-và-matching). Nghiệm thu ngưỡng và cách chấm điểm trước khi dùng tín hiệu mới để xếp hạng hoặc giải thích “gần”.

Đối chiếu hành vi GEO của từng UC qua [OpenAPI](../api/core/v1/openapi.yaml) và [nghiệm thu GEO](acceptance-tests.md#geo-v1).

## Độ phủ tài liệu UC

UC01–08 và UC11–14 có đặc tả và tài liệu UI. [Đặc tả UC14 0.2](../use-cases/detail/uc-14/uc-14-spec.md) và [giao diện 0.2](../use-cases/detail/uc-14/uc-14-ui.md) đã duyệt ngày 03/12/2026. UC09 có story và sequence, với tiêu chí bàn giao còn chờ chốt. Các UC khác có sơ đồ nguồn trong thư mục detail theo phạm vi thiết kế. UC28 giữ tư liệu lịch sử. [Thư mục use case](../use-cases/detail/)

## Ánh xạ UC sang operationId

Tra ngược mỗi operation qua `x-use-cases` trong đặc tả. Một operation có thể phục vụ nhiều UC.

| Use case | Operation |
| --- | --- |
| UC01 · Register Account | `registerAccount`, `verifyAccountEmail`, `requestVerificationEmail`, `getEmailRequestStatus`, `createPasswordSession` (kiểm tra điều kiện trước khi cấp phiên) |
| [UC02 · Login](../use-cases/detail/uc-02/uc-02-spec.md) | `createPasswordSession`, `getCurrentSession`, `revokeCurrentSession`, `moderateAccount`, `getPublicPost` (quay lại bài từ UC13) |
| [UC03 · Reset Password](../use-cases/detail/uc-03/uc-03-spec.md) | `requestPasswordReset`, `getEmailRequestStatus` (tra cứu biên nhận chung), `resetPassword` |
| [UC04 · Manage Personal Profile](../use-cases/detail/uc-04/uc-04-spec.md) | `getMyProfile`, `updateMyProfile`, `changeMyPassword`, `createAuxiliaryUpload`, `confirmUpload`, `getUploadStatus`, `getPublicAvatar`, `listPublicPosts` và `getPublicPost` (tác giả công khai), `listAdminAccounts` (tra cứu có audit theo UC27) |
| [UC05 · Đăng bài báo mất riêng tư](../use-cases/detail/uc-05/uc-05-spec.md) | `createPostDraft`, `getMyPostDraft`, `updatePostDraft`, `createDraftPhotoUpload`, `confirmUpload`, `getUploadStatus`, `publishPostDraft`. UC21 tiếp nhận sự kiện sau commit. |
| [UC06 · Đăng bài báo nhặt](../use-cases/detail/uc-06/uc-06-spec.md) | `createPostDraft`, `getMyPostDraft`, `updatePostDraft`, `publishPostDraft`, `setDraftVerificationQuestions`, `createDraftTextRedactionReview`, `getDraftTextRedactionReview`, `setDraftManualRedaction`, `getDraftOriginalText`, `createDraftPhotoUpload`, `confirmUpload`, `getUploadStatus` |
| [UC07 · Thiết lập câu hỏi xác minh](../use-cases/detail/uc-07/uc-07-spec.md) | `getMyPostDraft`, `publishPostDraft`, `setDraftVerificationQuestions`, `replacePostVerificationQuestions`, `getPostVerificationQuestions`, `getClaimQuestions`, `submitClaim`, `suggestVerificationQuestions`, `suggestPostVerificationQuestions` |
| [UC08 · View My Posts](../use-cases/detail/uc-08/uc-08-spec.md) | `listMyPosts`, `getMyPost`, `getMyPostLocation`, `listMyPostInteractionHistory` |
| UC09 · Edit Post | `getMyPostLocation`, `replacePostVerificationQuestions`, `getPostVerificationQuestions`, `updatePost`, `createPostTextRedactionReview`, `getPostTextRedactionReview`, `setPostManualRedaction`, `getPostOriginalText`, `createPostPhotoUpload`, `confirmUpload`, `getUploadStatus` |
| UC10 · Close Post | `closePost`, `reopenPost`, `getReturnRequest`, `confirmPostReturn`, `setMyReturnCancellation`, `listMyNotifications`, `reportPost`, `getMyReportReceipt`, `listPendingReturnReviews` |
| [UC11 · Xem bảng tin](../use-cases/detail/uc-11/uc-11-spec.md) | `listPublicPosts` với `type=found` ở mọi trang và bốn nội dung hiển thị trên thẻ theo [hợp đồng UC11](../api/core/v1-notes.md#uc11--xem-bảng-tin) |
| [UC12 · Tìm bài báo nhặt](../use-cases/detail/uc-12/uc-12-spec.md) | `listPublicPosts` với `type=found` trên mọi trang, `q` tùy chọn và `from`/`to` lọc theo `occurredAt`. Bộ ba `searchLat`, `searchLng`, `searchRadiusM` lọc theo điểm đại diện của tiểu khu công khai. [Bàn giao UC12](../api/core/v1-notes.md#uc12--tìm-bài-báo-nhặt-công-khai) |
| [UC13 · View Post Detail](../use-cases/detail/uc-13/uc-13-spec.md) | `getPublicPost`, `getPublicPostPhoto` khi có ảnh, `createPasswordSession` khi chuyển sang UC02. Quyền nhận đồ được kiểm tại các operation UC15. |
| [UC14 · Chia sẻ bài đăng](../use-cases/detail/uc-14/uc-14-story.md) | `getPublicPost` để lấy `shareUrl` và kiểm lại điều kiện công khai khi mở, `getPublicPostPhoto` nếu đích hiển thị ảnh. [Bàn giao UC14](../api/core/v1-notes.md#uc14--chia-sẻ-bài-đăng) |
| [UC15 · Gửi yêu cầu nhận đồ](../use-cases/detail/uc-15/uc-15-spec.md) | `getClaimQuestions`, `submitClaim`, `listMyClaims`, `getClaim`. Hợp đồng vòng đời còn có `withdrawClaim` và `resubmitClaimAnswers`. |
| [UC16 · Duyệt yêu cầu nhận đồ](../use-cases/detail/uc-16/uc-16-spec.md) | `listPostClaims`, `listMyClaims`, `getClaim`, `decideClaim` |
| UC17 · Respond to Lost Post | `submitFinderResponse`, `listMyFinderResponses`, `getFinderResponse`, `updateFinderResponse`, `withdrawFinderResponse`, `createAuxiliaryUpload`, `confirmUpload`, `getUploadStatus`. Luồng cấp quyền để gửi phản hồi mới cho bài Lost riêng tư chờ quyết định. |
| [UC18 · Duyệt phản hồi bài mất](../use-cases/detail/uc-18/uc-18-spec.md) | `listFinderResponses`, `getFinderResponse`, `decideFinderResponse` |
| UC19 · Chat with Counterpart | `decideClaim`, `decideFinderResponse`, `listConversations`, `getConversation`, `listMessages`, `sendMessage`, `getMessage`, `reportMessage`, `getMyReportReceipt` |
| [UC20 · Xem thông báo](../use-cases/detail/uc-20/uc-20-spec.md) | `decideClaim`, `decideFinderResponse`, `sendMessage`, `listMyNotifications`, `setNotificationReadState`, `getNotificationPreferences`, `updateNotificationPreferences`, `decideModerationAppeal`, `changeMyPassword` (tạo việc gửi email bảo mật) |
| UC21 · Generate and View AI Match Suggestions | `publishPostDraft`, `updatePost`, `listMyNotifications`, `listMatchSuggestions`, `setMatchFeedback` |
| UC22 · Report Post | `listMyNotifications`, `reportPost`, `getMyReportReceipt`, `decideReportedPost` |
| UC23 · Mask Sensitive Text | `publishPostDraft`, `updatePost`, `createDraftTextRedactionReview`, `getDraftTextRedactionReview`, `setDraftManualRedaction`, `getDraftOriginalText`, `createPostTextRedactionReview`, `getPostTextRedactionReview`, `setPostManualRedaction`, `getPostOriginalText` |
| [UC24 · Tự động che vùng ảnh nhạy cảm](../use-cases/detail/uc-24/uc-24-sequence.md) | Chờ triển khai. Kích hoạt từ **Xem trước**. Media hiện phục vụ các lượt tải và đọc trạng thái trong UC05–06. |
| UC25 · Suggest Verification Questions | `suggestVerificationQuestions`, `suggestPostVerificationQuestions` |
| UC26 · Review Reported Post | `listMyNotifications`, `reportPost`, `listReportedPosts`, `getReportedPostCase`, `decideReportedPost`, `getReportedPostDecision`, `moderateAccount` |
| UC27 · Manage User Accounts | `listAdminAccounts`, `listAccountViolations`, `moderateAccount`, `getAccountModerationAction` |
| UC28 · Manage Item Categories | Ngoài phạm vi theo [quyết định của nhóm](#pham-vi-danh-muc). |
| UC29 · Submit Moderation Appeal | `createAuxiliaryUpload`, `createAppealEvidenceUpload`, `confirmUpload`, `getUploadStatus`, `exchangeAppealCredential`, `submitModerationAppeal`, `getMyModerationAppeal` |
| UC30 · Review Moderation Appeal | `listMyNotifications`, `getReportedPostDecision`, `listAccountViolations`, `getAccountModerationAction`, `submitModerationAppeal`, `getMyModerationAppeal`, `listModerationAppeals`, `getModerationAppeal`, `decideModerationAppeal`, `getModerationAppealDecision` |
