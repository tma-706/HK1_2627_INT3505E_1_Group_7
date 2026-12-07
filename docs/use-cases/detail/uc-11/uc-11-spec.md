# UC-11 · Xem bảng tin

**Đặc tả 0.8 · Chờ duyệt** · [Giao diện 0.10](uc-11-ui.md)

[Story UC-11](uc-11-story.md) và hợp đồng `type=found` xác định bảng tin là danh sách bài nhặt công khai. M1–M3, SCN-UC11-02 và SCN-UC11-04 áp dụng cùng quy tắc.

## Mục tiêu, phạm vi và nguồn

Khách và người dùng đã đăng nhập có thể xem Bảng tin công khai. Bảng tin chỉ hiển thị bài nhặt được đồ có đồng thời trạng thái xử lý “Đang mở” và trạng thái hiển thị “Đang hiển thị”. UC-11 gồm mở danh sách, tự tải thêm và làm mới. UC-12 phụ trách tìm kiếm. UC-13 phụ trách chi tiết và kiểm tra lại điều kiện công khai khi mở bài. Đăng bài, Thông báo và Hồ sơ dẫn tới các luồng tương ứng theo quyền của người dùng.

- Mô tả UC-11 trong yêu cầu trước cung cấp điều kiện công khai, thứ tự, phân trang, danh sách trống và nhóm người xem. Yêu cầu ngày 01/12/2026 chọn bố cục `uc-11-v2` và hai thao tác làm mới.
- Quyết định giao diện ngày 01/12/2026 chọn [phương án A](uc-11-ui.md#phuong-an-a) và đúng bốn nội dung trên mỗi thẻ. Toàn bộ thẻ là vùng mở chi tiết. Yêu cầu ngày 03/12/2026 hiển thị đủ ảnh từ danh sách `photos` trên thẻ.
- Yêu cầu giữ đủ bốn mục khi cuộn sử dụng thứ tự của [mẫu Bảng tin trong UC-04](../uc-04/ui/vao-ho-so.svg).
- Đối chiếu Core REST v1 `1.0.0`, OpenAPI `3.1.0`, HEAD `ec79e0d1` và bản sửa `posts.yaml` trong working tree có blob `b54a24de9c48a436443664ad4b24dd3013b0f971`. [OpenAPI](../../../api/core/v1/openapi.yaml) · [Hợp đồng bài đăng](../../../api/core/v1/paths/posts.yaml#L1421) · [Ghi chú bàn giao](../../../api/core/v1-notes.md)
- Dùng lại bố cục `uc-11-v2` giao diện 0.3 từ bản khôi phục và giữ các mã SCN của đặc tả UC11 0.2 cũ. Áp dụng hướng dẫn UI Lost & Found 0.2, chờ duyệt. [Nguồn giao diện](uc-11-ui.md)

<a name="luong-chinh"></a>
## Luồng chính

**Tiền điều kiện** Người dùng truy cập được hệ thống. **Kích hoạt** Người dùng chọn Bảng tin.

1. **M1 · Mobile.** Mở Bảng tin và [hiện trạng thái đang tải](uc-11-ui.md#dang-tai). Gọi `listPublicPosts` với `type=found`, bỏ cursor để lấy trang đầu.
2. **M2 · Core.** Lọc theo `found`, `open` và `visible`. Xếp theo `publishedAt DESC, postId DESC` rồi trả `200` với `items` và `nextCursor`.
3. **M3 · Mobile và người dùng.** Hiển thị bài theo thứ tự Core trả về trong [Bảng tin khách](uc-11-ui.md#bang-tin-khach) hoặc [Bảng tin thành viên](uc-11-ui.md#bang-tin-thanh-vien). Thẻ [phương án A](uc-11-ui.md#phuong-an-a) chỉ hiển thị tiêu đề, tất cả ảnh công khai theo thứ tự nếu có, vùng tìm thấy và thời gian tìm thấy. Phương án A bỏ vùng ảnh cho [bài thiếu ảnh](uc-11-ui.md#bai-khong-co-anh). Mobile hiện dùng hình thay thế khi thiếu hoặc lỗi ảnh. Quyết định hiển thị cuối cùng chờ duyệt. Khi cuộn gần cuối và còn cursor, chuyển A1. Khi cursor là `null`, danh sách [dừng ở trang cuối](uc-11-ui.md#het-trang).

**Kết quả** Người dùng xem được danh sách bài đủ điều kiện hoặc trạng thái trống theo A3.

<a name="luong-phu"></a>
## Luồng phụ

- **A1 · Tải thêm từ M3.** Khi cuộn gần cuối, Mobile gửi cursor hiện hành và giữ `type=found` cùng các tham số hiệu lực. [Chỉ báo cuối danh sách](uc-11-ui.md#dang-tai-them) xuất hiện trong khi các bài đã tải giữ nguyên. Core kiểm lại loại bài và trạng thái. Mobile nối các mục theo thứ tự nhận, tránh lặp `postId` và giữ vị trí cuộn. Nếu `nextCursor: null`, dừng tải tiếp, kể cả khi trang vừa nhận rỗng. [SCN-UC11-02](#scn-uc11-02) · [SCN-UC11-03](#scn-uc11-03)
- **A2 · Làm mới từ M3 hoặc A3.** Chạm lại biểu tượng **Bảng tin** ở góc dưới trái để về đầu danh sách và làm mới. Trên màn hình cảm ứng, người dùng cũng có thể [vuốt xuống ở đầu danh sách](uc-11-ui.md#keo-cap-nhat) và thả khi qua ngưỡng. Thả sớm hoặc hủy cử chỉ giữ nguyên danh sách. Cả hai thao tác gọi trang đầu với `type=found` và bỏ cursor. [Trong lúc làm mới](uc-11-ui.md#dang-cap-nhat), Mobile giữ kết quả đang hiển thị, gộp thao tác lặp và bỏ phản hồi tải thêm của lượt cũ. Khi thành công, thay danh sách và cursor bằng kết quả mới, rồi về M3 hoặc A3. Chỉ áp dụng phản hồi còn thuộc lượt tải và màn đang hoạt động. [SCN-UC11-05](#scn-uc11-05)
- **A3 · Trang đầu trống sau M2 hoặc A2.** `200` với `items: []` và `nextCursor: null` đưa tới [Bảng tin trống](uc-11-ui.md#bang-tin-trong). Cả hai cách làm mới ở A2 vẫn dùng được. [SCN-UC11-04](#scn-uc11-04)
- **A4 · Mở chi tiết từ M3.** Chạm vào bất kỳ vị trí nào trên thẻ để [chuyển `postId` sang UC-13](uc-11-ui.md#mo-chi-tiet). UC-13 đọc lại bản công khai qua `getPublicPost` và hiển thị tiêu đề, tất cả ảnh công khai theo thứ tự nếu có, nhãn khu vực và thời gian nhặt. Chi tiết ẩn mô tả và thông tin người đăng. Chạm biểu tượng mũi tên ở đầu màn để mở Bảng tin và tải lại trang đầu. [SCN-UC11-08](#scn-uc11-08)

<a name="ngoai-le"></a>
## Luồng ngoại lệ

- **E1 · Lỗi mạng hoặc `503`.** Tại M1, [hiện lỗi tải đầu](uc-11-ui.md#loi-tai-dau) và nút “Thử lại”. Tại A1, [giữ danh sách và vị trí cuộn](uc-11-ui.md#loi-tai-them), dừng tự tải tiếp và dùng lại cursor khi người dùng chọn “Thử tải thêm”. Tại A2, [hiện lỗi cập nhật](uc-11-ui.md#loi-cap-nhat), giữ kết quả và cursor còn hiệu lực của lần tải thành công trước, rồi cho thử làm mới lại. [SCN-UC11-06](#scn-uc11-06)
- **E2 · Yêu cầu bị từ chối với `400`.** Tại A1, Mobile hủy cursor bị từ chối và [hiện “Tải lại bảng tin”](uc-11-ui.md#cursor-bi-tu-choi). Người dùng chọn thao tác này để quay về A2. Tại M1 hoặc A2, dùng khung lỗi tương ứng và khởi tạo lại yêu cầu trang đầu với `type=found` và tham số mặc định khi thử lại. [SCN-UC11-07](#scn-uc11-07)

## Giao diện

[Giao diện UC-11 0.8](uc-11-ui.md) ghi lại phương án A, 13 khung trạng thái, các chuyển trạng thái và cách thao tác trên bản thử dùng dữ liệu mẫu. Khung minh họa dùng neo theo trạng thái vì chưa có SCR ID được xác nhận.

## Bàn giao triển khai

- **Mobile.** Gửi `type=found` ở mọi trang. Giữ một lần tải thêm hoặc làm mới có hiệu lực tại một thời điểm và loại phản hồi cũ khi thay lượt. Khi làm mới thành công, thay danh sách và cursor cùng lúc. Bảng tin công khai phục vụ khách và thành viên theo cùng phạm vi.
- **Hiển thị thẻ.** Mobile chỉ đưa `title`, danh sách `photos` của ảnh công khai đã xử lý nếu có, địa điểm gồm nhãn đã duyệt `publicLocationLabel` khi có và tên khu vực từ `areaId`, cùng `occurredAt` lên thẻ. Tra nhãn vùng theo GEO v1 cho cả mã hiện hành và mã lịch sử. Nhãn cho mã chưa ánh xạ là “Khu vực cũ”. Dùng `postId` để mở đúng bài, còn `nextCursor` để tải thêm. Core xếp theo `publishedAt DESC, postId DESC`. [GEO v1](../../../core-api/geo.md)
- **Core.** `listPublicPosts` phục vụ qua Gateway và cho phép truy cập công khai. Mặc định `limit=20`, giới hạn 1–50. Cursor gắn với bộ lọc, thứ tự và kích thước trang. Core kiểm điều kiện công khai và chỉ trả dữ liệu công khai đã xử lý với `Cache-Control: no-store`. [Operation, phản hồi và ví dụ](../../../api/core/v1/paths/posts.yaml#L1421) · [PublicPostPage](../../../api/core/v1/components/schemas/PublicPostPage.yaml) · [PublicPost](../../../api/core/v1/components/schemas/PublicPost.yaml)
- **Hiện trạng.** Mobile gửi `type=found` ở trang đầu và các trang tải thêm. Khi cuộn gần cuối, màn dùng `nextCursor` để tải tiếp. Chạm lại tab **Bảng tin** hoặc kéo xuống đều tải lại trang đầu. Bản thử HTML minh họa các trạng thái với dữ liệu mô phỏng. [Màn Bảng tin](../../../../apps/mobile/src/features/feed/Feed.tsx) · [Client bảng tin](../../../../packages/public-feed/index.ts) · [Route Core](../../../../apps/core/src/modules/posts/feed.ts)

<a name="kich-ban-nghiem-thu"></a>
## Kịch bản nghiệm thu

<a name="scn-uc11-01"></a>
### SCN-UC11-01 · Khách và thành viên xem cùng dữ liệu công khai

Với cùng dữ liệu mẫu, khách và thành viên mở Bảng tin. Cả hai nhận `200` và thấy cùng bài công khai đã xử lý. Thanh dưới luôn hiển thị Bảng tin, Đăng bài, Thông báo và Hồ sơ theo thứ tự này khi người dùng cuộn. Bảng tin luôn được đánh dấu đang chọn. Khách được đưa tới điểm đăng nhập khi chọn một trong ba mục cần tài khoản. **Nguồn** M1–M3, tiêu chí 5 của story, mẫu UC-04 và SEC về quyền đọc. **Lớp kiểm** Mobile, Core.

<a name="scn-uc11-02"></a>
### SCN-UC11-02 · Điều kiện công khai trên từng trang

Chuẩn bị bài mất và bài nhặt cùng ở trạng thái Open + Visible, cùng bài nhặt ở từng trạng thái loại trừ. Khách hoặc thành viên tải trang đầu và trang tiếp. Chỉ bài nhặt đủ hai trạng thái xuất hiện. Chuyển một bài chưa tải sang ẩn trước lần đọc kế tiếp và kiểm bài đó bị loại. **Nguồn** M2, A1, tiêu chí 1 và 4 của story, SEC về kiểm điều kiện theo trang. **Lớp kiểm** Core và Mobile.

<a name="scn-uc11-03"></a>
### SCN-UC11-03 · Thứ tự và phân trang

Dùng dữ liệu ổn định với số bài vượt giới hạn trang và có bài trùng `publishedAt`. Khách hoặc thành viên cuộn gần cuối. Mobile chỉ gửi một yêu cầu tải thêm tại một thời điểm, giữ `type=found` và cursor đúng truy vấn, duy trì vị trí cuộn và nối bài theo thứ tự giảm dần của cặp khóa. Không lặp hoặc bỏ sót bài. Khi cursor là `null`, dừng tải thêm. **Nguồn** M2–M3, A1, tiêu chí 2 và 3 của story, giới hạn trang Core v1. **Lớp kiểm** Core và Mobile.

<a name="scn-uc11-04"></a>
### SCN-UC11-04 · Trang đầu trống

Khi dữ liệu chỉ có bài mất hoặc bài nhặt không đủ điều kiện, khách hoặc thành viên mở hoặc làm mới Bảng tin. Mobile hiện trạng thái trống sau `200`, vẫn cho làm mới bằng biểu tượng và thao tác vuốt. **Nguồn** A2–A3, nhánh danh sách trống trong story. **Lớp kiểm** Core và Mobile.

<a name="scn-uc11-05"></a>
### SCN-UC11-05 · Làm mới bằng biểu tượng hoặc vuốt xuống

Thực hiện riêng từng thao tác với khách hoặc thành viên. Chạm biểu tượng từ giữa danh sách đưa về đầu và tải mới. Vuốt đủ từ đầu danh sách rồi thả tải mới. Vuốt ngắn hoặc bắt đầu vuốt khi còn cách đầu danh sách giữ kết quả cũ. Giữ phản hồi tải thêm đến sau lượt làm mới để kiểm kết quả cũ bị bỏ qua. Với yêu cầu lặp trong khi đang làm mới, chỉ một yêu cầu làm mới được gửi. Sau `200`, danh sách và cursor chỉ lấy từ lượt mới. **Nguồn** A2 và yêu cầu ngày 01/12/2026. **Lớp kiểm** Mobile và hợp đồng `listPublicPosts`.

<a name="scn-uc11-06"></a>
### SCN-UC11-06 · Phục hồi lỗi tải

Cho khách hoặc thành viên gặp lỗi mạng hoặc `503` ở mỗi thao tác. Kiểm đúng thông báo và nút thử lại. Lỗi tải thêm giữ bài và vị trí cuộn. Lỗi làm mới giữ dữ liệu hoặc trạng thái trống đã xác nhận. Thử lại thực hiện đúng nhánh. **Nguồn** E1 và mã lỗi `503` của `listPublicPosts`. **Lớp kiểm** Mobile và Core.

<a name="scn-uc11-07"></a>
### SCN-UC11-07 · Phục hồi yêu cầu không hợp lệ

Cho yêu cầu trang kế nhận `400` với cursor đã bị từ chối. Khách hoặc thành viên chọn “Tải lại bảng tin”. Mobile vô hiệu hóa cursor đó và gửi trang đầu với `type=found`. Với lỗi trang đầu, thao tác thử lại dùng tham số mặc định cùng bộ lọc bắt buộc. **Nguồn** E2, SEC về ràng buộc cursor. **Lớp kiểm** Mobile và Core.

<a name="scn-uc11-08"></a>
### SCN-UC11-08 · Bốn nội dung trên thẻ, mở chi tiết và quay lại

Chuẩn bị bài có nhiều ảnh công khai đã xử lý, bài có `photos: []`, mã khu vực hiện hành, mã khu vực lịch sử và mã chưa ánh xạ. Dùng dữ liệu có `occurredAt` khác `publishedAt` và payload có thông tin tác giả, mô tả, trạng thái. Với khách và thành viên, thẻ A chỉ hiện tiêu đề, tất cả ảnh công khai theo thứ tự khi có, nhãn vùng tìm thấy và giờ/ngày tìm thấy từ `occurredAt`. Bài thiếu ảnh trên Mobile dùng hình thay thế, mã chưa ánh xạ hiện “Khu vực cũ” và danh sách giữ thứ tự Core trả về. Chạm vào hai thẻ khác nhau, kể cả vùng ảnh hoặc vùng thông tin, để kiểm mỗi lần đều chuyển đúng `postId` sang UC-13. Core kiểm lại điều kiện công khai tại `getPublicPost`. Chi tiết ẩn mô tả và thông tin người đăng trước và sau đăng nhập. Chạm biểu tượng mũi tên ở đầu màn để tải lại trang đầu với `type=found`. **Nguồn** M3, A4, quyết định phương án A ngày 01/12/2026, GEO v1 và SEC về quyền đọc bài theo trạng thái hiện hành. **Lớp kiểm** Mobile và Core.

<a name="scn-uc11-09"></a>
### SCN-UC11-09 · Đo thời gian hiển thị Bảng tin

Với khách và thành viên trên thiết bị thật, đo từ thao tác mở hoặc làm mới đến khi danh sách hoặc trạng thái trống hiển thị. Tách thời gian HTTP và thời gian hiển thị trên thiết bị để chẩn đoán. **Nguồn** M1–M3, A2, PERF trong bàn giao UC11. **Lớp đo** Mobile và Gateway/Core. Nhóm nghiệm thu cần chốt thiết bị, mạng, tải, cửa sổ và ngưỡng trước khi kết luận đạt PERF.

## Trạng thái bàn giao

SCN-UC11-08 giữ tiêu chí phương án A làm bản đã đối chiếu. Khi nghiệm thu Mobile, ghi riêng hành vi ảnh thay thế và chi tiết rút gọn. UC13 giữ chi tiết rút gọn khi mở từ Bảng tin. [Quyết định UC13](../uc-13/uc-13-story.md#quyết-định-và-trạng-thái-triển-khai).

Job Android trên staging dùng APK kết nối Gateway để kiểm tra bảng tin tải được bài mẫu từ Core. SCN-UC11-01 đến 08 mô tả các bước nghiệm thu chức năng. SCN-UC11-09 chờ điều kiện đánh giá hiệu năng. [Kiểm tra APK](../../../../tests/staging/android-smoke.sh) · [Kịch bản Core](../../../core-api/acceptance-tests.md#uc11--bảng-tin) · [Suite phân trang và lọc Core](../../../../tests/core-feed.sh)
