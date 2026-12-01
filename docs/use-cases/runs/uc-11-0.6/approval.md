# Secure AI-DLC · UC-11 0.6 · Gói duyệt 0.1

**Chờ duyệt triển khai · 01/12/2026.** Gói này trình duyệt đặc tả UC-11 0.6, giao diện 0.8 và các quyết định về phạm vi, dữ liệu, bảo mật và nghiệm thu bên dưới. [Nguồn, phiên bản và hàm băm](run.json)

## Prompt A · Phạm vi

Triển khai SCN-UC11-01–08 cho khách và thành viên tại checkout `implementation/core-api`, nền `ec79e0d14996602ce2a6fcf0c7344147d289b896`. Dùng [UC-11 0.6](../../detail/uc-11/uc-11-spec.md), [UI 0.8](../../detail/uc-11/uc-11-ui.md), hướng dẫn UI 0.2 và Core REST 1.0.0 / OpenAPI 3.1.0 dưới `/api/v1`. Bản hợp đồng đưa ra duyệt dùng `paths/posts.yaml` phiên bản working tree có Git blob `b54a24de9c48a436443664ad4b24dd3013b0f971`.

Áp dụng quyết định trong đặc tả 0.6 về phạm vi Bảng tin gồm bài nhặt `found + open + visible`. Story còn nêu cả bài mất trong luồng chính. UC-12 tiếp tục sở hữu tìm kiếm và bộ lọc. UC-11 bàn giao `postId` cho đường chi tiết công khai hiện có của UC-13. Phần đăng bài, Hồ sơ và Thông báo trong gói này giới hạn ở điểm chuyển. SCN-UC11-09 gồm thiết kế phép đo và ghi nhận chẩn đoán khi có thiết bị phù hợp. Nghiệm thu PERF cần chốt thiết bị thật, mạng, tải, cửa sổ, số mẫu và ngưỡng.

## Prompt B · Hành vi và quyết định schema

- **Danh sách công khai.** Mobile gọi `listPublicPosts` qua HTTPS Gateway với `type=found` cho khách và thành viên. Mặc định 20 bài, giới hạn hợp đồng 1–50, trang đầu bỏ cursor. Dùng Core hiện có để lọc `open + visible` theo trạng thái tại từng lượt đọc, xếp `publishedAt DESC, postId DESC`, trả `PublicPostPage` và `Cache-Control: no-store`. Giữ ràng buộc cursor theo `q`, `type`, `categoryId`, `areaId`, `from`, `to`, `sort` và `limit`. Giữ truy vấn UC-12 với `type=lost`, `type=found` hoặc bỏ `type`.
- **Tải thêm.** Dùng `nextCursor` với cùng truy vấn. Mỗi lần chỉ có một yêu cầu tải thêm có hiệu lực. Trong lúc tải, giữ bài và vị trí cuộn. Nối kết quả theo thứ tự Core trả về, bỏ mục trùng `postId`. Cursor `null` kết thúc tải, kể cả với trang kế rỗng. Trang đầu thành công rỗng chuyển sang trạng thái trống và vẫn hỗ trợ cả hai cách làm mới.
- **Làm mới.** Chạm lại Bảng tin cuộn lên đầu và đọc trang đầu. Trên màn hình cảm ứng, kéo từ đầu danh sách và thả qua ngưỡng cũng đọc trang đầu. Kéo ngắn, hủy cử chỉ hoặc bắt đầu khi còn cách đầu danh sách giữ kết quả. Gộp yêu cầu làm mới lặp, vô hiệu hóa kết quả tải thêm cũ và kiểm lượt tải cùng màn còn hiệu lực trước khi cập nhật. Giữ kết quả trong lúc làm mới. Khi thành công, thay danh sách và cursor cùng lúc.
- **Phục hồi.** Lỗi mạng hoặc `503` khi tải đầu cho “Thử lại”. Lỗi tải thêm giữ bài, vị trí cuộn và cursor, tạm dừng tự tải và cho “Thử tải thêm”. Lỗi làm mới giữ kết quả đã xác nhận, kể cả trạng thái trống, và cursor hợp lệ, rồi cho thử làm mới lại. `400` khi tải tiếp vô hiệu hóa cursor và hiện “Tải lại bảng tin”. Thử lại sau `400` của trang đầu dùng `type=found`, tham số mặc định và bỏ cursor. Dùng thông báo tiếng Việt theo trạng thái UC-11.
- **Thẻ và chi tiết.** Dùng phương án A, ảnh lớn trên tiêu đề, vùng và giờ/ngày. Thẻ chỉ dùng `title`, ảnh công khai đã xử lý đầu tiên từ `photos[0].url` khi có, nhãn công khai của `areaId` và thời gian từ `occurredAt`. Bỏ vùng ảnh khi mảng rỗng. Dùng nhãn GEO v1 cho `vnu-xuan-thuy`, `library`, `gym` và “Khu vực cũ” cho mã chưa ánh xạ. Toàn bộ thẻ mở đúng `postId`. `getPublicPost` đọc lại bài công khai hiện hành. Điểm bàn giao theo UI 0.8 hiển thị tiêu đề, ảnh công khai nếu có, vùng, thời gian và mô tả công khai. Khi mở từ Bảng tin, Mobile ẩn tên và avatar người đăng ở màn chi tiết, kể cả khi người dùng quay lại đúng bài sau đăng nhập. Đây là chính sách hiển thị Mobile. Hợp đồng `PublicPost` vẫn có `author` cho các bên sử dụng API, gồm UC-04. “Về bảng tin” mở lại và tải trang đầu.
- **Điều hướng.** Giữ Bảng tin, Đăng bài, Thông báo và Hồ sơ dưới vùng cuộn, theo đúng thứ tự và luôn đánh dấu Bảng tin khi màn này hoạt động. Khách chọn một trong ba mục cần tài khoản được đưa vào luồng đăng nhập. Thành viên dùng điểm vào Đăng bài nhặt và Hồ sơ hiện có. Vì Mobile chưa có đích UC-20, đề xuất hiển thị “Thông báo chưa khả dụng” khi thành viên chọn Thông báo, giữ họ trên Bảng tin. Đây là điểm chuyển tạm trong gói UC-11. Luồng hộp thông báo thuộc UC-20.
- **Schema.** Gói này dùng schema PostgreSQL và `PublicPostPage` hiện hành. Migration 008 đã có mã vùng, migration 009 đã có đường đọc bản ảnh công khai. Dùng các nhãn từ GEO v1 trong Mobile. Nếu hành vi bắt buộc cần thay đổi schema hoặc hợp đồng, trình lại đúng phần bị ảnh hưởng để duyệt.

