# Kế hoạch hoàn thiện Core API và QA · Sprint 1

Ngày lập 02/12/2026. Phạm vi bàn giao Core gồm **UC01–08, UC11 và UC12**. Kế hoạch kết thúc khi có một SHA Core đã hợp nhất, kèm kết quả kiểm thử và hợp đồng bàn giao cho Worker và stack tích hợp. Các mục dưới đây là việc cần làm, trừ phần ghi rõ kết quả đã có.

## 1. Bắt đầu trên nhánh của bạn

**Chỉ dẫn cho agent thực thi.** Làm trên checkout của người phụ trách UC07. Trước khi sửa, ghi nhánh, SHA, thay đổi chưa commit và migration hiện có. Dùng quy tắc nghiệp vụ ở mục 2 làm tiêu chí cho các file dùng chung. Giữ từng nhóm thay đổi có thể review và báo trạng thái thật của từng test.

### Đợt A · Hoàn thiện UC07 trên nhánh hiện tại

- [ ] Từ Core có UC05/06, xem route, schema, transaction và test hiện có. Hoàn thiện UC07 trong commit riêng theo tiêu chí mục 2. Chạy unit, contract và publish/permission regression có sẵn trên checkout. Kiểm các operation đọc công khai dùng chung nếu phần UC05/07 làm thay đổi chúng.
- [ ] Tiến hành đợt A dù checkout chưa có UC11/12. Giữ nguyên ownership của hai UC đó. Các ca riêng `core-uc11.mjs` và `core-uc12.mjs` chờ đợt B. Dùng fixture kiểm API dùng chung cho ca quyền đọc và công khai. Báo từng ca là đã qua, lỗi hay chờ đầu vào.
- [ ] Đăng SHA UC07 và kết quả lên PR UC07 của bạn. Ghi rõ phần sửa sau xuất bản và khóa từ claim đầu tiên đã triển khai tới đâu. Nếu còn thiếu fixture hoặc phụ thuộc nghiệp vụ, mô tả chính xác phần nào cần hoàn thiện.

### Đợt B · Nhập UC11/12 và thiết kế tài liệu

- [ ] Lấy UC11/12 từ nhánh bàn giao `origin/codex/sprint-1-uc11-12-handoff`. Nhánh này chứa UC11 `f894e266` và UC12 `5d5d4fb2`, cùng kế hoạch này. Trên một nhánh tích hợp sạch đã chứa UC05/06 và commit UC07 đã review, chạy:

  ```sh
  git fetch origin
  git log -3 --oneline origin/codex/sprint-1-uc11-12-handoff
  git merge --no-commit --no-ff origin/codex/sprint-1-uc11-12-handoff
  ```

  Ghi SHA hai đầu vào PR. Nhánh bàn giao dùng để lấy các commit UC11/12. Giải quyết conflict và xác nhận các hành vi dùng chung trong PR tích hợp vào `implementation/core-api`.
- [ ] **Dùng thiết kế `docs/use-cases` từ workspace của người gửi làm baseline.** Người gửi sẽ bàn giao riêng các thay đổi trong cây `detail/<uc-id>/` và dẫn chiếu liên quan chưa nằm trong Git. Khi nhận, đưa story/spec/UI UC05/07 vào cùng bố cục, giữ nội dung thiết kế mới đã có, và cập nhật link ở scope, nghiệm thu, API và README. Xem lại link ảnh, anchor và đường dẫn tới `runs/`. Giữ `runs/` làm snapshot lịch sử. Trong lúc chờ bộ tài liệu, dùng yêu cầu ghi trong kế hoạch này và OpenAPI hiện hành để làm UC07.
- [ ] Đưa các thay đổi QA đã chuẩn bị ở workspace người gửi vào PR tích hợp hoặc tái tạo theo mục 4 nếu chưa nhận được chúng. Sau đó chạy bộ đầy đủ ở mục 3–4 trên cùng SHA.

**Kết quả cần có:** SHA UC07 có thể review độc lập, tiếp theo là một PR Core tích hợp có đủ source SHA, tài liệu local đã nhập và bằng chứng QA trên một SHA.

## 2. Giải quyết conflict và chốt hợp đồng

