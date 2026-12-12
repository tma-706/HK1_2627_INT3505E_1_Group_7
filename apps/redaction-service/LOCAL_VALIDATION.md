# Kết quả kiểm chứng OCR/redaction và tích hợp

## Trạng thái hiện tại — nhánh feature/redaction-integration

Ngày kiểm tra cập nhật: 12/12/2026. [Handout chạy và kiến trúc](../../docs/document-integration-handout.md).

- Đã có Python REST API, adapter TypeScript, job/lease/retry, migration 022, preview/approval và chốt publication dùng đúng ảnh đã che.
- Đã tích hợp category và thông tin giấy tờ riêng trên Mobile. Giấy tờ dùng RapidFuzz; nhánh SigLIP2 chưa bật.
- Core build, client type check, 216 test hồi quy: đạt. OpenAPI 66 operation compile schema được.
- Python redaction: 76 test đạt; matching: 9 test đạt.
- 11 ca tích hợp qua PostgreSQL 17 và hai API Python thật: đạt với cả role `identity_worker` và `core_image_worker`.
- Docker images Core/OCR/matching build thành công. Stack demo đã healthy sau khi sửa CRLF của entrypoint storage cho Windows.
- 5 ca HTTP xuyên HTTPS Nginx, Core, PostgreSQL, multipart S3-compatible storage, worker OCR và RapidFuzz: đạt. Đã tạo tài khoản, xác minh email, upload ảnh, nhận preview, duyệt/đăng, tải ảnh công khai đúng bytes ảnh đã che và nhận gợi ý cho Lost text-only. Tài khoản khác bị chặn đọc dữ liệu riêng.
- Đã kiểm tra ảnh giấy tờ tổng hợp sau che: mã số/địa chỉ bị che, tên/ngày sinh giữ theo policy.
- Metro Android export (763 module) và Expo Android prebuild với package/CA Integration: đạt. Ngày 12/12 đã build APK debug arm64 khoảng 63 MiB bằng bộ JDK 17/SDK portable trên G, xác minh chữ ký và cài song song với staging trên Android 13 thật. Đã sửa lỗi JSON/symlink inline module trên Windows, đường dẫn Ninja dài và alias `localhost` của Metro. Bản build tăng dần cuối đạt trong 2 phút 26 giây, 202/220 task dùng cache.
- Đã mở app Integration trên điện thoại thật, tải bảng tin và ảnh thẻ tổng hợp đã che qua HTTPS Core/media bằng USB reverse. Fast Refresh nhận được dấu console tạm từ thay đổi JS; source đã khôi phục nguyên vẹn. Chưa thử toàn bộ thao tác tạo bài/duyệt ảnh/matching bằng UI Android; các luồng này đã có bằng chứng HTTP smoke riêng ở trên.
- Kiểm tra bổ sung ngày 12/12: client type check đạt; Core build và 216 test hồi quy chạy tuần tự đạt. Cấu hình CA plugin giữ mặc định chặn cleartext, chỉ bổ sung alias localhost khi host Integration là 127.0.0.1. Bộ công cụ không đổi Java/PATH User hoặc Machine.
- Venv, model, input/output, native build và khóa local đều bị Git ignore. Không sửa source gốc `G:\redaction-service`. Chưa stage/commit/push.

Báo cáo và ảnh tổng hợp trong `.local/document-integration/`: `result-identity_worker.json`, `result-core_image_worker.json`, `http-result.json`, `http-masked-synthetic.webp`. Không suy ra accuracy thực tế từ các test tổng hợp này.

Bằng chứng Android ngày 12/12 trong `.local/document-demo/`: `apk-build-result.json`, `fast-refresh-result.json`, `android-feed-ready.png`. APK: `campus-documents-debug.apk`. Log build/toolchain nằm trong `G:\Android\logs`. Tất cả artifact/khóa local bị Git ignore.

## Bổ sung v2 — 12/12/2026