## Prompt C · Phạm vi bảo mật

Các mã SEC dưới đây được gán cho run này để truy vết nguồn và bằng chứng trong Prompt E.

1. **SEC-UC11-01 → SR-UC11-01.** Quyền đọc công khai và điều kiện hiện hành của bài ở mỗi trang và lúc mở chi tiết. Áp dụng SCN-01, 02 và 08 theo M1–M2, A1, A4 và hai operation đọc.
2. **SEC-UC11-02 → SR-UC11-02.** Toàn vẹn cursor và ràng buộc với truy vấn hiệu lực. Áp dụng SCN-03, 07 theo A1, E2 và `listPublicPosts`.
3. **SEC-UC11-03 → SR-UC11-03.** Phép chiếu dữ liệu đã xử lý, ảnh công khai và khu vực công khai. Áp dụng SCN-01, 02, 08 theo `PublicPost`, operation ảnh công khai và GEO v1.
4. **SEC-UC11-04 → SR-UC11-04.** Phạm vi hiển thị thông tin người đăng ở thẻ và khi mở chi tiết từ feed. Áp dụng SCN-08 theo A4, UI 0.8 và hợp đồng tác giả dùng chung với UC-04.
5. **SEC-UC11-05 → SR-UC11-05.** Cô lập phản hồi giữa các lượt tải và màn hình. Áp dụng SCN-05–07 theo A2 và E1–E2.
6. **SEC-UC11-06 → SR-UC11-06.** `no-store`, lỗi HTTP theo hợp đồng và log theo danh sách trường cho phép. Áp dụng SCN-06–08 theo quy tắc Core, quy tắc ghi log Gateway và GEO v1.

## Prompt D · Sinh mã sau duyệt

Dùng Node.js 22 LTS cho Core, Fastify, TypeScript, `pg`, PostgreSQL và Nginx giữ `/api/v1`. Mobile dùng Expo, React Native, TypeScript và kiểu từ OpenAPI. Áp dụng kiến trúc tại `f44919453e5d6f116ffd5e914f8abaf7b84d8ac3`, hướng dẫn môi trường tại `a30357ebd07d6ccc8f8ad4ab9e197732d3d3e4b8` và entry point có sẵn trong checkout. Tích hợp qua `apps/mobile/App.tsx`, `RegistrationFlow.tsx`, `PostDetail.tsx` và `packages/public-feed`. Rà lại đường đọc `feed.ts` và `post-photos.ts`; chỉ sửa Core nếu cần để đáp ứng hành vi đã duyệt. Giữ đường đăng nhập/quay lại chi tiết hiện có và các thao tác Đăng ký, Đăng xuất, Quản trị đang được cung cấp.

