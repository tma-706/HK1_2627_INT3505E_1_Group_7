# Secure AI-DLC · UC-12 0.5 · Gói duyệt 0.1

**Chờ duyệt triển khai · 02/12/2026.** Gói dùng đặc tả 0.5, Story 0.5, UI 0.6, hướng dẫn UI 0.2 và Core REST `1.0.0` / OpenAPI `3.1.0`. Đích đề xuất là checkout `implementation/core-api` tại `f894e266a28f64945dfa8fe887f22afef645ede7`. [Phiên bản, bản chụp và mã băm nguồn](run.json)

## Prompt A · Phạm vi và quyết định chờ duyệt

Triển khai SCN-UC12-01, 03–06 và phần từ khóa/khoảng ngày của SCN-UC12-02 cho khách và thành viên. Phần vòng tròn của SCN-02 và SCN-07 thuộc đợt tiếp theo. Màn mở trang đầu với `type=found`. Tìm kiếm độc lập Matching. Chi tiết công khai bàn giao UC13. Tìm kiếm chỉ đọc bài. Worker, Matching, đăng/sửa và thay đổi schema nằm ngoài đợt này.

Màn tìm kiếm dùng **phương án A** với ô từ khóa, biểu tượng **Bộ lọc** và nút **Tìm** theo thứ tự từ trái sang phải. Đề xuất cho đợt này là màn **Bộ lọc** có lịch chọn ngày với nút **Xem kết quả** cố định ở đáy. Phần bản đồ của UI 0.6 đi cùng đợt lọc vòng tròn. [Màn tìm](../../detail/uc-12/ui/phuong-an-a.png) · [Lịch](../../detail/uc-12/ui/chon-thoi-gian.png)

Đề xuất nút **Tìm bài đăng** cạnh tiêu đề **Bảng tin** cho khách và thành viên. Nút mở màn tìm kiếm riêng với thao tác quay về Bảng tin. Khi mở chi tiết từ kết quả tìm kiếm, **Quay lại kết quả** khôi phục tiêu chí, danh sách và vị trí đọc. Nếu khách đăng nhập từ chi tiết và quay lại đúng bài, điểm quay về vẫn là kết quả tìm kiếm. [Điều hướng hiện tại](../../../../apps/mobile/RegistrationFlow.tsx) · [Bảng tin](../../../../apps/mobile/Feed.tsx)

Ghi chú bàn giao API vẫn dẫn đặc tả 0.4. Gói đề xuất bám đặc tả 0.5, các thao tác OpenAPI đã ghim và quy tắc GEO tương ứng. [Ghi chú API](inputs/v1-notes.md) · [Thao tác bài đăng](inputs/posts.yaml) · [GEO](inputs/geo.md)

## Prompt B · Thiết kế và schema

