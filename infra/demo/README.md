# Demo Run 2 trên Mac

Chạy từ thư mục gốc của repo. Cần Docker Desktop, Node.js và dependencies của Core, Python 3.13 và Android SDK. Mặc định launcher dùng AVD `LostFound_Acceptance_API36`. Có thể chọn AVD tương thích bằng biến `LF_RUN2_AVD`.

Cấu hình lần đầu cần ZIP Run 2 trong `notebooks/`, CA `.local/tls/gateway-ca.crt` và khóa riêng `.local/gateway-ca.key` của CA. Lệnh cài tải và xác minh model nền khoảng 1,5 GB. Model, môi trường Python và chứng chỉ demo được giữ trong `.local/run2-demo/`. Bản APK cần Android project do Expo tạo và JDK 21.

```sh
./infra/demo/run2.py setup
```

## Bật, xem trạng thái và tắt

```sh
./infra/demo/run2.py start
./infra/demo/run2.py status
./infra/demo/run2.py stop
```

`start` mở emulator và APK QA, rồi tự tắt sau **15 phút** kể từ khi sẵn sàng. `stop` tắt sớm. Dùng `start --minutes 30` để kéo dài hoặc `start --headless` để chạy emulator ẩn khi kiểm thử. Docker Desktop cần đang chạy. Log và kết quả kiểm tra API mỗi lượt nằm trong `.local/run2-demo/`.

Launcher tự build APK giả lập nếu chưa có. Khi sửa app hoặc đổi Google Web Client ID, chạy `./infra/demo/build-phone-apk.sh --emulator` để cập nhật APK giả lập.

Đăng nhập bằng **run2demo@example.test** và mật khẩu **Run2Demo2026**. Vào **Hồ sơ → Bài mất**.

- **Tìm balo xanh navy** xếp bài Found có hình cá voi lên đầu. Chạm gợi ý để mở chi tiết bài Found.
- **Tìm balo cam Quechua** có điểm xếp hạng thấp hơn. Gợi ý trong app vẫn xếp các ứng viên đủ điều kiện dù điểm thấp.

Mỗi lượt khởi động tạo PostgreSQL riêng, xuất bản lại bài mẫu qua Core và chạy các kiểm tra thứ tự gợi ý, điểm thấp, quyền đọc và bài Found đã ẩn. Dữ liệu mẫu khai báo ảnh Found cho bước xuất bản. Máy chủ demo chưa phục vụ tệp ảnh và mô hình Run 2 dùng văn bản, còn Core tính thêm vị trí và thời gian. Dữ liệu demo được dọn khi tắt, còn model và APK được dùng lại.

## Demo trên điện thoại Android

Kết nối Mac và điện thoại vào cùng Wi-Fi riêng. Lệnh build lấy IP Wi-Fi của Mac và nhúng CA của demo vào APK. Nếu IP Wi-Fi của Mac đổi, build lại APK.

```sh
./infra/demo/build-phone-apk.sh
./infra/demo/run2.py start --phone
./infra/demo/run2.py stop
```

Cài `output/android/Lost-and-Found-Run2-Phone.apk` trên điện thoại Android ARM64. Đăng nhập bằng tài khoản demo ở trên. Chế độ này chỉ mở cổng HTTPS 45933 trên IP Wi-Fi của Mac và tự dừng sau 15 phút. Nếu Android hỏi quyền cài ứng dụng, cho phép cài từ ứng dụng đang dùng để mở file APK.

## Google và email OTP

Core và APK đọc cùng Google Web Client ID từ `LF_GOOGLE_WEB_CLIENT_ID` trong môi trường hoặc `.local/run2-demo/auth.env`. Nếu biến này chưa có, Run 2 dùng `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` từ môi trường hoặc `apps/mobile/.env.local`. Sau khi đổi ID, build lại APK đang dùng và khởi động lại Run 2. Android OAuth client cần đăng ký `vn.campus.lostfound.staging` và SHA-1 của chứng chỉ ký APK. Run 2 dùng cùng package với staging, nên hai bản có thể ghi đè nhau khi cài.

Đặt `LF_RESEND_API_KEY` và `LF_RESEND_FROM_EMAIL` trong môi trường hoặc file `.local/run2-demo/auth.env`. Địa chỉ gửi phải được Resend cho phép. Launcher sẽ chạy worker gửi email với cùng khóa outbox của Core. Xem `.local/run2-demo/worker.log` nếu thư chưa đến.

Đăng ký và xác thực một tài khoản mật khẩu bằng email bạn đọc được trước khi thử **Quên mật khẩu**. Tài khoản mẫu `run2demo@example.test` chỉ dùng để xem dữ liệu đối sánh. Dữ liệu tài khoản được tạo lại mỗi lượt chạy.
