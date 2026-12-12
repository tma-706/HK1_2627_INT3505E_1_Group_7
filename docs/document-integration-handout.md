# Tích hợp OCR, che ảnh và đối sánh giấy tờ — hướng dẫn chạy thử

Tài liệu cho nhánh `feature/redaction-integration`, nền từ `staging/sprint-2`. Mã nằm trong `G:\SOA-group-repo`. Service gốc ở `G:\redaction-service` được giữ nguyên; bản tích hợp là bản copy trong monorepo.

## 1. Những gì đã triển khai

- Chọn category khi soạn cả bài Lost và Found.
- Giấy tờ/thẻ đi qua OCR và đối sánh RapidFuzz. Các category đồ vật còn lại đăng bình thường, nhánh đối sánh SigLIP2 đang tắt.
- Lost có thể chỉ có text và thông tin giấy tờ do người đăng nhập. Found vẫn phải có ảnh, câu hỏi xác minh và duyệt văn bản theo luồng cũ.
- Bấm **Lưu ảnh để che và xem trước**, sau đó **Che ảnh**. Việc lưu ảnh không đăng bài.
- OCR, che mã số/địa chỉ/QR và khuôn mặt theo policy hiện có. Họ tên và ngày sinh được giữ theo cấu hình hiện tại.
- Xem preview, kiểm tra kỹ rồi bấm **Đã kiểm tra, dùng ảnh đã che**. Backend kiểm lại approval khi đăng, không chỉ dựa vào nút trên Mobile.
- Khi đăng Lost hoặc Found, Core ghi outbox cùng transaction. Worker xử lý nền và cập nhật gợi ý. Chủ bài Lost xem tối đa 10 ứng viên trong **Bài viết của tôi → chi tiết bài mất → Gợi ý bài nhặt**.
- OCR gốc, mã số và hồ sơ matching được giữ ở phía server; API gợi ý chỉ trả điểm, mức bằng chứng và tên các trường trùng/khác.

Không có model LLM, RAG, vector database hoặc huấn luyện mới trong nhánh OCR này. RapidFuzz so sánh chuỗi sau bước lấy field bằng rule; các model OCR đã có sẵn chạy CPU.

## 2. Kiến trúc và ranh giới trách nhiệm

```mermaid
flowchart LR
    Mobile[Android app] -->|HTTPS REST| Core[Core TypeScript]
    Core -->|draft, job, approval, post, outbox| DB[(PostgreSQL)]
    Worker[Worker TypeScript] -->|lease / poll| DB
    Worker -->|ảnh nguồn riêng| OCR[Python redaction API]
    OCR -->|OCR riêng + ảnh đã che| Worker
    Worker -->|rendition WebP| Storage[(Private object storage)]
    Worker -->|profile / ranking request| Matching[Python RapidFuzz API]
    Matching -->|điểm + bằng chứng| Worker
    Core -->|signed preview / ảnh bài đã đăng| Storage
```

| Thành phần | Sở hữu công việc gì? | Không sở hữu gì? |
| --- | --- | --- |
| Core | Session, quyền tác giả, draft, category, approval, publication, API gợi ý | Không chạy model OCR trong request đăng bài |
| Document worker | Lease job, đọc đúng phiên bản ảnh, gọi OCR, lưu kết quả riêng và rendition | Không tự quyết định người đăng đã duyệt ảnh |
| Matching worker | Đọc sự kiện bài mới, dựng profile, phân trang ứng viên, lưu kết quả | Không gửi ghi chú riêng hoặc đáp án xác minh sang matcher |
| Redaction API | Load model một lần, OCR, grouping theo tài liệu, policy che ảnh | Không kết nối DB và không biết session/tài khoản |
| Matching API | Chuẩn hóa field, so chuỗi, tính điểm, xếp hạng | Không lưu DB, không đọc ảnh và không dùng mã để tự xác nhận chủ sở hữu |
| Mobile | Soạn bài, chọn category, preview, xác nhận, xem gợi ý | Không truy cập trực tiếp Python API hoặc OCR gốc |

Đây là **Core được tách module**, cộng với **hai service Python độc lập**. Các module Core dùng adapter trong `documents/providers.ts` để gọi service. Thay triển khai OCR/matcher mà giữ hợp đồng thì không cần sửa nghiệp vụ Posts.

