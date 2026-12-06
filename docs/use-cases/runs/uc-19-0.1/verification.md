# Bản ghi kiểm tra UC19 0.1

**05/12/2026 · Chờ duyệt** · [Đặc tả hiện hành](../../detail/uc-19/uc-19-spec.md) · [Giao diện hiện hành](../../detail/uc-19/uc-19-ui.md)

<a name="nguon-gim"></a>
## Nguồn đã ghim

- **Nghiệp vụ.** Yêu cầu UC19 trong chat ngày 05/12/2026. Dùng luồng chính bước 1–3, luồng phụ và ngoại lệ, hậu điều kiện lưu giữ và ba tiêu chí chấp nhận. Bản rà soát trước khi mở rộng thành 0.1 là blob working tree `cdf863fda06afb58928260ef831b5abc67c798be`. [Sơ đồ gốc](../../detail/uc-19/uc-19-sequence-original.jpg) `e263eca0bec2291d9db406c70e5ba8ce8ce6a559`.
- **Core REST 1.0.0, OpenAPI 3.1.0.** [OpenAPI gốc](../../../api/core/v1/openapi.yaml) `1563d9ccbef101e076e6c62c55615349d5db782c` · [Hội thoại](../../../api/core/v1/paths/communication.yaml) `476600d7e476b49a442a0824f2e55eb1e1acc995` · [Tương tác](../../../api/core/v1/paths/interactions.yaml) `f488d672a8fe47baf10ccd6a6f2c5969e96f5e04` · [Biên nhận](../../../api/core/v1/paths/moderation.yaml) `34d1ed627a72812ced5ea46f5e20ea86464c7546` · [Ghi chú v1](../../../api/core/v1-notes.md) `69474f093d3990fa2b33dc40acac7193ed97dd0b`. Hội thoại, tương tác và ghi chú v1 đang có diff UC19 từ lượt rà soát hợp đồng trên HEAD `11762d22573d53dd9798e141cf5961e7299241f1`.
- **Quyền, trạng thái và hồ sơ triển khai.** [Quy tắc Core](../../../core-api/domain-rules.md) `2f99856d6c0afdd9b1f84121cc2091ac79620749` · [Phạm vi](../../../core-api/scope.md) `65d5885eef1b83ed5c0c8b208bb6743381462034` · [Runbook Android staging](../../../core-api/render-staging.md) `1f31dd43fcacbc53efcf15760edcca50a711e5e8` · [Migration 017](../../../../db/migrations/017_claim_conversations.sql) `da5e100733e8795ba4d84e0f5b58e12fa7b13fdf`. SRS tham chiếu tại `f32e7c6`, mục 3.3 và 3.5, cung cấp bối cảnh hiệu năng đăng nhập và hồ sơ. UC19 dùng các nghĩa vụ SEC và giới hạn trang trong ghi chú v1. [SRS tham chiếu](https://github.com/tma-706/HK1_2627_INT3505E_1_Group_7/blob/f32e7c6e1e0c0f09283811ab79410efb22925d0e/docs/requirements/lost-and-found-srs.pdf)
- **UI 0.3 · Chờ duyệt.** [Hướng dẫn](../../../design/ui-guidelines.md) `ef20b8ed64ac38bf4664295b846a807b923a69a7`. Đường vào và thành phần Android staging dùng revision `11762d2`. [Feed](../../../../apps/mobile/Feed.tsx) · [RegistrationFlow](../../../../apps/mobile/RegistrationFlow.tsx) · [ClaimChatFlow](../../../../apps/mobile/claims/ClaimChatFlow.tsx) · [ConversationScreen](../../../../apps/mobile/claims/ConversationScreen.tsx) · [MobileUI](../../../../apps/mobile/MobileUI.tsx) · [ClaimChatUI](../../../../apps/mobile/claims/ClaimChatUI.tsx)

## Quyết định ngày 05/12/2026

Người dùng chọn **Giữ trang đang xem** khi tải trang tiếp theo của Tin nhắn thất bại. Áp dụng A1/E2 và SCN-UC19-07, miễn là phiên còn quyền đọc. Staging hiện xóa trang cũ khi `useRead` gặp lỗi. Trạng thái đích trong UI cần triển khai và kiểm trên thiết bị. Quyết định này xác nhận cách phục hồi phân trang. Đặc tả và tài liệu UI 0.1 đang chờ duyệt. [Minh họa trạng thái đích](../../detail/uc-19/uc-19-ui.md#inbox-older-error)

## Bằng chứng nghiệm thu

- [Kịch bản HTTP Found](../../../../tests/core-claim-chat.mjs) tại blob `c3c887ba302ffc4f688a9a7ac9db0b3a2e31cbcb` có ca duyệt cạnh tranh, quyền hai bên, lỗi nội dung, gửi, cursor, khóa, chuyển chỉ đọc và lịch sử quá hạn. Kiểm đủ biên Unicode, rollback giữa hai bước ghi, đua đóng/gửi và đúng mốc 12 tháng cần thêm ca tích hợp chuyên biệt.
- Tại lượt rà soát hợp đồng, Redocly lint và bundle đạt với một cảnh báo `info-license` đã có. Đối chiếu 9 operation UC19 dùng CoreSession và kiểu sinh cho Mobile. Core build và hồi quy nhanh đã chạy với cấu hình không tạo tiến trình test con, tách suite Media cần cô lập.
- Tại lượt soạn 0.1, `npm run check:clients` đạt. Bundle Redocly đối chiếu lại 9 operation UC19, quyền Bearer, mã phản hồi, `Location`, kiểu nội dung và giới hạn trang. Kiểm 11 anchor SCN, 34 anchor trạng thái, liên kết hai chiều và đường dẫn phụ. Mở kiểm 34 PNG qua tờ tổng hợp. Mở ảnh gốc của lỗi tải trang Tin nhắn, đối chiếu sau lỗi gửi và biểu mẫu báo cáo để rà nội dung, bố cục và khả năng đọc.
- `adb devices -l` tại lượt soạn tài liệu trả danh sách rỗng. Kiểm TalkBack, chữ lớn, bàn phím, điều hướng, trạng thái phản hồi muộn và hành vi trên gateway hoặc APK cần môi trường thiết bị và stack thử phù hợp. Minh họa dùng dữ liệu mẫu dựng theo mã.
- **Sẵn sàng để kiểm.** SCN-UC19-01–06, phần phục hồi trong màn Trò chuyện của SCN-UC19-07, phần đọc HTTP của SCN-UC19-08. **Cần tích hợp.** Giữ trang Tin nhắn khi lỗi ở SCN-UC19-07, dọn lưu trữ ở SCN-UC19-08, cùng SCN-UC19-09–11 cho Lost, báo cáo và UC20.

<a name="giao-dien-02"></a>
## Rà soát giao diện 0.2

- **Nguồn.** Hai ảnh trong yêu cầu ngày 05/12/2026, hướng dẫn UI 0.3, staging `11762d2` và lược đồ Conversation/Message của Core REST 1.0.0 trong nguồn đã ghim. Đã đối chiếu cách hiển thị người gửi, giờ gửi, chế độ chỉ đọc và thứ tự trang. Bản thiết kế 0.2 đang chờ duyệt. [Cơ sở thiết kế](../../detail/uc-19/uc-19-ui.md#cơ-sở-thiết-kế)
- **Minh họa.** Đã xem tổng hợp 26 PNG mới của thanh điều hướng, Tin nhắn, Trò chuyện và điểm vào báo cáo. Đã kiểm đường dẫn 34 ảnh và các anchor liên kết giữa hai tài liệu. [Thanh điều hướng](../../detail/uc-19/uc-19-ui.md#feed-inbox-entry) · [Lịch sử hội thoại](../../detail/uc-19/uc-19-ui.md#chat-history)
- **Môi trường.** Kiểm tài liệu và PNG cục bộ. Cần triển khai Mobile 0.2 để kiểm bốn điểm vào, TalkBack, bàn phím và giữ vị trí cuộn khi tải tin cũ trên Android.

<a name="giao-dien-03"></a>
## Rà soát giao diện 0.3

- **Nguồn.** Yêu cầu và ảnh lỗi tải thêm Tin nhắn trong chat. Đối chiếu A1, A2, E2 và các điểm đang có thao tác làm mới trong `ClaimChatFlow` và `ConversationScreen` tại `11762d2`. [Quy tắc hiển thị hiện hành](../../detail/uc-19/uc-19-ui.md#quy-tac-hien-thi)
- **Kết quả.** Kiểm lại ảnh thanh điều hướng ở kích thước xuất và tiêu đề của toàn bộ minh họa. Bốn icon dùng nét 2 đơn vị logic. Đã kiểm minh họa tiến trình khi vuốt xuống và nút thử lại trang kế tiếp ở trạng thái lỗi. [Thanh điều hướng](../../detail/uc-19/uc-19-ui.md#feed-inbox-entry) · [Đang tải sau khi vuốt](../../detail/uc-19/uc-19-ui.md#inbox-refresh) · [Lỗi tải trang kế tiếp](../../detail/uc-19/uc-19-ui.md#inbox-older-error)
- **Môi trường.** Kiểm PNG và tài liệu cục bộ. Cử chỉ vuốt xuống và hành động tương đương trong TalkBack cần kiểm trên bản Android sau khi triển khai thiết kế 0.3.

<a name="giao-dien-04"></a>
## Rà soát giao diện 0.4

- **Nguồn và quyết định.** Yêu cầu trong chat ngày 05/12/2026 thống nhất dùng vuốt xuống cho làm mới và tải lại. Người đăng bài mất đi từ kết quả UC21 sang bài nhặt khớp, trả lời câu hỏi của bài nhặt qua UC15 và mở hội thoại sau UC16. Luồng phản hồi trực tiếp trên bài mất thuộc UC17/UC18. [Đối sánh UC21](../../detail/uc-21/uc-21-sequence.md) · [Xác minh trong hội thoại](../../detail/uc-19/uc-19-spec.md#scn-uc19-12)
- **Minh họa.** Kiểm các trạng thái lỗi đọc và phân trang, hội thoại chưa có tin trao đổi, hội thoại có lịch sử và lỗi tải cặp xác minh. Vuốt xuống thay cho các nút thử lại và giữ ngữ cảnh lượt đọc. Hai bong bóng xác minh đứng đầu lịch sử bài nhặt. [Lỗi Tin nhắn](../../detail/uc-19/uc-19-ui.md#inbox-older-error) · [Câu hỏi và câu trả lời](../../detail/uc-19/uc-19-ui.md#chat-history)
- **Môi trường.** Kiểm ảnh và liên kết tài liệu cục bộ. Hiện hợp đồng Core chưa có nguồn đọc đủ văn bản câu hỏi cho cả hai bên sau khi duyệt. Cần bổ sung nguồn đọc có quyền và kiểm cử chỉ, phân trang cùng hai góc nhìn trên Android sau khi triển khai. [Điểm cần duyệt](../../detail/uc-19/uc-19-spec.md#điểm-cần-duyệt-và-kiểm-chứng)

<a name="giao-dien-05"></a>
## Rà soát giao diện 0.5

- **Nguồn và quyết định.** Yêu cầu ngày 05/12/2026 chọn danh sách lấy cảm hứng từ Messenger, mở các hội thoại gần nhất trước và tự tải thêm khi cuộn gần cuối. Đối chiếu thứ tự và cursor của `listConversations` với A1, E2 và SCN-UC19-02. [Bố cục Messenger của Meta, hình 22](https://ppc.land/content/files/2025/03/481770322_1578920512785307_385504078597978166_n.pdf#page=68) · [Hợp đồng API](../../../api/core/v1/paths/communication.yaml)
- **Minh họa.** Đã kiểm danh sách, chỉ báo tải thêm, lỗi tải và tải lại. Hàng cuối minh họa dữ liệu mà API v1 hiện trả. Tên đối tác và đoạn tin xem trước trong các hàng còn lại là dữ liệu mẫu cho thiết kế đích. [Danh sách gần nhất](../../detail/uc-19/uc-19-ui.md#inbox-ready) · [Đang tải khi cuộn](../../detail/uc-19/uc-19-ui.md#inbox-older-loading)
- **Môi trường.** Kiểm ảnh và liên kết tài liệu cục bộ. Sau triển khai cần kiểm trên Android khả năng giữ vị trí cuộn, tránh tải lặp khi cuộn nhanh, dừng khi hết cursor và vuốt xuống để phục hồi trang lỗi.
