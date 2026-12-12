# Kiến trúc bản bàn giao

Android dùng Expo và React Native, gọi Core REST v1 tại một origin HTTPS trên Render. Core là modular monolith Fastify. Supabase giữ dữ liệu PostgreSQL và đối tượng ảnh trong bucket private. API và Worker có điểm khởi động riêng. Worker xử lý email và thông báo. Tiến trình ảnh chạy cùng Core trên Render.

- Mobile lắp ghép luồng tại `src/application`. Mỗi tính năng giữ màn hình, trạng thái và API client tại `src/features`. UI và kết nối HTTPS dùng chung ở `src/shared`.
- Core đăng ký route tại `apps/core/src/api.ts`. Posts sở hữu bài, nháp, dữ liệu GEO và câu hỏi của tác giả. Claims sở hữu yêu cầu nhận đồ. Conversations sở hữu chat, thông báo và hủy ghép cặp. Các thao tác trao trả kiểm quyền của hai bên theo tương tác và trạng thái bài.
- `sessionHandler` chuyển Bearer và lỗi HTTP. `IdentityService.withSession` kiểm phiên và quản lý giao dịch. Nghiệp vụ nhận `SessionContext` và kiểm quyền theo tài nguyên.
- Mobile và Core dùng các quy tắc thuần qua `@lost-found/post-rules`. OpenAPI là nguồn kiểu dữ liệu client. Migrations có thứ tự và được ghi nhận trong `schema_migrations`.

[Phạm vi](core-api/scope.md) · [OpenAPI](api/core/v1/openapi.yaml) · [Triển khai](core-api/render-staging.md)