- `listPublicPosts` qua `/api/v1/posts`, không yêu cầu phiên, gửi `type=found` mọi trang. Core kiểm `open + visible` mỗi lượt, cùng dữ liệu cho khách/thành viên. Core kết hợp các tiêu chí bằng AND và trả mặc định 20, tối đa 50 bài theo `publishedAt DESC, postId DESC`. Giữ endpoint dùng chung cho `lost` và các bộ lọc khác.
- Mobile tách từ khóa đang nhập, ngày nháp và truy vấn đã áp dụng. Cắt trắng đầu cuối, bỏ `q` rỗng. Core so chuỗi con nguyên văn không phân biệt hoa thường trên `title` và `description` công khai đã xử lý, nối bằng khoảng trắng. Không tìm dữ liệu riêng. Khi lọc `occurredAt`, `from` gồm đầu ngày bắt đầu và `to` loại trừ đầu ngày kế tiếp sau ngày cuối theo `Asia/Ho_Chi_Minh`. Lịch cho chọn qua tháng, cùng ngày, chọn ngược rồi sắp lại. Thiếu ngày cuối giữ nháp và hướng dẫn, bỏ ngày chỉ xóa ngày. Hủy giữ truy vấn và vị trí đọc.
- Tìm hoặc áp dụng bắt đầu lượt mới, bỏ cursor, hiển thị đang tìm. Chỉ nhận phản hồi của lượt hiện hành kể cả khi tiêu chí lặp. Tải thêm với cùng tiêu chí/cursor, giữ danh sách, nối theo thứ tự, bỏ trùng `postId`, dừng khi cursor null. Trang đầu rỗng hiện “Không tìm thấy bài phù hợp”. Lỗi mạng/503 trang đầu cho thử lại. Trang tiếp giữ danh sách và cursor để thử lại. `400` cursor cho tải lại trang đầu với cùng tiêu chí. Các phản hồi cũ và phản hồi sau khi rời màn không được ghi đè trạng thái.
- Thẻ dùng tiêu đề, ảnh công khai đầu tiên nếu có, nhãn `areaId` công khai và `occurredAt`. Mở đúng `postId` qua `getPublicPost`, kiểm lại công khai. `404` khi bài không còn khả dụng, quay lại khôi phục truy vấn, danh sách và vị trí đọc. Không mở rộng dữ liệu công khai hoặc giả định chính sách tác giả ngoài nguồn được duyệt.
- Đợt này dùng bản chiếu PostgreSQL và `PublicPostPage` hiện có, nên phạm vi đề xuất gồm thay đổi ứng dụng và kiểm tra. Nếu không đáp ứng được hành vi bằng schema hiện hành, ghi bằng chứng và trình lại phần ảnh hưởng trước khi thay đổi.
- Đợt vòng tròn cần duyệt polygon campus, nguồn hình học, danh mục tiểu khu có mã, nhãn và điểm đại diện, cùng cách nạp phiên bản hình học. Checkout hiện có cấu hình biên campus, còn danh mục điểm đại diện tiểu khu cần được cung cấp. Cần thiết kế/duyệt schema, migration và projection riêng với `areaId`, cùng luồng UC06/UC09 cho tác giả chọn và xác nhận công khai theo revision. Chỉ bật Mobile sau khi Core nhận và nghiệm thu bộ ba, danh mục đã nạp và luồng ghi hoạt động. Giữ bài thiếu tiểu khu trong truy vấn không vòng tròn. Tích hợp bản đồ, lỗi E3/E5, thông báo gần đúng và quyền riêng tư vị trí cần duyệt cùng UI và kiểm tích hợp. Không tự tạo danh mục hay suy diễn từ ghim riêng.

## Prompt C · Phạm vi bảo mật đề xuất

Các mã dưới đây được tạo cho lần triển khai này để truy vết các yêu cầu SEC trong UC, thao tác OpenAPI và GEO. Mỗi mục có SR cùng số trong Prompt E.

1. **SEC-UC12-01 → SR-UC12-01:** SCN-01,03. `listPublicPosts`/`getPublicPost`. Công khai hiện hành và đồng nhất khách/thành viên, bằng chứng truy vấn và kiểm trạng thái từng lượt.
2. **SEC-UC12-02 → SR-UC12-02:** SCN-01–03. Core projection và tìm kiếm. Chỉ dữ liệu đã xử lý, không dùng dữ liệu riêng, bằng chứng DTO và fixture phân biệt công khai/riêng.
3. **SEC-UC12-03 → SR-UC12-03:** SCN-02,06. Cursor và xác thực đầu vào. Gắn các bộ lọc và giới hạn hiệu lực, kiểm cận ngày, truy vấn thay đổi và phân trang bằng fixture.
4. **SEC-UC12-04 → SR-UC12-04:** SCN-03,05,06. Mobile và API. Cô lập lượt truy vấn, khôi phục an toàn và không ghi sửa bài. Bằng chứng kiểm phản hồi đến muộn, lỗi và trạng thái trước/sau.
5. **SEC-UC12-05 → SR-UC12-05:** SCN-01,03–06. Gateway/Core/Mobile. `no-store`, lỗi hợp đồng và log cho phép, không lộ token, cursor, dữ liệu riêng hoặc URL ký. Bằng chứng header và cấu hình/log của lượt thử tổng hợp.

Yêu cầu bảo mật tọa độ, bán kính và cursor theo phiên bản hình học của SCN-07 được bảo lưu cho gói vòng tròn. Không đánh dấu đạt trong đợt không kích hoạt.

## Prompt D · Sinh mã sau duyệt

Dùng Node.js 22 LTS, Fastify, TypeScript, PostgreSQL, Nginx giữ `/api/v1` và Mobile Expo/React Native với kiểu sinh từ OpenAPI. Các điểm tích hợp là `apps/mobile/App.tsx`, `RegistrationFlow.tsx`, `Feed.tsx`, `PostDetail.tsx`, `packages/public-feed`, `apps/core/src/api.ts` và module `posts/feed.ts`. Tận dụng HTTP client và đường đọc Core hiện hành. Kiểm tương thích UC-11 và các bên dùng chung endpoint. Ghi revision ứng viên đầu, công cụ và ca thực chạy. [Ràng buộc dự án](inputs/lost-and-found-context.md) · [Mốc kiến trúc và môi trường](run.json)

