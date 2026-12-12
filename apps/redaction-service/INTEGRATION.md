# OCR/redaction trong monorepo

**Hướng dẫn hiện hành:** [handout kiến trúc, API, chạy backend và APK qua Wi-Fi](../../docs/document-integration-handout.md).

Trên nhánh `feature/redaction-integration`, service đã có REST API `redaction_service.api:app` ở port 8010, nhận ảnh JPEG/PNG/WebP qua POST `/v1/analyses` có bearer token nội bộ. Cài `requirements/api.txt` trong venv riêng. Model được load một lần; Core/Worker sở hữu job, lưu OCR riêng, preview, approval và publication. Đối sánh thuộc `apps/matching-service`. Kết quả kiểm thử hiện tại nằm trong [LOCAL_VALIDATION.md](LOCAL_VALIDATION.md).

Source gốc `G:\redaction-service` giữ nguyên; bản monorepo đã có bổ sung nên checksum copy ban đầu chỉ là mốc lịch sử. Xem handout cho kiểm thử phiên bản mới.

## Ghi chép lịch sử: giai đoạn chuẩn bị trước tích hợp

Service được đưa vào `apps/redaction-service/` trên nhánh `staging/sprint-2`. Phạm vi lần chuẩn bị này là copy code hiện tại, dựng môi trường Python và kiểm tra chạy cục bộ; chưa nối API, Worker hoặc luồng xuất bản ảnh.

## Bản source

- Nguồn: `G:\redaction-service`, gồm cả thay đổi cục bộ chưa commit tại thời điểm copy, đặc biệt `redaction_service/documents.py` và test gom OCR theo từng tài liệu.
- Source trong monorepo là bản copy, không phải submodule hoặc liên kết đến source cũ.
- Có giữ source benchmark/NER và test liên quan để đối chiếu; không cài runtime NER hoặc copy model GLiNER thử nghiệm.
- Không copy ảnh đầu vào, kết quả OCR/ảnh đã xử lý hay môi trường Python cũ.
- Model PaddleOCR, VieSVTR và YuNet được copy vào `models/` trong service, giữ giấy phép và metadata nguồn. Model vẫn bị Git ignore.
- Nhật ký nguồn và checksum của lần copy nằm trong `.local/redaction-preparation.json` từ gốc monorepo, bị Git ignore.

## Môi trường và lệnh chạy

Các lệnh dưới đây chạy từ gốc monorepo trong PowerShell:

```powershell
cd G:\SOA-group-repo
Set-Location apps/redaction-service
.\.venv\Scripts\python.exe --version
.\.venv\Scripts\python.exe -m pip check
.\.venv\Scripts\python.exe -m redaction_service --help
```

Venv mới nằm trong `apps/redaction-service/.venv/`. Nó dùng interpreter Python 3.12 đã có trên máy để tạo môi trường; thư viện được cài riêng trong venv mới, không cài vào Python hệ thống hoặc venv service cũ. Venv là tài nguyên cục bộ, không mang đi deploy bằng cách copy nguyên thư mục này.

Khi dựng trên máy khác có Python 3.12:

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

Chuẩn bị model theo [README](README.md#5-chuẩn-bị-model). Clone repo không mang theo model, ảnh mẫu hoặc kết quả chạy cục bộ.

Chạy trên ảnh được phép sử dụng:

```powershell
.\.venv\Scripts\python.exe -m redaction_service --images data/input/manual --out outputs/redaction/manual
```

`--images` nhận một file JPG/JPEG/PNG hoặc một thư mục ảnh. Không có ảnh thật được copy sẵn vào repo trong lần chuẩn bị này. Có thể tạo `data/input/manual/` và đặt ảnh thử cục bộ tại đó; input và output được Git ignore.

Chạy unit test:

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
```

Không cần cài `requirements/ner.txt` cho pipeline chính hoặc các helper test NER thuần. Các thử nghiệm thực sự chạy GLiNER cần môi trường bổ sung riêng như mô tả trong tài liệu service.

## Điểm ghép với Core

Điểm vào hiện tại của xử lý ảnh bài đăng là `apps/core/src/modules/posts/draft-image-worker.ts`, hàm `createDraftImageWorker`. Worker nhận job theo lease, đọc source đã xác nhận phiên bản, chuẩn hóa bằng Sharp, ghi rendition WebP và cập nhật trạng thái. `apps/core/src/worker.ts` khởi tạo worker này.

Trong checkout đang chuẩn bị, Worker chưa gọi service Python. Bản thân service Python hiện là CLI, chưa có HTTP API. Thêm source ở đây chưa làm ảnh của Mobile/Core tự được OCR hay che.

Các việc cần thống nhất và triển khai tiếp:

1. Chọn adapter nội bộ giữa Worker và Python, kèm giới hạn kích thước, timeout và cách tái sử dụng model giữa các job.
2. Chuyển bytes ảnh nguồn sang định dạng service nhận được. Worker đang tạo WebP nhưng CLI hiện chỉ nhận JPG/JPEG/PNG; không chỉ đổi đuôi file.
3. Mang ID job, ID upload và revision/version qua adapter; chỉ cập nhật kết quả khi lease và phiên bản vẫn còn hợp lệ. Không dùng tên file người dùng làm định danh job duy nhất.
4. Lưu OCR gốc và cảnh báo trong vùng backend có kiểm soát truy cập. Không đưa `full_text`, dữ liệu mã gốc hoặc cả thư mục `private/` ra frontend.
5. Ánh xạ `blocked`, `needs_review`, `unreviewed` sang nghiệp vụ Media/Posts đã thống nhất. Đây không phải trạng thái Core hiện có và không có trạng thái nào xác nhận ảnh đã được duyệt.
6. Khi đã nối thật, cập nhật hợp đồng nội bộ, consumer, cấu hình Compose và test tích hợp tương ứng; chạy hồi quy ảnh/upload/xuất bản với dữ liệu tổng hợp.

Tài liệu cần đọc từ gốc repo: `docs/core-api/integration-contracts.md`, `docs/core-api/domain-rules.md`, OpenAPI trong `docs/api/core/v1/`, và migration `db/migrations/016_disable_manual_photo_redaction.sql`. Nếu quy trình duyệt hoặc trạng thái giữa Core và service chưa thống nhất, chốt hợp đồng trước khi thay hành vi xuất bản hiện có.

## Bằng chứng kiểm tra

Kết quả chuẩn bị môi trường và chạy thử sẽ được ghi tại `LOCAL_VALIDATION.md` trong thư mục service. Smoke test dùng ảnh tổng hợp, không dùng giấy tờ cá nhân. Nó xác nhận pipeline khởi động và sinh đầu ra trong checkout này; không phải đánh giá độ chính xác hoặc nghiệm thu tích hợp Core.
