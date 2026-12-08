# Integration test Sprint 1 theo UC

Baseline của bộ test là `030bb7781cb1a0a4522e9bb794d04c7ad5317f0a` trên `origin/staging/sprint-1`. Dùng [UC chi tiết](../../docs/use-cases/detail/), [OpenAPI v1](../../docs/api/core/v1/openapi.yaml) và [ánh xạ UC](../../docs/core-api/scope.md) để theo dõi phạm vi. Hai đặc tả UC13 và UC14 chưa có trong thư mục chi tiết trên staging ở SHA này. Bản tham chiếu nằm trên `origin/acceptance/sprint-1` và trong đầu vào đã lưu của các lần chạy UC13/UC14. UI Android gọi [Core API](../../apps/core/src/api.ts) qua [client HTTPS](../../apps/mobile/src/api/gateway.ts).

## Chạy Core

Chạy từ gốc checkout sạch hoặc worktree riêng. Dùng Compose project và cổng riêng nếu các cổng mặc định đang bận. Mỗi lần chạy tạo tài khoản tổng hợp dưới `example.test` và một nhóm dữ liệu thử riêng. Sau khi ghi báo cáo, dọn volumes của chính project này.

```sh
npm ci --no-audit --no-fund
export COMPOSE_FILE=compose.yaml:compose.core.yaml
export COMPOSE_PROJECT_NAME="lf-uc-local-$(date +%s)"
export LF_IDENTITY_OUTBOX_KEY="$(openssl rand -hex 32)"
export NODE_EXTRA_CA_CERTS="$PWD/.local/tls/gateway-ca.crt"
sh infra/nginx/generate-local-tls.sh
docker compose up -d --build --wait --wait-timeout 180 core worker media-edge
docker compose up -d --no-deps --wait --wait-timeout 90 nginx
curl --disable --noproxy '*' --fail --silent --show-error \
  --cacert "$NODE_EXTRA_CA_CERTS" 'https://127.0.0.1:8443/api/v1/posts?limit=1'
npm run test:integration:core
docker compose down --volumes --remove-orphans
```

Nếu đổi cổng Compose, đặt `LF_TEST_GATEWAY_URL`, `LF_TEST_MEDIA_URL` và `LF_TEST_MAILBOX_URL` cho khớp. Core và kho ảnh đi qua HTTPS có CA riêng. Mailpit dùng HTTP loopback để đọc thư thử. Tài khoản quản trị, token đã hết hạn và các trạng thái bảng tin cần thiết được tạo trong PostgreSQL thử nghiệm. Bài Lost, bài Found, câu hỏi trên nháp và trên bài đã đăng, ảnh và claim dùng HTTP qua điểm vào bình thường. Kiểm tra outbox đọc revision của đúng hai bài vừa xuất bản.

`.local/uc-integration` chứa collection Postman có thư mục UC, báo cáo JSON có tên ca và kết quả, cùng tóm tắt Markdown. Có thể thay thư mục bằng `LF_UC_REPORT_DIR`. Báo cáo giữ tên bước, trạng thái HTTP và pha lỗi. Dữ liệu môi trường Newman, phiên, token trong mail và grant ảnh không được ghi vào artifact.

## Kiểm UC10 0.6 qua HTTPS

Dùng một Compose project thử nghiệm tên `lf-contract-*`, cấu hình CA và URL như phần chạy Core. Sau khi build Core, hai test dùng dữ liệu tổng hợp. Test migration tạo cơ sở dữ liệu riêng, nâng từ 022 lên 023 rồi dọn cơ sở dữ liệu đó. Test HTTPS thay đổi mốc của các lượt tổng hợp trong PostgreSQL để kiểm lịch và cạnh tranh ở biên hết hạn.

```sh
npm run build --prefix apps/core
node --test tests/integration/uc10.test.mjs tests/integration/uc10-migration.test.mjs
```

Các ca Lost seed phản hồi đã tồn tại vì quyền gửi phản hồi vào bài Lost riêng tư vẫn theo hợp đồng v1. Hai test không thay cho kiểm thao tác hộp xác nhận, focus và TalkBack trên APK.

## Chạy Mobile

```sh
npm run test:integration:mobile
node --test tests/uc-13-mobile.test.mjs tests/uc-15-mobile.test.mjs
```

`mobile.test.mjs` kiểm client tải ảnh bài và avatar qua API HTTPS với phản hồi Core và kho ảnh giả lập. Script [Android smoke](../staging/android-smoke.sh) cài APK, mở bảng tin và so nội dung với dữ liệu từ `EXPO_PUBLIC_GATEWAY_URL`. CI dùng Core Render theo mặc định và cho phép đặt `STAGING_CORE_HTTPS_ORIGIN` để chọn môi trường HTTPS khác.

## Cách tính kết quả

