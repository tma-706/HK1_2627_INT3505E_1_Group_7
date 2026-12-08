# Triển khai Core và kho dữ liệu trên VPS

Stack staging dùng Docker Compose trên một VPS Linux. PostgreSQL lưu dữ liệu nghiệp vụ và SeaweedFS lưu ảnh trong hai volume riêng. Caddy cấp HTTPS cho hai hostname. Gateway API và gateway ảnh dùng lại cấu hình Nginx của stack cục bộ. Core cấp presigned POST, Mobile hoặc client tích hợp gửi ảnh trực tiếp qua gateway ảnh, và Worker đọc đúng phiên bản đã xác nhận.

Trên nhánh Sprint 1, APK hiện dùng SQLite và ảnh trên thiết bị. Runbook này triển khai Core và bộ lưu trữ cloud để kiểm thử qua HTTP. Đồng bộ dữ liệu từ APK cần tích hợp Mobile với Core. Staging dùng Mailpit qua SSH tunnel để thử đăng ký và đặt lại mật khẩu với tài khoản tổng hợp.

## 1. Nhóm chuẩn bị VPS và DNS

1. Tạo VPS Ubuntu 24.04 LTS ở nhà cung cấp nhóm chọn. Với một VPS vừa build image vừa chạy PostgreSQL, kho ảnh và Worker, có thể bắt đầu từ 2 vCPU, 4 GB RAM, 40 GB SSD. Đây là cấu hình khởi điểm cho staging, chưa có benchmark trên VPS.
2. Trên máy cá nhân, tạo SSH key với `ssh-keygen -t ed25519`. Thêm nội dung file `.pub` vào bảng điều khiển VPS. Giới hạn TCP `22` theo IP của người triển khai. Cho Internet truy cập TCP `80` và `443` để Caddy xin chứng chỉ và phục vụ HTTPS. Chỉ thêm AAAA nếu VPS phục vụ được IPv6.
3. Tạo hai bản ghi A trỏ về IPv4 của VPS, ví dụ `campus7-api.duckdns.org` và `campus7-media.duckdns.org`. Dùng tên còn trống hoặc tạo hai subdomain từ tên miền của nhóm.
4. SSH vào VPS bằng `ssh USER@IP_VPS`. Cài Docker Engine, Compose plugin (từ `2.24.4`) và `git`, `openssl`, `curl`. Kiểm tra `docker version` và `docker compose version`.

[Tạo VPS trên DigitalOcean](https://docs.digitalocean.com/products/droplets/how-to/create/) · [DNS miễn phí bằng DuckDNS](https://www.duckdns.org/) · [Cài Docker trên Ubuntu](https://docs.docker.com/engine/install/ubuntu/) · [Điều kiện cấp HTTPS của Caddy](https://caddyserver.com/docs/automatic-https)

## 2. Khởi tạo staging

Sau khi `implementation/cloud` có trên GitHub, đặt mã nguồn trên VPS bằng `git clone --branch implementation/cloud https://github.com/tma-706/HK1_2627_INT3505E_1_Group_7.git`. Dùng quyền đọc của nhóm nếu repo yêu cầu xác thực. Chạy các lệnh sau ở thư mục gốc checkout. Thay hai hostname mẫu bằng tên đã tạo ở bước 1.

```sh
sh infra/cloud/init-env.sh campus7-api.duckdns.org campus7-media.duckdns.org
dc() { docker compose --env-file .env.cloud -f compose.core.yaml -f compose.cloud.yaml "$@"; }
dc config --quiet
dc up -d --build --wait
dc ps --all
```

Giữ `.env.cloud` cùng bộ secret của môi trường. Script tạo mật khẩu và khóa riêng cho staging, bảo vệ file bằng quyền `0600` và từ chối ghi đè. Giữ bộ khóa khi cập nhật hoặc khôi phục volume. Dịch vụ `migrate` và `object-store-init` hoàn tất rồi thoát. Cloud thực thi migration với `seed_public_posts=false`, còn media provisioning bật versioning và lifecycle trên `uploads/`.

## 3. Nghiệm thu qua HTTPS

- Chạy `curl -fsS https://TÊN_API/api/v1/posts` để xác minh đường dẫn qua Caddy, Nginx, Core và PostgreSQL. `curl -so /dev/null -w '%{http_code}\n' https://TÊN_KHO_ẢNH/` phải trả `404`.
- Từ máy cá nhân, chạy `ssh -N -L 8025:127.0.0.1:8025 USER@IP_VPS`. Dùng `http://127.0.0.1:8025` để xem email của tài khoản tổng hợp. Chỉ truy cập hộp thư qua tunnel.
- Chạy các bài kiểm thử thuộc [kịch bản nghiệm thu Core](acceptance-tests.md) trên staging dùng dữ liệu tổng hợp. Trên VPS, sau khi cài Node.js tương thích với repo và `npm ci --prefix apps/core`, chạy `COMPOSE_PROJECT_NAME=campus-lost-found-cloud LF_TEST_GATEWAY_URL=https://TÊN_API node tests/integration/uc-04/core-profile.mjs`. Bài kiểm tra tạo tài khoản, upload avatar qua URL ký, xác nhận lại cùng phiên bản, kiểm tra quyền và xác nhận Worker đã xử lý ảnh. Kiểm riêng UC Lost/Found và ảnh bị giới hạn quyền nếu đó là phạm vi demo.
- Lưu một bài đăng tổng hợp cùng một ảnh đã xử lý, rồi chạy `dc restart db object-store core worker` và chờ các dịch vụ sẵn sàng. Đọc lại bài và ảnh qua HTTPS để xác minh cả hai volume tồn tại qua lần khởi động lại. Ghi lại SHA từ `git rev-parse HEAD` và kết quả kiểm tra.

## 4. Sao lưu trước khi nâng cấp

Sao lưu DB cùng volume SeaweedFS để giữ quan hệ giữa `object_key` và `VersionId` khi khôi phục. Các lệnh dưới đây tạo một bản sao nhất quán, với một khoảng gián đoạn staging. Trong cùng phiên shell với hàm `dc` ở trên, chạy từ gốc repo.

```sh
umask 077
backup=".local/cloud-backup-$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$backup"
dc stop caddy nginx media-edge core worker
dc stop object-store
dc exec -T db pg_dump -U campus_admin -d campus --format=custom > "$backup/campus.dump"
dc run --rm --no-deps -T --entrypoint tar object-store -C /data -czf - . > "$backup/seaweedfs.tar.gz"
dc up -d --wait
```

Xác minh bản dump bằng `pg_restore --list` và archive bằng `tar -tzf` trước khi dùng làm bản sao lưu. Chuyển bản sao vào nơi riêng tư ngoài VPS. Giữ `.env.cloud` an toàn cùng thông tin phục hồi. Khôi phục thử trên các volume riêng trước khi thao tác với staging hiện tại. Dùng `dc stop` nếu cần tạm dừng mà giữ volume.