Chưa thêm RabbitMQ/Kafka. PostgreSQL outbox và job table là hàng đợi bền vững của lần tích hợp này. Các worker nhận lease bằng `FOR UPDATE SKIP LOCKED`, retry có giới hạn; OCR, matching và tác vụ avatar/email chạy ở các vòng riêng.

## 3. Các file nên đọc trước

| File/thư mục | Vai trò |
| --- | --- |
| `packages/post-rules/item-categories.ts` | Catalog category, lựa chọn strategy, giới hạn và validation DocumentDetails |
| `apps/core/src/modules/catalog/routes.ts` | `GET /api/v1/item-categories` |
| `apps/core/src/modules/documents/routes.ts` | Tạo job che ảnh và xác nhận preview |
| `apps/core/src/modules/documents/reviews.ts` | Actor RLS, DTO preview an toàn, kiểm approval đúng nguồn/policy |
| `apps/core/src/modules/documents/providers.ts` | HTTP adapter nội bộ, bearer token, timeout, kiểm tra response |
| `apps/core/src/modules/documents/worker.ts` | Xử lý job OCR, lưu OCR JSONB riêng và ảnh đã che |
| `apps/core/src/modules/documents/background.ts` | Khởi chạy các vòng xử lý riêng |
| `apps/core/src/modules/matching/worker.ts` | Nhận outbox của cả Lost/Found, build profile, rank theo batch ứng viên |
| `apps/core/src/modules/matching/routes.ts` | API top 10 chỉ chủ bài Lost đọc được |
| `apps/core/src/modules/posts/publish-post.ts` | Chặn giấy tờ chưa duyệt, ghi đúng rendition đã che vào bài đăng |
| `apps/redaction-service/redaction_service/api.py` | REST API OCR nội bộ |
| `apps/redaction-service/redaction_service/pipeline.py` | Pipeline OCR chạy lại được, không ghi file từ HTTP request |
| `apps/redaction-service/redaction_service/projection.py` | Định vị vùng che; đã bổ sung che cả detection của field địa chỉ để tránh hở mép word box |
| `apps/matching-service/matching_service/profiles.py` | Lấy field và giữ từng tài liệu độc lập |
| `apps/matching-service/matching_service/scoring.py` | Trọng số, mâu thuẫn và mức bằng chứng |
| `apps/mobile/src/features/posts/DocumentFields.tsx` | Chọn category, nhập thông tin giấy tờ riêng |
| `apps/mobile/src/features/posts/DocumentPhotoReview.tsx` | Gửi job, polling, hiển thị ảnh che, duyệt preview |
| `apps/mobile/src/features/posts/DocumentMatchSuggestions.tsx` | Hiển thị gợi ý, giải thích field và mở bài Found |
| `db/migrations/022_document_processing_matching.sql` | Migration bổ sung, bảng riêng và RLS |
| `docs/api/core/v1/paths/documents.yaml` | Hợp đồng các endpoint mới |
| `compose.documents.yaml` | Python service và cấu hình kết nối cho Core/Worker |
| `infra/start-document-demo.ps1` | Khởi động stack demo qua Wi-Fi, sinh TLS và khóa local |
| `infra/build-document-apk.ps1` | Prebuild và xuất APK Integration |

## 4. Dữ liệu đi qua hệ thống như thế nào?

### Thông tin người đăng chủ động cung cấp

Draft nhận thêm `documentDetails`. Ví dụ bài Lost không có ảnh:

```json
{
  "type": "lost",
  "title": "Mất thẻ sinh viên",
  "description": "Mình tìm thẻ sinh viên của Nguyễn Văn An, lớp IT2.",
  "categoryId": "student_card",
  "documentDetails": {
    "holderName": "Nguyễn Văn An",
    "classCode": "IT2"
  },
  "occurredAt": "2026-12-11T02:00:00Z",
  "location": {
    "kind": "circle",
    "center": { "latitude": 21.038, "longitude": 105.782 },
    "radiusM": 30
  }
}
```

Vị trí ví dụ vẫn phải nằm trong phạm vi GEO được Core cho phép. Người dùng chọn vị trí trên bản đồ của app.

Các field tùy chọn: `holderName`, `schoolName`, `classCode`, `birthYear`, `dateOfBirth` (ISO `YYYY-MM-DD`), `academicYear`, `documentNumber`, `issuer`, `text`. Chỉ nhập thông tin biết chắc. Trường chưa biết được bỏ qua, không điền dữ liệu suy đoán.

