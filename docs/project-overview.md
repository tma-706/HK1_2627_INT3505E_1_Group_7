# Kiến trúc và cách đọc mã nguồn

Android gọi Core qua REST v1. Core là một ứng dụng Fastify chia theo nghiệp vụ, dùng PostgreSQL và kho ảnh riêng tư. [Hợp đồng HTTP](api/core/v1/openapi.yaml) và [ERD](erd/README.md) mô tả hai đầu của luồng dữ liệu.

## Đọc theo một luồng báo mất

1. [AppRouter](../apps/mobile/src/application/AppRouter.tsx) chọn màn hình và truyền phiên người dùng.
2. [LostPostFlow](../apps/mobile/src/features/posts/LostPostFlow.tsx) hiển thị biểu mẫu. [useLostPost](../apps/mobile/src/features/posts/use-lost-post.ts) quản lý nháp, xem trước và xuất bản. Hai luồng Lost và Found dùng chung [thao tác gắn ảnh](../apps/mobile/src/features/posts/draft-photos.ts).
3. [Client bản nháp](../apps/mobile/src/features/posts/post-draft-api.ts) gửi yêu cầu qua [gateway](../apps/mobile/src/shared/api/gateway.ts).
4. [Core API](../apps/core/src/api.ts) đăng ký [route bản nháp](../apps/core/src/modules/posts/drafts.ts). [sessionHandler](../apps/core/src/shared/http/session-http.ts) lấy Bearer và gọi [withSession](../apps/core/src/modules/identity/sessions.ts) để kiểm tra phiên và mở giao dịch.
5. Module Posts kiểm tra [quy tắc bản nháp](../apps/core/src/modules/posts/draft-policy.ts), [lưu nháp](../apps/core/src/modules/posts/draft-store.ts) và [xuất bản](../apps/core/src/modules/posts/publish-post.ts). Mobile và Core chia sẻ [quy tắc thuần](../packages/post-rules). Core quyết định quyền trên tài nguyên.

## Ranh giới mã nguồn

| Thư mục | Trách nhiệm |
| --- | --- |
| [Mobile application](../apps/mobile/src/application) | Điều hướng và kết nối các tính năng |
| [Mobile features](../apps/mobile/src/features) | Mỗi tính năng đặt màn hình trong `.tsx`, điều phối trong `use-*.ts`, giao tiếp HTTP trong `*-api.ts` |
| [Mobile shared](../apps/mobile/src/shared) | Thành phần giao diện, kết nối và giới hạn thời gian chờ dùng chung |
| [Core application](../apps/core/src/application) | Tạo pool theo vai trò, kiểm tra readiness và điều phối worker chạy cùng API |
| [Core modules](../apps/core/src/modules) | Identity và Profile quản lý tài khoản, Posts quản lý bài và trao trả, Claims xử lý yêu cầu nhận đồ, Conversations xử lý chat, Media, Documents và Matching xử lý ảnh, giấy tờ và gợi ý |
| [Core shared](../apps/core/src/shared) | Giao dịch PostgreSQL, hợp đồng phiên, phân trang, kiểm tra đầu vào và chuyển lỗi sang HTTP |
| [Worker độc lập](../apps/core/src/worker.ts) | Chạy các tác vụ nền theo cấu hình triển khai |
| [Matching](../apps/matching-service/README.md) và [Redaction](../apps/redaction-service/README.md) | Dịch vụ Python có quy trình chạy và kiểm thử riêng |

Tầng dùng chung không nhập mã nghiệp vụ. Các tính năng không nhập mã khởi động ứng dụng. Trên Mobile, logic TypeScript không phụ thuộc vào màn hình JSX. Các route cần kiểm tra phiên chỉ nhận `SessionAccess`. Profile cần thêm quyền đổi mật khẩu.

## Kiểm tra thay đổi

Sau khi cài dependency theo [README](../README.md), chạy `npm run check:clients` để kiểm tra kiểu, `npm run test:unit` để build Core và chạy kiểm thử đơn vị cùng [kiểm tra phụ thuộc](../tests/unit/architecture.test.mjs). Chạy `npm run test:workflow` với Docker để kiểm tra hợp đồng, migration và luồng nghiệp vụ trên PostgreSQL tạm.

[Quy tắc nghiệp vụ](core-api/domain-rules.md) · [Tích hợp](core-api/integration-contracts.md) · [Triển khai](core-api/render-staging.md)
