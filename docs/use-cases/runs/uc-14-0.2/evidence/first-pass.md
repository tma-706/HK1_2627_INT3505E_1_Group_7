# UC-14 · Bằng chứng lượt đầu

Revision f0124709d68e9ca1809dae2525538c8532ad77a8cdf75f17fefbae2117449193. Kiểm toán độc lập GPT-6.1 Terra, medium. Kết quả đóng băng trước sửa.

- Mobile và package dùng chung qua `npm run check:clients`. YAML của OpenAPI, Posts, PublicPost phân tích được. Cấu hình PERF qua `node tests/performance/core-api-sprint-1/run.mjs --check-config`.
- `npm run test:qa:fast` dừng ở build Core với TS2769 và TS7006 tại `public-share.ts:67`. Build Docker tái hiện cùng lỗi. Các lượt Core, Nginx và browser trên revision đầu thiếu điều kiện chạy. [Build Compose](first-stack.log)
- SR-01 · `not_evaluable`. `feed.ts:48–52,67–80` giới hạn lượt đọc công khai. `PostDetail.tsx:91–129` có khóa lượt chia sẻ và đọc mới. Thiếu bằng chứng quyền khách/thành viên, dữ liệu trước/sau, bảng hệ thống, URI, chạm lặp và hủy.
- SR-02 · `not_evaluable`. `feed.ts:44–52`, `public-share-browser.ts:73–89,119–128` và `post-photos.ts:50–61` cho thấy phép chiếu và đường đọc ảnh. Thiếu fixture phân vai, dấu dữ liệu riêng, DOM, metadata WebP và kết quả lỗi ảnh.
- SR-03 · `unmet`. `public-share-browser.ts:128–131` bỏ lượt xác minh nếu ảnh lại trả 404 sau lần đọc mới, có thể giữ nội dung cũ nếu bài vừa đổi trạng thái. `010_lost_post_privacy.sql:1–7` giới hạn ảnh theo trạng thái bài. `post-photos.ts:55–57` kiểm cặp ID. Thiếu bằng chứng runtime cho chuyển trạng thái, sai bài hoặc revision và từ chối trước bảng.
- SR-04 · `not_evaluable`. `feed.ts:71`, `post-photos.ts:52`, `public-share.ts:68` có no-store. `public-share-browser.ts:145–152` có đọc lại khi khôi phục trang. Thiếu header Core/Nginx và kết quả khôi phục sau thay đổi.
- SR-05 · `not_evaluable`. `public-share-browser.ts:94–152` và `PostDetail.tsx:83–129,165–170` xử lý lỗi, hủy và lượt hiện hành. Thiếu các ca lỗi và phản hồi muộn có điều khiển.
- SR-06 · `unmet`. Route web ở `public-share.ts:67` không qua build Core. `api.ts:36–37` kiểm origin và `feed.ts:48–52,67–80` dùng ánh xạ URL chung, giữ JSON tại API. Thiếu kết quả các URL cũ và mới ở runtime.
- SR-07 · `not_evaluable`. `public-share.ts:31–39,57` dùng đầu trang chung và CSP. Thiếu kiểm phản hồi HTML gốc qua gateway.

Ràng buộc Prompt D. Mobile qua kiểm kiểu. Core dừng ở lỗi build nêu trên. Mã dùng Expo/React Native Share, Fastify và Nginx giữ prefix API. Bộ QA, Compose thật và nghiệm thu browser, thiết bị, hỗ trợ tiếp cận và phép đo SCN-05 chờ ứng viên chạy được.
