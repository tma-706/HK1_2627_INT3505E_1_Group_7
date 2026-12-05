# Kiểm thử hiệu năng hộp đen Core API · Sprint 1

Bộ test lấy phạm vi từ [Core API](../../../docs/core-api/scope.md#thứ-tự-bàn-giao-dự-kiến) và [tiêu chí nghiệm thu Core](../../../docs/core-api/acceptance-tests.md), đối chiếu [Core REST 1.0.0](../../../docs/api/core/v1/openapi.yaml) tại nền `802513bf`. Mỗi job tự build Core và Worker của đúng commit CI rồi tạo dữ liệu tổng hợp qua HTTPS Nginx. Runner gọi Core, luồng upload được Core cấp và hộp thư Mailpit qua HTTP. Dữ liệu lưu trong PostgreSQL và object storage của job. Runner quan sát kết quả qua các giao diện này, dùng chứng chỉ CA local và không phụ thuộc vào module, trạng thái DB hay log nội bộ.

## Tầng 1 · Từng use case

| Case | Kịch bản và nguồn | Chỉ số chính |
| --- | --- | --- |
| `uc01-register` | UC01 v0.3, SCN-UC01-02/03. Khách đăng ký email mới, kiểm biên nhận và Location, chờ thư, xác thực token. | `registerAccount` 202, từ gửi đăng ký đến thấy thư, `verifyAccountEmail` 204 và tỷ lệ hoàn tất. |
| `uc02-login` | UC02 v0.2, SCN-UC02-01. Member đăng nhập, kiểm token, vai trò, hạn, đọc và thu hồi phiên. | `createPasswordSession`, `getCurrentSession`, `revokeCurrentSession`, tỷ lệ phiên hợp lệ và hoàn tất. |
| `uc03-reset` | UC03 v0.1, SCN-UC03-01/02. Provision một tài khoản riêng, xin reset, đọc biên nhận, chờ đúng thư, đặt mật khẩu mới và đăng nhập. | `requestPasswordReset` 202, `getEmailRequestStatus`, thời gian từ gửi yêu cầu đến thấy thư, `resetPassword` 204, tỷ lệ đăng nhập bằng mật khẩu mới. |
| `uc04-profile` | UC04 v0.1, SCN-UC04-10. Đọc và lưu tên. Một nửa lượt dùng tài khoản riêng để upload và gắn avatar. | `getMyProfile`, `updateMyProfile`, `createAuxiliaryUpload`, từ bắt đầu xác nhận đến `ready`, tỷ lệ lưu đúng. |
| `uc05-lost` | UC05 v0.2, SCN-UC05-03/05 và PERF. Lưu nháp riêng tư có vùng, luân phiên 0/1 ảnh, xuất bản và đọc chính chủ. | `publishPostDraft` 201 và `getMyPost`, từ bắt đầu xác nhận ảnh đến `ready`, tỷ lệ hoàn tất. |
| `uc06-found` | UC06, SCN-UC06-04/06/12. Nháp Found có một ảnh, đặt câu hỏi, xem trước nội dung, xuất bản và đọc công khai. Hành trình xử lý ảnh và profile 5 ảnh mở rộng phần đo media. | `getDraftTextRedactionReview`, `publishPostDraft` 201, `getPublicPost`, tỷ lệ bài đọc được sau khi đăng. |
| `uc07-questions` | UC07 v0.1, SCN-UC07-01. Tạo nháp Found, lưu câu hỏi của tác giả và kiểm ID/nội dung. | `setDraftVerificationQuestions`, tỷ lệ câu hỏi được lưu đúng. |
| `uc08-owner` | UC08 v0.2, luồng xem bài và SCN-UC08-09. Tác giả đọc trang tối đa 20 bài Lost, chi tiết và vị trí của bài fixture. | `listMyPosts`, `getMyPost`, `getMyPostLocation`, tỷ lệ thấy đúng bài/vị trí. |
| `uc09-questions` | UC09 story và UC07 SCN-UC07-01. Sửa và đọc lại câu hỏi trên bài Found của tác giả chưa có claim. | `replacePostVerificationQuestions`, `getPostVerificationQuestions`, tỷ lệ thấy nội dung đã lưu. |
| `uc09-edit` | UC09 story, GEO và OpenAPI. Sửa bán kính bài Lost, giữ `postId/type/publishedAt`, đọc lại vị trí. Chạy trong nhóm `contract`. | `updatePost`, `getMyPostLocation`, tỷ lệ revision cập nhật đúng. |
| `uc11-feed` | UC11 v0.6, mở bảng tin và tải tiếp. Luân phiên khách/member, luôn gửi `type=found`, giữ bộ lọc theo cursor, kiểm mỗi trang và loại trùng ID. | `listPublicPosts` tách trang đầu và tiếp theo, tỷ lệ trang hợp lệ. |
| `uc12-search` | UC12 v0.5, SCN-UC12-01/02/06. Tìm theo từ khóa và khoảng ngày UTC+7, giữ bộ lọc trên cả hai trang, kiểm bài khớp và ID khác nhau. | `listPublicPosts` tách trang đầu và tiếp theo, tỷ lệ kết quả khớp từ khóa/ngày. |
| `uc12-radius` | UC12 v0.5, SCN-UC12-02/07. Tìm trong campus với bán kính 100 m, áp dụng vùng với cursor của danh sách chưa lọc và kiểm lỗi hợp đồng. Chạy trong nhóm `contract`. | `listPublicPosts.radius`, `listPublicPosts.radiusCursorMismatch`, tỷ lệ cursor bị từ chối đúng. |
| `uc13-detail` | UC13 story và OpenAPI. Khách/member mở chi tiết bài Found và kiểm trạng thái, dữ liệu công khai, vắng dữ liệu riêng. | `getPublicPost`, tỷ lệ chi tiết hợp lệ. |
| `uc14-share` | UC14 story và OpenAPI. Khách/member lấy `shareUrl`, người nhận mở cùng tài nguyên với tư cách khách. | Hai lượt `getPublicPost` theo cùng hợp đồng, thời gian/tỷ lệ hoàn tất chuỗi chia sẻ. |
| `uc20-security-email` | Phần email bảo mật Sprint 1 theo phạm vi Core và UC04. Member đổi mật khẩu, nhận thư và đăng nhập lại. Email xác thực/reset đã đo tại UC01/03. | `changeMyPassword` 204, từ gửi đổi mật khẩu đến thấy thư, xác nhận đăng nhập mới. |
| `uc23-text` | Ánh xạ UC23 và UC06 SCN-UC06-06. Tạo bản xem trước, che tay và đọc lại bản có thể xuất bản. | `createDraftTextRedactionReview`, `setDraftManualRedaction`, `getDraftTextRedactionReview`, tỷ lệ bản xem trước hợp lệ. |
| `uc24-image` | Đo xử lý ảnh UC06 SCN-UC06-03/12. Xin grant, upload ảnh, confirm, chờ `ready`, xuất bản và kiểm bản ghi ảnh công khai đúng ID. | HTTP upload/confirm, confirm → `ready`, `publishPostDraft`, tỷ lệ ảnh và bài có thể đọc. |

Các ca UC chạy load ở mức 1 lượt/s đối với luồng ghi và 4 lượt/s đối với luồng đọc, 6 lượt cho mỗi ca. Dùng trang 1 mục cho UC11/12 để buộc đi đủ hai trang qua fixture nhỏ. UC04 p95 ≤ 3 s tính từ thao tác Lưu trên Mobile. UC08 có mục tiêu dự thảo p95 ≤ 2 s cho trang 20 bài ở 200 phiên theo cấu hình nghiệm thu. Hai mục tiêu này có điểm đo và điều kiện khác với job Core API. Bộ test CI dùng ngưỡng bằng chứng và tính đúng đắn dưới đây. Hệ thống hiện chưa có SLO độ trễ HTTP Core đã duyệt để áp vào các job này.

## Tầng 2 · Cụm use case

| Profile | Tải và kịch bản | Chỉ số đánh giá |
| --- | --- | --- |
| `identity-load` | 20 lượt, 2 lượt/s. Xen kẽ đăng ký, đăng nhập, reset, lưu hồ sơ và đổi mật khẩu. | Chỉ số từng case, p95 tách HTTP 202/204 khỏi thư quan sát được, số lượt/s và lỗi toàn hành trình. |
| `publication-load` | 28 lượt, 2 lượt/s. Xen kẽ nháp/đăng Lost và Found, ghi câu hỏi, che văn bản, xử lý ảnh và `publish-discover`. Ca xuyên cụm tìm bằng từ khóa riêng ngay sau xuất bản, đọc chính chủ và mở chi tiết như khách. | Chỉ số từng case, `uploadReady`, HTTP publish, thời gian từ 201 đến khi xác nhận có trong kết quả tìm và p95 toàn hành trình. |
| `discovery-load` | 30 lượt, 6 lượt/s. Xen kẽ bài chính chủ, bảng tin, tìm, chi tiết, chia sẻ. Bảng tin chiếm 2/6 lượt. | p95 của trang đầu/trang tiếp theo và chi tiết, lượt/s, tỷ lệ kết quả/cursor hợp lệ. |
| `publication-five-photos` | 4 lượt cách nhau 10 s, luân phiên Found và Lost với 5 ảnh PNG tổng hợp 1.600×1.200 pixel. Found kiểm đủ 5 ảnh công khai, Lost kiểm 5 ảnh chính chủ. | Mốc confirm → ready của từng ảnh, p95 HTTP publish, độ trễ toàn luồng và tỷ lệ 5 ảnh khác ID hiện diện. |
| `discovery-spike` | 8 s ở 3 lượt/s → 8 s ở 24 lượt/s → phục hồi 2 lượt/s trong 9 s. Mô phỏng nhiều lượt mở bảng tin và liên kết cùng lúc. | Chênh lệch p95/lỗi giữa các pha, tải thực, lượt bỏ và kết quả pha phục hồi. |
| `discovery-soak` | 10 cửa sổ 60 s, 4 lượt đọc/s ở mỗi cửa sổ. Quan sát ổn định qua nhiều chu kỳ pool/session cleanup. | p95, lỗi và throughput từng phút, so sánh cửa sổ đầu và cuối. Đây là phép thăm dò 10 phút. |
| `discovery-stress` | 4 → 12 → 24 lượt/s, giữ mức cao nhất 20 s, rồi phục hồi 2 lượt/s trong 9 s. | p95 và lỗi theo mức tải, tải thực, lượt bỏ, thời điểm chạm điều kiện dừng và khả năng phục hồi. |
| `discovery-breakpoint` | Bậc 4/8/12/16/20/24 lượt/s, mỗi bậc 12 s rồi phục hồi ở 2 lượt/s trong 9 s. | Bậc cao nhất có đủ bằng chứng và pass, bậc đầu lỗi hoặc thiếu bằng chứng. Nếu đạt trần, chỉ báo phạm vi đã khảo sát. |

## Tầng 3 · Toàn Sprint 1

`sprint-load` xen kẽ tất cả case CI của tầng 1 và `publish-discover` ở 3 lượt/s, 84 lượt. Bảng tin, tìm, chi tiết và bài chính chủ xuất hiện hai lần trong mỗi vòng phân phối. Phép đo kiểm Core và Worker phục vụ đồng thời email, tải và chuẩn hóa ảnh, xuất bản và truy vấn. Đánh giá từng case trong cùng cửa sổ, cùng tải thực, p95 và tỷ lệ thành công của hành trình xuyên cụm. Nhóm `contract` chạy hai profile riêng `uc09-edit`, `uc12-radius` và `sprint-contract`, tức tải Sprint 1 có thêm cả hai case. Ở SHA nền, `updatePost` và lọc vùng tròn chưa sẵn sàng. Smoke của các profile hợp đồng phải xác minh hành vi thật trước khi lấy mẫu tải.

## Dữ liệu lớn và so sánh độ trễ

`discovery-volume` tạo 1.000 bài Lost cho một tác giả và 400 bài Found qua API. 80 bài Found khớp bộ lọc tìm kiếm. Setup duyệt hết 50 trang Lost để kiểm cursor và ID duy nhất. Mỗi lượt đo đọc hai trang 20 mục của một trong ba ca bài chính chủ, bảng tin hoặc tìm kiếm. Ba cửa sổ liên tiếp chạy 9 hành trình/s, mỗi cửa sổ yêu cầu ít nhất 40 lượt thành công cho từng ca. Đây là phép đo Core API. Nghiệm thu UC08 trên Mobile ở 200 phiên và UC04 từ lúc bấm Lưu vẫn cần môi trường được duyệt.

Job `latency` ghi trung vị của ba p95 cho từng ca và operation vào GitHub Actions Summary. Workflow xét tối đa tám run xanh gần nhất của cùng nhánh push hoặc nhánh đích PR. Chỉ so sánh với artifact có cùng mã bộ đo và cấu hình Compose, Node, loại runner và đủ mẫu. Cần ít nhất ba run phù hợp; khi thiếu, Summary ghi số run sẵn có. Tín hiệu cảnh báo xuất hiện khi p95 đại diện của run hiện tại vượt giá trị cao nhất trong baseline cộng phần đệm lớn hơn giữa 5 ms và 25% trung vị baseline. Cảnh báo hỗ trợ điều tra hồi quy. Điều kiện bắt buộc của CI vẫn dựa trên số mẫu và tính đúng của hành trình.

## Đọc kết quả

- Tải là số **hành trình bắt đầu mỗi giây**, với thứ tự case và trọng số xác định trong `workloads.mjs`. Từ số hành trình và số lần gọi mỗi operation có thể suy ra RPS dự kiến, riêng polling có số lần gọi phụ thuộc tốc độ Worker. Đây là tải thăm dò trên dữ liệu nhỏ, chưa có số liệu nhu cầu để chọn tải đại diện.
- Mỗi profile provision fixture riêng rồi chạy smoke từng hành trình. Lượt smoke nằm trong CSV và được loại khỏi gate, các lượt load đi theo pha lúc bắt đầu và chờ mọi lượt đang chạy trước khi kết luận. Thời gian HTTP gồm gửi request, đọc hết body và kiểm dữ liệu. Email lấy mốc từ lúc gửi yêu cầu đến lúc thấy thư trong Mailpit, kiểm mỗi 250 ms. Ảnh lấy mốc từ confirm đến khi nhận trạng thái tương ứng, poll 250 ms. Mỗi HTTP có timeout 5 s, cửa sổ đợi thư và trạng thái ảnh 15 s. Thời gian chạy toàn hành trình UC03, UC04 có avatar và UC20 bao gồm provision tài khoản riêng, chỉ số từng operation và outcome được tách riêng.
- Mỗi pha yêu cầu bắt đầu ≥95% lượt dự kiến, ≥3 lượt thành công mỗi case theo mặc định, đủ tín hiệu bắt buộc, không lỗi hành trình. Một lỗi hoặc thiếu mẫu đều làm CI đỏ và có mã kết quả riêng. Lỗi tính theo số lượt lỗi / số lượt bắt đầu, gồm trạng thái bất ngờ, sai dữ liệu, lỗi mạng và timeout. Phân vị p50/p95/p99 dùng thứ hạng gần nhất trên mẫu thành công. RPS API tính từ số lần gọi Core chia thời gian quan sát, gồm hết cửa sổ phát tải và thời gian chờ các lượt đang chạy. Khi dừng áp lực sớm, dùng thời gian thực tế đến khi lượt cuối hoàn tất. Báo số lượt bỏ vì giới hạn đồng thời/trễ scheduler và p95 trễ scheduler.
- Spike/stress/soak/breakpoint dùng trần 24 lượt/s và 24 hành trình đang chạy. Dừng phát tải khi cửa sổ 5 s gần nhất có ≥10 lượt hoàn tất và ≥20% lỗi. Giữ dữ liệu các lượt đang chạy và chạy pha phục hồi nếu profile có pha đó. Ngưỡng dừng là giới hạn vận hành cho stack CI.
- Báo cáo đo thư đến và trạng thái ảnh quan sát được để phát hiện việc chưa hoàn tất ở biên API. Độ sâu hàng đợi, retry, DEAD, CPU/RAM và DB pool cần telemetry riêng của stack. Trình kiểm thử hộp đen chưa có các tín hiệu đó. Kết quả cũng chưa bao gồm thời gian Mobile, chuyển hệ điều hành/mạng xã hội, UC21 Matching hay UC08 lịch sử tương tác thuộc Sprint 2.

## Chạy lại và lấy artifact

Workflow [Core API performance](../../../.github/workflows/performance-core-api.yml) chạy các job độc lập `uc`, `cluster` (gồm ca 5 ảnh), `sprint`, `latency` và `spike` cho PR/push thay đổi trong phạm vi. Chọn `latency`, `contract`, `photos`, `spike`, `soak`, `stress` hoặc `breakpoint` với `workflow_dispatch` khi workflow có trên nhánh mặc định. CI lưu SHA ảnh container và mã phiên bản, lệnh, `samples.csv`, `summary.json`, `report.html` và trạng thái container kể cả khi smoke/pha tải thất bại. Báo cáo chỉ lưu tên operation, số đo và mã lỗi đã chọn. Runner hỗ trợ Node 22 và HTTPS cục bộ.

Chạy trên checkout riêng với các cổng Compose local còn trống.

```sh
export COMPOSE_FILE=compose.yaml:compose.core.yaml
export COMPOSE_PROJECT_NAME="lf-perf-local-$$"
export LF_IDENTITY_OUTBOX_KEY="$(openssl rand -hex 32)"
sh infra/nginx/generate-local-tls.sh
export NODE_EXTRA_CA_CERTS="$PWD/.local/tls/gateway-ca.crt"
export LF_TEST_REVISION="$(git rev-parse HEAD)"
docker compose up -d --build --wait --wait-timeout 150 core worker media-edge
docker compose up -d --no-deps --wait --wait-timeout 90 nginx
node tests/performance/core-api-sprint-1/run.mjs sprint ".local/performance/$LF_TEST_REVISION/$COMPOSE_PROJECT_NAME"
docker compose down --volumes --remove-orphans
```


## Báo cáo performance trong staging CI

Workflow `Staging` trên `staging/sprint-1` chạy năm suite `uc`, `cluster`,
`sprint`, `latency` và `spike` song song trên các stack Compose riêng. Các
job performance thu số đo Core API và Worker. Kết quả có trong Actions Summary
và artifact, độc lập với bước ghi nhận staging. Suite `latency` lưu số đo của
từng cửa sổ để đọc thủ công.

1. Mở run `Staging`, chọn job `Performance report / <suite>` và tải artifact
   `staging-performance-<suite>-<sha>-<attempt>` từ Actions Summary.
2. Giải nén artifact rồi mở `index.html`. Chọn profile và case để xem biểu
   đồ độ trễ từng lượt, phân vị theo operation, smoke, mã lỗi và tải theo pha.
3. Dùng CSV riêng của case để phân tích sâu hơn. Dữ liệu gốc theo profile vẫn
   nằm trong `raw/`. Khi stack không khởi động, mục lục ghi bước lỗi và dẫn
   người đọc về log của job. Khi một case chưa có mẫu tải, trang case ghi
   trạng thái smoke và phần bằng chứng có sẵn.

Cùng một case có thể xuất hiện ở nhiều profile với hỗn hợp tải khác nhau.
So sánh các pha có điều kiện tương đương và đọc số mẫu cùng p95. Chỉ số tải
trong trang case được tính trên cả profile. Artifact được giữ 14 ngày.
