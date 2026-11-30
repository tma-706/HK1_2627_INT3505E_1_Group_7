# UC08 0.1 · Bằng chứng runtime

Ứng viên dùng [manifest nguồn](repair-003-source.json). Các bản sửa sau audit đầu giới hạn quyền DB của bảng tin, tăng độ tương phản thanh trạng thái Android và loại số đo bị lặp khi quay lại danh sách. Core và migration của ứng viên cuối khớp [revision sau lượt sửa quyền DB](repair-001-source.json). Core chạy trong Docker trên Node.js 22, PostgreSQL 17 và Nginx HTTPS. Mobile chạy Expo trên Android Emulator API 36 với JS bundle từ checkout này.

## Kiểm tra Core và hạ tầng

- `npm --prefix apps/core run build`, `npm run check:clients` và sinh kiểu My Posts đạt. Redocly lint/bundle hoàn tất trong image mock, có cảnh báo `info.license` từ baseline. Ajv đối chiếu JSON của ba operation Core qua HTTPS với OpenAPI đã bundle, gồm trang Lost, trang Found, chi tiết Found và lịch sử.
- Migration `007` chạy trên database sạch và chạy khi nâng cấp từ `006`. Ba bài mẫu legacy còn nguyên liên kết tác giả null. Kiểm quyền PostgreSQL xác nhận `core_reader` đọc được các cột phục vụ bảng tin và bị từ chối quyền đọc `private_note`. `core_identity` đọc được cột cần thiết và thiếu quyền cập nhật dữ liệu tương tác.
- [Bài kiểm UC08](../../../../tests/core-my-posts.mjs) chạy trên Core thật với phiên đăng nhập và dữ liệu tổng hợp. Kiểm phạm vi hai tác giả, danh sách rỗng, hai trục trạng thái, cùng `404` cho bài ngoài quyền và bài vắng, xử lý phiên thiếu/hết hạn/thu hồi/khóa kiểm duyệt, cursor sai phạm vi và keyset qua 1.001 bài Lost của một tác giả. Lịch sử phân trang qua timestamp trùng, loại sự kiện ngoài quyền và giữ đúng bốn trường. Bộ đếm phản ánh cập nhật đã commit và lượt tải từ phiên thứ hai.
- Hồi quy feed, Identity UC01–03 và Profile UC04 đạt qua cùng Gateway. Khi tạm dừng PostgreSQL trong stack riêng, bài kiểm GET danh sách nhận `503 SERVICE_UNAVAILABLE`, `application/problem+json` và `Cache-Control: no-store`. Cùng phiên đọc lại nhận `200` sau khi khôi phục DB. Kiểm log Core và Gateway thấy mẫu đường dẫn và thời lượng, với mẫu `/api/v1/me/posts/:postId/interaction-history` cho các request lịch sử chạy thật.

## Kiểm tra Android

- Qua HTTPS Gateway, đăng nhập, mở Hồ sơ → Bài viết của tôi, kiểm tab Bài mất mặc định, chuyển Bài nhặt, kiểm các giá trị 0 và 1 chờ duyệt, bài ẩn và bài đã gỡ của tác giả. Mở chi tiết Found thấy ghi chú riêng, ảnh thay thế và nhãn sự kiện. Mở chi tiết Lost không có lịch sử thấy thông báo rỗng. Quay lại danh sách Bài mất giữ đúng mục đầu đang thấy sau thao tác cuộn. Cuộn qua trang 20 mục tải thêm và hiển thị mục 980, 979 và 978 của fixture.
- Tạm dừng PostgreSQL khi mở tab và xác nhận Mobile hiển thị lỗi tải; khôi phục DB rồi thử lại trả đúng danh sách. Thu hồi phiên tổng hợp dưới DB, đổi tab để nhận `401`, quan sát dữ liệu bài biến mất, đăng nhập lại qua UC02 và quay về danh sách Bài mất của phiên mới.

- Dùng HTTPS proxy kiểm thử cục bộ giữ phản hồi tab Bài nhặt trong 4,5 giây, rồi trả lần lượt `200`, `503` và `401` sau khi tab Bài mất mới đã tải. Android giữ đúng danh sách Bài mất và không hiển thị dữ liệu, lỗi tải hoặc yêu cầu đăng nhập từ lượt đọc cũ. Giữ thêm một phản hồi `401` của tài khoản A đến sau khi đăng nhập tài khoản B và tải xong danh sách của B. Màn giữ đúng bài của B. Các bản sửa Android sau phép kiểm này chỉ ảnh hưởng vòng đời số đo chẩn đoán.

- Trên bundle cuối, gây lỗi riêng ở lịch sử để kiểm chi tiết vẫn hiện và thử lại lịch sử trả trạng thái rỗng. Kiểm bài mất quyền trả thông báo không khả dụng và quay lại tải lại danh sách. Khóa tài khoản mẫu trả thông báo từ chối và xóa dữ liệu danh sách.

## Phạm vi phép đo và giới hạn

PR-09 đã kiểm đúng phân trang với ít nhất 1.000 bài. Core và Nginx ghi thời lượng theo mẫu đường dẫn. Android ghi chẩn đoán thời điểm bắt đầu yêu cầu trang đến frame sau khi cập nhật danh sách trong bản phát triển. Phép nghiệm thu PR-01/05 cần Q2 xác nhận thiết bị, mạng, số mẫu, cửa sổ đo và cách duy trì tải 200 phiên. Số đo local chỉ phục vụ chẩn đoán. Bundle cuối ghi một mẫu 812 ms trên emulator khi tải trang và không ghi lặp khi quay lại từ chi tiết.

Fixture đi vào PostgreSQL cùng dữ liệu trạng thái và sự kiện đã commit để kiểm đường đọc. Nguồn sinh bài, ảnh đã xử lý, sự kiện tương tác, thay đổi do Worker và trạng thái đã đọc từ UC20 chưa có các luồng sản phẩm để chạy đầu cuối trong checkout. Ảnh thay thế được kiểm trên thiết bị; quyền cấp URL của ảnh thật chờ tích hợp nguồn xử lý ảnh.

Log và ảnh chụp cục bộ trong `.local/uc08/`. Báo cáo giữ kết quả và các đường tái hiện tương ứng, còn fixture và môi trường kiểm thử dùng tài khoản tổng hợp.