- Một kịch bản staging chỉ pass khi tất cả request và assertion của nó pass. Runner trả mã khác 0 nếu bất kỳ kịch bản bắt buộc của staging fail hoặc không chạy. Kiểm tra outbox PostgreSQL cũng được tính vào điều kiện staging.
- [Danh mục phạm vi](scope.mjs) ghi các phần chưa có triển khai hoặc chưa được tự động hóa. JSON ghi chúng ở trạng thái skip. Một UC chỉ đủ nghiệm thu khi mọi ca bắt buộc, gồm các lớp áp dụng cho UC, đều pass. Kết quả của bộ staging cấp bằng chứng cho phạm vi đã chạy.
- CI tải artifact sau Newman, kể cả khi Newman trả lỗi. Bước dọn Compose chạy sau khi tải báo cáo.

## Đối chiếu story với baseline

- **UC01.** Thư xác thực ghi 15 phút. Đăng ký trùng trả cùng dạng biên nhận chung. Các ca Newman kiểm đăng ký trùng, đóng quyền trước xác thực, liên kết hết hạn và liên kết dùng lại. [Identity service](../../apps/core/src/modules/identity/service.ts) · [Email job](../../apps/core/src/modules/identity/email-jobs.ts) · [OpenAPI Accounts](../../docs/api/core/v1/paths/accounts.yaml)
- **UC03.** Lượt yêu cầu đầu nằm ngoài quota ba lượt gửi lại trong cửa sổ 15 phút. Newman kiểm lượt gửi lại thứ tư nhận 429 và kiểm token hết hạn. [Password reset spec](../../docs/use-cases/detail/uc-03/uc-03-spec.md)
- **UC04.** Chốt tên hiển thị 1–50 ký tự. Newman lưu rồi đọc lại tên dài một ký tự qua Core. [Core profile routes](../../apps/core/src/modules/profile/routes.ts) · [ProfileUpdate](../../docs/api/core/v1/components/schemas/ProfileUpdate.yaml)
- **UC05/06.** Chốt tối thiểu một ký tự cho tiêu đề và mô tả. Bài Found phải có ít nhất một ảnh `ready` khi xuất bản. Sprint 1 xử lý ảnh tự động và giữ đường che văn bản thủ công. Newman kiểm `422 PHOTO_REQUIRED` và chạy đến khi B tìm và mở được đúng bài A vừa xuất bản. [Draft policy](../../apps/core/src/modules/posts/draft-policy.ts) · [Publish](../../apps/core/src/modules/posts/publish-post.ts) · [UploadStatus](../../docs/api/core/v1/components/schemas/UploadStatus.yaml)
- **UC07.** Chốt 1–200 ký tự mỗi câu. Newman kiểm hai biên, từ chối mảng rỗng, bốn câu và câu 201 ký tự. Sau claim đầu, thay câu hỏi trả 409. [Verification question schema](../../docs/api/core/v1/components/schemas/VerificationQuestionWrite.yaml) · [Core routes](../../apps/core/src/modules/posts/verification-routes.ts)
- **UC11.** Bảng tin chỉ có Found đang mở và hiển thị. Newman kiểm ở cả trang đầu và trang tiếp theo với dữ liệu Lost và Found ở năm trạng thái không công khai. [Public feed](../../apps/core/src/modules/posts/feed.ts)
- **UC13.** Android hiển thị tiêu đề, ảnh, địa điểm và thời điểm nhặt. DTO công khai Core còn có mô tả, trạng thái và tác giả công khai. [PostDetail](../../apps/mobile/src/features/feed/PostDetail.tsx) · [PublicPost](../../docs/api/core/v1/components/schemas/PublicPost.yaml)
- **UC14.** Core tạo liên kết web. [Core share route](../../apps/core/src/modules/posts/public-share.ts)

## Pipeline Staging

[Staging](../../.github/workflows/staging.yml) kiểm một SHA trong mỗi lượt chạy. Sau QA nhanh, Spectral và Semgrep, job Core dựng stack và chạy contract cùng Newman qua HTTPS. Khi tích hợp đạt, Passive ZAP và bộ performance Core regression chạy song song, mỗi job có runner và volume Compose riêng. Android kiểm client tải ảnh rồi chạy APK online với Core staging. GitHub ghi nhận môi trường staging trên `staging/sprint-1` khi toàn bộ job bắt buộc thành công.

Các case `synthetic-fail` và `synthetic-invalid` xuất artifact riêng khi push lên staging hoặc bật `classroom_controls` ở lượt chạy thủ công. Báo cáo ZAP sản phẩm lưu kết quả theo SHA, ID luật, mức độ và số lượt cảnh báo. Staging cần chính sách cảnh báo do nhóm duyệt. Đặt `STAGING_ZAP_BLOCK_AT` thành `info`, `low`, `medium`, `high` hoặc `report-only` theo quyết định. Khi thiếu chính sách hợp lệ, job ZAP báo `policy_pending` sau khi thu được bằng chứng hợp lệ.
