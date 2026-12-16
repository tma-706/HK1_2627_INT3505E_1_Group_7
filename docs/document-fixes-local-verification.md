# Báo cáo sửa lỗi và kiểm chứng local — OCR, preview, matching

Ngày: 15/12/2026. Baseline đối chiếu: `staging/sprint-3` tại `4c50672`. Thực hiện trên working tree local, giữ các thay đổi có sẵn. Báo cáo lịch sử `document-integration-diagnosis-before-field-uncertainty-fix.md` không bị sửa lại theo kết quả mới.

## 1. Phạm vi đã làm

### Matching và dữ liệu cũ

- Hoàn thiện bản sửa một phần về độ tin cậy từng trường trong `profiles.py`, `scoring.py`, `api.py`, adapter Core và worker.
- `inputConflicts` là danh sách trường có xung đột; `uncertainFields` là danh sách trường có bằng chứng thiếu tin cậy; `uncertaintyUnknown` biểu diễn cảnh báo tổng quát chưa biết phạm vi.
- Không tự coi mọi trường là thiếu tin cậy chỉ vì `uncertain=true`. Với profile cũ, đọc trực tiếp `inputConflicts` theo trường; nếu chưa biết phạm vi OCR thì chỉ giới hạn mức bằng chứng, không trừ điểm toàn hồ sơ hoặc bỏ qua mâu thuẫn ở một trường khác.
- Chỉ so tên giống hệt, với xung đột ở `issuer`/`academicYear` không tham gia phép so: 100/100, `weak`, kể cả profile cũ.
- Năm sinh/mã giấy tờ mâu thuẫn chắc chắn vẫn bị loại khi cờ thiếu tin cậy chỉ thuộc trường khác. Nếu chính trường mâu thuẫn được đánh dấu thiếu tin cậy thì giữ chính sách chấm thận trọng, không nâng lên bằng chứng mạnh.
- Trường định danh chưa chắc chắn không được dùng một mình để tạo bằng chứng mạnh. Ngày sinh thiếu tin cậy cũng làm năm sinh được suy ra từ nó thiếu tin cậy.
- Metadata OCR đi qua Redaction → JSON OCR → Core worker → tạo profile; metadata độ tin cậy đi qua profile đã lưu → Core → `/v1/rank`. Không ghép thuộc tính giữa các thẻ.
- Các trường mới là tùy chọn. Profile cũ vẫn đọc được, không cần migration. Điểm đã lưu không tự thay đổi; không xử lý lại/reset các job cũ trong đợt này.

### Preview

- Giữ bản sửa có sẵn: ảnh đã che nhận định danh ổn định `uploadId:jobId`, ảnh Lost thường nhận `uploadId`.
- URL đầy đủ có token vẫn được dùng khi tải. Token đổi không gỡ ảnh đang hiển thị; đổi ảnh/job tạo lượt tải mới; URL mới giúp phục hồi sau lỗi tải.
- Giữ cách chuẩn hóa chữ ký S3 hiện hữu và các query xác định phiên bản ảnh.
- Bổ sung test bằng renderer React thật, gồm cả polling qua `DocumentPhotoReview`.

### OCR

- Giữ bổ sung metadata dòng OCR chưa chắc chắn theo từng vùng giấy tờ.
- Không coi cảnh báo định vị vùng che là lỗi nhận dạng toàn hồ sơ.
- Không đổi `redaction_policy.json`, không hạ ngưỡng chặn hoặc bỏ kiểm tra an toàn để làm ảnh qua.

### Log chẩn đoán

Các bước có thể phân biệt trong log: `claim_job`, `load_source`, `load_ocr`, `create_profiles`, `persist_profiles`, `load_candidates`, `rank_candidates`, `write_matches`, `notify_matches`, `complete_job`, `renew_lease`, `update_job_status`, `worker_loop`.

Adapter giữ mã lỗi HTTP, timeout, mạng, JSON hoặc hợp đồng. Lỗi PostgreSQL chỉ ghi SQLSTATE. Log chỉ gồm các trường được cho phép; không serialize exception/stack, URL, token, request/response body, ảnh hoặc OCR. Trường hợp cập nhật trạng thái job cũng lỗi có log riêng kèm bước thất bại ban đầu.

Ví dụ giả:

```json
{"event":"document_job_error","worker":"matching","step":"create_profiles","event_id":"event-fake","post_id":"lost-fake","revision":2,"attempts":1,"error_code":"SERVICE_HTTP_ERROR","http_status":401}
```

```json
{"event":"document_job_error","worker":"matching","step":"persist_profiles","event_id":"event-fake","post_id":"lost-fake","revision":2,"attempts":1,"error_code":"DATABASE_ERROR","sqlstate":"42501"}
```

Lỗi logger không ngăn retry. Giữ nguyên backoff, giới hạn attempts, lease, transaction và trạng thái trả về. Worker Fastify nhận object có cấu trúc; worker độc lập ghi JSON lines.

## 2. File liên quan

