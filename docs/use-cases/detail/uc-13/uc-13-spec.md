# UC-13 · Xem chi tiết bài nhặt công khai

**Đặc tả 0.5 · Chờ duyệt · 03/12/2026** · [Story](uc-13-story.md) · [Giao diện 0.5](uc-13-ui.md)

## Mục tiêu, phạm vi và nguồn

Khách, thành viên và tác giả xem chi tiết công khai của bài Found từ Bảng tin (UC11) hoặc Tìm bài đăng (UC12). Quyết định ngày 03/12/2026 áp dụng cùng bản rút gọn cho cả hai điểm vào, tiếp tục UC15 qua đăng nhập UC02 và đặt mục tiêu p95 ≤ 2 giây. UC13 kết thúc tại chi tiết hoặc bàn giao cho UC15. UC02 quản lý phiên, UC15 quản lý biểu mẫu và gửi yêu cầu. [Story và quyết định](uc-13-story.md#quyết-định-và-trạng-thái-triển-khai) · [UC11 A4](../uc-11/uc-11-spec.md#luồng-phụ) · [UC12 A4](../uc-12/uc-12-spec.md#luồng-phụ)

Nguồn kỹ thuật là Core REST v1, phiên bản 1.0.0, OpenAPI 3.1.0, gồm diff UC13 tại worktree `implementation/core-api` trên HEAD `56b5b630`. UI dùng hướng dẫn 0.3 chờ duyệt. Các yêu cầu truy vết theo Luồng chính, Luồng phụ, Trạng thái sau khi hoàn tất và Tiêu chí chấp nhận trong Story. [Hợp đồng](../../../api/core/v1/openapi.yaml) · [Ghi chú SEC/PERF của UC13](../../../api/core/v1-notes.md#uc13--xem-chi-tiết-bài-nhặt-công-khai) · [Hướng dẫn UI](../../../design/ui-guidelines.md)

## Luồng chính

**Kích hoạt và tiền điều kiện.** Người dùng chạm thẻ của bài Found từ Bảng tin hoặc Tìm bài đăng. Thẻ có `postId`. Điều kiện Open + Visible được Core xác định ở thời điểm đọc, nên bài trên thẻ cũ có thể đã mất quyền công khai. [SCN-UC13-01](#scn-uc13-01) · [SCN-UC13-02](#scn-uc13-02)

1. **M1 · Mobile.** Giữ điểm vào, `postId` và ngữ cảnh quay lại. Hiện [đang tải](uc-13-ui.md#dang-tai) trong khi gọi `GET /api/v1/posts/{postId}`. Chỉ áp dụng kết quả cho màn, ID và phiên đọc đang hoạt động. Bỏ phản hồi của lượt cũ khi đã đổi bài, quay lại hoặc thử lại.
2. **M2 · Core.** Kiểm Found Open + Visible ở mỗi lượt đọc. Trả `200` với `PublicPost` và `Cache-Control: no-store` cho cả khách, thành viên và tác giả. Nếu bài ngoài phạm vi công khai, đi E1. Nếu Core tạm thời không phục vụ được, đi E2.
3. **M3 · Mobile.** Từ [Bảng tin](uc-13-ui.md#chi-tiet) và [Tìm bài đăng](uc-13-ui.md#chi-tiet-tim-kiem), chỉ hiện bốn nội dung của bài gồm tiêu đề, toàn bộ ảnh công khai xếp dọc theo thứ tự trong `photos`, địa điểm và thời điểm nhặt từ `occurredAt`. Ghép nhãn địa điểm công khai với tên khu vực khi có nhãn. Khi [ảnh không thể hiển thị](uc-13-ui.md#khong-co-anh), giữ các thông tin còn lại. Nút quay lại từ Bảng tin mở trang đầu theo UC11. Từ Tìm bài đăng, quay lại khôi phục tiêu chí, kết quả và vị trí đọc theo UC12.

**Hậu điều kiện.** Chi tiết hiển thị trong phạm vi công khai, dữ liệu bài giữ nguyên. Ghi chú riêng, câu hỏi xác minh, ghim và bán kính riêng, câu trả lời nhận đồ, phản hồi riêng, thông tin liên hệ và ảnh gốc nằm ngoài bản công khai. [SCN-UC13-01](#scn-uc13-01)

## Luồng thay thế

- **A1 · Khách chọn Yêu cầu nhận đồ tại M3.** Mở [đăng nhập UC02](uc-13-ui.md#sau-dang-nhap), giữ `postId`, điểm vào và ý định nhận đồ. Hủy đăng nhập thì bỏ ý định và về M3. Khi đăng nhập thành công, đọc lại bài ở M1–M2 bằng ngữ cảnh phiên mới. `404` tại lượt đọc này đi E1. Lỗi tạm thời đi E2. Nếu bài vẫn công khai, tiếp tục A2. [SCN-UC13-03](#scn-uc13-03)
- **A2 · Thành viên chọn Yêu cầu nhận đồ tại M3 hoặc quay lại từ A1.** Hiện [đang kiểm quyền](uc-13-ui.md#kiem-quyen) và gọi `getClaimQuestions` bằng CoreSession cho đúng bài. Chỉ dùng kết quả khi bài, phiên và ý định vẫn khớp. `200` mở [biểu mẫu UC15](uc-13-ui.md#tiep-tuc-uc15) với câu hỏi được phép. Nếu tài khoản không đủ quyền và bài vẫn công khai, hiện [thao tác chưa khả dụng](uc-13-ui.md#khong-du-quyen). Nếu `404` không phân biệt được lý do, đọc lại chi tiết công khai để chọn E1 hoặc giữ M3 kèm thông báo. Phiên hết hiệu lực quay về UC02 khi người dùng tiếp tục. Lỗi tạm thời đi E3. Người dùng chủ động gửi ở UC15, nơi `submitClaim` kiểm lại quyền. [SCN-UC13-03](#scn-uc13-03)

## Luồng ngoại lệ

- **E1 · Bài không còn công khai hoặc ID vắng tại M2.** `404` chung, kể cả với tác giả hoặc ID Lost. Hiện [Bài không còn khả dụng](uc-13-ui.md#khong-kha-dung), bỏ dữ liệu chi tiết cũ và cho quay lại điểm vào. [SCN-UC13-02](#scn-uc13-02) · [SCN-UC13-03](#scn-uc13-03)
- **E2 · Đọc chi tiết gián đoạn tại M1–M2.** Lỗi mạng hoặc `503` hiện [Tải lại bài](uc-13-ui.md#tai-lai), giữ ID và điểm vào. Chạm thử lại bắt đầu lượt M1 mới. Nếu lỗi chỉ ở URL ảnh, giữ chi tiết đã tải, bỏ ảnh lỗi và dùng [bố cục không ảnh](uc-13-ui.md#khong-co-anh) và giữ nút quay lại. [SCN-UC13-02](#scn-uc13-02)
- **E3 · Kiểm quyền gián đoạn tại A2.** Lỗi mạng hoặc `503` hiện [Thử lại](uc-13-ui.md#loi-kiem-quyen) tại chi tiết. Thử lại đúng bước kiểm quyền với cùng bài và phiên, khi người dùng vẫn muốn nhận đồ. [SCN-UC13-03](#scn-uc13-03)

## Bàn giao triển khai

- **Mobile.** Dùng cùng phản hồi chi tiết cho hai điểm vào và giữ ngữ cảnh điều hướng. Hiện lỗi và trạng thái tải trong vùng nội dung, có nhãn quay lại cho trình đọc màn hình. Giữ câu hỏi đã được cấp trong UC15 sau khi Core cho phép. [Giao diện 0.5](uc-13-ui.md) · [PostDetail hiện hành](../../../../apps/mobile/src/features/feed/PostDetail.tsx)
- **Core và media.** `getPublicPost` trả [PublicPost](../../../api/core/v1/components/schemas/PublicPost.yaml) với ví dụ gồm URL ảnh. Ảnh qua `getPublicPostPhoto` kiểm cặp bài, ảnh và revision công khai hiện hành. Các lượt đọc công khai dùng `no-store`. [Bài đăng và ví dụ](../../../api/core/v1/paths/posts.yaml#L1031) · [Ảnh và avatar](../../../api/core/v1/paths/media.yaml)
- **Phiên và quyền thao tác.** `createPasswordSession` quản lý bước xác thực. `getClaimQuestions` và `submitClaim` áp dụng CoreSession và chính sách theo tài nguyên. Đọc chi tiết là đồng bộ. Ảnh đã xử lý là đầu vào từ các UC đăng/sửa, và mở chi tiết không khởi tạo công việc Worker hoặc Matching. [Phiên UC02](../../../api/core/v1/paths/accounts.yaml#L187) · [Operation UC15](../../../api/core/v1/paths/interactions.yaml)

## Bàn giao và nghiệm thu

<a name="scn-uc13-01"></a>
### SCN-UC13-01 · Cùng bản công khai, đúng từng điểm vào

**Khách, thành viên và tác giả · Mobile, Core, media.** Chuẩn bị Found Open + Visible có hai ảnh đã xử lý và mô tả bắt buộc, có khu vực hiện hành hoặc lịch sử, `occurredAt` khác `publishedAt` và dữ liệu riêng tổng hợp. Mở cùng ID từ hai điểm vào. Đạt khi Core trả cùng `200` và `no-store`, hai ảnh công khai thuộc đúng bài, xuất hiện đúng thứ tự và Mobile chỉ hiện nội dung bài đăng được liệt kê tại M3 trước và sau đăng nhập, kể cả khi API trả mô tả, trạng thái và thông tin tác giả. Đối chiếu JSON, ảnh, metadata và trạng thái bài sau lượt đọc. Kiểm quay lại theo UC11 và UC12. **Nguồn** M1–M3, Luồng chính, Tiêu chí chấp nhận của Story, UC11 A4 và quyết định 03/12. **SEC** Giới hạn trường công khai, giữ nguyên dữ liệu bài.

<a name="scn-uc13-02"></a>
### SCN-UC13-02 · Bài cũ, gián đoạn và phản hồi đến muộn

**Khách và thành viên · Mobile, Core, media.** Giữ thẻ và URL ảnh rồi đóng hoặc ẩn bài. So sánh với ID vắng, Lost và ảnh sai bài hoặc revision cũ. Giả lập mất mạng, `503` và phản hồi đến sau khi đổi bài hoặc thử lại. Đạt khi chi tiết và ảnh ngoài phạm vi cùng trả `404`, không dùng bản chi tiết cũ, thử lại đúng ID và phản hồi muộn không ghi đè màn hiện tại. Nếu chỉ ảnh lỗi hoặc API trả dữ liệu lịch sử thiếu ảnh, các trường văn bản vẫn đọc được. **Nguồn** E1–E2, Tiêu chí chấp nhận của Story và hợp đồng. **SEC** Kiểm lại quyền công khai, thu hồi URL ảnh theo trạng thái bài.

<a name="scn-uc13-03"></a>
### SCN-UC13-03 · Đăng nhập và tiếp tục nhận đồ

**Khách chuyển sang thành viên hoặc tác giả · Mobile, Core, UC02/UC15.** Chọn nhận đồ, đăng nhập hoặc hủy. Thử tài khoản đủ quyền, tác giả, phiên hết hiệu lực, bài bị ẩn khi đang đăng nhập và lỗi tạm thời ở bước kiểm quyền. Đạt khi Mobile giữ đúng bài, đọc lại trước khi kiểm quyền, chỉ mở biểu mẫu nếu Core cho phép, hiển thị đúng trạng thái lỗi và không gửi yêu cầu trước khi người dùng bấm gửi. Kiểm riêng nhánh thành viên chọn nhận đồ trực tiếp. **Nguồn** A1–A2, E1–E3, Luồng phụ và Tiêu chí chấp nhận của Story. **SEC** Quyền theo phiên và tài nguyên, giữ câu hỏi trong luồng UC15.

<a name="scn-uc13-04"></a>
### SCN-UC13-04 · Thời gian hiển thị chi tiết

**Khách và thành viên · Mobile trên stack nghiệm thu thật.** Đo từ lần chạm thẻ đến khi nội dung chính và ảnh đầu tiên đã hiển thị. Dùng thiết bị Android ít nhất 4 GB RAM và Wi-Fi ổn định. Mỗi nhóm điểm vào và người xem có ít nhất 30 lượt sau khởi động. Dùng ảnh chưa nạp vào bộ nhớ đệm ở cả hai điểm vào. Kiểm phục hồi khi thiếu ảnh hoặc ảnh lỗi trong SCN-UC13-02. Đạt khi hoàn tất mọi lượt đo và p95 ≤ 2 giây ở từng nhóm. Ghi cấu hình, lỗi, timeout và thời gian HTTP của JSON và ảnh để chẩn đoán. **Nguồn** M1–M3, quyết định PERF ngày 03/12. [Bộ đo HTTP Sprint 1](../../../../tests/performance/core-api-sprint-1/test-plan.md)

## Trạng thái bàn giao

SCN-UC13-01 và 02 sẵn sàng làm căn cứ triển khai và kiểm thử. Màn Mobile hiện dùng cùng nội dung rút gọn cho cả hai điểm vào.

APK hiện chưa có hành động **Yêu cầu nhận đồ** trên màn chi tiết. Core đã đăng ký API lấy câu hỏi, gửi yêu cầu và đọc yêu cầu theo ID. SCN-UC13-03 cần Mobile kết nối UC15 để kiểm đầu cuối. [Màn chi tiết APK](../../../../apps/mobile/src/features/feed/PostDetail.tsx) · [API nhận đồ hiện hành](../../../../apps/core/src/modules/posts/verification-routes.ts)

SCN-UC13-04 đủ điều kiện thiết kế phép đo, chờ bản tích hợp và chưa có số đo Mobile. Minh họa và SCR ID chờ duyệt. [Kịch bản Core](../../../core-api/acceptance-tests.md#uc13--chi-tiết-bài-nhặt-công-khai) · [Suite Core hiện hành](../../../../tests/core-feed.sh)
