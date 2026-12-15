# Functional HTTP contract · Sprint 3 · 15/12/2026

Baseline `b5cef53`; nhánh `test-functional-contract-sprint3`. Các số liệu này là từ local; trạng thái CI phải đối chiếu đúng commit/run trên GitHub Actions.

## Kết quả

| Kiểm tra | Kết quả |
| --- | --- |
| Operation có response thành công hợp lệ | 68/68 |
| Cặp operation–HTTP status đã xác thực | **399/399** |
| Cặp còn thiếu | 0 |
| Lượt HTTP, gồm polling và gọi lặp | 812 |
| Nhóm hoặc request thất bại | 0 |
| TypeScript build + unit regression | 45/45 PASS |
| Regression document worker/preview | 19/19 PASS |
| OpenAPI bundle + Spectral | PASS, không warning/error |
| Cleanup stack tạm | PASS, exit 0 |

Evidence local: `.local/contract/http/lf-contract-7472e6e7eb79/summary.json`, `summary.md`, `infrastructure.json`. Test trước khi mở rộng đạt 206/399; lượt mới thêm **193 cặp còn thiếu**. Số HTTP call thay đổi theo polling, không phải số kịch bản độc lập.

## Phân bố các cặp đã phủ

| HTTP status | Số operation |
| --- | --- |
| 200 | 50 |
| 201 | 8 |
| 202 | 5 |
| 204 | 6 |
| 400 | 60 |
| 401 | 55 |
| 403 | 55 |
| 404 | 45 |
| 409 | 24 |
| 410 | 2 |
| 422 | 11 |
| 429 | 11 |
| 503 | 67 |

## Cách test



Functional HTTP hiện yêu cầu **tất cả cặp operation–HTTP status được khai báo trong OpenAPI** đều có response thật được xác thực. Baseline hiện tại là **68 operation, 399 cặp**. Không chỉ kiểm đường thành công. Nếu thêm một status vào OpenAPI mà chưa có ca test tương ứng, CI sẽ fail và liệt kê `missingResponses`.

- `response-scenarios.mjs`: tham số sai, hạn chế tài khoản, quyền truy cập, trạng thái nghiệp vụ, upload/grant, claim, quota và trao trả.
- `identity-response-scenarios.mjs`: OTP, link hết hạn, giới hạn gửi lại, Google email không đủ điều kiện, hai confirmation cạnh tranh và IP rate limit.
- `fixtures/preload.mjs`: tạo lỗi DB theo từng request trong stack tạm, tại dependency `pg.Client.query`. Handler Core thật tự chuyển lỗi thành 503. Không dựng response HTTP giả; không ngắt DB của worker hoặc các request khác. Header điều khiển phải khớp secret test sinh ngẫu nhiên; file này không được nạp trong production.
- `http.mjs` và `http-report.mjs`: chỉ ghi nhận cặp sau khi kiểm status, header, content type và body/schema; báo cả status đã test, status khai báo và danh sách còn thiếu.

Một bản sửa Core đi cùng test: duyệt che ảnh cho upload không thuộc category giấy tờ trả **422 `DOCUMENT_CATEGORY_REQUIRED`**, nhất quán với tạo redaction job và hợp đồng đã khai báo. Sai job, trạng thái hoặc nguồn ảnh vẫn trả 409. Không sửa DB, migration hoặc policy OCR.

Độ phủ cặp response không phải độ phủ mọi nhánh code, mọi dữ liệu đầu vào, độ chính xác OCR/SigLIP2 hoặc kết quả trên staging.


Core, Worker, PostgreSQL/RLS, HTTPS và S3-compatible là dịch vụ thật trong project Docker `lf-contract-<random>`. Email, mạng chứng chỉ Google và AI inference dùng fixture kiểm soát. JWT vẫn được kiểm chữ ký, issuer, audience, nonce và expiry thật. Test provider Python riêng vẫn nằm trên CI: document 19 ca và SigLIP2 9 ca; đây không phải train/inference GPU thật.

Lỗi DB 503 được tạo theo request, sau đó một request không có fault vẫn trả session 200. Các trạng thái moderation/quota/link hết hạn chỉ được seed trong DB test dùng một lần. Không dùng DB nhóm, dữ liệu thật, Render, reset job staging hoặc tunnel.

## Các lệch hợp đồng đã xử lý trong PR

- Example `getReturnRequest` bổ sung `viewerItemRole` bắt buộc.
- Danh mục dùng tag đã khai báo và có description; bỏ export schema không được tham chiếu, giữ file schema.
- `renewLostSearch` 409 khai báo đúng Problem JSON thay vì response rỗng.
- Malformed JSON tại draft photo upload/dismiss/restore có `Cache-Control: no-store` qua hook lỗi chung.
- Approval ảnh sai category trả 422 như mô tả ở trên; không thay đổi policy che ảnh hay kết quả đối sánh.

Không xóa status khỏi OpenAPI để giảm mẫu số. Không dùng response giả để lấp matrix. CI chỉ pass khi không thiếu success/status và mọi assertion đều pass; thêm response mới sẽ yêu cầu thêm test.

## Matrix operation–status

