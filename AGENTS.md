# Hướng dẫn làm việc trong Campus Lost & Found

Áp dụng cho toàn repo. Dùng đường dẫn tương đối từ gốc repo và kiểm tra lệnh có sẵn trong checkout đang làm việc.

## Trước khi sửa

1. Xem nhánh, `git status --short` và diff của các file sẽ sửa. Giữ các thay đổi cục bộ của người dùng.
2. Tìm điểm vào của thao tác và test hiện có. Với thay đổi hành vi, đọc đặc tả UC và quyết định liên quan. Khi đụng HTTP, đối chiếu operation, schema và mã lỗi trong OpenAPI. Chọn tài liệu theo phạm vi công việc từ [mục lục kỹ thuật](.agents/lost-and-found-context.md).
3. Khi các nguồn mâu thuẫn về quyền, dữ liệu, trạng thái hoặc hành vi quan sát được, ghi rõ nguồn và kịch bản bị ảnh hưởng. Xin quyết định cho phần mâu thuẫn và tiếp tục phần độc lập.

## Khi sửa

- Theo [quy ước tổ chức code](docs/project-overview.md#tổ-chức-codebase) và đặt thay đổi trong module đang sở hữu hành vi. Ưu tiên sửa qua điểm vào hiện có, dùng lại quy tắc chung và giữ diff đủ nhỏ để review theo UC.
- APK Android gọi Core qua Gateway HTTPS. Core được kiểm thử độc lập và qua luồng tích hợp của APK. Quy tắc thuần dùng chung phải đi qua package có `exports`, ví dụ `@lost-found/post-rules/geo`. Mọi đường dẫn import từ Mobile vào `apps/core/` đều vi phạm ranh giới này.
- Rà quyền và dữ liệu được trả về khi thay đổi route hoặc bản chiếu. Khi thay đổi thao tác ghi, xác định transaction, dữ liệu cũ, gọi lặp và các cập nhật đồng thời bị ảnh hưởng. Nếu đổi hợp đồng hoặc schema, cập nhật nguồn khai báo, consumer và kiểm thử tương ứng.

## Trước khi bàn giao

- Chạy kiểm tra theo phạm vi. Dùng `npm run check:clients` cho kiểu client và `npm run test:qa:fast` cho build Core và hồi quy nhanh. Kiểm test còn đi qua code mà ứng dụng đang gọi. Khi thay đổi quyền, transaction, migration hoặc hành vi qua nhiều thành phần, chạy thêm kịch bản tích hợp phù hợp với Core hoặc APK kết nối Gateway. [Hướng dẫn kiểm thử](docs/testing-and-delivery.md#chiến-lược-kiểm-thử)
- Ghi UC hoặc hành vi được sửa, file và hàm nên đọc trước, kết quả kiểm tra và phần chưa xác minh. Gắn từng tuyên bố với lớp và môi trường đã kiểm.

## Push GitHub

Khi được yêu cầu push, kiểm tra remote đích trước khi push. Dùng repository và branch người dùng chỉ định. Nếu người dùng không chỉ định, kiểm tra cấu hình Git hiện có và báo rõ đích.
