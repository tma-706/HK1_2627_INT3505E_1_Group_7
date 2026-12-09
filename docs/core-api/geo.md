# GEO v1 · Vị trí VNU Xuân Thủy

Áp dụng cho Core, Mobile và thực nghiệm Matching. Nguồn gồm hợp đồng vị trí ở commit `d27ca283` và các quyết định GEO trong hội thoại ngày 30/11/2026. [Phạm vi bàn giao](scope.md#quy-tac-vi-tri-vnu-xuan-thuy) · [OpenAPI v1.0.0](../api/core/v1/openapi.yaml) · [Nghiệm thu](acceptance-tests.md#geo-v1)

## Phạm vi và hợp đồng vị trí

- V1 nhận vị trí tại cơ sở VNU Xuân Thủy. Mobile chọn sẵn campus. Tác giả xác nhận một ghim Found hoặc tâm và bán kính vùng nghi ngờ Lost. UC12 hỗ trợ lọc công khai theo vòng tròn trên tiểu khu được tác giả chọn công khai. Phạm vi nút GPS trong checkout được ghi ở mục [Bản đồ và vận hành](#bản-đồ-và-vận-hành). Tìm địa chỉ và tìm địa danh nằm ngoài v1.
- Core kiểm kiểu vị trí theo loại bài, tọa độ hữu hạn trong miền WGS84, điểm Found hoặc tâm Lost nằm trong hoặc trên biên polygon phục vụ, và bán kính Lost dương, hữu hạn, theo mét và trong mức tối đa cấu hình. Vòng tròn Lost có thể vượt qua biên.
- Khi nhận vị trí hợp lệ, Core gán `areaId: vnu-xuan-thuy`. Nháp có thể thiếu vị trí. Bỏ `location` khi PATCH để giữ nguyên, kể cả bài lịch sử. PATCH nháp chấp nhận `location: null` để xóa vị trí và mã khu vực. PATCH bài đã xuất bản nhận vị trí thay thế đầy đủ; công bố bài mới cần vị trí hợp lệ. Core ghi vị trí cùng revision và giữ bản công khai hiện hành đến khi revision mới đạt kiểm tra.
- Khi có claim hoặc phản hồi đang chờ hay đã chấp nhận, Core khóa ghim, tâm, bán kính và `areaId` cùng các trường nhận dạng. Core kiểm lại khóa trong giao dịch ghi, trả `409 IDENTIFICATION_FIELDS_LOCKED` nếu xung đột. Sửa bài giữ thời điểm công khai và quyết định ẩn/gỡ.
- Feed, tìm kiếm, chi tiết và chia sẻ chỉ dùng dữ liệu khu vực công khai của Found Open + Visible. UC12 có thêm quy tắc vòng tròn theo [tiểu khu công khai](#uc12--tiểu-khu-tìm-kiếm-công-khai). API tiếp tục trả `areaId`; Mobile dùng nhãn danh mục nếu cần hiển thị tên. Bộ lọc so khớp chính xác mã trong revision hiện hành, kể cả mã lịch sử. Bỏ bộ lọc để xem mọi Found đủ điều kiện. Cursor gắn với bộ lọc có hiệu lực.
- Tác giả đọc vị trí riêng qua `getMyPostLocation` của revision đã xuất bản, gồm bài ẩn/gỡ mà tác giả còn quyền đọc. Bài lịch sử thiếu tọa độ trả `200 { "location": null }`. Với phiên đủ quyền chức năng, bài ngoài quyền và ID không tồn tại cùng trả `404 RESOURCE_NOT_FOUND`. [Operation bài đăng](../api/core/v1/paths/posts.yaml)

## UC12 · Tiểu khu tìm kiếm công khai

Trên checkout rà soát ngày 03/12/2026, Core và Mobile đã hỗ trợ bộ lọc vòng tròn. Hai điểm đại diện gần thư viện C1T và sân bóng dùng để kiểm cục bộ. Chỉ fixture hiện ghi mã tiểu khu. Bài mới từ luồng đăng Found vẫn tham gia tìm kiếm thường, nhưng bị loại khỏi truy vấn vòng tròn cho đến khi luồng ghi tiểu khu được bàn giao. `publicLocationLabel` phục vụ hiển thị sau khi qua bước duyệt văn bản. `areaId` vẫn là mã khu vực, và ghim chính xác vẫn thuộc bản chính chủ. [Cấu hình tìm kiếm](../../apps/core/src/modules/posts/public-search-areas.ts) · [Fixture](../../db/fixtures/public-posts.sql)

- Core quản lý danh mục tiểu khu theo phiên bản hình học. Mỗi tiểu khu là một phần dễ nhận biết của khuôn viên, có mã, nhãn và một điểm đại diện WGS84 cố định trong hoặc trên biên campus. Điểm đại diện lấy từ sơ đồ công khai được phép sử dụng hoặc khảo sát của dự án. Mọi bài cùng tiểu khu dùng cùng điểm đại diện. Tác giả chọn và xác nhận riêng tiểu khu có thể dùng để tìm công khai khi đăng hoặc sửa bài nhặt.
- Bản công bố hiện hành giữ mã tiểu khu tìm kiếm tùy chọn riêng với `areaId`. Công bố hoặc sửa tiểu khu cập nhật bản chiếu tìm kiếm cùng revision. Bài hiện có hoặc bài mới chưa chọn tiểu khu vẫn đủ điều kiện cho truy vấn không có vòng tròn. Giữ trống dữ liệu lịch sử và giữ ghim riêng trong lớp dữ liệu của tác giả. Role đọc feed chỉ cần mã tiểu khu đã công khai và danh mục điểm đại diện. API trả `areaId` như hiện tại.
- Mobile cho đặt tâm trong campus và dùng bán kính tìm kiếm 1–50 m. Khi đăng bài Lost, thanh bán kính cũng dùng khoảng 1–50 m. Điều kiện lọc kiểm khoảng cách từ tâm đến điểm đại diện tiểu khu, gồm cả điểm đúng trên biên vòng tròn. Giao diện khi áp dụng vòng tròn cần cho biết kết quả dựa trên khu vực công khai gần đúng. Ví dụ tra cứu vùng sân tập dùng `GET /api/v1/posts?type=found&searchLat=21.0399434&searchLng=105.7821918&searchRadiusM=25`.
- Cursor vòng tròn ký cùng giá trị số của tâm và bán kính, phiên bản cấu hình chứa polygon và điểm đại diện, và các bộ lọc hiện có. Cùng giá trị số ở dạng thập phân khác nhau dùng được cùng cursor. Đổi vùng, bỏ vùng hoặc thay phiên bản hình học trả `400` với cursor cũ. Giữ phạm vi ký hiện hành cho cursor không có vòng tròn. Các tầng gateway, Core và Mobile loại chuỗi truy vấn chứa tâm và bán kính khỏi log, trace và analytics.
- Bật tùy chọn vùng tròn trên Mobile sau khi Core đã nghiệm thu tham số mới, luồng đăng/sửa đã ghi được lựa chọn tiểu khu công khai và danh mục campus đã được nạp. Các thay đổi ghi thuộc UC06 và UC09. [Hợp đồng đọc UC12](../api/core/v1/paths/posts.yaml#L1442) · [Nghiệm thu](acceptance-tests.md#uc12--tìm-bài-báo-nhặt)

## Danh mục, lưu trữ và migration

- Core quản lý danh mục có phiên bản gồm mã, nhãn, trạng thái hiện hành/lịch sử và cấu hình vùng phục vụ. Nhóm sản phẩm duyệt polygon từ sơ đồ VNU được phép sử dụng hoặc khảo sát của dự án. Ghi nguồn và phiên bản cho polygon độc lập với nền bản đồ.
- Dùng PostgreSQL thuần trong v1. Giữ `posts.area_id` là `text` bắt buộc trên bản chiếu bài đã xuất bản. Phần lưu riêng của draft hoặc revision dùng `latitude`, `longitude` và `radius_m` kiểu `double precision`. Ràng buộc lưu trữ cho phép vị trí vắng trên nháp và dữ liệu lịch sử, giữ tọa độ theo cặp và chỉ cho phép bán kính trên vùng Lost. Role đọc feed chỉ truy cập dữ liệu công khai.
- Migration bổ sung sau `007`, đăng ký trong `db/init-local.sql`. Cùng chuỗi migration dùng cho DB sạch và nâng cấp. Seed mã campus và nhãn lịch sử đã xác minh. Giữ nguyên các mã như `library`, `gym` và để vị trí riêng vắng. Với mã chưa ánh xạ, giữ chuỗi gốc để đọc/lọc, ghi nhận để rà soát và dùng nhãn “Khu vực cũ” nếu UI cần tên. Chi tiết vị trí chỉ có khi tác giả xác nhận.
- Giữ B-tree feed hiện có. Cân nhắc B-tree một phần `(area_id, published_at DESC, post_id DESC)` cho Open + Visible nếu `EXPLAIN ANALYZE` cho thấy cần. Đánh giá `geography(Point,4326)`, GiST và `ST_DWithin` khi có truy vấn chọn ứng viên không gian và phép đo xác nhận lợi ích.
- Rollback ứng dụng bằng cách tắt luồng ghi vị trí và quay về bản tương thích với schema đã mở rộng. Giữ các bảng/cột mới, mã công khai và vị trí đã ghi để có thể bật lại. Kiểm lần chạy lại và luồng đọc/lọc sau rollback. [Mô hình dữ liệu](data-model.md) · [PostGIS ST_DWithin](https://postgis.net/docs/ST_DWithin.html)

## Bản đồ và vận hành

- Android dùng MapLibre để đọc nền OpenFreeMap đã đóng gói cho cơ sở 144 Xuân Thủy. Nền bên ngoài đường bao được che. Có thể kéo, dùng cử chỉ zoom hoặc dùng các nút phóng to, thu nhỏ và về khung mặc định. Tâm và bán kính giữ nguyên khi đổi khung nhìn. [Nguồn và phạm vi nền](../../apps/mobile/assets/campus-map/SOURCES.md)
- Đường bao tham khảo là OpenStreetMap way 1582527687 v1, đối chiếu địa chỉ và các lối vào với thông tin ĐHQGHN. Mobile, bộ lọc và Core dùng cùng đường bao phiên bản `geo-v1-osm-1` để kiểm vị trí. Sơ đồ công khai của trường dùng để đối chiếu địa điểm. [Địa chỉ ĐHQGHN](https://vnu.edu.vn/cap-nhat-dia-chi-hanh-chinh-cac-co-so-cua-dai-hoc-quoc-gia-ha-noi-theo-nghi-quyet-1656-nq-ubtvqh15-post38332.html) · [Sơ đồ ULIS](https://ulis.vnu.edu.vn/files/uploads/2025/05/SDTong_2025.pdf) · [Phiên bản đường bao OpenStreetMap](https://www.openstreetmap.org/way/1582527687/history/1)
- APK đọc style, phông chữ và PMTiles trong tài nguyên cục bộ. Cả luồng ghi trên thiết bị và Core API dùng quy tắc campus có phiên bản để kiểm vị trí.
- Nếu lỗi tải nền hoặc sau 30 giây chưa sẵn sàng, Mobile hiện nút **Thử lại bản đồ**. Điểm, tâm và bán kính đang chọn được giữ khi thử lại. Expo Go và nền tảng thiếu module native hiện thông báo yêu cầu bản Android có MapLibre. [Điểm vào bản đồ](../../apps/mobile/src/features/geo/LocationMap.tsx)
- Nút **Đưa bản đồ đến vị trí GPS** hiện ở bộ lọc tìm bài Found (UC12). `expo-location` chỉ yêu cầu quyền foreground sau khi người dùng bấm. Sau khi có quyền, Mobile chờ tối đa 5 giây để lấy một mẫu có tùy chọn độ chính xác cao và dừng lấy mẫu khi hoàn tất hoặc đóng màn. GPS trong campus dời camera. Người dùng vẫn cần chạm để chọn tâm và áp dụng bộ lọc. Khi GPS bị từ chối, hết thời gian, lỗi hoặc ngoài campus, giữ khung hiện tại và cho chọn thủ công khi nền sẵn sàng. UC05 và UC06 mô tả GPS khi đăng bài, còn checkout hiện chỉ chọn tay trên hai màn này. [UC05](../use-cases/detail/uc-05/uc-05-spec.md) · [UC06](../use-cases/detail/uc-06/uc-06-spec.md)

## Quyền riêng tư, lưu giữ và Matching

- Mẫu GPS dùng trong bộ nhớ để chỉnh camera rồi bỏ. Vị trí Core lưu là lựa chọn được tác giả xác nhận. API riêng tư dùng `Cache-Control: no-store`; Mobile giữ dữ liệu riêng trong bộ nhớ của phiên, xóa khi rời ngữ cảnh hoặc đổi phiên. Cache ứng dụng chỉ lưu cấu hình campus và danh mục công khai. Nội dung nền tuân theo chính sách SDK.
- Log/trace/crash report/analytics theo danh sách cho phép, gồm mã lỗi, trạng thái và độ trễ. Loại payload vị trí, tọa độ, bán kính và mẫu GPS. Dữ liệu vị trí riêng cũng vắng trong DTO công khai, thông báo và lời giải thích gợi ý.
- Mốc đề xuất, chờ duyệt trước khi bật tác vụ xóa tự động. Dọn vị trí nháp sau 30 ngày không hoạt động và vị trí revision cũ sau 30 ngày kể từ khi bị thay thế. Giữ vị trí revision hiện hành trong vòng đời bài, kể cả khi ẩn/gỡ. Khi xóa bài vĩnh viễn, xóa vị trí cùng dữ liệu hoạt động; mục tiêu hết hạn bản sao lưu chứa dữ liệu đã xóa là 30 ngày.
- Core/Worker tin cậy có thể tính tín hiệu GEO nội bộ cho thực nghiệm UC21 với `max(0, khoảng cách trắc địa WGS84 từ điểm Found đến tâm Lost tính bằng mét − radiusM)`. Thiếu tọa độ thì tín hiệu chưa xác định. Giữ trọng số khu vực 20/100. Cùng mã khu vực chỉ hỗ trợ giải thích “cùng khu vực”. Cách chấm điểm, xử lý tín hiệu thiếu trong điểm tổng và ngưỡng “gần” chờ thực nghiệm và duyệt. [OpenAPI AI](../api/core/v1/paths/ai.yaml)

## Điều kiện trước rollout

Nhóm sản phẩm và Core duyệt polygon, khung camera và bán kính Lost tối đa sau khi thử màn chọn vị trí. Xác nhận các mốc UX trên thiết bị và duyệt chính sách lưu trước khi bật dọn tự động. Nghiệm thu migration và quyền truy cập trên Core thực. Các ví dụ tọa độ trong OpenAPI phục vụ minh họa payload. [Tiêu chí nghiệm thu GEO](acceptance-tests.md#geo-v1)

## Đợt nền tảng trên Core và Mobile

- Migration `008` thêm danh mục và phần vị trí riêng của bản công bố hiện hành. Checkout hiện lưu mỗi bài đã xuất bản bằng một hàng `posts`. Bảng `published_post_locations` gắn với hàng đó, có một vị trí hoặc không có hàng tương ứng. Các mã khu vực cũ giữ nguyên. Đối chiếu mã chưa ánh xạ bằng truy vấn quản trị `SELECT DISTINCT p.area_id FROM public.posts p LEFT JOIN public.geo_areas a USING (area_id) WHERE a.area_id IS NULL;` và dùng nhãn “Khu vực cũ” nếu cần hiển thị.
- `campus-geo.ts` chứa đường bao, phiên bản và `validatePostLocation`. Core xác định mã khu vực và phiên bản cấu hình từ vị trí hợp lệ. Dữ liệu bài đã đăng giữ tọa độ đã lưu. PATCH bỏ trường `location` giữ tọa độ nháp cũ. Khi vị trí cũ nằm ngoài đường bao hiện hành, tác giả chọn lại trước khi đăng.
- UC05–06 mở `PostLocationPicker` với loại bài, campus và vị trí đã xác nhận hiện tại. `onConfirm` trả payload `point` hoặc `circle` cho biểu mẫu trong bộ nhớ. Mount vùng chọn theo ngữ cảnh của bài và phiên. Core kiểm lại vị trí khi ghi, gán `areaId`, và cập nhật bản chiếu cùng vị trí trong giao dịch công bố. Khi có mô hình revision, lưu vị trí theo revision rồi chuyển truy vấn đọc sang con trỏ revision đã công bố, với dữ liệu hiện có được gắn vào revision đầu tiên của bài. Khi UC09 thay bản công bố, chuyển revision cùng vị trí và `areaId` trong cùng giao dịch.
- Core gọi `readPublishedPostLocation` qua endpoint UC08 với phiên đã kiểm quyền thành viên và dùng account ID xác thực để đọc theo quyền tác giả. Bài ngoài quyền và ID không tồn tại cùng trả `404`. Bài cũ thiếu vị trí trả `{ location: null }`. Phản hồi riêng dùng `no-store`. Mobile có mẫu chỉ đọc trong màn thử GEO. Điểm vào vị trí riêng trong chi tiết bài tác giả thuộc Q3 đang chờ duyệt. [Nghiệm thu UC08](acceptance-tests.md#uc08) · [Đặc tả UC08](../use-cases/detail/uc-08/uc-08-spec.md#diem-cho-duyet)

### Màn thử Android

Cài dependency bằng `npm ci` ở gốc repo. Checkout dùng Expo 58, React Native 0.88 và New Architecture. Cài Android SDK Platform 37, Build Tools 37.0.0, NDK 27.1.12297006 và JDK tương thích với Gradle (JDK 21 đã dùng trong CI). MapLibre cần bản native riêng. Cấu hình ghim MapLibre Native Android 13.8.0 để SDK đọc được từng dải byte trong gói PMTiles đi kèm APK. Dùng thư mục native mới hoặc sao lưu phần native chỉnh tay trước khi chạy `--clean`. [Thiết lập MapLibre với Expo](https://maplibre.org/maplibre-react-native/docs/setup/expo/) · [MapLibre Native Android 13.8.0](https://github.com/maplibre/maplibre-native/releases/tag/android-v13.8.0) · [Yêu cầu của Expo SDK 58](https://docs.expo.dev/versions/v58.0.0/)

```sh
cd apps/mobile
export EXPO_PUBLIC_GATEWAY_URL=https://core.example.com # Thay bằng origin HTTPS của Core
EXPO_PUBLIC_GEO_DEV=1 npx expo prebuild --clean --platform android --no-install
EXPO_PUBLIC_GEO_DEV=1 npx expo run:android
```

Trong PowerShell, đặt `$env:EXPO_PUBLIC_GEO_DEV = '1'` rồi chạy hai lệnh `npx` trên. Bỏ biến này khi chạy màn ứng dụng thông thường.

Màn thử mở nền OpenFreeMap quanh VNU Xuân Thủy. Chạm trong viền xanh để đặt ghim Found hoặc tâm vùng Lost. Đổi bán kính, kéo và thu phóng. Mẫu chỉ đọc hiển thị vị trí đã xác nhận. Dùng **Lọc Found** với nguồn GPS **Thiết bị** hoặc chọn mẫu trong vùng, bị từ chối, ngoài vùng, hết thời gian và lỗi. Để nghiệm thu APK, tắt toàn bộ kết nối thiết bị rồi mở bản đồ và thử chọn điểm hoặc vùng. [Cách build APK](../../README.md#apk-android-kết-nối-core)

### Lệnh kiểm tra

```sh
npm --prefix apps/core run build
npm run check:clients
node --test tests/unit/shared/geo.test.mjs
sh tests/integration/uc-11/core-feed.sh
NODE_EXTRA_CA_CERTS=.local/tls/gateway-ca.crt node tests/integration/shared/core-geo.mjs
NODE_EXTRA_CA_CERTS=.local/tls/gateway-ca.crt node tests/integration/uc-08/core-my-posts.mjs
```

Các kiểm tra HTTP dùng stack Core local. Đặt `COMPOSE_PROJECT_NAME`, `LF_TEST_GATEWAY_URL`, `LF_TEST_MAILBOX_URL` và `LF_HTTPS_PORT` theo stack thử nghiệm. `core-geo.mjs` kiểm đường đọc tầng dữ liệu dưới role Core Identity, quyền role feed và DTO công khai. Nghiệm thu endpoint UC08 GEO và đo UX trên thiết bị thuộc lượt kiểm sau khi có cấu hình và duyệt tương ứng.
