# UC16 0.2 · Bản ghi kiểm tra đặc tả và giao diện

**07/12/2026 · Đặc tả 0.2 và giao diện 0.1 chờ duyệt.** Hai quyết định nghiệp vụ về tranh chấp và người nhận thông báo đã được xác nhận trong chat cùng ngày. [Đặc tả](../../detail/uc-16/uc-16-spec.md) · [Giao diện](../../detail/uc-16/uc-16-ui.md)

## Nguồn

- **Nghiệp vụ.** Yêu cầu UC16 trong chat ngày 07/12/2026, nhất là Luồng chính 1–5, Luồng phụ Từ chối, Hai quyết định đồng thời, Người không phải tác giả và Tiêu chí 1–3. Quyết định cùng ngày cho phép áp dụng mọi lượt còn hợp lệ khi xử lý tuần tự. Tác giả xem kết quả ngay, người gửi có claim đổi trạng thái nhận thông báo qua UC20. [Sơ đồ nghiệp vụ](../../detail/uc-16/uc-16-sequence.md) · [Quy tắc Core](../../../core-api/domain-rules.md)
- **Hợp đồng.** Core REST `1.0.0`, OpenAPI `3.1.0`, checkout `8b6f26c` cùng diff cục bộ rà soát ba operation `listPostClaims`, `getClaim`, `decideClaim`. Dùng thêm `listMyClaims`, `getPostVerificationQuestions` và hội thoại UC19. Thay đổi cục bộ ở route đăng ký Core thuộc Worker xác thực email. [OpenAPI](../../../api/core/v1/openapi.yaml) · [API tương tác](../../../api/core/v1/paths/interactions.yaml) · [Ghi chú UC16](../../../api/core/v1-notes.md#uc16--duyệt-yêu-cầu-nhận-đồ)
- **UI.** Mobile staging `8b6f26c`, giao diện tham chiếu từ `PostDetail`, `ClaimReviewList`, `ClaimDetail` và thành phần dùng chung. Hướng dẫn UI 0.3 chờ duyệt, giao diện UC15 0.2 và UC19 0.5 chờ duyệt. [Hướng dẫn UI](../../../design/ui-guidelines.md) · [Mã Mobile](../../../../apps/mobile/claims/ClaimChatFlow.tsx) · [UI UC15](../../detail/uc-15/uc-15-ui.md) · [UI UC19](../../detail/uc-19/uc-19-ui.md)

## Truy vết và giới hạn

- M1, A2, E1 và E4 bao phủ đọc danh sách, chi tiết theo quyền và phục hồi ở SCN-03/06. M2–M4 và A1 bao phủ quyết định và kết quả hội thoại ở SCN-01/02. E2–E3 kiểm tranh chấp, gửi lặp và mất phản hồi ở SCN-04. SCN-05 kiểm từ outbox đến thông báo và đánh dấu phần chưa có Consumer.
- Tài liệu UI dùng bố cục của màn duyệt staging, gồm các nút **Làm mới**, **Tải lại**, **Trang tiếp theo** và hai hộp xác nhận. Trang lịch sử của người gửi và chat được tham chiếu ở điểm chuyển. Ảnh UC20 là đề xuất cho điểm kiểm nhận thông báo.
- Kiểm Android cho ảnh hệ thống, Back, chữ lớn và TalkBack, cùng kiểm Core HTTP thật cho nhiều phiên và giao dịch cạnh tranh, còn chờ. [Kiểm thử HTTP hiện có](../../../../tests/core-claim-chat.mjs) · [Môi trường staging](../../../core-api/render-staging.md)

## Kết quả kiểm

- **Tài liệu và ảnh.** Đã kiểm 6 SCN, liên kết cục bộ gồm các anchor, 24 PNG mới và 2 ảnh UC19 dùng lại. Đã mở kiểm tất cả hình bằng ảnh tổng hợp, rồi mở riêng các hình cập nhật sau khi rà. `git diff --check` đạt.
- **Hợp đồng.** `node tests/contract/check-core-contract.mjs --spec-only` bundle Core REST v1 và biên dịch schema của 100 operation thành công.
- **Hồi quy theo phạm vi.** Chạy 20 test hiện có từ các suite Core claim, quyết định UC19 và Mobile UC15 với `node --test --test-isolation=none`. Cả 20 đạt trên bản Core đã build từ lượt rà soát hợp đồng tại cùng checkout. Các suite này kiểm handler, quyền, phân trang, ghi outbox qua test double và client đọc/ghi. Nghiệm thu SCN qua PostgreSQL, thiết bị Android và UC20 cần môi trường tương ứng. [Core claim](../../../../tests/core-claims.unit.test.mjs) · [Quyết định UC19](../../../../tests/core-uc19-decisions.unit.test.mjs) · [Client claim](../../../../tests/uc-15-mobile.test.mjs)
