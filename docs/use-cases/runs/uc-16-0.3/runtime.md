# UC‑16 0.3 · Kiểm chứng ứng viên

**Ứng viên Mobile** `35f6e927e3bcc4b57f226eb4972405afebe6a02aee88bd2e0837d7fd4830fd23`. Core dùng checkout `8b6f26c716234b82f256812629a1acee82f781c5` và các chỉnh sửa cục bộ về xác thực email đã có trước lượt này. Sửa UC‑16 giới hạn ở hai tệp Mobile. [Dấu vân tay đầu vào](candidate-source.json) · [Sửa lỗi 001](repair-001.md)

## Kiểu, build và hợp đồng

- `npm run check:clients` đạt sau sửa. `npm run test:contract -- --spec-only` bundle và biên dịch schema của 100 operation. OpenAPI giữ nguyên giữa ứng viên đầu và ứng viên sau sửa.
- Sandbox chặn việc tạo tiến trình con của Node test runner mặc định bằng `spawn EPERM` sau khi build Core thành công. Trên lượt kiểm ban đầu, 179 test đạt với `--test-isolation=none` khi tách riêng file mock media provisioning. Một test trong file tách riêng cũng đạt.
- Sau sửa và khi runner được cấp quyền khởi tạo tiến trình con, `npm run test:qa:fast` build Core và chạy **180/180** test thành công. Expo export cho Android HTTPS cũng xuất thành công bundle Hermes 803 module khi được cấp quyền gọi trình biên dịch cục bộ. Tệp xuất `index-6bd1f0ae8239e834b1b6c82c4817e9c3.hbc` nằm trong thư mục tạm của lượt kiểm.

## Runtime Core HTTP

Core và Worker được dựng lại bằng Docker từ mã hiện tại. Lượt khởi động đầu dừng vì health check PostgreSQL. Sau khi chờ riêng PostgreSQL, lượt tiếp theo dừng tại `object-store-init` với mã thoát 1. Lượt kiểm chuyên biệt qua Core, Worker, PostgreSQL và HTTPS Gateway đạt trong project dùng tạm `lf-uc16-accept-7c21` tại loopback `18443`. Dịch vụ ảnh tắt ở lượt chuyên biệt vì fixture claim/chat không có ảnh. Đã dọn container, volume và network của project thử.

`node tests/core-claim-chat.mjs` thoát 0. Suite kiểm hai lượt chấp nhận cạnh tranh và lượt lặp chỉ có một thành công, claim chờ khác thành `superseded`, claim bị từ chối, từ chối ghi sau khi bài đã chấp nhận, quyền chat, đọc kết quả của người gửi, cursor, header `no-store` và đếm các sự kiện outbox. Suite còn kiểm báo cáo, phản hồi Lost và giao tin nhắn mới qua Worker UC19. Ca đếm outbox xác nhận số lượng tổng hợp. Chưa đo đích nhận từng sự kiện và bước giao kết quả claim của UC20. [Suite HTTP](../../../../tests/core-claim-chat.mjs)

## Runtime Android

ADB hoạt động nhưng danh sách thiết bị trống. Kiểm thư mục SDK và AVD mặc định chưa thấy Android Emulator sẵn để chạy. Các hành vi vuốt, cuộn, Back, TalkBack, chữ lớn và đổi ngữ cảnh khi phản hồi đến trễ cần thiết bị hoặc emulator. Tách kết quả export bundle khỏi nghiệm thu trên thiết bị.
