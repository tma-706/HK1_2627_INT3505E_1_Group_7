# UC-12 · Tìm bài báo nhặt công khai

**Đặc tả 0.6 · Chờ duyệt** · [Story 0.5](uc-12-story.md) · [Giao diện 0.7](uc-12-ui.md)

## Phạm vi APK Android

APK gửi vùng lọc tới Core. Core so tâm tìm kiếm với các điểm đại diện của tiểu khu công khai. Dùng fixture Core có tiểu khu để kiểm lọc vùng. Kịch bản SCN-UC12-07 với bài vừa đăng cần luồng ghi tiểu khu. [GEO v1](../../../core-api/geo.md#uc12--tiểu-khu-tìm-kiếm-công-khai)

## Mục tiêu và phạm vi

Khách và thành viên tìm bài báo nhặt bằng từ khóa, vùng tròn hoặc khoảng ngày nhặt đồ. Hai nhóm dùng cùng dữ liệu công khai. Không cần phiên đăng nhập. Tiêu chí chấp nhận của Story được dẫn dưới dạng TC1–TC5.

Nguồn áp dụng gồm Story 0.5, Core REST v1.0.0 / OpenAPI 3.1.0 tại `f894e266` cùng diff hợp đồng UC12 ngày 02/12/2026, quyết định dùng tiểu khu công khai trong GEO v1, và hướng dẫn UI 0.2 (chờ duyệt). Chi tiết công khai thuộc UC13. UC06 và UC09 cung cấp lựa chọn tiểu khu khi đăng và sửa bài. UC21 hoạt động độc lập với tìm kiếm. [Hợp đồng](../../../api/core/v1/openapi.yaml) · [Bàn giao API](../../../api/core/v1-notes.md#uc12--tìm-bài-báo-nhặt-công-khai) · [GEO v1](../../../core-api/geo.md#uc12--tiểu-khu-tìm-kiếm-công-khai) · [Hướng dẫn UI](../../../design/ui-guidelines.md)

## Luồng chính

**Kích hoạt và tiền điều kiện.** Người dùng mở **Tìm bài đăng** với vai trò khách hoặc thành viên. Màn gửi truy vấn công khai ngay cả khi chưa nhập tiêu chí.

1. **M1 · Mobile.** Mở [màn tìm kiếm](uc-12-ui.md#phuong-an-a) với từ khóa trống và lần lượt ô nhập, biểu tượng **Bộ lọc**, nút **Tìm**. Gửi truy vấn trang đầu với `type=found` và hiện [đang tìm](uc-12-ui.md#dang-tim). Nhận kết quả theo M3–M4.
2. **M2 · Người dùng và Mobile.** Tại [màn tìm kiếm](uc-12-ui.md#phuong-an-a), nhập từ khóa và nhấn **Tìm** để dùng bộ lọc đã áp dụng. Khi mở [Bộ lọc](uc-12-ui.md#bo-loc), Mobile tạo bản nháp từ vùng và ngày đã áp dụng. Người dùng có thể [chọn tâm và chỉnh bán kính](uc-12-ui.md#chon-khu-vuc) hoặc [chọn hai ngày](uc-12-ui.md#chon-thoi-gian). **Xem kết quả** áp dụng bản nháp cùng từ khóa đang nhập. Cả hai thao tác bắt đầu truy vấn mới, bỏ cursor trước đó và hiện [đang tìm](uc-12-ui.md#dang-tim).
3. **M3 · Core.** `listPublicPosts` kiểm mọi bài trên mỗi trang theo `type=found`, `open` và `visible`. Core kết hợp tiêu chí đang có bằng AND. Khi có vòng tròn, tính cả điểm đại diện tiểu khu đúng trên biên. Khi không có vòng tròn, bài thiếu tiểu khu vẫn có thể khớp. Core trả dữ liệu công khai theo `publishedAt DESC, postId DESC`.
4. **M4 · Mobile.** Hiện [kết quả và thao tác Xem thêm](uc-12-ui.md#da-loc) theo thứ tự Core trả về. Với vòng tròn, hiện ghi chú khu vực gần đúng khi có kết quả. Chỉ nhận phản hồi thuộc lượt truy vấn hiện hành, kể cả khi người dùng đã gửi lại cùng tiêu chí.

**Hậu điều kiện.** Người dùng thấy kết quả, trạng thái rỗng hoặc cách phục hồi lỗi. Bài đăng và điều kiện công khai của bài giữ nguyên sau tìm kiếm.

## Luồng phụ

- **A1 · Sửa hoặc hủy bộ lọc tại M2.** [Bỏ vùng](uc-12-ui.md#chon-khu-vuc) hoặc [Bỏ ngày](uc-12-ui.md#chon-thoi-gian) xóa từng tiêu chí khỏi bản nháp. Quay lại từ [màn lọc](uc-12-ui.md#bo-loc) trước khi áp dụng giữ truy vấn và vị trí đọc. [SCN-UC12-02](#scn-uc12-02) · [SCN-UC12-07](#scn-uc12-07)
- **A2 · Trang đầu rỗng sau M3.** `200` với `items: []` và `nextCursor: null` hiển thị [Không tìm thấy bài phù hợp](uc-12-ui.md#khong-co-ket-qua). Giữ ô tìm kiếm và bộ lọc để sửa tiêu chí. [SCN-UC12-05](#scn-uc12-05)
- **A3 · Phân trang từ M4.** Khi có cursor tiếp, **Xem thêm** gửi cursor cùng tiêu chí đã áp dụng và giữ danh sách trong lúc [đang tải thêm](uc-12-ui.md#dang-tai-them). Nối kết quả theo thứ tự trả về và bỏ trùng `postId`. Khi cursor là `null`, bỏ nút **Xem thêm**. Bỏ phản hồi trang cũ khi đổi lượt truy vấn. [SCN-UC12-06](#scn-uc12-06)
- **A4 · Mở bài tại M4.** Chạm thẻ gửi `postId` sang [chi tiết UC13](uc-12-ui.md#mo-chi-tiet). `getPublicPost` kiểm lại quyền đọc. Quay lại khôi phục tiêu chí, danh sách và vị trí đọc. [Story UC13](../uc-13/uc-13-story.md) · [SCN-UC12-03](#scn-uc12-03)

## Luồng ngoại lệ

- **E1 · Khoảng ngày chưa hoàn tất tại M2.** Giữ bản nháp ở [trạng thái cần chọn ngày kết thúc](uc-12-ui.md#khoang-ngay-loi). Người dùng chọn ngày còn lại hoặc bỏ ngày, sau đó áp dụng lại. Hai mốc trùng nhau tạo khoảng một ngày. Khi chọn ngược, Mobile sắp lại hai mốc. [SCN-UC12-02](#scn-uc12-02)
- **E2 · Lỗi mạng hoặc `503` tại M3/A3.** Mobile giữ tiêu chí đã áp dụng. [Lỗi trang đầu](uc-12-ui.md#loi-tai) thử lại trang đầu. [Lỗi trang tiếp](uc-12-ui.md#loi-tai-them) giữ danh sách và thử lại cùng cursor. Khi yêu cầu hợp lệ với cursor nhận `400`, [tải lại trang đầu](uc-12-ui.md#cursor-bi-tu-choi) cùng tiêu chí và bỏ cursor. [SCN-UC12-06](#scn-uc12-06)
- **E3 · Bản đồ không khả dụng tại M2.** Trong [màn lọc khi bản đồ lỗi](uc-12-ui.md#ban-do-loi), giữ vùng của bản nháp và vùng đã áp dụng. Có thể tải lại bản đồ hoặc bỏ vùng khỏi bản nháp rồi áp dụng với từ khóa và ngày. Hủy lọc vẫn về trạng thái cũ. Hành vi tích hợp chờ duyệt cùng UI. [SCN-UC12-07](#scn-uc12-07)
- **E4 · Bài vừa hết điều kiện công khai sau M4.** Core áp dụng điều kiện công khai cho các trang sau. Nếu người dùng mở thẻ đã tải, UC13 nhận `404` và hiển thị [bài không còn khả dụng](uc-12-ui.md#bai-khong-kha-dung), rồi cho quay lại. [SCN-UC12-03](#scn-uc12-03)
- **E5 · Vùng không hợp lệ tại M2/M3.** Mobile giữ bản nháp khi người dùng chạm ngoài campus và [nhắc chọn tâm trong campus](uc-12-ui.md#tam-ngoai-campus). Khi một truy vấn trang đầu có vùng và các tiêu chí đã qua kiểm tra cục bộ nhận `400`, Mobile cho [mở bộ lọc để sửa hoặc bỏ vùng](uc-12-ui.md#vung-khong-hop-le). [SCN-UC12-07](#scn-uc12-07)

## Bàn giao triển khai

- **Mobile.** Tách tiêu chí đang nhập, bộ lọc nháp và truy vấn đã áp dụng. Cắt khoảng trắng đầu cuối và bỏ `q` rỗng. Khi đủ hai ngày, gửi `from` là đầu ngày bắt đầu và `to` là đầu ngày kế tiếp sau ngày cuối theo `Asia/Ho_Chi_Minh`. Chỉ gửi bộ ba tọa độ tâm và bán kính khi có vùng. Bán kính mặc định trên UI là 25 m, bước 5 m trong khoảng 5–100 m. Mobile giữ dữ liệu trang trước để phục hồi lỗi phân trang. [Giao diện 0.7](uc-12-ui.md)
- **Core API.** `GET /api/v1/posts` (`listPublicPosts`) là điểm đọc công khai, có `Cache-Control: no-store`. Core so từ khóa theo chuỗi con không phân biệt hoa thường trên tiêu đề và mô tả công khai đã xử lý, lọc `occurredAt` theo cận đầu gồm và cận cuối loại trừ. Khi có vùng, `searchLat`, `searchLng`, `searchRadiusM` đi cùng `type=found`. Cursor gắn với bộ lọc, thứ tự và kích thước trang hiệu lực, thêm bộ ba đã chuẩn hóa và phiên bản hình học khi lọc vùng. Chi tiết đi qua `getPublicPost`. [Operation, tham số và ví dụ](../../../api/core/v1/paths/posts.yaml#L1442) · [PublicPostPage](../../../api/core/v1/components/schemas/PublicPostPage.yaml)
- **Vị trí và quyền riêng tư.** Core đọc điểm đại diện từ danh mục tiểu khu và lựa chọn đã công bố của tác giả. PublicPost trả `areaId` và nhãn đã duyệt `publicLocationLabel` nếu có. Mã tiểu khu và tọa độ vắng trong phản hồi công khai. Gateway, Core và Mobile bảo vệ tọa độ và bán kính truy vấn khỏi log, trace và analytics. Rollout vùng cần Core nhận bộ ba, danh mục campus đã nạp và luồng ghi từ UC06/09 đã hoạt động. [Biên quyền và rollout GEO](../../../core-api/geo.md#uc12--tiểu-khu-tìm-kiếm-công-khai)
- **Vận hành.** Trang mặc định 20 và tối đa 50 bài. Có thể đo từ **Tìm** hoặc **Xem kết quả** đến khi Mobile hiển thị kết quả đầu hoặc thông báo rỗng, kèm độ trễ Core để chẩn đoán. Ngưỡng PERF UC12 chưa được chốt. Worker và Matching nằm ngoài đường truy vấn. [Nghiệm thu Core](../../../core-api/acceptance-tests.md#uc12--tìm-bài-báo-nhặt)

## Kịch bản nghiệm thu

<a name="scn-uc12-01"></a>
### SCN-UC12-01 · Từ khóa và chế độ phiên

**Khách và thành viên, Mobile + `listPublicPosts`.** Dùng cùng dữ liệu và cùng từ khóa có khoảng trắng đầu cuối, khác hoa thường, xuất hiện riêng ở tiêu đề hoặc mô tả công khai. Cả hai nhận cùng kết quả. Từ khóa chỉ có trong dữ liệu riêng không khớp. Bỏ trắng mọi tiêu chí trả mọi bài nhặt đủ điều kiện theo từng trang. **Đối chiếu** TC1, TC2, TC5, M1–M4. SEC phạm vi đọc và dữ liệu đã xử lý.

<a name="scn-uc12-02"></a>
### SCN-UC12-02 · Tiêu chí độc lập và khoảng ngày

**Người dùng, Mobile + `listPublicPosts`.** Dựng bài ở hai biên thời gian với ngày công bố khác ngày nhặt. Kiểm cận đầu gồm, cận cuối loại trừ và kết quả thỏa mọi điều kiện khi kết hợp. Trên lịch, kiểm dải tô, một ngày, chọn ngược và qua tháng. Chọn mới một ngày phải giữ bản nháp và nhắc điền mốc cuối. Bỏ riêng một tiêu chí giữ tiêu chí kia. **Đối chiếu** TC2–TC4, M2, A1, E1 và quy đổi giờ campus trong hợp đồng.

<a name="scn-uc12-03"></a>
### SCN-UC12-03 · Phạm vi công khai và mở chi tiết

**Khách và thành viên, Mobile + Core.** Dùng bài nhặt đủ điều kiện, bài mất cùng từ khóa và bài nhặt chờ xác nhận, đóng, trả, ẩn hoặc gỡ. Kiểm mỗi trang có `type=found`, cùng dữ liệu đã che và `no-store`. Ẩn bài đã thấy trước khi mở chi tiết. Đạt khi UC13 từ chối đọc, người dùng quay lại được truy vấn và vị trí cũ, và thao tác đọc không ghi sửa bài. **Đối chiếu** TC1, M3, A3–A4, E4. SEC kiểm lại điều kiện trên mỗi lượt đọc.

<a name="scn-uc12-04"></a>
### SCN-UC12-04 · Độc lập với AI

**Khách, Core và tích hợp.** Trên dữ liệu ổn định, thực hiện cùng truy vấn qua `listPublicPosts` lúc Matching hoạt động và lúc Matching không khả dụng. Đạt khi kết quả, thứ tự và khả năng tải tiếp giống nhau. **Đối chiếu** TC5, M3 và giới hạn phụ thuộc của hợp đồng.

<a name="scn-uc12-05"></a>
### SCN-UC12-05 · Kết quả rỗng

**Người dùng, Mobile + Core.** Tìm với tiêu chí không có bài khớp. Đạt khi `200` trả trang rỗng, vùng kết quả chỉ hiện **Không tìm thấy bài phù hợp**, và vẫn sửa được từ khóa hoặc bộ lọc. **Đối chiếu** TC4, A2.

<a name="scn-uc12-06"></a>
### SCN-UC12-06 · Phân trang, phản hồi cũ và thử lại

**Người dùng, Mobile + `listPublicPosts`.** Với kết quả vượt một trang, tạo phản hồi đến muộn và mô phỏng lỗi mạng, `503` và cursor sai. Đạt khi chỉ dùng phản hồi của lượt hiện hành, giữ danh sách khi lỗi trang tiếp, thử lại cùng tiêu chí, tải lại trang đầu khi cursor bị từ chối và dừng khi cursor là `null`. **Đối chiếu** M4, A3, E2. SEC ràng buộc cursor. PERF mặc định 20 và tối đa 50 mục mỗi trang.

<a name="scn-uc12-07"></a>
### SCN-UC12-07 · Tâm, bán kính và hủy chỉnh sửa

**Người dùng, Mobile + `listPublicPosts`.** Chọn tâm hợp lệ, thử ngoài biên campus, đổi bán kính, dời tâm, bỏ vùng, hủy chỉnh sửa và mô phỏng lỗi bản đồ. Đạt khi hủy giữ truy vấn cũ, lỗi có đường thử lại hoặc bỏ vùng, và thay vùng tạo truy vấn mới. Dùng tiểu khu trong, trên biên và ngoài vòng, bài thiếu tiểu khu và hai bài cùng tiểu khu có ghim riêng khác nhau. Hai bài cùng tiểu khu phải có cùng điều kiện khớp vùng. Thử bộ ba thiếu hoặc lặp, bán kính ngoài khoảng, và đổi hình học với cursor cũ. **Đối chiếu** TC2–TC4, M2–M3, A1, E3, E5 và quyết định GEO. SEC quyền dùng dữ liệu vị trí và ràng buộc cursor.

## Điều kiện bàn giao và nghiệm thu

Đã kiểm Core lọc bán kính, phân trang và cursor trên fixture. Cấu hình hiện có hai điểm đại diện tổng hợp. Bài mới xuất bản hiện chưa có mã tiểu khu. Ca nghiệm thu tích hợp của SCN-UC12-07 cần dùng bài Found vừa đăng bằng luồng sản phẩm, có tiểu khu do tác giả xác nhận. [GEO v1](../../../core-api/geo.md#uc12--tiểu-khu-tìm-kiếm-công-khai)

Có thể dùng SCN-UC12-01, 03–06 và phần từ khóa/ngày của SCN-UC12-02 để triển khai và nghiệm thu trước. Phần vòng tròn của SCN-UC12-02 và SCN-UC12-07 có quy tắc kiểm đầy đủ, cần Core, danh mục và luồng ghi tiểu khu để nghiệm thu tích hợp. E3, E5 và thông báo khu vực gần đúng chờ duyệt cùng giao diện 0.6. Đo PERF trên thiết bị và Core thực sau khi có ngưỡng.