- Redaction policy `document-redaction-v2`: thêm che chip tiếp xúc vàng/bạc và biểu tượng contactless nhìn thấy được, không phụ thuộc category ngân hàng. Detector hình học không nhận được chip/antenna giấu trong nhựa; ảnh khó vẫn cần người đăng kiểm tra preview.
- Đã kiểm tra trực tiếp hai ảnh được người dùng cho phép (`tsv.jpg`, `so-the-ATM.jpg`) qua API nội bộ đang chạy: mỗi ảnh nhận được 1 vùng chip và 1 vùng contactless; trạng thái `needs_review`. Đã mở ảnh đầu ra kiểm tra. Ảnh bằng lái không có chip trong mẫu kiểm nhận 0 vùng chip, không còn che nhầm quốc huy. Source gốc giữ nguyên; không tạo bài Found thật thay người dùng.
- Matcher `document-fuzzy-v2` giữ riêng mỗi vùng thẻ, namespace theo ảnh, không tạo hồ sơ gộp từ caption nhiều tên hoặc điền thông tin một chủ thẻ sang chủ khác. Bổ sung xử lý nhãn song ngữ và loại thẻ từ OCR.
- Migration 023 thêm `image_id` vào projection OCR, xếp lại các job hiện có bằng upsert `(post_id,revision)`; không reset volume. Matching chia lô thay vì cắt 30 profile.
- Đã sửa preview tải lại mỗi vòng poll khi chỉ chữ ký URL đổi. Resource/version mới vẫn đổi ảnh; lỗi tải có thể dùng chữ ký mới.
- Kiểm tra: Core build/client types và 220 test Node đạt; 82 redaction, 17 matching đạt. 6 ca HTTP qua HTTPS/storage/OCR/matcher thật đạt, gồm bài 2 ảnh/3 thẻ khác loại. Database xác nhận 3 profile với 3 document ID khác nhau và 2 image ID; Lost tương ứng thẻ ở ảnh cuối và bằng lái ở ảnh đầu đều nhận gợi ý.
- Ảnh/báo cáo riêng ở `.local/document-demo/electronics-check/` và `.local/document-integration/multi-image-http-result.json`, bị Git ignore. Chưa đo precision/recall trên tập ảnh đa dạng, chưa quay lại kiểm thử toàn bộ thao tác UI Android sau bản sửa v2.

## Mốc lịch sử: chuẩn bị trước tích hợp

Phần bên dưới mô tả lần copy ban đầu, không phải trạng thái hiện tại. Các ghi chú “chưa tích hợp” trong phần lịch sử đã được thay thế bởi kết quả ở trên.

Ngày kiểm tra: 11/12/2026. Môi trường: Windows, CPU, Python 3.12.13, venv riêng tại `apps/redaction-service/.venv/`.

## Phạm vi và nguồn

- Repo đích: `G:\SOA-group-repo`, nhánh `staging/sprint-2`, commit nền `c5ce81e`.
- Đã fetch nhánh từ `origin`; tại thời điểm kiểm tra, `HEAD...origin/staging/sprint-2` có số commit lệch `0 / 0`.
- Copy 42 file source/config/test từ `G:\redaction-service`, có cả thay đổi chưa commit và module gom OCR `documents.py`.
- Đối chiếu SHA256 sau copy: toàn bộ file nguồn khớp bản gốc, ngoại trừ README được điều chỉnh lệnh `.venv` cho monorepo. Có thêm tài liệu chuẩn bị tích hợp và bản kiểm tra này.
- Không copy ảnh giấy tờ thật, output cũ, venv cũ hoặc model GLiNER.

## Môi trường và model

- Tạo venv mới và cài `requirements.txt` cùng `requirements/vi.txt`; không cài dependency NER thử nghiệm.
- `python -m pip check`: **No broken requirements found**.
- `python -m redaction_service --help`: chạy thành công, có đủ các cờ hiện tại.
- Model OCR cục bộ gồm hai model PaddleOCR, VieSVTR và YuNet, tổng thư mục nguồn khoảng 44 MB trước khi loại cache.
- Đối chiếu 13 file VieSVTR theo SHA256 trong provenance và weight YuNet theo SHA256: đạt.
- Đã kiểm tra Git ignore cho `.venv`, `models`, input/output và cache cài đặt trong `.local/`.

