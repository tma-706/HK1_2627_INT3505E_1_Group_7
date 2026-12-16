# Document matching service

API nội bộ, stateless, CPU; dùng RapidFuzz và rule lấy field. Không cần train, API key LLM hoặc vector database. Core/Worker sở hữu persistence, category routing, session và quyền đọc kết quả.

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
# Đặt LF_INTERNAL_SERVICE_TOKEN cùng khóa của Worker, dài tối thiểu 32 ký tự.
.\.venv\Scripts\python.exe -m uvicorn matching_service.api:app --host 127.0.0.1 --port 8020 --no-access-log
```

- `GET /ready`: health + matcher version.
- `POST /v1/profiles`: categoryId, title, description, documentDetails, documents; trả profiles riêng và state.
- `POST /v1/rank`: query và tối đa 100 candidates; trả điểm, evidenceLevel và tên field so được/trùng/khác. Header `Authorization: Bearer <internal token>`.
- `profiles.py`: chuẩn hóa và lấy field, giữ profile theo từng giấy tờ.
- `scoring.py`: trọng số, quy tắc missing/conflicting, xếp hạng. Điểm không phải xác suất đúng chủ.

Xem hướng dẫn và giới hạn trong [giao diện tích hợp](../../docs/core-api/integration-contracts.md#ocr-và-đối-sánh).

### Độ tin cậy theo từng trường

Redaction bổ sung `documents[].uncertain_texts`: các dòng OCR có vấn đề chất lượng, giữ ngữ cảnh nhãn và giá trị. Đây là metadata riêng tư. Cảnh báo căn chỉnh vùng che không tự động được xem là lỗi đọc của mọi trường; policy chặn/che ảnh giữ nguyên.

Matcher kết hợp các dòng đó với khác biệt giữa hai bản OCR và xung đột dữ liệu nhập để tạo:

- `uncertainFields`: những trường được xác định là thiếu tin cậy.
- `uncertaintyUnknown`: có cảnh báo tổng quát nhưng chưa xác định được phạm vi, hoặc mô tả chưa được OCR xác nhận theo cùng định danh.
- `inputConflicts`: các xung đột theo trường, tiếp tục đọc được từ profile cũ.

Core giữ metadata này khi lưu profile và gửi ứng viên tới `/v1/rank`, giữ `uncertain_texts` khi chuyển OCR sang `/v1/profiles`. Các trường bổ sung là tùy chọn trong giao thức v2, lưu trong JSON hiện hữu, không cần migration.

Chỉ trừ 15 điểm khi trường thiếu tin cậy thực sự tham gia phép so. Nếu Lost chỉ có tên, xung đột ở nơi cấp hoặc niên khóa không làm giảm điểm tên. Chỉ khớp tên vẫn là bằng chứng `weak`, kể cả điểm 100; điểm không phải xác suất đúng chủ. Mâu thuẫn chắc chắn ở tên, ngày sinh, năm sinh, lớp hoặc mã giấy tờ vẫn loại cặp khi cảnh báo chỉ nằm ở trường khác. Mâu thuẫn trên chính trường thiếu tin cậy giữ cách chấm thận trọng hiện có và không được nâng thành bằng chứng mạnh.

Với profile cũ không có `uncertainFields`, các trường trong `inputConflicts` vẫn được xét riêng. Cờ `uncertain=true` tổng quát không được tự biến thành danh sách mọi trường: nó chỉ giới hạn bằng chứng ở `weak`, không tự trừ điểm hay giúp mâu thuẫn ở trường khác thoát điều kiện loại. Mã giấy tờ thiếu tin cậy hoặc chưa biết phạm vi OCR không được dùng một mình làm định danh mạnh. Nhiều thẻ vẫn được đối sánh bằng từng profile, không ghép tên trên thẻ này với ngày sinh trên thẻ khác.

Điểm/gợi ý đã lưu không tự được tính lại. Bản sửa không reset job hoặc sửa dữ liệu cũ; việc xử lý lại cần quy trình riêng do người có quyền thực hiện. Khi triển khai sau này cần cập nhật Core/worker, Matching Service và Redaction Service; phần tính điểm này không cần đổi APK. Không suy ra lỗi job `failed` trên deployment đã được khắc phục chỉ vì test local qua.

### Log chẩn đoán và kiểm thử local

Core ghi log theo tên bước, mã job/post, revision, attempts và mã lỗi an toàn: HTTP status hoặc SQLSTATE. Không ghi token, signed URL, OCR, ảnh, response body hay exception thô. Worker chạy trong Core dùng logger có cấu trúc của Fastify; worker độc lập ghi JSON lines. Tham khảo [báo cáo kiểm thử local](../../docs/document-fixes-local-verification.md) để chạy test và xem các thông tin còn cần lấy từ staging.
