# GEO v1 · Vị trí VNU Xuân Thủy

Áp dụng cho Core, Mobile và thực nghiệm Matching. Nguồn gồm hợp đồng vị trí ở commit `d27ca283` và các quyết định GEO trong hội thoại ngày 30/11/2026. [Phạm vi bàn giao](scope.md#quy-tac-vi-tri-vnu-xuan-thuy) · [OpenAPI v1.0.0](../api/core/v1/openapi.yaml) · [Nghiệm thu](acceptance-tests.md#geo-v1)

## Phạm vi và hợp đồng vị trí

- V1 nhận vị trí tại cơ sở VNU Xuân Thủy. Mobile chọn sẵn campus. Tác giả xác nhận một ghim Found hoặc tâm và bán kính vùng nghi ngờ Lost. GPS tùy chọn, chỉ di chuyển camera sau khi tác giả yêu cầu. Tìm địa chỉ, tìm địa danh và lọc công khai theo bán kính nằm ngoài v1.
- Core kiểm kiểu vị trí theo loại bài, tọa độ hữu hạn trong miền WGS84, điểm Found hoặc tâm Lost nằm trong hoặc trên biên polygon phục vụ, và bán kính Lost dương, hữu hạn, theo mét và trong mức tối đa cấu hình. Vòng tròn Lost có thể vượt qua biên.
- Khi nhận vị trí hợp lệ, Core gán `areaId: vnu-xuan-thuy`. Nháp có thể thiếu vị trí. Bỏ `location` khi PATCH để giữ nguyên, kể cả bài lịch sử. PATCH nháp chấp nhận `location: null` để xóa vị trí và mã khu vực. PATCH bài đã xuất bản nhận vị trí thay thế đầy đủ; công bố bài mới cần vị trí hợp lệ. Core ghi vị trí cùng revision và giữ bản công khai hiện hành đến khi revision mới đạt kiểm tra.
- Khi có claim hoặc phản hồi đang chờ hay đã chấp nhận, Core khóa ghim, tâm, bán kính và `areaId` cùng các trường nhận dạng. Core kiểm lại khóa trong giao dịch ghi, trả `409 IDENTIFICATION_FIELDS_LOCKED` nếu xung đột. Sửa bài giữ thời điểm công khai và quyết định ẩn/gỡ.
- Feed, tìm kiếm, chi tiết và chia sẻ chỉ dùng dữ liệu khu vực công khai. API tiếp tục trả `areaId`; Mobile dùng nhãn danh mục nếu cần hiển thị tên. Bộ lọc so khớp chính xác mã trong revision hiện hành, kể cả mã lịch sử. Bỏ bộ lọc để xem mọi bài Open + Visible. Cursor gắn với bộ lọc có hiệu lực.
- Tác giả đọc vị trí riêng qua `getMyPostLocation` của revision đã xuất bản, gồm bài ẩn/gỡ mà tác giả còn quyền đọc. Bài lịch sử thiếu tọa độ trả `200 { "location": null }`. Với phiên đủ quyền chức năng, bài ngoài quyền và ID không tồn tại cùng trả `404 RESOURCE_NOT_FOUND`. [Operation bài đăng](../api/core/v1/paths/posts.yaml)

## Danh mục, lưu trữ và migration

- Core quản lý danh mục có phiên bản gồm mã, nhãn, trạng thái hiện hành/lịch sử và cấu hình vùng phục vụ. Nhóm sản phẩm duyệt polygon từ sơ đồ VNU được phép sử dụng hoặc khảo sát của dự án. Nền Google dùng để hiển thị và đối chiếu khung. Ghi nguồn và phiên bản độc lập cho polygon.
- Dùng PostgreSQL thuần trong v1. Giữ `posts.area_id` là `text` bắt buộc trên bản chiếu bài đã xuất bản. Phần lưu riêng của draft hoặc revision dùng `latitude`, `longitude` và `radius_m` kiểu `double precision`. Ràng buộc lưu trữ cho phép vị trí vắng trên nháp và dữ liệu lịch sử, giữ tọa độ theo cặp và chỉ cho phép bán kính trên vùng Lost. Role đọc feed chỉ truy cập dữ liệu công khai.
- Migration bổ sung sau `007`, đăng ký trong `db/init-local.sql`. Cùng chuỗi migration dùng cho DB sạch và nâng cấp. Seed mã campus và nhãn lịch sử đã xác minh. Giữ nguyên các mã như `library`, `gym` và để vị trí riêng vắng. Với mã chưa ánh xạ, giữ chuỗi gốc để đọc/lọc, ghi nhận để rà soát và dùng nhãn “Khu vực cũ” nếu UI cần tên. Chi tiết vị trí chỉ có khi tác giả xác nhận.
- Giữ B-tree feed hiện có. Cân nhắc B-tree một phần `(area_id, published_at DESC, post_id DESC)` cho Open + Visible nếu `EXPLAIN ANALYZE` cho thấy cần. Đánh giá `geography(Point,4326)`, GiST và `ST_DWithin` khi có truy vấn chọn ứng viên không gian và phép đo xác nhận lợi ích.
- Rollback ứng dụng bằng cách tắt luồng ghi vị trí và quay về bản tương thích với schema đã mở rộng. Giữ các bảng/cột mới, mã công khai và vị trí đã ghi để có thể bật lại. Kiểm lần chạy lại và luồng đọc/lọc sau rollback. [Mô hình dữ liệu](data-model.md) · [PostGIS ST_DWithin](https://postgis.net/docs/ST_DWithin.html)

## Bản đồ và vận hành

- Chọn Google Maps SDK cho Android làm nền bản đồ. Kiểm đường vào và mốc campus trên thiết bị. SKU Maps SDK có mức miễn phí không giới hạn theo bảng giá hiện hành và dự án cần bật billing. Chỉ bật SDK cần thiết, giữ attribution và công bố dữ liệu SDK có thể thu thập như IP và tương tác bản đồ. Giới hạn khóa theo môi trường dev/staging/production, package Android, SHA-1 chứng thư ký và SDK. Core kiểm vùng từ cấu hình và không gọi Maps. [Bảng giá](https://developers.google.com/maps/billing-and-pricing/pricing) · [Billing](https://developers.google.com/maps/documentation/android-sdk/usage-and-billing) · [Khóa Android](https://developers.google.com/maps/documentation/android-sdk/start) · [Điều khoản SDK](https://developers.google.com/maps/documentation/android-sdk/policies) · [Dữ liệu SDK](https://developers.google.com/maps/documentation/android-sdk/play-data-disclosure)
- Thử UX với 5 giây chờ GPS và 8 giây chờ nền bản đồ. Khi GPS bị từ chối, hết thời gian, thất bại hoặc ngoài campus, giữ camera ở campus và cho chọn thủ công. Khi Maps lỗi, giữ giá trị đã chọn và cho thử lại. Nếu Core còn kết nối, lưu được nháp thiếu vị trí. Khi Core mất kết nối, giữ biểu mẫu đang mở và báo chưa lưu. Core vẫn xử lý vị trí đã xác nhận hợp lệ khi Maps gián đoạn. [Hợp đồng tích hợp](integration-contracts.md#geo-v1)

## Quyền riêng tư, lưu giữ và Matching

- Mẫu GPS dùng trong bộ nhớ để chỉnh camera rồi bỏ. Vị trí Core lưu là lựa chọn được tác giả xác nhận. API riêng tư dùng `Cache-Control: no-store`; Mobile giữ dữ liệu riêng trong bộ nhớ của phiên, xóa khi rời ngữ cảnh hoặc đổi phiên. Cache ứng dụng chỉ lưu cấu hình campus và danh mục công khai. Nội dung nền tuân theo chính sách SDK.
- Log/trace/crash report/analytics theo danh sách cho phép, gồm mã lỗi, trạng thái và độ trễ. Loại payload vị trí, tọa độ, bán kính và mẫu GPS. Dữ liệu vị trí riêng cũng vắng trong DTO công khai, thông báo và lời giải thích gợi ý.
- Mốc đề xuất, chờ duyệt trước khi bật tác vụ xóa tự động. Dọn vị trí nháp sau 30 ngày không hoạt động và vị trí revision cũ sau 30 ngày kể từ khi bị thay thế. Giữ vị trí revision hiện hành trong vòng đời bài, kể cả khi ẩn/gỡ. Khi xóa bài vĩnh viễn, xóa vị trí cùng dữ liệu hoạt động; mục tiêu hết hạn bản sao lưu chứa dữ liệu đã xóa là 30 ngày.
- Core/Worker tin cậy có thể tính tín hiệu GEO nội bộ cho thực nghiệm UC21 với `max(0, khoảng cách trắc địa WGS84 từ điểm Found đến tâm Lost tính bằng mét − radiusM)`. Thiếu tọa độ thì tín hiệu chưa xác định. Giữ trọng số khu vực 20/100. Cùng mã khu vực chỉ hỗ trợ giải thích “cùng khu vực”. Cách chấm điểm, xử lý tín hiệu thiếu trong điểm tổng và ngưỡng “gần” chờ thực nghiệm và duyệt. [OpenAPI AI](../api/core/v1/paths/ai.yaml)

## Điều kiện trước rollout

Nhóm sản phẩm và Core duyệt polygon, khung camera và bán kính Lost tối đa sau khi thử màn chọn vị trí. Xác nhận các mốc UX trên thiết bị và duyệt chính sách lưu trước khi bật dọn tự động. Nghiệm thu migration và quyền truy cập trên Core thực. Các ví dụ tọa độ trong OpenAPI phục vụ minh họa payload. [Tiêu chí nghiệm thu GEO](acceptance-tests.md#geo-v1)
