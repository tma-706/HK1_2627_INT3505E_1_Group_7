# UC-14 · Chia sẻ bài đăng

**Đặc tả 0.3 · Chờ duyệt · 04/12/2026** · [Story](uc-14-story.md) · [Giao diện 0.2](uc-14-ui.md)

Bản 0.3 cập nhật trạng thái triển khai theo checkout `implementation/core-api` trên HEAD `cf0e530c` và thay đổi cục bộ. Phê duyệt ngày 03/12/2026 áp dụng cho bản 0.2. [Bản ghi phê duyệt](../../runs/uc-14-0.2/verification.md#phê-duyệt)

## Phạm vi triển khai Android

Màn **Chi tiết bài** gửi `shareUrl` lấy cùng dữ liệu chi tiết vào bảng chia sẻ Android. Hành vi gọi lại Core lúc chạm **Chia sẻ** ở bước M1 vẫn cần triển khai để nghiệm thu SCN-UC14-03 phía người gửi. Trang đích đọc lại bài qua Core khi mở. [Màn chi tiết APK](../../../../apps/mobile/src/features/feed/PostDetail.tsx)

## Mục tiêu, phạm vi và nguồn

Khách và thành viên chia sẻ liên kết bài Found công khai qua ứng dụng có thể nhận liên kết. Người nhận mở cùng liên kết với phạm vi khách, kể cả khi có phiên hoặc là tác giả. Điểm vào đề xuất là **Chi tiết bài** của UC13 từ Bảng tin UC11 hoặc Tìm bài đăng UC12. Hệ điều hành hiển thị các ứng dụng tương thích có trên thiết bị. Người dùng chọn một ứng dụng, ví dụ TikTok nếu có trong bảng, rồi tiếp tục chia sẻ tại đó. UC14 kết thúc ở việc mở nội dung công khai hoặc nhận thông báo tương ứng tại đích. [Story](uc-14-story.md) · [Sơ đồ bước 1–21](uc-14-sequence.md) · [UC13](../uc-13/uc-13-spec.md)

TC1–TC4 tương ứng bốn tiêu chí chấp nhận theo thứ tự trong Story. Nguồn kỹ thuật là Core REST v1 dưới `/api/v1`, hợp đồng 1.0.0 và OpenAPI 3.1.0, working diff UC14 trên HEAD `cf0e530c`. UI áp dụng hướng dẫn 0.3 chờ duyệt. Dấu vân tay của các đầu vào được ghi trong bản kiểm tra tài liệu. [Core v1](../../../api/core/v1/openapi.yaml) · [SEC/PERF UC14](../../../api/core/v1-notes.md#uc14--chia-sẻ-bài-đăng) · [Hướng dẫn UI](../../../design/ui-guidelines.md) · [Bản ghi kiểm tra](../../runs/uc-14-0.2/verification.md)

## Luồng chính

**Kích hoạt và tiền điều kiện.** Khách hoặc thành viên đang xem chi tiết một bài Found và chọn **Chia sẻ**. Chi tiết đang giữ `postId`. Điều kiện Open + Visible được Core kiểm lại khi lấy liên kết và khi người nhận mở. [SCN-UC14-01](#scn-uc14-01) · [SCN-UC14-03](#scn-uc14-03)

1. **M1 · Người chia sẻ và Mobile.** Chọn [Chia sẻ](uc-14-ui.md#chi-tiet-chia-se). Mobile giữ `postId`, màn chi tiết và điểm quay lại của UC13, hiển thị [đang lấy liên kết](uc-14-ui.md#dang-lay-lien-ket) và gọi `getPublicPost`. Chỉ mở bảng chia sẻ nếu bài, màn và lượt yêu cầu vẫn là ngữ cảnh hiện hành. Chạm lặp trong lúc chờ dùng cùng một lượt.
2. **M2 · Core.** Kiểm lại điều kiện công khai. `200` trả `PublicPost.shareUrl` với `Cache-Control: no-store`. `404` đi E1, lỗi tạm thời đi E2.
3. **M3 · Mobile, người chia sẻ và kênh ngoài.** Mobile chuyển nguyên URI sang [bảng chia sẻ hệ điều hành](uc-14-ui.md#bang-chia-se). Hệ điều hành liệt kê các ứng dụng có thể nhận liên kết trên thiết bị. Người dùng chọn ứng dụng và tiếp tục chia sẻ trong ứng dụng đã chọn. Khi trở lại Mobile, vẫn ở chi tiết và giữ đường quay lại theo UC13. Việc mở bảng chia sẻ chỉ xác nhận bàn giao cho hệ điều hành. [SCN-UC14-01](#scn-uc14-01)
4. **M4 · Người nhận và bề mặt đích.** Mở liên kết từ kênh ngoài. Bề mặt đích [đang mở bài](uc-14-ui.md#dang-mo-bai) dùng `getPublicPost` cho đúng ID và giữ ngữ cảnh của lượt mở hiện hành. `404` đi E1. Lỗi tạm thời đi E2.
5. **M5 · Bề mặt đích.** Với `200`, hiển thị [nội dung công khai](uc-14-ui.md#dich-cong-khai). Minh họa chờ duyệt dùng bốn nội dung của UC13, gồm tiêu đề, ảnh công khai đầu tiên, địa điểm công khai và thời gian nhặt. Ảnh lấy qua `getPublicPostPhoto`. Bản hiện hành mở trong trình duyệt. Trải nghiệm mở trong app còn chờ quyết định. [SCN-UC14-02](#scn-uc14-02)

**Hậu điều kiện.** Người gửi đã chuyển liên kết qua kênh đã chọn khi hoàn tất gửi ở kênh. Khi bài còn đủ điều kiện, người nhận chỉ đọc được dữ liệu công khai được phép. Dữ liệu bài giữ nguyên.

## Luồng thay thế

- **A1 · Hủy ở M3.** Đóng bảng chia sẻ hoặc quay lại từ kênh khi chưa gửi. Trở về [chi tiết](uc-14-ui.md#chi-tiet-chia-se), giữ điểm vào UC13. Mobile tránh hiển thị xác nhận gửi khi chỉ biết đã mở bảng chia sẻ. [SCN-UC14-01](#scn-uc14-01)
- **A2 · Ảnh thiếu hoặc tải lỗi ở M5.** Giữ [chi tiết dạng văn bản](uc-14-ui.md#dich-khong-anh) khi API trả `photos: []` hoặc ảnh gặp lỗi tạm thời. Nếu URL ảnh trả `404`, đọc lại chi tiết để xác định bài còn công khai. Hiện bản công khai hiện hành nếu đọc lại thành công, đi E1 hoặc E2 theo kết quả đọc lại. [SCN-UC14-02](#scn-uc14-02) · [SCN-UC14-03](#scn-uc14-03)

## Luồng ngoại lệ

- **E1 · Bài mất điều kiện công khai hoặc ID vắng ở M2/M4.** Core trả cùng `404 RESOURCE_NOT_FOUND` cho bài chờ xác nhận trả đồ, đã đóng, đã trả, bị ẩn, bị gỡ, bài Lost hoặc ID vắng. Bỏ nội dung cũ. Người chia sẻ ở [trạng thái không khả dụng của chi tiết UC13](uc-14-ui.md#nguon-khong-kha-dung) và không mở bảng chia sẻ. Người nhận thấy [bài không còn khả dụng](uc-14-ui.md#dich-khong-kha-dung) và có thể rời đích. [SCN-UC14-03](#scn-uc14-03)
- **E2 · Mất mạng hoặc `503` ở M1–M2/M4.** Hiện [thử lại tại chi tiết](uc-14-ui.md#loi-chia-se) hoặc [tải lại tại đích](uc-14-ui.md#dich-tai-lai). Giữ đúng ID và điểm quay lại. Thử lại bắt đầu lượt mới tại bước lỗi. Kết quả đến sau khi đổi bài, rời màn hoặc bắt đầu lượt mới bị bỏ. Nếu hệ điều hành không mở được bảng ở M3, dùng cùng trạng thái lỗi tại chi tiết và lấy lại liên kết khi thử lại. [SCN-UC14-04](#scn-uc14-04)
- **E3 · Liên kết sai định dạng ở M4.** Khi đích không đọc được mã bài hoặc Core trả `400`, dùng thông báo [liên kết không hợp lệ](uc-14-ui.md#lien-ket-khong-hop-le) và cho rời đích. [SCN-UC14-04](#scn-uc14-04)

## Bàn giao triển khai

- **Mobile nối Core và kênh ngoài.** Dùng lại điều hướng UC13. Hành động chia sẻ công khai không cần UC02 hoặc UC15. Gửi duy nhất URL do Core trả. Ứng dụng kênh sở hữu danh sách người nhận và xác nhận gửi thực tế. [Giao diện 0.2](uc-14-ui.md) · [Chi tiết Mobile hiện hành](../../../../apps/mobile/src/features/feed/PostDetail.tsx)
- **Core và media.** `GET /api/v1/posts/{postId}` và `GET /api/v1/posts/{postId}/photos/{imageId}` là hai lượt đọc đồng bộ theo tài nguyên. Core sở hữu kiểm tra công khai và revision ảnh. Phản hồi `200` và `404` của hai operation dùng `no-store`. Luồng mở và chia sẻ giữ nguyên bài, đồng thời dùng ảnh đã xử lý từ khâu công bố. [Chi tiết và ví dụ](../../../api/core/v1/paths/posts.yaml#L1037) · [PublicPost](../../../api/core/v1/components/schemas/PublicPost.yaml#L97) · [Cổng đọc ảnh](../../../api/core/v1/paths/media.yaml#L25)
- **Bề mặt đích và gateway.** Core trả URL trang web `/share/posts/{postId}` trên Gateway. Trang đọc lại `getPublicPost` cùng origin, dùng cùng phạm vi công khai cho mọi người nhận và hiện **Bài không còn khả dụng** khi API trả `404`. [Trang chia sẻ Core](../../../../apps/core/src/modules/posts/public-share.ts) · [Bàn giao hợp đồng](../../../api/core/v1-notes.md#uc14--chia-sẻ-bài-đăng)

## Bàn giao và nghiệm thu

<a name="scn-uc14-01"></a>
### SCN-UC14-01 · Khách và thành viên gửi cùng liên kết

**Mobile, Core, hệ điều hành, kênh ngoài.** Dùng cùng bài Found Open + Visible. Với khách và thành viên, mở từ UC13, chọn chia sẻ và chọn một ứng dụng tương thích trong bảng hệ thống và tiếp tục chia sẻ. Lặp lại với hủy, chạm lặp và quay lại. Đạt khi `getPublicPost` trả cùng `shareUrl`, mỗi lượt mở tối đa một bảng hệ thống liệt kê ứng dụng có thể nhận URL, giá trị gửi khớp URI Core trả, người dùng trở lại đúng chi tiết, trường hợp hủy giữ nguyên dữ liệu và chỉ dấu gửi phản ánh kết quả thực sự quan sát được. **Nguồn** TC1, hậu điều kiện Story, bước 1–12, làm rõ yêu cầu ngày 03/12, M1–M3, A1. **SEC** Quyền khách, chia sẻ chỉ đọc và URL không mang credential.

<a name="scn-uc14-02"></a>
### SCN-UC14-02 · Người nhận chỉ đọc bản công khai

**Core, media và bề mặt đích.** Mở chính URL đã nhận với khách, thành viên và tác giả. Dùng fixture có ảnh đã xử lý, dấu hiệu tổng hợp trong ghi chú, dữ liệu cá nhân, câu hỏi/xác minh, yêu cầu nhận đồ, câu trả lời, phản hồi, tin nhắn, ảnh gốc và metadata. Đạt khi URL, phản hồi, phần hiển thị và xem trước nếu có đều giới hạn trong dữ liệu công khai đã duyệt. Ảnh khớp revision, `200` có `no-store`, nội dung văn bản vẫn dùng được khi thiếu ảnh hoặc ảnh lỗi tạm thời. **Nguồn** TC2–TC3, bước 13–19, M4–M5, A2. **SEC** Phạm vi trường và ảnh, cùng quyền cho mọi người nhận.

<a name="scn-uc14-03"></a>
### SCN-UC14-03 · Liên kết đã gửi sau khi bài mất điều kiện công khai

**Core, media, Mobile và bề mặt đích.** Lưu URL bài và ảnh. Với từng trường hợp chờ xác nhận trả đồ, đóng, đã trả, ẩn hoặc gỡ, mở lại URL và thử chia sẻ từ chi tiết cũ. So sánh với ID vắng, ID Lost và ảnh sai bài hoặc revision. Đạt khi bài ngoài phạm vi và ảnh tương ứng trả `404` chung có `no-store`, đích gỡ nội dung cũ, lượt lấy liên kết bị từ chối dừng trước bảng chia sẻ. **Nguồn** TC4, bước 5–6 và 20–21, E1, A2, quyết định giữ hợp đồng hiện hành. **SEC** Kiểm lại quyền ở mỗi lượt, che trạng thái cụ thể.

<a name="scn-uc14-04"></a>
### SCN-UC14-04 · Gián đoạn và liên kết lỗi

**Mobile, Core và bề mặt đích.** Giả lập `503`, lỗi mạng, lỗi mở bảng chia sẻ, liên kết sai định dạng và phản hồi đến muộn sau khi đổi bài, thử lại hoặc rời màn. Đạt khi trạng thái lỗi khớp từng trường hợp, thử lại dùng đúng ID, kết quả cũ bị bỏ và lỗi tạm thời cho phép phục hồi. **Nguồn** E2–E3, mã lỗi hợp đồng và hướng dẫn UI 0.3. **SEC** Ràng buộc dữ liệu theo ngữ cảnh hiện hành.

<a name="scn-uc14-05"></a>
### SCN-UC14-05 · Đo thời gian hai lượt đọc và mở đích

**Core và bề mặt đích.** Với khách và thành viên, đo từng lượt HTTP lấy liên kết và mở bài, cùng tỷ lệ hoàn tất chuỗi hai lượt theo Sprint 1. Khi có đích sản phẩm, đo riêng thời gian từ khi người nhận chạm liên kết tới khi thấy nội dung hoặc trạng thái bài không khả dụng. Phân loại kết quả công khai, `404` kỳ vọng và lỗi theo từng nhóm. Bản thiết kế phép đo đạt khi từng mốc và tỷ lệ có thể tái hiện trên cấu hình ghi nhận. Ngưỡng nghiệm thu riêng của UC14 còn chờ duyệt. **Nguồn** M1–M5 và kế hoạch PERF Sprint 1. [Kế hoạch đo](../../../../tests/performance/core-api-sprint-1/test-plan.md)

## Trạng thái và điểm cần duyệt

- Phần Core/media của SCN-UC14-01–04 có hợp đồng, kịch bản nghiệm thu và ví dụ làm căn cứ kiểm thử. Trang web Core đã có trong mã. Nghiệm thu đầu cuối SCN-01–04 cần nối nút chia sẻ Mobile với URL Core và thử qua ứng dụng nhận liên kết. SCN-05 có thể đo riêng hai lượt HTTP và thời gian hiển thị khi chạy stack thật. [Nghiệm thu Core](../../../core-api/acceptance-tests.md#uc14--chia-sẻ-bài-đăng)
- Chủ sản phẩm cần chốt vị trí nút chia sẻ trong luồng gửi URL, trải nghiệm mở trong app nếu hỗ trợ, nội dung và cách rời đích, cách xử lý URL API đã phát trước đây và dữ liệu xem trước trên kênh ngoài nếu hỗ trợ. Các quyết định tác động M1, M4–M5 và SCN-01–05.
- Bước 20 của sơ đồ ghi trả trạng thái hiện tại. Bản 0.2 dùng `404` chung theo hợp đồng và thông báo “Bài không còn khả dụng”. Cần xác nhận cách hiểu bước 20 trước khi duyệt E1 và SCN-03. [Sơ đồ](uc-14-sequence.md) · [Ghi chú hợp đồng](../../../api/core/v1-notes.md#uc14--chia-sẻ-bài-đăng)