| Nhóm | File |
| --- | --- |
| Trích xuất/độ tin cậy/validation Python | `apps/matching-service/matching_service/{profiles,scoring,api}.py` |
| Metadata OCR | `apps/redaction-service/redaction_service/pipeline.py` |
| Adapter và chẩn đoán an toàn | `apps/core/src/modules/documents/{providers,diagnostics}.ts` |
| Worker và kết nối logger | `apps/core/src/modules/matching/worker.ts`, `apps/core/src/application/workers/document-workers.ts`, `apps/core/src/worker.ts` |
| Preview có sẵn, được giữ và kiểm thử | `SignedPreviewImage.tsx`, `DocumentPhotoReview.tsx`, `LostPostFlow.tsx`; `preview-resource.ts` giữ nguyên |
| Test Node | `tests/regression/documents/core-worker.test.mjs`, `tests/regression/documents/preview.test.cjs` |
| Test Python | `apps/matching-service/tests/test_field_reliability.py`, `apps/redaction-service/tests/test_uncertain_metadata.py` |
| Lệnh/dependency test | `package.json`, `package-lock.json`: thêm renderer React 19.3.0 dạng dev dependency và `test:documents` |

## 3. Kết quả kiểm tra

| Kiểm tra | Kết quả |
| --- | --- |
| Build TypeScript Core | Qua |
| `npm run check:clients` | Qua |
| Node regression | 19 test qua: 13 Core/worker/adapter/log, 6 preview |
| Python matching | 32 test qua |
| Python metadata OCR | 3 test qua |
| `git diff --check` | Qua; cảnh báo chuyển LF/CRLF của cấu hình Git không phải lỗi whitespace |

Tổng 54 test cấp cao; một số test có thêm nhiều subcase. Dùng dữ liệu giả. Các lệnh và giới hạn cụ thể có trong [README test](../tests/regression/documents/README.md).

Đã kiểm tra HTTP 401/503 bằng HTTP server loopback thật; SQLSTATE 42501/40P01/08006 bằng lỗi DB mô phỏng; lỗi lấy job, ghi profile, ghi gợi ý, thông báo và cập nhật trạng thái; retry/failed lần thứ tư; stale lease; logger lỗi; log không chứa chuỗi bí mật/dữ liệu cá nhân giả.

Chưa kiểm thử SQL/grants/RLS/locking trên PostgreSQL thật. Test redaction không tải model, dùng OCR giả và ảnh tổng hợp; không chứng minh độ chính xác OCR trên mọi giấy tờ. Test preview không thay thế kiểm tra hiển thị trên Android thật. Đợt kiểm chứng này không dùng dữ liệu staging hoặc ảnh giấy tờ cá nhân làm fixture.

## 4. Những phần vẫn cần người có quyền staging xác minh

### `tsv.jpg` bị `blocked`

Cần `job_id`, `blocking_reasons`, `review_reasons`, hash ảnh đầu vào của đúng job, cùng thời điểm và phiên bản Redaction/policy/model đang chạy. Không kết luận ảnh mờ, lỗi model hay đã hết lỗi chỉ dựa vào thông báo chung hoặc test local. Giữ nguyên policy che ảnh.

### Matching `failed`

Cần `post_id`, `revision`, thời điểm và log đã lọc của đúng job. Sau khi người có quyền quyết định triển khai, log mới giúp phân biệt lỗi HTTP/token/network, lỗi hợp đồng, SQLSTATE và bước bị lỗi. Nếu có lỗi quyền DB, đối chiếu role thực tế của worker với `infra/render/grant-image-worker.sql`; không tự áp grant hay migration.

Profile cũ tương thích ở mức đọc/tính điểm khi có lời gọi matching mới. Các gợi ý đã lưu hoặc job đã `failed` không tự được tính lại/chạy lại; mọi quyết định xử lý lại là công việc staging riêng.

## 5. Những thao tác không thực hiện

Không truy cập Render/database nhóm, không chạy migration hoặc SQL trên database thật, không reset job, không tạo dữ liệu staging, không triển khai, không build/cài APK trong đợt này, không commit hoặc push. Chưa kết luận sự cố trên Render đã được sửa xong.

## 6. Kiểm tra bổ sung khi chuẩn bị PR

Nhánh sửa được đồng bộ lên `staging/sprint-3` tại `17f0858`, giữ các script `test:unit`, `test:workflow`, `test:security` của nhóm cùng `test:documents`. Lockfile đã được kiểm tra bằng `npm ci --ignore-scripts`.

Đã chạy lại 54 test của bản sửa và kiểm tra thêm:

- 48 unit/report test sẵn có của nhánh đích: qua.
- `tests/security/integration/services.py`: 19 kiểm tra contract local qua.
- `tests/security/check-scope.mjs`: qua, ghi nhận 68 operation, 83 route, 387 case.
- `tests/security/integration/adapters.mjs`: qua.
- Kiểm tra kiểu client: qua.

Các kiểm tra bổ sung vẫn dùng fixture local, không truy cập staging. Chưa chạy toàn bộ security suite có Semgrep/PostgreSQL disposable ở local. Kết quả GitHub Actions cần được đọc riêng sau khi tạo PR; không thay thế bằng chứng triển khai thực tế.