`documentDetails` chỉ được trả trong bản nháp riêng. Nó không được thêm vào response bài công khai. `privateNote` của Found vẫn là ghi chú riêng và không được dùng làm input matching.

### Bảng mới

| Bảng | Dữ liệu |
| --- | --- |
| `document_processing_jobs` | ID upload, phiên bản nguồn/policy, trạng thái, lease/retry, key ảnh che, OCR JSONB riêng, cảnh báo |
| `document_post_profiles` | Profile riêng của bài đã đăng, revision, category, state |
| `document_match_suggestions` | Cặp Lost–Found, điểm, mức bằng chứng, tên field trùng/khác, version matcher |
| `post_match_outbox` | Giữ bảng cũ, bổ sung trạng thái giao việc, lease và retry |

`post_drafts` có thêm `document_details`. Migration là bổ sung mới, không sửa migration cũ.

Core đặt `app.document_actor` theo session trong transaction; RLS giới hạn profile/job theo chủ sở hữu, gợi ý theo tác giả Lost. Worker dùng role riêng và các view phục vụ xử lý nền. View không chứa ghi chú riêng, mật khẩu hoặc câu trả lời xác minh.

### Trạng thái che ảnh

```text
chưa có job → queued → processing → needsReview → approved
                              ↘ blocked
                              ↘ retry / failed
```

- `needsReview`: đã có ảnh che nhưng người đăng chưa xác nhận.
- `approved`: người đăng đã kiểm tra đúng job của đúng source version và policy.
- `blocked`: có lỗi quan trọng như OCR rỗng, vùng nhạy cảm chưa định vị được hoặc grouping tài liệu không rõ. Chụp/chọn lại ảnh rõ hơn; không có nút bỏ qua để đăng ảnh đó.
- `failed`: lỗi vận hành sau các lần thử; người đăng có thể bấm Che ảnh để thử lại job.

Trạng thái upload `ready` chỉ xác nhận chuẩn hóa ảnh xong. **Nó không thay thế `documentProcessing.status === approved`.** Publication với category giấy tờ và có ảnh yêu cầu tất cả ảnh đính kèm đã duyệt; điều này áp dụng cả Lost có ảnh để OCR đưa vào matching. Lost text-only không bị yêu cầu OCR.

## 5. Cách RapidFuzz đối sánh

1. Category lọc ứng viên: cùng loại giấy tờ; `document_other` được dùng như nhóm giấy tờ rộng hơn.
2. Tách field từ text có nhãn, câu như “thẻ của …, lớp …”, dữ liệu DocumentDetails và OCR.
3. Với ảnh có nhiều giấy tờ, giữ từng giấy tờ thành profile riêng, không ghép tên của thẻ A với lớp của thẻ B.
4. Chuẩn hóa Unicode, chữ hoa/thường, dấu tiếng Việt, khoảng trắng. Lưu nội dung OCR gốc riêng; không sửa nó thành một thông tin mới rồi coi là đúng.
5. Chỉ so các field mà **cả hai phía cùng có**. Thiếu trường không bị phạt.
6. Xếp hạng theo mức bằng chứng, sau đó theo điểm. Lưu kết quả theo cặp Lost–Found, trả top 10.

Trọng số baseline:

| Field | Trọng số |
| --- | ---: |
| Họ tên | 5 |
| Trường/đơn vị | 3 |
| Lớp | 3 |
| Ngày sinh | 5 |
| Năm sinh | 2 |
| Niên khóa | 2 |
| Mã giấy tờ | 8 |
| Nơi cấp | 2 |

Họ tên, trường, nơi cấp dùng fuzzy ratio; mã/lớp/ngày tháng cần khớp sau chuẩn hóa để được tính là trùng. Có đủ ngày sinh ở hai phía thì không cộng năm sinh lần nữa.

Ví dụ Lost chỉ có tên và lớp; Found có thêm năm sinh và mã số. Điểm được tính trên tên/lớp có thể so sánh, không chia cho toàn bộ 8 trường. Vì vậy bài Lost ngắn không bị điểm thấp chỉ vì người đăng không biết tất cả thông tin.