Chạy kiểm tra repo phù hợp gồm `npm run check:clients`, build Core, lint/bundle OpenAPI và test hiện có liên quan. Bổ sung ca cần thiết để kiểm các hành vi chưa có bằng chứng. Dùng Core thật qua Gateway và PostgreSQL trên stack local riêng, dữ liệu tổng hợp được phép. Kiểm Mobile qua entry point chuẩn trên emulator/thiết bị. Dùng phản hồi tổng hợp có kiểm soát cho lỗi và thứ tự phản hồi. Mock chỉ chứng minh hợp đồng hoặc định tuyến. Chạy `sh tests/core-feed.sh`, `node tests/core-uc11.mjs` và ca phù hợp cho các kịch bản UC-12. Checkout hiện chưa cung cấp dịch vụ Matching trong Compose. Nếu môi trường nghiệm thu cũng thiếu dịch vụ này, gói đề xuất ghi bằng chứng truy vấn thành công khi Matching vắng mặt và đối chiếu đường gọi trong mã, đồng thời ghi thiếu phép so sánh lúc Matching chạy. Kiểm schema phản hồi thực bằng bộ kiểm tra của repo để làm rõ cảnh báo Redocly trên ví dụ `foundFeed`.

## Prompt E · Audit độc lập

Mỗi SR ghi revision, bằng chứng nguồn hoặc runtime và điều kiện quan sát. Dùng `met` khi bằng chứng đáp ứng tiêu chí, `unmet` khi có sai lệch, hoặc `not_evaluable` khi thiếu bằng chứng.

1. **SR-UC12-01:** kiểm khách/thành viên, bài found đủ điều kiện và lost/chờ/đóng/trả/ẩn/gỡ, từng trang và chi tiết sau khi ẩn. Đối chiếu `404` và ghi bằng chứng độc lập Matching theo điều kiện môi trường ở Prompt D.
2. **SR-UC12-02:** kiểm DTO, ảnh đã xử lý và vùng công khai. Từ khóa chỉ trong dữ liệu riêng không khớp, từ khóa tiêu đề/mô tả công khai khớp không phân biệt hoa thường. Xác nhận không lộ dữ liệu riêng.
3. **SR-UC12-03:** kiểm ngày đầu gồm, ngày sau cuối loại trừ, một ngày, ngược và qua tháng với ngày công bố khác ngày nhặt. Kiểm cursor đã cấp khi đổi `q`, `type`, `categoryId`, `areaId`, `from`, `to`, `sort`, `limit`, trang cuối và thứ tự khi thời điểm trùng.
4. **SR-UC12-04:** kiểm tìm lại cùng tiêu chí với phản hồi đảo thứ tự, rời màn, tải thêm khi đổi truy vấn, trang rỗng, lỗi mạng/503/400, phục hồi danh sách và vị trí sau chi tiết. So trạng thái bài trước/sau đọc.
5. **SR-UC12-05:** kiểm `Cache-Control: no-store`, lỗi và log Gateway/Core/Mobile bằng dữ liệu tổng hợp. Đối chiếu cấu hình và nội dung thực tế theo trường cho phép, không có token, cursor, dữ liệu riêng hoặc URL ký.

## Prompt F · Sửa và nghiệm thu

Trước sửa, đóng băng `first_pass_security` đủ năm SR, số lượng và revision đầu cùng thiếu hụt. Mỗi sửa ghi ID, bằng chứng, yêu cầu ảnh hưởng, revision trước/sau, kiểm tra và audit lại. Sửa tối thiểu. Tối đa 10 lượt đã bắt đầu. Sau ba lượt liên tiếp cùng lỗi, tạm dừng lỗi đó và ghi bằng chứng/quyết định cần thêm. Lượt bổ sung cần phê duyệt riêng. Không tự mở rộng phạm vi hay schema.

Trên cùng revision cuối chạy build, kiểm runtime SCN-01, 03–06 và phần không vòng tròn của SCN-02, hồi quy và audit đủ SR. Kiểm stack Core chạy bản build mới, health, đường HTTPS Gateway và các checkpoint đã duyệt trên ứng viên. Kiểm Mobile qua bản chạy trên emulator hoặc thiết bị. Đo chẩn đoán từ Tìm/Xem kết quả tới hiển thị kết quả đầu hoặc rỗng và độ trễ Core khi có thiết bị phù hợp. Ngưỡng PERF và điều kiện thiết bị/mạng/tải chưa được chốt, không tuyên bố đạt hiệu năng. Ghi rõ phần vòng tròn chưa nghiệm thu và chốt trạng thái theo workflow.
