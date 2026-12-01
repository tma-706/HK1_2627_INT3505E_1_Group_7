# UC-05 0.2 · Bằng chứng kiểm tra

## Ứng viên đầu

Nguồn đã ghim theo [initial-source.json](initial-source.json), revision `1a5da71087969a7663fea1f5c46d17a5ad69933c38b48e09ae99ecac3bbd16b5`. Gói 0.1 được duyệt bằng tin nhắn `approve` ngày 01/12/2026.

| Kiểm tra | Kết quả |
| --- | --- |
| Build Core | `npm --prefix apps/core run build` đạt. |
| Posts và Worker ảnh | `node tests/found-post.test.mjs` đạt 6/6, gồm giá trị mặc định nội bộ của Lost và ảnh Lost được tái mã hóa bỏ EXIF. |
| GEO | `node tests/geo.test.mjs` đạt 6/6. |
| OpenAPI | Redocly 2.82.0 lint và bundle đạt. Cảnh báo `info.license` đã có từ baseline. |
| Cú pháp và whitespace | `node --check tests/core-found-post.mjs` và `git diff --check` đạt. Git Bash trên môi trường chạy bị Win32 từ chối cấp signal pipe. |
| Mobile | Sinh kiểu Posts đạt. `npm run check:clients` báo thiếu `react-native-maps` và `expo-location` cùng lỗi suy kiểu phát sinh trong hai tệp GEO. Cache npm không có hai package này. |
| Docker và Gateway | Named pipe `dockerDesktopLinuxEngine` bị từ chối. Probe HTTPS dùng CA cục bộ mất thời gian chờ. Các ca Gateway, role PostgreSQL và migration chưa có runtime. |

Kiểm tra cục bộ dùng dữ liệu tổng hợp. Nghiệm thu giao dịch PostgreSQL, cập nhật từ migration 009, quyền đọc thật, URL ảnh riêng qua Gateway và Mobile trên thiết bị cần ứng viên chạy được. Consumer Matching nằm trong phạm vi nghiệm thu UC21 theo D4.

## Ứng viên sau sửa

Nguồn đã ghim theo [repair-002-source.json](repair-002-source.json), revision `c9e6f7a76bfe4fd7dacacee10bffd10caa42aec39d52b2fe7b6ba902fb4e60ab`. Hai sai lệch trong [first-pass.json](first-pass.json) đã được sửa và tái đánh giá. Build Core, 6 ca Posts/Worker, 6 ca GEO, cú pháp kiểm thử Gateway và whitespace đạt khi chạy lại. Hai tệp sửa sau vòng đầu nằm ngoài hợp đồng OpenAPI đã lint/bundle.

Fastify với phiên và SQL giả lập đã trả `201` khi xác nhận Lost bằng `{}`, ghi đúng ID bài và revision vào lệnh outbox, trả đường dẫn chính chủ, từ chối yêu cầu xác nhận lặp và giấu thao tác câu hỏi của nháp Lost. Kiểm tra đối số của kịch bản bảng tin xác nhận lệnh gửi một yêu cầu chi tiết Lost và kiểm mã `404`. Những kiểm tra này chứng minh luồng handler và cấu trúc lệnh, còn hành vi giao dịch, RLS và migration cần PostgreSQL thật.

Typecheck Mobile vẫn báo hai package GEO thiếu. Cache npm trống và lệnh lấy package đã ghim không kết nối được registry trong môi trường chạy. Biểu mẫu hiện dùng ô nhập ngày giờ địa phương có kiểm định dạng `YYYY-MM-DD HH:mm` cho bước chọn thời điểm mất. Kiểm giao diện trên thiết bị và nối bộ chọn ngày giờ hệ thống của bản minh họa còn chờ.

Hồ sơ đang ở trạng thái bị chặn nghiệm thu runtime. Đánh giá trên đúng ứng viên cuối đã xác nhận hai sửa lỗi ở mức nguồn. Bằng chứng Gateway, migration, role DB, kho ảnh và Mobile thực tế vẫn thiếu. [Đánh giá ứng viên](candidate-assessment.json)