**Điểm 100 không phải xác suất 100% đúng chủ.** Chỉ một tên giống hoàn toàn vẫn có thể được 100 trên phần so được, nhưng mức bằng chứng là **yếu**. Tên trùng kèm trường/lớp/ngày sinh phù hợp có thể ở mức **vừa**. Mã đủ dài trùng và không có mâu thuẫn mới có thể ở mức **mạnh**. Tên chỉ gần giống luôn yếu; có mâu thuẫn chắc chắn về tên/mã/ngày sinh/lớp thì loại, hoặc hạ xuống yếu nếu dữ liệu OCR được đánh dấu chưa chắc chắn.

Không tự duyệt yêu cầu nhận đồ từ điểm matching. Luồng câu hỏi xác minh và trao trả vẫn cần người dùng xác nhận. Nếu text không đủ lấy tên/mã, trả `insufficientData` thay vì tạo gợi ý chỉ dựa vào loại thẻ.

Trọng số và ngưỡng hiện là baseline do nhóm chọn, chưa được hiệu chỉnh trên tập giấy tờ thực tế có nhãn đúng/sai. Dùng các ca sai thật để điều chỉnh tại `scoring.py` và giữ lại regression test tương ứng.

## 6. Các API mới

App chỉ gọi Core. Phần dưới đều dưới `/api/v1`.

| Method/path | Quyền và ý nghĩa |
| --- | --- |
| `GET /item-categories` | Công khai; category, label, strategy, matchingEnabled |
| `POST /uploads/{id}/redaction-jobs` | Chủ bản nháp chưa đăng; body `{}`; trả 202 và job DTO |
| `GET /uploads/{id}` | Chủ upload; có thêm `documentProcessing` nếu thuộc nhánh giấy tờ |
| `POST /uploads/{id}/redaction-approvals` | Chủ bản nháp; body `{ "jobId": "..." }`; kiểm source version/policy |
| `GET /me/posts/{postId}/match-suggestions` | Chỉ chủ bài Lost; state và tối đa 10 ứng viên |

Ví dụ trạng thái riêng an toàn:

```json
{
  "jobId": "00000000-0000-4000-8000-000000000001",
  "status": "needsReview",
  "previewUrl": "https://media.example.test/signed-preview",
  "reviewReasons": ["low_ocr_confidence"]
}
```

Đây là ảnh xem trước đã che; không trả tên/mã OCR trong DTO job.

API **nội bộ**, không cho Mobile truy cập:

- Redaction: `POST /v1/analyses`, body bytes ảnh JPEG/PNG/WebP; trả OCR riêng và ảnh che base64. Giới hạn 10 MB, một frame, tối đa 16 triệu pixel; resize đầu vào tối đa 1600 px.
- Matching: `POST /v1/profiles` và `POST /v1/rank`, JSON; API nhận tối đa 100 ứng viên/lần gọi. Worker dùng trang 50 ứng viên, chỉ gửi field và cờ chất lượng cần cho ranking, rồi phân trang tiếp cho đến hết. Không giới hạn toàn danh sách ở 50/100.
- Cả hai có `GET /ready`; các POST cần bearer `LF_INTERNAL_SERVICE_TOKEN` dài ít nhất 32 ký tự. Token và URL là cấu hình server, không lấy từ request của người dùng.
- Adapter giới hạn response và timeout 80 giây. Job OCR và outbox có lease 120 giây; các vòng dài của matching gia hạn giữa các trang.

## 7. Chạy backend và service qua Wi-Fi

### Chuẩn bị một lần

1. Docker Desktop chạy Linux containers.
2. Git for Windows có Git Bash/OpenSSL.
3. Node/npm theo repo; từ root chạy `npm ci`, rồi `npm ci --prefix apps/core`.
4. Model OCR đã có tại `apps/redaction-service/models/`: Paddle detector + Latin recognizer, source/weight VieSVTR đã ghim và YuNet. Thư mục model bị Git ignore; clone trên máy mới phải chuẩn bị theo README service.
5. Điện thoại và máy tính cùng Wi-Fi. Không cần dây USB hoặc USB debugging để cài APK bằng Wi-Fi.

Lấy IPv4 của Wi-Fi bằng `ipconfig`, ví dụ `192.168.1.20`. Dùng IP thật của máy; không dùng `127.0.0.1` trên điện thoại.

```powershell
cd G:\SOA-group-repo
powershell -ExecutionPolicy Bypass -File .\infra\start-document-demo.ps1 -LanIp 192.168.1.20 -Build
```