| Operation | Status xác thực qua HTTP |
| --- | --- |
| `getInteractionItem` | 200, 401, 404, 400, 403, 503 |
| `agreeConversationHandover` | 200, 401, 400, 404, 403, 409, 503 |
| `createGoogleChallenge` | 200, 400, 429, 503 |
| `continueWithGoogle` | 200, 401, 400, 403, 429, 503 |
| `registerGoogleAccount` | 201, 400, 409, 429, 503 |
| `registerAccount` | 202, 400, 503 |
| `verifyAccountEmail` | 204, 400, 429, 410, 503 |
| `requestVerificationEmail` | 202, 400, 429, 503 |
| `createPasswordSession` | 200, 400, 401, 429, 403, 503 |
| `getCurrentSession` | 200, 401, 403, 503 |
| `revokeCurrentSession` | 403, 401, 204, 503 |
| `requestPasswordReset` | 400, 202, 429, 503 |
| `getEmailRequestStatus` | 200, 404, 503 |
| `confirmPasswordReset` | 400, 429, 200, 503 |
| `resetPassword` | 400, 429, 204, 410, 503 |
| `getMyProfile` | 200, 401, 403, 503 |
| `updateMyProfile` | 200, 401, 400, 403, 404, 409, 503 |
| `changeMyPassword` | 403, 401, 400, 422, 429, 204, 503 |
| `createPostDraft` | 201, 401, 400, 403, 422, 503 |
| `getMyPostDraft` | 200, 404, 401, 400, 403, 503 |
| `updatePostDraft` | 200, 409, 401, 400, 404, 403, 422, 503 |
| `publishPostDraft` | 201, 422, 401, 400, 404, 403, 409, 503 |
| `setDraftVerificationQuestions` | 200, 401, 400, 404, 403, 409, 503 |
| `replacePostVerificationQuestions` | 200, 401, 400, 404, 403, 409, 503 |
| `getPostVerificationQuestions` | 200, 401, 404, 400, 403, 503 |
| `listMyPosts` | 200, 401, 400, 403, 503 |
| `getMyPost` | 200, 404, 401, 400, 403, 503 |
| `getMyPostPhoto` | 200, 404, 401, 400, 403, 503 |
| `renewLostSearch` | 200, 404, 409, 401, 403, 503 |
| `getMyPostLocation` | 200, 401, 404, 400, 403, 503 |
| `listMyPostInteractionHistory` | 200, 401, 404, 400, 403, 503 |
| `getPublicPost` | 200, 404, 400, 503 |
| `getPublicPostPhoto` | 200, 404, 503 |
| `closePost` | 200, 409, 401, 400, 404, 403, 503 |
| `reopenPost` | 200, 401, 400, 404, 403, 409, 503 |
| `getReturnRequest` | 200, 401, 404, 400, 403, 503 |
| `confirmPostReturn` | 200, 401, 400, 404, 403, 409, 503 |
| `setMyReturnCancellation` | 200, 401, 400, 404, 403, 409, 503 |
| `listPublicPosts` | 200, 400, 403, 401, 503 |
| `getClaimQuestions` | 200, 401, 404, 400, 403, 409, 503 |
| `submitClaim` | 201, 401, 400, 404, 403, 422, 409, 429, 503 |
| `listPostClaims` | 200, 401, 404, 400, 403, 503 |
| `listMyClaims` | 200, 401, 400, 403, 503 |
| `getClaim` | 200, 401, 404, 400, 403, 503 |
| `decideClaim` | 200, 401, 400, 404, 403, 409, 503 |
| `listConversations` | 200, 401, 400, 403, 503 |
| `getConversation` | 200, 404, 401, 400, 403, 503 |
| `cancelConversationMatch` | 200, 409, 401, 400, 404, 403, 503 |
| `getConversationVerification` | 200, 401, 404, 400, 403, 503 |
| `listMessages` | 200, 401, 404, 400, 403, 503 |
| `sendMessage` | 201, 409, 401, 400, 404, 403, 503 |
| `getMessage` | 200, 401, 404, 400, 403, 503 |
| `listMyNotifications` | 200, 401, 400, 403, 503 |
| `createDraftTextRedactionReview` | 201, 401, 400, 404, 403, 409, 503 |
| `getDraftTextRedactionReview` | 200, 401, 404, 400, 403, 503 |
| `setDraftManualRedaction` | 200, 401, 400, 404, 403, 422, 409, 503 |
| `getDraftOriginalText` | 200, 401, 404, 400, 403, 503 |
| `createDraftPhotoUpload` | 201, 401, 400, 404, 403, 409, 422, 503 |
| `createAuxiliaryUpload` | 201, 401, 400, 403, 409, 422, 503 |
| `getPublicAvatar` | 200, 404, 503 |
| `confirmUpload` | 202, 200, 401, 400, 404, 403, 422, 409, 503 |
| `getUploadStatus` | 200, 404, 401, 400, 403, 503 |
| `createDocumentRedactionJob` | 202, 401, 400, 404, 403, 422, 409, 503 |
| `approveDocumentRedaction` | 409, 404, 200, 401, 400, 403, 422, 503 |
| `listItemCategories` | 200 |
| `listMatchSuggestions` | 200, 404, 401, 400, 403, 503 |
| `dismissFoundPost` | 204, 401, 400, 404, 403, 503 |
| `restoreFoundPost` | 204, 401, 400, 403, 503 |
