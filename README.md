# Lost & Found

Lost & Found hỗ trợ người dùng trong khuôn viên cố định (ngữ cảnh trong sản phẩm là khuôn viên **VNU - Xuân Thuỷ**) tìm, xác minh và trao trả đồ thất lạc. Người nhặt cần cung cấp đủ manh mối để người mất tìm thấy bài đăng, đồng thời bảo vệ thông tin cá nhân và xác minh người nhận.

Phạm vi gồm đăng nhập bằng email hoặc Google, đăng bài Lost riêng tư và Found công khai, tìm kiếm và ẩn bài Found, xử lý ảnh giấy tờ, gợi ý đối sánh, gửi và duyệt yêu cầu nhận đồ (claim), chat, thông báo và xác nhận trao trả. Theo báo cáo, chức năng quản trị, kiểm duyệt, báo cáo vi phạm và đồng bộ ngoại tuyến nằm ngoài phạm vi bàn giao.

Bản bàn giao Android gọi Core HTTPS trên Render, dùng PostgreSQL và kho ảnh riêng tư trên Supabase. Service Matching AI hỗ trợ ghép cặp Lost - Found chỉ sử dụng được trong quá trình demo vì cần self host và kết nối với Render qua Cloudflare Tunnel (HTTPS).

**Bản phát hành:** APK Android ARM64 phiên bản 1.0.2 (version code 12). [Tệp cài đặt](releases/android/Lost-and-Found-v1.0.2-Staging-arm64.apk).

## Kiến trúc phần mềm

Ứng dụng Android viết bằng React Native / Expo gọi Core REST API qua HTTPS. Core là ứng dụng Fastify / TypeScript tổ chức theo module, phụ trách xác thực, kiểm tra quyền và điều phối nghiệp vụ. PostgreSQL lưu dữ liệu và hàng đợi; Supabase Storage lưu ảnh trong bucket riêng tư. Các tác vụ ảnh, OCR và gợi ý chạy nền; worker email xử lý các job gửi email.

![Kiến trúc triển khai staging và kết nối giữa các thành phần](docs/images/kien-truc-staging.png)

## Kiến trúc cơ sở dữ liệu

PostgreSQL lưu dữ liệu nghiệp vụ, trạng thái xử lý và các hàng đợi. Các migration SQL trong [`db/migrations/`](db/migrations/) mô tả schema theo thứ tự; ảnh được lưu trong Supabase Storage, còn dữ liệu liên quan đến ảnh và trạng thái xử lý được quản lý trong cơ sở dữ liệu.

![Sơ đồ ERD rút gọn các bảng nghiệp vụ chính](docs/images/erd-bao-cao.png)

## Chiến lược kiểm thử

- **Kiểm thử đơn vị:** Dùng AI sinh unit test, bao phủ các hàm xử lý logic nghiệp vụ trong phạm vi Core. Mục tiêu là đạt **100% statement coverage** và tối đa hóa **branch coverage**, nhằm kiểm tra các commit sau không ảnh hưởng đến nghiệp vụ chính của sản phẩm.

- **Kiểm thử contract:** Dùng Spectral để lint `openapi.yaml` và kiểm tra chất lượng hợp đồng API. Kết hợp mock test với CI của GitHub Actions để kiểm tra hệ thống, cô lập trong phạm vi backend, hoạt động đúng theo hợp đồng API đã thống nhất.

- **Kiểm thử tích hợp:** Dùng AI sinh fixture và mô tả các luồng hành vi theo từng use case (UC) trong đặc tả. Mục tiêu là vận hành hệ thống, cô lập trong phạm vi backend, theo tất cả các trường hợp trong đặc tả UC. Hệ thống hoạt động đúng với đặc tả là điều kiện nghiệm thu của từng UC trong quá trình phát triển (sprint-1 và sprint-2). Bộ integration test cuối cùng (sprint-3) mô phỏng các luồng vận hành tổng quát hơn.

- **Kiểm thử bảo mật:** Dùng 10 tiêu chí theo **OWASP Top 10:2023** cùng các CWE tương ứng để định hướng kiểm thử. Sử dụng Semgrep (SAST) để rà soát tĩnh mã nguồn, lưu evidence và approval gate cần thiết cho các lỗi phát hiện được. Sử dụng OWASP ZAP để chạy các integration probe / test qua proxy, ghi lại traffic để công cụ quét và rà soát lỗi theo mã CWE. Tester kiểm soát test plan, review fixture, script, kết quả và evidence liên quan; AI hỗ trợ xây dựng bộ test có độ bao phủ lớn trên toàn sản phẩm và chất lượng tốt.

- **Kiểm thử hiệu năng:** Đo riêng thời gian phản hồi API và thời gian hoàn thành tác vụ nền. Ghi lại commit, môi trường, tải, dữ liệu và các dịch vụ thực hoặc fixture được sử dụng để đối chiếu kết quả.

- **Kiểm thử thiết bị:** Kiểm tra các luồng đăng nhập, ảnh giấy tờ, thông báo và trao trả trên Android. Thực hiện trên nhiều thiết bị và phiên bản hệ điều hành.

**Kết quả:** Integration 18/18, kiểm tra hợp đồng 68/68 operation và 399/399 cặp operation/mã HTTP; 432/432 kiểm tra bảo mật đã chạy đạt, còn tám mục Android hoặc staging chưa chạy.

Phép đo Locust dùng 75 người dùng ảo, 21.860 mẫu và 0% lỗi, với p95 tìm kiếm trang đầu 486,8 ms. Kết quả này thuộc môi trường kiểm thử cô lập tại commit `8022f6ff`, dùng fixture OCR và không chạy SigLIP 2; không nên xem là kết quả của cây mã hoặc staging hiện tại nếu chưa kiểm chứng lại.

## Monitoring

Môi trường staging được giám sát bởi [uptimerobot](https://dashboard.uptimerobot.com) qua HTTP/S tại [campus-lost-found-staging-lelr.onrender.com](https://campus-lost-found-staging-lelr.onrender.com). Công cụ kiểm tra endpoint mỗi 30 phút và ghi nhận trạng thái hoạt động, thời gian ngừng hoạt động, lịch sử sự cố, tỷ lệ khả dụng và thời gian phản hồi.

![Dashboard monitoring môi trường staging](docs/images/monitoring-staging.png)

## Build

Cài Node.js 22, Android SDK và JDK 21. Đặt `EXPO_PUBLIC_GATEWAY_URL` thành origin HTTPS của Core đang dùng.

```sh
npm ci
npm ci --prefix apps/core
npm run check:clients
npm run build --prefix apps/core
sh infra/android/build-staging-apk.sh
```