Script tạo project Compose riêng `campus-document-demo`, sinh certificate có IP LAN trong SAN, tạo hai khóa ngẫu nhiên vào `.local/document-demo/secrets.env`, rồi khởi động Core/PostgreSQL/storage/mailbox/OCR/matching. Không đổi dữ liệu của project Compose khác. Không xóa volume để “sửa” lỗi khởi động.

Lần build Docker OCR đầu tiên cần tải Python dependencies và có thể lâu hơn các service còn lại. Model dùng bind mount đọc từ máy, không nhét vào Docker build context. Không có GPU bắt buộc.

Các địa chỉ:

- Gateway: `https://192.168.1.20:8443`.
- Media: `https://192.168.1.20:8444`.
- Mailbox local để đọc link xác minh tài khoản demo: `http://127.0.0.1:8025/api/v1/messages`. API trả danh sách; mở `/api/v1/message/{ID}` để đọc nội dung và lấy link xác minh. Mailbox chỉ bind loopback của máy tính.

Nếu Windows hỏi Firewall, cho phép trên mạng **Private**. Chỉ mở inbound TCP 8443/8444 cho subnet Wi-Fi; debug với Metro cần thêm 8081. Guest Wi-Fi có AP/client isolation có thể ngăn điện thoại truy cập máy tính dù cùng tên mạng.

Kiểm tra trạng thái mà không in khóa:

```powershell
$env:COMPOSE_PROJECT_NAME='campus-document-demo'
docker compose --env-file .local/document-demo/secrets.env -f compose.yaml -f compose.core.yaml -f compose.test-mail.yaml -f compose.documents.yaml ps
docker compose --env-file .local/document-demo/secrets.env -f compose.yaml -f compose.core.yaml -f compose.test-mail.yaml -f compose.documents.yaml logs --tail 80 worker redaction matching
```

Khi chạy lệnh Compose ngoài script, cần giữ các biến IP giống script hoặc chạy lại script với cùng `-LanIp` để tái tạo đúng cấu hình. Cách đơn giản nhất là dùng lại script, không sửa public endpoint sang loopback.

Đăng ký tài khoản thử trong app. Link xác minh trong mailbox dùng scheme `campus-lost-found://`; có thể dán vào trường nhập link xác minh trên app nếu hệ điều hành không mở đúng bản Integration. Bản staging và Integration dùng application ID khác nhau nhưng có scheme tương thích, nên bộ chọn ứng dụng có thể xuất hiện.

### Chạy Python riêng để phát triển

Mỗi service có venv riêng. TypeScript gọi Python qua HTTP, không import thư viện trong venv.

```powershell
cd G:\SOA-group-repo\apps\redaction-service
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements/api.txt
# Đặt LF_INTERNAL_SERVICE_TOKEN bằng cùng một khóa nội bộ ở cả hai service và Worker.
.\.venv\Scripts\python.exe -m uvicorn redaction_service.api:app --host 127.0.0.1 --port 8010 --no-access-log
```

Terminal khác:

```powershell
cd G:\SOA-group-repo\apps\matching-service
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn matching_service.api:app --host 127.0.0.1 --port 8020 --no-access-log
```

Worker chạy cùng máy dùng `LF_DOCUMENT_SERVICE_URL=http://127.0.0.1:8010` và `LF_MATCHING_SERVICE_URL=http://127.0.0.1:8020`. Compose Worker không thể gọi loopback của host theo cách này; hướng chạy đầy đủ bằng Compose phía trên đã cấu hình đúng tên service.

## 8. Xuất APK rồi cài qua Wi-Fi

Trên máy build cần Android SDK/Build Tools và JDK phù hợp với Gradle do Expo hiện tại sinh ra. Checkout này khai báo JDK toolchain 17, compile SDK 37, Build Tools 37.0.0 và NDK 27.1.12297006 (theo `node_modules/react-native/gradle/libs.versions.toml` và Gradle plugin). Cài JDK 17 và các SDK package đó trong Android Studio/SDK Manager; không dùng JDK 11 đang có sẵn trên PATH. Đặt `JAVA_HOME` đúng JDK và `ANDROID_HOME` đúng SDK. Script dừng với thông báo nếu chưa có SDK.

