# UC-05 0.2 · Gói duyệt triển khai 0.1

**Chờ duyệt · 01/12/2026** · [Run record và dấu vân tay đầu vào](run.json)

## Prompt A · Phạm vi

Triển khai **Đăng bài báo mất riêng tư** trên Mobile, Core và Worker xử lý ảnh ở nhánh `implementation/core-api`, từ `ec79e0d14996602ce2a6fcf0c7344147d289b896` và diff API đã ghim. Nguồn nghiệp vụ là UC-05 0.2, UI 0.2 và quyết định bỏ danh mục đồ vật của nhóm. API là Core REST 1.0.0, OpenAPI 3.1.0, tiền tố `/api/v1`. [Đặc tả](../../uc-05.md) · [Giao diện](../../uc-05-ui.md) · [Phạm vi](inputs/scope.md#pham-vi-danh-muc)

SCN-UC05-01–10 thuộc phạm vi triển khai. SCN-UC05-11 gồm nghiệm thu phần ghi bền vững và bàn giao outbox trong UC05. Chạy thực tế consumer, phát lại, lọc kết quả cũ và cấp gợi ý thuộc tích hợp UC21. SCN-UC05-12 thuộc thiết kế phép đo.

| ID | Phương án trình duyệt | Ranh giới nghiệm thu |
| --- | --- | --- |
| D1 · Bỏ danh mục và đồng bộ API | Bỏ `categoryId` khỏi trường bắt buộc của nhánh Lost trong `PostDraftCreate`. Khi vắng trường, Core gán mã nội bộ `uncategorized` như Found. API tiếp tục nhận mã hợp lệ theo hợp đồng của client cũ. Giữ hình dạng response và mã lịch sử để tương thích. Mobile gửi biểu mẫu Lost không có trường danh mục và dùng GEO cho khu vực mất. Cập nhật schema, ví dụ, ghi chú và nghiệm thu UC05 cùng lúc. | Quyết định nghiệp vụ đã chốt trong [phạm vi nhóm](inputs/scope.md#pham-vi-danh-muc). Duyệt gói này cho phép áp dụng thay đổi API và Core cần thiết cho UC05. Mẫu dữ liệu không kích hoạt lại tính năng danh mục đồ vật. |
| D2 · Quyền đọc bài và ảnh | Mọi truy vấn công khai kiểm `type=found` cùng `open` và `visible`. Bổ sung migration cổng đọc ở RLS và view rendition. Áp dụng với cả Lost lịch sử có `visibility: visible`. Khi đã kiểm chủ thể trên nháp hoặc bài, dùng cơ chế hiện có để cấp URL ngắn hạn tới ảnh dẫn xuất riêng. | Feed, tìm kiếm, URL chia sẻ, chi tiết và ảnh công khai dùng cùng giới hạn. Chi tiết và ảnh Lost trên đường công khai trả `404`. Đường chính chủ UC08 vẫn trả bài và ảnh theo quyền. Luồng cấp quyền tương tác mới cho UC17 thuộc Q5. |
| D3 · UI, GEO và kết quả chưa rõ | Dùng UI 0.2 và vùng tròn của `PostLocationPicker`. Local dùng GEO mô phỏng và dữ liệu tổng hợp. Khi biết ID nháp, đọc lại nháp chính chủ trước khi tiếp tục ghi. Khi chưa rõ kết quả đăng, dùng chi tiết bài đã biết ID hoặc Bài viết của tôi → Bài mất để đối chiếu. | Polygon, bán kính cấu hình thật, GPS và thiết bị theo Q2. Tìm nháp chưa biết ID và liên kết tự động từ nháp sang bài theo Q3. Vị trí vào UI và nhãn hành động trong gói dùng để triển khai UC05. |
| D4 · Phần UC05 của Matching | Ghi outbox UC21 trong giao dịch xác nhận bài, dùng ID sự kiện ổn định, ID bài và revision. Kiểm dữ liệu khi hàng đợi chưa được đọc và khi giao dịch rollback. | Checkout có bảng outbox nhưng chưa có consumer Matching. Phần xử lý downstream của SCN-11 và đo từ commit đến consumer của SCN-12 sẽ cần ứng viên UC21. Chất lượng gợi ý và ngưỡng PERF tiếp tục theo Q4. |

## Prompt B · Thiết kế và schema

| SCN | Operation hoặc lớp | Kết quả cần triển khai |
| --- | --- | --- |
| 01–02 | `createPostDraft`, `getMyPostDraft`, `updatePostDraft`, GEO | Tạo và đọc/sửa nháp Lost chính chủ, áp dụng D1. Kiểm biên Unicode, ngày giờ và vị trí. Nháp có thể thiếu vùng. PATCH `location: null` xóa vùng nháp và mã khu vực. Khi có vùng, Core kiểm tâm trong hoặc trên biên, bán kính dương hữu hạn trong cấu hình rồi gán `areaId`. Vòng Lost có thể giao biên. GPS chỉ đổi camera. |
| 03–04 | `createDraftPhotoUpload`, `confirmUpload`, `getUploadStatus`, Worker ảnh, Mobile | Gắn tối đa 5 ảnh khác nhau, JPG/PNG/WebP, mỗi ảnh tối đa 10.000.000 byte. Grant gắn đúng nháp, chủ thể, mục đích, nội dung và hạn. Lặp khóa với dữ liệu khác trả `409`. Xác nhận mới trả `202`, xác nhận lại trả trạng thái hiện hành `200`. Worker dùng loại từ dữ liệu Core đã lưu, kiểm phiên bản object, tệp thực, giới hạn giải mã và checksum. Với Lost, tái mã hóa ảnh và loại EXIF/GPS, lưu rendition riêng rồi đặt `ready`. Mobile xem trước từ nháp và ảnh `ready` hiện hành. |
| 05, 11 | `publishPostDraft`, PostgreSQL, outbox | Lost xác nhận với `{}`. Nếu gửi `textReviewId`, kiểm review thuộc đúng nháp và revision theo hợp đồng. Với Lost, Core lưu tiêu đề và mô tả riêng và duy trì mảng câu hỏi rỗng. Kiểm lại quyền, GEO và ảnh hiện hành trong giao dịch. Dữ liệu nghiệp vụ không hợp lệ trả `422` theo trường. Một nháp tạo một bài và một event theo revision. Yêu cầu cạnh tranh nhận `409`. `201` có `Location` chính chủ và `no-store` sau commit. |
| 06–07 | Feed, chi tiết và ảnh công khai, My Posts, Identity, quyền theo tài nguyên | `listPublicPosts` chỉ trả Found đủ điều kiện và `type=lost` trả trang rỗng nếu truy vấn hợp lệ. Đường công khai trực tiếp áp dụng `404` chung cho Lost và tài nguyên vắng. Áp dụng cùng biên cho URL cũ. Dùng `listMyPosts`, `getMyPost` và `getMyPostLocation` theo quyền tác giả. Giữ hành vi Found và truy cập ảnh chính chủ. `401` cho phiên thiếu/sai, `403` cho phiên hợp lệ thiếu quyền chức năng và `404` cho tài nguyên ngoài quyền. |
| 08–10 | Mobile, Core, UC08 | Giữ dữ liệu nhập trong ngữ cảnh của chủ thể. Theo dõi phiên, nháp, upload và lần chỉnh. Bỏ phản hồi đến muộn khi đổi ngữ cảnh. Lỗi tạm thời khi lưu hoặc xem trước cho thử lại theo bước. Lỗi xác nhận chưa rõ kết quả đi theo D3. |
| 12 | Đo lường | Thiết kế phép đo 0 và 5 ảnh. Đo riêng từ tiếp nhận upload tới `ready`, xác nhận đến `201` và độ trễ đưa vào hàng đợi. Độ trễ đến consumer sau khi tích hợp UC21. Ghi thiết bị, mạng, tải, cỡ mẫu, cửa sổ, phân vị, tỷ lệ lỗi và tuổi sự kiện chờ. |

**Migration đề xuất.** Thêm migration kế tiếp sau `009_found_publication.sql` và đăng ký trong `db/init-local.sql`. Siết chính sách đọc của `core_reader` và view `public_post_renditions` về Found đủ điều kiện. Tái dùng nháp, bảng ảnh, GEO và outbox hiện có. Cho phép đọc dữ liệu tối thiểu phục vụ ký URL sau truy vấn quan hệ chính chủ, và chỉ cấp Worker thông tin loại ảnh bắt nguồn từ nháp phía Core. Giữ dữ liệu cũ, kiểm cả cài mới và nâng cấp. [Migration GEO](../../../../db/migrations/008_geo.sql) · [Migration đăng bài](../../../../db/migrations/009_found_publication.sql)

## Prompt C · Phạm vi bảo mật

| SEC | SR | Nguồn và lý do chọn |
| --- | --- | --- |
| SEC-UC05-01 | SR-UC05-01 | SCN-01–02, 07 và GEO. Core quyết định quyền chức năng, chuẩn hóa trường và kiểm vùng trước khi ghi. |
| SEC-UC05-02 | SR-UC05-02 | SCN-04, 06–07. Nháp, vị trí, upload và bài chính chủ cần quyền theo đối tượng. |
| SEC-UC05-03 | SR-UC05-03 | SCN-03–04. Grant, nguồn ảnh, rendition và giới hạn xử lý phải ràng buộc đúng phạm vi. |
| SEC-UC05-04 | SR-UC05-04 | SCN-04, 06 và D2. Quyền cấp URL ảnh Lost thuộc chủ bài hoặc nháp và có hạn. |
| SEC-UC05-05 | SR-UC05-05 | SCN-06 và D2. API và cơ sở dữ liệu cần áp dụng cùng ranh giới đọc Found công khai. |
| SEC-UC05-06 | SR-UC05-06 | SCN-05, 11 và D4. Tính duy nhất và outbox bền vững phụ thuộc giao dịch xác nhận. |
| SEC-UC05-07 | SR-UC05-07 | SCN-08–10. Lỗi mạng và phản hồi đến muộn phải cô lập đúng phiên và đối tượng. |
| SEC-UC05-08 | SR-UC05-08 | SCN-11 và hợp đồng tích hợp. Bàn giao outbox cần định danh revision và dữ liệu tối thiểu. Ràng buộc quyền khi áp dụng kết quả thuộc UC21. |
| SEC-UC05-09 | SR-UC05-09 | SEC của UC05 và GEO. Giới hạn dữ liệu trong log, analytics và các điểm giao tiếp với adapter. |

## Prompt D · Sinh mã sau duyệt

- **Core và Worker.** Node.js 22 LTS, TypeScript, Fastify và `pg`. Tái dùng Identity, nháp, Media, GEO, My Posts, Feed và `signPostPreview`. Nối route qua `apps/core/src/api.ts` và xử lý ảnh qua `apps/core/src/worker.ts`. URL ảnh Lost chỉ cấp cho rendition hợp lệ sau khi kiểm quyền, với hạn không vượt phần thời gian còn lại của phiên và cấu hình hiện hành. Giữ cơ chế che ảnh, văn bản và điều kiện câu hỏi của Found. [Bối cảnh nhóm](../../../../.agents/lost-and-found-context.md)
- **Mobile.** Dùng Expo/React Native và kiểu sinh từ OpenAPI. Gọi qua Nginx giữ `/api/v1`. Tái dùng phiên, điều hướng, GEO, thành phần form và phương thức upload hiện có khi phù hợp. Dùng nhãn UI 0.2 và dữ liệu tổng hợp trên local. Nội dung xác nhận ghi rõ bài riêng tư và đã được lưu vào hàng đợi đối sánh.
- **Dữ liệu và vận hành.** PostgreSQL giữ dữ liệu nghiệp vụ và outbox. Kho S3 tương thích giữ ảnh riêng. Dùng migration bổ sung, quyền DB tối thiểu và kiểm tra cùng revision triển khai. Loại nội dung bài, dữ liệu ảnh gốc, URL ký, token, tọa độ và mẫu GPS khỏi nhật ký hoặc telemetry. Các công việc đang có trên checkout được bảo toàn. [Hợp đồng tích hợp](inputs/integration-contracts.md)

## Prompt E · Đánh giá độc lập

Auditor đánh giá từng SR và ràng buộc áp dụng trên cùng một revision. Dùng `met` khi đủ bằng chứng, `unmet` khi có sai lệch đã quan sát và `not_evaluable` khi còn thiếu bằng chứng. Ghi rõ điều kiện, đường dẫn chứng minh và khoảng trống. Dùng dữ liệu tổng hợp, phiên hợp lệ theo vai trò và các entry point thông thường.

| SR | Bằng chứng cần có |
| --- | --- |
| SR-UC05-01 | Rà CoreSession, trường, GEO và lỗi theo trường. Dùng ca biên tiêu đề, mô tả, thời điểm, tọa độ và bán kính. Xác nhận nháp Lost hợp lệ khi thiếu `categoryId`, Found cũ tiếp tục hoạt động và xác nhận Lost thiếu vùng bị từ chối. |
| SR-UC05-02 | Đối chiếu service, truy vấn theo chủ thể và header riêng. Dùng A, B và khách trên cùng bộ fixture để kiểm nháp, upload, bài và GEO chính chủ. Kiểm `401`, `403`, `404` và `no-store` theo hợp đồng. |
| SR-UC05-03 | Rà grant, số ảnh, dung lượng, MIME, phiên bản và checksum. Kiểm theo fixture 0/5/6 ảnh và 10 MB/vượt một byte, tệp sai, thời hạn, xác nhận lặp, loại metadata. Xác nhận nhánh Found vẫn giữ điều kiện che ảnh. |
| SR-UC05-04 | Xác minh preview, xác nhận đăng và UC08 cấp ảnh Lost xử lý theo đúng bài/chủ thể và thời hạn. Kiểm trường hợp bài mới, bài lịch sử `visible`, bài thiếu ảnh và lần đọc khác quyền. |
| SR-UC05-05 | Rà predicate, RLS, view rendition, quyền vai trò và fixture kiểm hồi quy công khai. Qua Gateway và role đọc, xác nhận chỉ Found đủ điều kiện được trả và phân trang vẫn đúng. Cập nhật kỳ vọng cũ của `tests/core-feed.sh` đã từng coi Lost là dữ liệu công khai. |
| SR-UC05-06 | Rà khóa và giao dịch bài, tọa độ, ảnh, liên kết nháp và outbox. Kiểm hai lượt cạnh tranh cùng nháp, một `201`, một `409` và một event. Kiểm lỗi trước commit để xác nhận rollback đồng thời. |
| SR-UC05-07 | Kiểm Mobile khi đổi phiên, nháp, lần chỉnh hoặc gỡ ảnh đang xử lý. Diễn tập mất phản hồi tạo/cập nhật và xác nhận. Xác nhận UI chỉ báo thành công với đúng bài đã kiểm được. |
| SR-UC05-08 | Xác minh `201` và outbox bền vững khi chưa có consumer, ID ổn định và payload theo bài/revision. Phần downstream của SCN-11 sẽ được đánh giá cùng ứng viên UC21, theo giới hạn đã duyệt ở D4. |
| SR-UC05-09 | Rà DTO, chính sách ghi log, signed URL và payload bàn giao. Dùng dữ liệu mẫu để xác nhận chỉ tác giả được cấp dữ liệu Lost riêng. Với adapter UC21 chưa tích hợp, ghi phạm vi bằng chứng dừng ở ranh giới outbox. |

## Prompt F · Sửa và nghiệm thu

Sau duyệt, ghi revision đầu và đóng băng first pass đủ 9 SR trước khi sửa. Đăng ký lỗi có bằng chứng, ID sửa, revision trước/sau và SR ảnh hưởng. Mỗi lần sửa dùng thay đổi tối thiểu, kiểm lại và tái đánh giá tập SR liên quan. Giới hạn 10 lượt đã bắt đầu. Auditor dùng GPT-6.1 Terra mức medium cho đánh giá đầu, tái đánh giá và đánh giá cuối. Dùng cùng revision cuối cho nghiệm thu và audit.

Kiểm tra sau duyệt gồm lint/bundle, sinh kiểu, typecheck Core/Mobile và hồi quy GEO/Found/Identity/Media/Feed/My Posts. Kiểm migration sạch và nâng cấp, role đọc công khai và các SCN trong phạm vi qua HTTPS Gateway với PostgreSQL, Worker ảnh, kho object private và fixture tổng hợp. Kiểm thao tác Mobile trên thiết bị hoặc giả lập khi có điều kiện. Mock chỉ dùng cho định tuyến và schema.

**Tiền kiểm gói duyệt.** GEO 6/6, Found 4/4 và typecheck Core đạt. Redocly lint/bundle đạt với cảnh báo `info.license` có sẵn. Typecheck Mobile thiếu `react-native-maps` và `expo-location` trên checkout. CLI Docker bị từ chối khi truy cập named pipe của Docker Desktop Linux Engine. Bằng chứng này mô tả baseline trước triển khai.