## Kiểm thử Python

Chạy từ `apps/redaction-service/`:

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
```

**73/73 test đạt**, thời gian test runner khoảng 3,88 giây. Phạm vi gồm policy mã/địa chỉ/ngày, ánh xạ span, gom tài liệu, xuất ảnh có cảnh báo, helper benchmark/NER và mask mặt/QR. Không có runtime GLiNER trong lần kiểm tra này.

## Smoke test model thật

Tạo một ảnh thẻ hoàn toàn tổng hợp, có dòng ghi rõ không phải giấy tờ thật. Nội dung có tên giả, mã giả, địa chỉ giả và ngày sinh giả; không có ảnh chân dung.

Lệnh tương đương, chạy từ thư mục service:

```powershell
.\.venv\Scripts\python.exe -m redaction_service --images data/input/smoke/synthetic-student-card.png --out outputs/verification/monorepo-smoke --threads 4 --ram-limit 4
```

Kết quả:

| Mục | Kết quả |
| --- | --- |
| CLI và model OCR | Chạy thành công, dùng asset đã copy trong service mới |
| JSON output | `schema_version = 2` |
| Vùng chữ | 6 |
| Nhóm tài liệu | 1 |
| Vùng che | 2 |
| File ảnh, mask, JSON, summary | Có đầy đủ |
| Trạng thái | `needs_review` |
| Cảnh báo | `face_not_detected_on_document`, phù hợp việc ảnh tổng hợp không có mặt |
| Thời gian vòng xử lý ảnh | Khoảng 3,00 giây, không tính bước load model trước vòng lặp |
| RAM RSS đỉnh do watcher ghi nhận | Khoảng 0,51 GiB |

Đã mở ảnh kết quả để kiểm tra bằng mắt. Vùng mã được che, tên và ngày sinh được giữ. **Mask địa chỉ còn hở một phần ký tự ở mép đầu/cuối** trên mẫu này. Smoke test xác nhận pipeline khởi động, chạy model và sinh output; nó chưa có assertion đảm bảo mọi ký tự nhạy cảm đều bị che kín. Không dùng kết quả này làm bằng chứng ảnh đã đủ an toàn để công khai.

Đây là vấn đề chất lượng mask của pipeline được copy, cần xử lý trước khi nối tự động xuất bản ảnh. Trong lần chuẩn bị này không thay thuật toán OCR/mask so với source gốc.

Ảnh tổng hợp và bằng chứng chạy nằm cục bộ ở:

- `data/input/smoke/synthetic-student-card.png`
- `outputs/verification/monorepo-smoke/public/synthetic-student-card.png`
- `outputs/verification/monorepo-smoke/private/ocr/synthetic-student-card.json`
- `outputs/verification/monorepo-smoke/private/summary.json`
- `outputs/verification/monorepo-smoke/cli.log`
- `outputs/verification/monorepo-smoke/result.json`

Các file này bị Git ignore. Số đo trên một ảnh tổng hợp không phải benchmark độ chính xác, hiệu năng tải hay nghiệm thu ảnh thực tế.

## Phần chưa tích hợp/kiểm chứng

- Chưa có REST API Python hoặc adapter từ Core Worker.
- Chưa đổi Compose, OpenAPI, database, trạng thái ảnh hoặc luồng xuất bản.
- Chưa chạy kiểm thử end-to-end Mobile -> Core -> Worker -> redaction -> storage.
- Chưa đánh giá độ chính xác trên tập giấy tờ thật hoặc hiệu năng nhiều request.
- Không chạy `check:clients`/`test:qa:fast` trong lần này vì không thay TypeScript, client hoặc logic Core; kiểm chứng tập trung vào service Python mới và tài liệu.
- Cần giải quyết lỗi hở mép mask địa chỉ, ánh xạ trạng thái cần duyệt và ràng buộc revision trước khi nối luồng công khai.
- Chưa stage, commit hoặc push thay đổi chuẩn bị này.