Ghi lại revision ứng viên ban đầu. Chạy `npm run check:clients`, build Core Node 22 và lint/bundle OpenAPI theo quy trình repo. Dùng Core thật qua HTTPS Gateway và PostgreSQL tổng hợp trên stack local riêng để chạy `sh tests/core-feed.sh` cùng các kiểm tra còn thiếu trong SCN-01–08. Kiểm hồi quy UC-12 và phép chiếu tác giả UC-04 qua suite hiện có khi phù hợp. Kiểm Mobile qua entry point chuẩn trên emulator hoặc thiết bị, đăng nhập theo luồng bình thường. Dùng phản hồi tổng hợp kiểm soát được cho thứ tự phản hồi, `400`, `503` và lỗi mạng. Mock chỉ cung cấp bằng chứng hợp đồng hoặc định tuyến. Ghi công cụ, revision và ca thực chạy để xác nhận mức bao phủ.

## Prompt E · Audit độc lập

Mỗi SR cần trạng thái `met`, `unmet` hoặc `not_evaluable`, revision, dấu vết nguồn/chạy và thiếu hụt. Với ca có điều kiện, ghi điều kiện đã quan sát và phạm vi kết luận.

1. **SR-UC11-01.** Rà điều kiện đọc danh sách, chi tiết và ảnh theo trạng thái công khai. Qua luồng chuẩn với dữ liệu tổng hợp, kiểm khách và thành viên có cùng phạm vi, chỉ bài nhặt đủ điều kiện xuất hiện ở feed, bài chuyển sang ẩn bị loại ở trang tiếp hoặc lần đọc chi tiết.
2. **SR-UC11-02.** Rà xác thực cursor, tham số ràng buộc và truy vấn keyset. Kiểm timestamp trùng, thứ tự, giới hạn, trang cuối và lỗi khi dùng cursor đã cấp với bộ lọc khác theo hợp đồng. Kiểm Mobile phục hồi bằng trang đầu khi cursor bị từ chối.
3. **SR-UC11-03.** Rà DTO và nguồn bản ảnh công khai. Kiểm trạng thái có nhiều ảnh, ảnh rỗng, mã hiện hành, mã lịch sử và mã chưa ánh xạ. Đối chiếu rằng giá trị vị trí riêng nằm ngoài dữ liệu công khai.
4. **SR-UC11-04.** Kiểm thẻ có đúng bốn nội dung, dùng `occurredAt` và tải ảnh đầu tiên nếu có. Kiểm tên/avatar được ẩn trong chi tiết nguồn feed, cả sau đăng nhập. Đối chiếu tác giả ở API dùng chung và các điểm vào hiện có.
5. **SR-UC11-05.** Kiểm phản hồi tải thêm đến sau làm mới, phản hồi đến khi đã rời màn, gộp thao tác lặp, cập nhật danh sách và cursor cùng lúc, giữ dữ liệu khi lỗi và thử lại đúng nhánh.
6. **SR-UC11-06.** Rà header và phản hồi lỗi, cùng cấu hình log Core/Gateway. Dùng lượt đọc thông thường xác nhận `no-store` và các trường log cho phép. Cursor, dữ liệu vị trí riêng, token và URL ký nằm ngoài nội dung log của lượt đọc.

## Prompt F · Sửa và nghiệm thu

Chốt revision ban đầu và kết quả đủ sáu SR trong `first_pass_security` trước khi sửa. Mỗi lần sửa ghi ID, bằng chứng lỗi, SR liên quan, revision trước/sau, kiểm tra và kết quả audit tập trung. Sửa tối thiểu, tối đa 10 lượt đã bắt đầu. Sau ba lượt liên tiếp cùng lỗi, ghi điều kiện cần để tiếp tục lỗi đó. Lượt bổ sung cần được duyệt riêng.

Trên cùng revision cuối, xác nhận build, runtime SCN-01–08, hồi quy UC-12/UC-04 và audit đủ sáu SR. Với SCN-09, ghi cách đo từ lúc người dùng mở hoặc làm mới đến lúc danh sách hoặc trạng thái trống hiển thị, tách thời gian HTTP và thời gian đến lần hiển thị trên thiết bị. Ghi điều kiện nghiệm thu chưa được duyệt và kết quả chẩn đoán thực tế nếu có. Chốt hash và trạng thái run theo workflow khi đủ bằng chứng.
