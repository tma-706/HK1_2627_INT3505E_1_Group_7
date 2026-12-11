# Phạm vi triển khai Core API

Xem [các use case hiện hành](../project-overview.md#use-case) và [điểm đăng ký route Core](../../apps/core/src/api.ts). [OpenAPI v1.0.0](../api/core/v1/openapi.yaml) ghi các operation nghiệp vụ đã triển khai dưới `/api/v1`. [Ghi chú đăng ký operation](../api/core/v1-notes.md#trạng-thái-đăng-ký-operation)

<a name="pham-vi-danh-muc"></a>

## Quyết định phạm vi · Danh mục đồ vật

Ngày 01/12/2026, nhóm xác nhận bỏ tính năng danh mục đồ vật khỏi dự án. Phạm vi này áp dụng cho UC, giao diện và tiêu chí nghiệm thu. Trường `categoryId` trong các operation bài đăng hỗ trợ dữ liệu và client v1 hiện có. Khi trường vắng lúc lưu nháp mới, Core có giá trị mặc định `uncategorized`. Mã khu vực `areaId` thuộc GEO và tiếp tục được dùng để mô tả và lọc vị trí.

## Trạng thái triển khai tại checkout

- **Tài khoản, bài đăng và khám phá.** Core có xác thực, hồ sơ, nháp và xuất bản Found/Lost, câu hỏi xác minh, bài chính chủ, bảng tin, tìm kiếm, chi tiết và trang web chia sẻ. Core và Mobile có luồng che văn bản khi đăng bài Found. Gợi ý câu hỏi dùng câu mẫu chung trong Core hiện hành. [UC14](../use-cases/detail/uc-14/uc-14-spec.md#liên-kết-công-khai-trên-core)
- **Nhận đồ, chat và trao trả.** Core và Mobile staging có luồng gửi và duyệt claim Found, hội thoại REST, báo cáo tin nhắn, đóng/mở lại bài và xác nhận trao trả song phương. Core nhận báo cáo tranh chấp trao trả và cho Admin được cấp quyền đọc hàng đợi xét duyệt. Việc rút hoặc gửi lại claim vẫn thuộc thiết kế API. [Runbook staging](render-staging.md)
- **UC18, UC20 và UC27 triển khai một phần.** Core đọc và duyệt phản hồi Lost đã có ID, với dữ liệu kiểm thử được tạo qua fixture. Luồng gửi phản hồi mới, danh sách phản hồi và màn duyệt trên Mobile còn thiếu. Core trả thông báo tin mới và nhắc trao trả. Mobile staging chỉ hiển thị nhắc trao trả ở màn thông báo. Đánh dấu đã đọc, tùy chọn gửi và giao thông báo quyết định claim còn thiếu. Quản trị tài khoản hiện có tra cứu qua Core, với các thao tác xử lý vi phạm và thay đổi trạng thái tài khoản còn thiếu.

<a name="quy-tac-vi-tri-vnu-xuan-thuy"></a>

## Tích hợp GEO v1

UC05–06 áp dụng GEO khi lưu nháp và xuất bản. UC08 đọc vị trí riêng của revision hiện hành qua `getMyPostLocation`. UC11–14 dùng khu vực công khai. UC12 lọc theo mã khu vực hoặc bán kính và ràng buộc cursor theo bộ lọc. [GEO v1](geo.md) · [Nghiệm thu GEO](acceptance-tests.md#geo-v1)

## Ánh xạ UC sang operationId

Bảng ghi operation đã đăng ký trong Core theo use case. Một operation có thể phục vụ nhiều UC. Trường `x-use-cases` trong OpenAPI ghi các use case liên quan.

| Use case | Operation |
| --- | --- |
| UC01 · Register Account | `registerAccount`, `verifyAccountEmail`, `requestVerificationEmail`, `getEmailRequestStatus`, `createPasswordSession` (kiểm tra điều kiện trước khi cấp phiên) |
| [UC02 · Login](../use-cases/detail/uc-02/uc-02-spec.md) | `createPasswordSession`, `getCurrentSession`, `revokeCurrentSession`, `getPublicPost` (quay lại bài từ UC13) |
| [UC03 · Reset Password](../use-cases/detail/uc-03/uc-03-spec.md) | `requestPasswordReset`, `getEmailRequestStatus` (tra cứu biên nhận chung), `resetPassword` |
| [UC04 · Manage Personal Profile](../use-cases/detail/uc-04/uc-04-spec.md) | `getMyProfile`, `updateMyProfile`, `changeMyPassword`, `createAuxiliaryUpload`, `confirmUpload`, `getUploadStatus`, `getPublicAvatar`, `listPublicPosts` và `getPublicPost` (tác giả công khai), `listAdminAccounts` (tra cứu có audit theo UC27) |
| [UC05 · Đăng bài báo mất riêng tư](../use-cases/detail/uc-05/uc-05-spec.md) | `createPostDraft`, `getMyPostDraft`, `updatePostDraft`, `createDraftPhotoUpload`, `confirmUpload`, `getUploadStatus`, `publishPostDraft`. |
| [UC06 · Đăng bài báo nhặt](../use-cases/detail/uc-06/uc-06-spec.md) | `createPostDraft`, `getMyPostDraft`, `updatePostDraft`, `publishPostDraft`, `setDraftVerificationQuestions`, `createDraftTextRedactionReview`, `getDraftTextRedactionReview`, `setDraftManualRedaction`, `getDraftOriginalText`, `createDraftPhotoUpload`, `confirmUpload`, `getUploadStatus` |
| [UC07 · Thiết lập câu hỏi xác minh](../use-cases/detail/uc-07/uc-07-spec.md) | `getMyPostDraft`, `publishPostDraft`, `setDraftVerificationQuestions`, `replacePostVerificationQuestions`, `getPostVerificationQuestions`, `getClaimQuestions`, `submitClaim`, `suggestVerificationQuestions`, `suggestPostVerificationQuestions` |
| [UC08 · View My Posts](../use-cases/detail/uc-08/uc-08-spec.md) | `listMyPosts`, `getMyPost`, `getMyPostLocation`, `listMyPostInteractionHistory` |
| [UC10 · Đóng bài và xác nhận trao trả](../use-cases/detail/uc-10/uc-10-spec.md) | `closePost`, `reopenPost`, `getReturnRequest`, `confirmPostReturn`, `setMyReturnCancellation`, `listMyNotifications`, `reportPost`, `getMyReportReceipt`, `listPendingReturnReviews` |
| [UC11 · Xem bảng tin](../use-cases/detail/uc-11/uc-11-spec.md) | `listPublicPosts` với `type=found` ở mọi trang và bốn nội dung hiển thị trên thẻ theo [hợp đồng UC11](../api/core/v1-notes.md#uc11--xem-bảng-tin) |
| [UC12 · Tìm bài báo nhặt](../use-cases/detail/uc-12/uc-12-spec.md) | `listPublicPosts` với `type=found` trên mọi trang, `q` tùy chọn và `from`/`to` lọc theo `occurredAt`. Bộ ba `searchLat`, `searchLng`, `searchRadiusM` lọc theo điểm đại diện của tiểu khu công khai. [Bàn giao UC12](../api/core/v1-notes.md#uc12--tìm-bài-báo-nhặt-công-khai) |
| [UC13 · View Post Detail](../use-cases/detail/uc-13/uc-13-spec.md) | `getPublicPost`, `getPublicPostPhoto` khi có ảnh, `createPasswordSession` khi chuyển sang UC02. Quyền nhận đồ được kiểm tại các operation UC15. |
| [UC14 · Chia sẻ bài đăng](../use-cases/detail/uc-14/uc-14-story.md) | `getPublicPost` để lấy `shareUrl` và kiểm lại điều kiện công khai khi mở, `getPublicPostPhoto` nếu đích hiển thị ảnh. [Bàn giao UC14](../api/core/v1-notes.md#uc14--chia-sẻ-bài-đăng) |
| [UC15 · Gửi yêu cầu nhận đồ](../use-cases/detail/uc-15/uc-15-spec.md) | `getClaimQuestions`, `submitClaim`, `listMyClaims`, `getClaim`. |
| [UC16 · Duyệt yêu cầu nhận đồ](../use-cases/detail/uc-16/uc-16-spec.md) | `listPostClaims`, `listMyClaims`, `getClaim`, `decideClaim` |
| [UC18 · Duyệt phản hồi bài mất](../use-cases/detail/uc-18/uc-18-sequence.md) | `getFinderResponse`, `decideFinderResponse`. Core xử lý phản hồi đã có ID. |
| [UC19 · Trò chuyện với đối tác](../use-cases/detail/uc-19/uc-19-spec.md) | `listConversations`, `getConversation`, `getConversationVerification`, `listMessages`, `sendMessage`, `getMessage`, `reportMessage`, `getMyReportReceipt`. |
| [UC31 · Hủy ghép cặp](../use-cases/detail/uc-31/uc-31-spec.md) | `cancelConversationMatch`, quyền hủy trong `listConversations` và `getConversation`, giới hạn ghi và lịch sử theo UC19. |
| [UC20 · Xem thông báo](../use-cases/detail/uc-20/uc-20-sequence.md) | `listMyNotifications` đọc tin nhắn mới và nhắc trao trả. Mobile staging hiển thị nhắc trao trả. |
| [UC23 · Che văn bản nhạy cảm](../use-cases/detail/uc-23/uc-23-sequence.md) | `createDraftTextRedactionReview`, `getDraftTextRedactionReview`, `setDraftManualRedaction`, `getDraftOriginalText`, `publishPostDraft`. |
| [UC25 · Gợi ý câu hỏi xác minh](../use-cases/detail/uc-25/uc-25-sequence.md) | `suggestVerificationQuestions`, `suggestPostVerificationQuestions`. Core hiện dùng bộ câu mẫu chung. |
| [UC27 · Quản lý tài khoản người dùng](../use-cases/detail/uc-27/uc-27-sequence.md) | `listAdminAccounts` cho Admin được cấp quyền tra cứu. Core ghi audit cho lượt tra cứu thành công. |