```powershell
cd G:\SOA-group-repo
powershell -ExecutionPolicy Bypass -File .\infra\build-document-apk.ps1 -LanIp 192.168.1.20 -Variant release
```

Đầu ra khi build thành công:

```text
.local/document-demo/campus-documents-release.apk
```

Đây là APK phục vụ tích hợp/demo; việc ký và phát hành lên store thuộc quy trình khác. Release có JS được đóng gói nên không cần Metro để mở app. App tên **Campus Lost & Found Integration**, package `vn.campus.lostfound.integration`; cài song song với staging.

Script gắn CA local vào riêng APK Integration qua plugin; không tắt xác minh TLS toàn app và không cần cài CA lên toàn bộ điện thoại. HTTPS Core vẫn bắt buộc. Chỉ host phát triển được phép cleartext cho Metro. Không dùng cấu hình CA local này để phát hành production.

Chuyển file APK bằng Drive/Quick Share hoặc mở server tải file trên LAN. Tạo thư mục chỉ chứa APK để chia sẻ:

```powershell
New-Item -ItemType Directory .local/apk-share -Force | Out-Null
Copy-Item .local/document-demo/campus-documents-release.apk .local/apk-share/
.\apps\matching-service\.venv\Scripts\python.exe -m http.server 8090 --bind 192.168.1.20 --directory .local/apk-share
```

Trên điện thoại mở `http://192.168.1.20:8090/campus-documents-release.apk`, tải và cho phép cài từ nguồn đó.

Dừng server bằng Ctrl+C sau khi tải. Nếu dùng Drive/Quick Share chỉ gửi file `.apk`, không gửi `secrets.env`, CA private key hoặc model.

Muốn sửa JS và xem liên tục: build `-Variant debug`, cài APK debug, sau đó trong `apps/mobile` đặt `EXPO_PUBLIC_GATEWAY_URL` cùng IP LAN và chạy `npx expo start --lan`; điện thoại kết nối Metro tại IP máy tính:8081. Nếu app debug không tự kết nối, mở developer menu bằng cách lắc máy, vào Dev Settings và đặt Debug server host & port thành `192.168.1.20:8081`, rồi Reload. Native MapLibre/session module yêu cầu app native đã build, không dùng Expo Go để thay hoàn toàn. Đổi code JS thường dùng Fast Refresh; đổi native plugin/CA/package cần build lại. APK debug không phải bản release tự chạy độc lập.

Nếu IP Wi-Fi đổi, chạy lại script tạo TLS theo IP mới và build lại APK với IP mới. Không đổi CA private key mỗi lần chạy: script giữ khóa đã tạo để stack đang dùng cùng identity outbox key.

## 9. Kịch bản thử trên app

1. Đăng nhập tài khoản A, tạo Found → chọn Thẻ sinh viên → chọn ảnh giấy tờ tổng hợp rõ nét.
2. Bấm Lưu ảnh để che và xem trước → Che ảnh. Chờ job, kiểm tra mã số và địa chỉ đã che; tên/ngày sinh vẫn còn theo policy.
3. Chưa duyệt ảnh thì không được đăng. Duyệt preview, thêm câu hỏi xác minh, xem trước và đăng.
4. Đăng nhập tài khoản B, tạo Lost cùng loại, không cần ảnh; điền tên/lớp tương ứng và thông tin bài mất.
5. Đăng bài Lost → vào Bài viết của tôi → chi tiết → Gợi ý bài nhặt. Mở ứng viên để xem ảnh đã che; đây là màn chi tiết Found hiện có, có thể tiếp tục Gửi yêu cầu nhận đồ/câu hỏi xác minh theo quyền. Nút quay lại đưa về bài Lost và danh sách gợi ý.
6. Thử đổi một phần tên, đổi năm sinh/lớp hoặc để trống; phân biệt “thiếu” với “mâu thuẫn”.
7. Đổi category sang ví/balo: đăng bài vẫn hoạt động nhưng nhánh gợi ý semantic báo chưa bật.
8. Kiểm tra ngược: đăng Lost trước, Found sau. Kết quả vẫn phải bổ sung cho Lost cũ.

Dùng dữ liệu tổng hợp hoặc ảnh có quyền sử dụng. OCR có thể bỏ sót chữ, nhận sai hoặc che chưa kín trên ảnh khó; preview cần người đăng kiểm tra thật. Chưa có giao diện tự vẽ vùng che thủ công: ảnh bị blocked hoặc preview không an toàn cần thay ảnh/chụp lại.