- [ ] Review theo cụm **publish và quyền đọc** (UC05–08), **feed và tìm kiếm** (UC11–12), và **tài khoản và hồ sơ** (UC01–04, hồi quy). Lần mô phỏng merge hai đầu Core hiện tại báo conflict ở `App.tsx`, `RegistrationFlow.tsx`, `packages/public-feed/index.ts`, `v1-notes.md`, `acceptance-tests.md` và `scope.md`. Xem lại danh sách sau khi có commit UC07. Soát cả route, schema và migration Git tự ghép được.
- [ ] **Khi giải conflict, giữ chính sách Lost theo thiết kế local.** [Ca nghiệm thu local UC11](acceptance-tests.md#uc11--bảng-tin) yêu cầu API công khai dùng chung trả Lost đủ điều kiện với `type=lost`, trả cả Lost và Found đủ điều kiện khi bỏ `type`, và chỉ trả Found khi dùng `type=found`. UC11 và UC12 luôn gửi `type=found` trên mọi trang. Giữ hành vi này trong acceptance tests và OpenAPI. Chuyển spec UC05 về cấu trúc local rồi cập nhật phần mô tả đọc công khai, cũng như sửa các assertion trên đầu UC05 đang mong `type=lost` trả rỗng.
- [ ] **Hoàn thiện đường đọc Lost trước khi merge.** Spec và migration `010_lost_post_privacy.sql` tại `87508c37` giới hạn đường đọc công khai ở Found. Đối chiếu từng điểm với thiết kế local gồm chính sách PostgreSQL, view ảnh, truy vấn feed/chi tiết, schema và client types. Sửa cùng luồng tạo bản công khai từ UC05 để chỉ các bài đã xuất bản `open` + `visible` và đủ điều kiện đọc mới xuất hiện. Bản nháp, ảnh gốc, URL xem trước, dữ liệu GEO riêng và nội dung chưa được xử lý giữ quyền riêng. Kiểm cả bài Lost lịch sử. Nếu dữ liệu cũ thiếu bản công khai đạt yêu cầu, bổ sung cách xử lý dữ liệu trước khi bật quyền đọc cho các bài đó. Dùng migration kế tiếp nếu `010` đã chạy ở môi trường nhóm dự định giữ lại.
- [ ] **Chốt phạm vi UC07.** Story UC07 của nhóm tại `docs/use-cases/detail/uc-07/uc-07-story.md` yêu cầu 1–3 câu dài 10–200 ký tự, không lưu đáp án đúng, không lộ câu hỏi trên bề mặt công khai và khóa sửa sau claim đầu tiên. Đối chiếu commit mới với `setDraftVerificationQuestions`, `replacePostVerificationQuestions` và quyền đọc `getPostVerificationQuestions` trong [hợp đồng bài đăng](../api/core/v1/paths/posts.yaml). Nếu sửa sau xuất bản và khóa sau claim thuộc Sprint 1, kiểm bằng fixture claim với cùng rule mà route dùng và kiểm giao dịch khi trạng thái đổi đồng thời. Nếu nhóm chỉ giao phần nháp, ghi rõ tiêu chí còn lại và issue liên kết trong spec và PR. `getClaimQuestions` và gợi ý UC25 chỉ được đưa vào phạm vi theo quyết định bàn giao.
- [ ] Sửa lỗi `else` thiếu `if` tại `PublicPost.properties.custody` trên đầu UC05 và kiểm quyết định `PublicPost` vừa chốt. Baseline đã xác nhận gỡ đoạn `else` thừa khỏi bundle thử nghiệm cho phép Ajv biên dịch. Chạy lại validator với response thật và kiểm cả trường hợp lỗi hợp đồng. Dùng [OpenAPI v1](../api/core/v1/openapi.yaml) cùng [ghi chú v1](../api/core/v1-notes.md) làm nguồn sinh lại client types. Sinh lại các package bị ảnh hưởng, rồi chạy `npm run check:clients` sau khi `npm ci` ở gốc repo.
- [ ] Kiểm `GET /api/v1/posts` với client cũ, bộ lọc hiện tại và shape mới. Với UC11/12, mọi trang giữ `type=found`, cùng bộ lọc, cùng thứ tự phân trang. Kiểm sự tương thích của query và kiểu phản hồi mà client đang dùng sau khi chốt chính sách Lost.

**Kết quả cần có:** spec, schema, test và implementation cùng áp dụng quy tắc đọc Lost theo thiết kế local và cùng ghi rõ phần UC07 được bàn giao.

## 3. Test theo loại, công cụ và phạm vi

### Unit và component · chạy trên mỗi PR

- [ ] Dùng **Node 22 và `node:test`** theo `tests/*.test.mjs`. Fastify `inject` với phụ thuộc giả lập dùng cho kiểm route nhanh. Chạy `npm ci --prefix apps/core` và `npm run test:qa:fast`. Nếu checkout chưa có script QA, dùng lệnh tương đương `npm run build --prefix apps/core && node --test tests/*.test.mjs`, rồi khai báo script này trong `package.json` khi tạo job CI. Bộ nhanh không khởi động Compose.
- [ ] Tái dùng test GEO, chính sách nháp và xử lý ảnh đã có. Bổ sung các nhánh rủi ro đang thiếu sau khi đọc diff UC07 (đợt A) và UC11/12 (đợt B), ưu tiên biên số lượng/độ dài câu hỏi, cận ngày, ràng buộc cursor và kiểm quyền ghép với trạng thái. Kiểm logic thuần ở unit. Kiểm điều kiện phụ thuộc giao dịch ở integration. Dùng coverage để tìm nhánh quan trọng còn bỏ sót. Nếu cần báo cáo CI, dùng reporter JUnit XML của runner Node.

### Contract · lint toàn bộ, chạy runtime trên operation đã bàn giao

- [ ] Dùng **Redocly** để lint và bundle OpenAPI. Job PR có thể dùng build `mock` hiện có. Dùng **Ajv** và [`core-feed.sh`](../../tests/core-feed.sh) để kiểm `listPublicPosts` trên Core qua HTTPS. Tái dùng validator hiện có, mở rộng từ response feed `200` sang các response đại diện của `listPublicPosts`, `setDraftVerificationQuestions`, `publishPostDraft` và `listMyPosts` theo phạm vi. Kiểm status, `Content-Type`, schema response và header có yêu cầu như `Cache-Control` hoặc `Location`. Thêm ca lỗi có fixture rõ ràng, ví dụ cursor sai phạm vi.
- [ ] Kiểm thêm schema mới của UC07 trên route thực đã giao. Lint spec và mock giúp phát hiện lỗi đặc tả sớm. Kết quả runtime cần lấy từ Core thật. Có thể dùng Schemathesis để mở rộng kiểm conformance theo `operationId` sau khi đã có fixture và phiên test ổn định. Đợt Core này dùng Redocly và Ajv làm đường chạy chính.

### Integration, migration và hồi quy · chạy trên stack Core riêng

Trong đợt A, chạy các script có trên checkout và các ca UC07 mới. Các script UC11/12 và ca xuyên cụm đầy đủ được chạy trên SHA tích hợp của đợt B.

- [ ] Dùng **Node HTTP scripts, Docker Compose, PostgreSQL, Nginx HTTPS, Mailpit, Worker và object store**. Chuẩn bị dữ liệu tổng hợp có tác giả, người dùng khác và khách. Dùng một DB riêng mỗi run. Chạy tuần tự các script chia sẻ fixture ở vòng đầu. Nếu cần trình diễn bằng Postman, dùng collection nhỏ và có thể chạy Newman cho collection v2.1. Giữ script Node hiện có làm nguồn assertion chính.
- [ ] Chạy migration trên **DB trống**, **DB ở 009** và cả **DB đã áp dụng 010** nếu nhóm có môi trường cần giữ. Nâng lên schema bàn giao và seed bài Lost/Found lịch sử cùng upload Lost có source đang chờ xử lý. Kiểm quyền đọc qua Core và vai trò DB, dữ liệu tác giả, trạng thái ảnh tiếp tục xử lý và khởi động lại với cùng schema. Nếu UC07 thêm migration, kiểm tiếp lên phiên bản mới và giữ dữ liệu câu hỏi cũ.
- [ ] **UC01–04 · `core-identity.mjs`, `core-profile.mjs`.** Đăng ký, xác thực, cấp/thu hồi phiên, reset, đổi hồ sơ và ảnh. Kiểm token đã dùng/hết hạn, phiên cũ sau reset hoặc đổi mật khẩu theo chính sách, email gửi đúng luồng và quyền sở hữu avatar/hồ sơ.
- [ ] **UC05–07 · `core-found-post.mjs` và các ca UC07 bổ sung.** Giữ các ca Lost từ đầu UC05 và Found từ Core local. Kiểm quyền riêng tư, GEO, ảnh qua trạng thái Worker, số lượng/độ dài câu hỏi, hiển thị công khai theo thiết kế, hai lần publish đồng thời, và một bài cùng một sự kiện outbox cho revision thành công. Kiểm sửa và khóa câu hỏi trên phạm vi UC07 đã chốt.
- [ ] **UC08 · `core-my-posts.mjs` và các ca GEO liên quan.** Kiểm dữ liệu chính chủ, quyền đọc vị trí riêng, bộ đếm/lịch sử theo fixture, thứ tự và cursor, phân trang với ít nhất 1.000 bài của một tác giả. Kiểm quyền người dùng khác cả ở danh sách và chi tiết.
- [ ] **UC11–12 · `core-feed.sh`, `core-uc11.mjs`, `core-uc12.mjs`.** Kiểm Found `open` + `visible`, kết quả khách và thành viên, `occurredAt`, từ khóa, GEO công khai, phân trang ổn định và cursor sai bộ lọc. Giữ ca local cho `type=lost` và truy vấn bỏ `type`. Kiểm bài đóng, ẩn hoặc gỡ bị loại và phản hồi/log không lộ dữ liệu riêng.
- [ ] **Ca xuyên UC05–08, UC11–12.** Một tác giả đăng bài Lost và một bài Found. Dùng ngay ID do `publishPostDraft` trả về cho các bước tiếp theo. Tác giả thấy cả hai qua UC08. Khách thấy bản công khai của Lost đủ điều kiện khi gọi `type=lost` hoặc bỏ `type`. Bảng tin/tìm kiếm UC11–12 chỉ trả Found. Kiểm chi tiết và ảnh công khai theo hợp đồng, và dùng giá trị mẫu riêng để chứng minh response không lộ tọa độ, URL riêng hoặc nội dung gốc.

### Security · assertion về quyền và quét mã

- [ ] Kiểm quyền theo tài nguyên bằng ba vai trò tác giả, người dùng khác và khách. Ưu tiên phiên thu hồi, draft/ảnh riêng, tọa độ, ghi chú riêng, câu hỏi và các trường nhạy cảm trong response/log. Chặn merge nếu các ca phân quyền hoặc dữ liệu riêng đã ổn định bị lỗi.
- [ ] Dùng **Semgrep** cho thay đổi Core. Giai đoạn đầu lưu report và phân loại finding. Chặn lỗi nghiêm trọng mới đã xác nhận theo quy tắc được nhóm chốt. Dùng **ZAP passive** quan sát lưu lượng của luồng HTTPS trên stack kiểm thử, chạy theo yêu cầu hoặc trước bàn giao tích hợp. Ghi phạm vi route và vai trò đã đi qua.

### Performance · baseline Core, nghiệm thu riêng theo điểm đo

- [ ] Tái dùng [baseline Identity](../../tests/performance/identity-local/test-plan.md) làm mốc tải thấp. Ưu tiên thêm workload đọc cho `listPublicPosts` (UC11/12) và `listMyPosts` (UC08). Với UC05/06, đo riêng thời gian HTTP publish và chặng upload đến `ready`. Dùng **k6** khi cần profile tải lặp lại, có thể giữ Locust nếu nhóm đã thống nhất và có runner chung.
- [ ] Ghi **p95, throughput thành công, tỷ lệ lỗi ngoài kỳ vọng và mức bão hòa tài nguyên**. Kèm SHA, cấu hình stack, dữ liệu, thời gian warm-up, cửa sổ đo và tải tạo ra. Baseline Core báo riêng với ngưỡng trên Mobile của UC04/08. Chỉ đối chiếu ngưỡng ở đúng môi trường, điểm đo và tải đã chốt.
- [ ] Nếu môn học yêu cầu đủ năm profile, dùng chung một workload đã kiểm và lần lượt chạy load, stress, soak, spike, breakpoint. Giữ kết quả ở workflow chạy theo yêu cầu hoặc môi trường đo riêng. Bộ tải nặng nằm ngoài check chặn PR thông thường.

## 4. Trình tự chạy và đưa lên GitHub Actions

1. **Trên nhánh UC07, rồi lặp lại trong worktree Core đã nhập.** Chạy bộ nhanh. Sau đó bật hai tệp Compose theo [hướng dẫn Core](../../README.md#chạy-uc-01-với-gateway-và-hộp-thư-local), đặt `COMPOSE_FILE=compose.yaml:compose.core.yaml` và một `COMPOSE_PROJECT_NAME` riêng để các script truy cập đúng DB. Sinh khóa outbox dùng chung cho Core/Worker và dùng CA của gateway. Chạy `core-feed.sh` trước, rồi `core-identity.mjs`, `core-profile.mjs`, `core-found-post.mjs`, `core-my-posts.mjs`, `core-uc11.mjs`, `core-uc12.mjs` và ca xuyên cụm khi đã tới đợt B. Chạy ca nâng cấp DB trên stack riêng. Nếu đổi cổng, cấu hình đồng bộ URL gateway, Mailpit và media theo các biến các script sử dụng.
2. **Trên PR vào `implementation/core-api`.** Đưa `QA fast` lên ngay. Thêm job **Core API integration** vào workflow Core trong PR này, tái dùng cách dựng stack của job `core-integrated` trên nhánh infrastructure. Job lint/bundle OpenAPI, kiểm DB trống và chạy smoke contract/feed, identity, profile, publish/questions, bài chính chủ, feed/search qua một stack. Giữ bộ media fixture cũ ở bước hoặc job riêng nếu nó đổi cấu hình Core. Đưa ca xuyên cụm vào job khi đã chạy lặp ổn định. Hai check nhanh và tích hợp có thể được đặt bắt buộc khi đã ổn định. Cách này cho Core bằng chứng CI trước khi ghép infrastructure.
3. **Theo yêu cầu hoặc trước bàn giao.** Chạy migration nâng cấp, hồi quy dài nếu vượt ngân sách PR, ZAP passive và baseline tải. Ca nâng cấp từ **009** và từ **010** nếu đã có môi trường cần giữ phải có kết quả trên SHA bàn giao Core. Tự động hóa ca nâng cấp thành check riêng khi fixture ổn định, đặc biệt cho PR có thay đổi DB. Trên infrastructure, tái dùng lệnh/job Core hoặc gọi workflow dùng chung để xác minh cấu hình đích. Giữ bài kiểm riêng cho gateway, Android và môi trường ở đó.
4. **Lưu bằng chứng.** PR ghi SHA, phiên bản hợp đồng, operation/SCN, lệnh hoặc link GitHub run và trạng thái `pass`, `fail` hoặc `chưa chạy`. Job in log khi fail, lưu báo cáo đã lọc dữ liệu nhạy cảm và dọn đúng project Compose và volume test sau run. Khi sửa lỗi, gắn test hồi quy vào cùng PR. Mọi check bắt buộc cần trả trạng thái trên các PR nhắm vào nhánh Core.

### Baseline đã có và phần còn phải chạy lại

- Core local `5d5d4fb2` qua 10/10 ca nhanh trên Linux Node 22. Core local qua Ajv cho feed và các ca HTTPS UC01–04, UC06, UC08, UC11 và UC12.
- Core remote `87508c37` qua ca HTTPS UC05 và UC06 khi chạy riêng. Feed trả `200`; kiểm contract ở đầu commit này dừng tại lỗi Ajv đã nêu.
- Các kết quả trên áp dụng cho từng đầu nhánh trước merge. Cần chạy trên cùng một SHA tích hợp có UC07, UC11/12, quyết định quyền Lost và tài liệu local. Kết quả CI cần được ghi riêng khi workflow đã chạy trên GitHub.

## 5. Điều kiện bàn giao sang Worker và tích hợp

- [ ] PR Core có SHA duy nhất để bàn giao. Tài liệu chuẩn nằm theo thiết kế local của `docs/use-cases`, link và ánh xạ UC → tiêu chí → `operationId` → test đã cập nhật. Quyền đọc Lost và phạm vi UC07 đã được review và ghi trong PR.
- [ ] Unit, contract và integration thiết yếu xanh trên SHA bàn giao. DB trống và đường nâng cấp đã kiểm. Ca xuyên cụm có kết quả trên cùng revision. Lỗi ảnh hưởng quyền, schema hoặc giao dịch publish đã xử lý. Ghi rõ phần PERF, SEC hoặc UI cần đo trên bản tích hợp.
- [ ] Chạy **Worker Core hiện có** trong QA tích hợp. [Worker](../../apps/core/src/worker.ts) xử lý email xác thực/reset, email đổi mật khẩu, avatar và ảnh nháp Lost/Found. Script UC08 và UC12 tạo tài khoản xác thực qua Mailpit, nên cần Worker dù bản thân route đọc chạy đồng bộ. Các ca unit, lint và SAST chạy riêng.
- [ ] Với **Worker triển khai tiếp sau Core**, bàn giao hành vi ghi `post_match_outbox` cùng transaction khi publish, cùng mã bài và revision. Test Core kiểm một sự kiện khi publish thành công, không có sự kiện khi rollback, và thao tác lặp không tạo sự kiện thứ hai cho cùng lần xuất bản. Việc nhận, thử lại và xử lý kết quả Matching thuộc đợt Worker. Đợt đó dùng cùng SHA Core/hợp đồng để kiểm nhận sự kiện và kết quả về trễ theo revision.
- [ ] Sau khi đạt các điều kiện trên, dùng SHA Core bàn giao cho đợt nối các phần. Kiểm lại luồng qua gateway của môi trường đích, Android deep link và ảnh, cùng đầu nối Worker. Bản nghiệm thu chung lấy SHA sau tích hợp và kết quả chạy trên cấu hình chung.