## 10. Kiểm thử và giới hạn bằng chứng hiện tại

Đã chạy trong checkout này:

- Core build và `npm run check:clients`.
- `npm run test:qa:fast`: 216 test hồi quy qua.
- `node tests/contract/check-core-contract.mjs --spec-only`: 66 operation OpenAPI compile được. Đây là kiểm schema, không phải toàn bộ runtime contract suite cũ.
- Redaction: 76 test sau khi thêm API và regression che mép địa chỉ.
- Matching: 9 test Unicode/thiếu field/tên gần giống/mâu thuẫn/grouping/API auth.
- `tests/integration/documents/run.mjs`: 11 ca dùng PostgreSQL 17 thật, role Core/Worker thật, OCR CPU thật và RapidFuzz HTTP thật. Đã chạy với cả `identity_worker` và `core_image_worker`. Bao gồm chặn publication khi chưa duyệt, job idempotent, RLS, source version cũ bị từ chối, publication đúng ảnh che, Lost text-only, trigger hai chiều, ẩn Found thì mất gợi ý, OCR blocked không thể duyệt và job failed có thể thử lại.
- `tests/integration/documents/http-smoke.mjs`: 5 ca qua stack Docker thật với HTTPS Nginx, PostgreSQL, multipart storage, worker OCR và RapidFuzz. Đã kiểm tra preview/ảnh công khai trùng bytes của rendition được duyệt và gợi ý cho Lost text-only. Báo cáo: `.local/document-integration/http-result.json`.
- Build Docker Core/OCR/matching, script chuẩn bị TLS/Compose và khởi động toàn stack: đạt. Đã xử lý CRLF ở entrypoint storage khi build từ Windows.

`run.mjs` dùng Fastify HTTP injection và rendition storage trong RAM; `http-smoke.mjs` kiểm bổ sung đường HTTP và storage thật. Cả hai chưa thay thế kiểm thử trên điện thoại. Ảnh kiểm thử và báo cáo `result-identity_worker.json` / `result-core_image_worker.json` nằm trong `.local/document-integration/`, bị Git ignore. Đã xem ảnh che tổng hợp: mã số và địa chỉ bị che, tên/ngày sinh giữ lại. Metro export Android (763 module) và Expo prebuild native/CA Integration đã chạy thành công.

Chưa xác minh trên Android thật và chưa có APK build thành công trên máy này tại thời điểm viết tài liệu. Cần cài SDK/JDK rồi chạy script build và kịch bản mục 9. Độ chính xác matching và OCR thực tế cần tập ca có nhãn; số test pass không phải số đo accuracy.

Chạy lại Python tests:

```powershell
cd G:\SOA-group-repo\apps\redaction-service
.\.venv\Scripts\python.exe -m pip install httpx
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
cd ..\matching-service
.\.venv\Scripts\python.exe -m pip install httpx
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
```

Test tích hợp yêu cầu database tách biệt đã chạy `db/init-local.sql`, Core đã build và hai Python API đang chạy. Script cố ý yêu cầu `LF_DOCUMENT_TEST_DISPOSABLE=1`; đọc đầu file để cấu hình cổng và credential tổng hợp. Không chạy nó vào staging/production hoặc DB dùng chung.

Chạy HTTP smoke sau khi stack demo bind loopback `127.0.0.1` đã healthy:

```powershell
$env:NODE_EXTRA_CA_CERTS=(Resolve-Path .local/tls/gateway-ca.crt).Path
$env:LF_DOCUMENT_HTTP_DISPOSABLE='1'
node tests/integration/documents/http-smoke.mjs
```

HTTP smoke chỉ cho phép địa chỉ loopback và tạo dữ liệu tổng hợp trong stack demo. Khi dùng app qua Wi-Fi, chạy lại `start-document-demo.ps1` với IP LAN thật của máy tính; không dùng `127.0.0.1` trong APK trên điện thoại.

Các phần tiếp theo: đo precision/recall top-k trên dữ liệu có nhãn, điều chỉnh threshold theo lỗi thật, thêm công cụ che thủ công nếu cần, retention/cleanup OCR và rendition theo chính sách nhóm, rồi mới nối SigLIP2 qua strategy semantic. Không cần huấn luyện OCR hoặc LLM để chạy thử phần hiện tại.
