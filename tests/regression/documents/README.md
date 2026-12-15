# Test hồi quy giấy tờ và preview

Chạy ở thư mục gốc repository sau khi cài dependency root và Core. Các test dùng dữ liệu giả, không cần `.env`, Render, PostgreSQL, tài khoản hay model OCR. HTTP trong test chỉ bind loopback với cổng ngẫu nhiên.

```powershell
npm run test:documents
npm run check:clients
.\apps\matching-service\.venv\Scripts\python.exe -m unittest discover -s apps/matching-service/tests -p test_field_reliability.py -v
.\apps\redaction-service\.venv\Scripts\python.exe -m unittest discover -s apps/redaction-service/tests -p test_uncertain_metadata.py -v
```

Trên Linux/macOS dùng Python tương ứng của từng môi trường thay cho đường dẫn `Scripts/python.exe`.

- `core-worker.test.mjs`: adapter HTTP, log theo bước, HTTP/DB errors, retry/lease, cập nhật trạng thái, worker loop và metadata của profile cũ/mới. Database được mô phỏng trong bộ nhớ; không kiểm tra SQL/grants/RLS thật.
- `preview.test.cjs`: dùng React 19.3 và `react-test-renderer` cùng phiên bản; chỉ stub host native Image/Text/View, dùng hook và lifecycle React thật. Kiểm tra token polling, ảnh/job mới, phục hồi tải, URL S3 và kết nối `DocumentPhotoReview`. Không thay thế kiểm tra hình ảnh trên thiết bị Android thật.
- Python matcher: tính điểm theo trường, cờ OCR không rõ phạm vi, profile cũ, trường định danh và nhiều thẻ. Bao gồm validation API.
- Python redaction: OCR được mô phỏng trên ảnh tổng hợp để kiểm tra metadata tách theo thẻ và giữ policy chặn; không chạy model hay kiểm tra độ chính xác nhận dạng ảnh thực.

Test Node biên dịch TSX trong bộ nhớ bằng TypeScript để chạy component trong renderer; không cần Metro, emulator hoặc build APK. Test phụ thuộc build `apps/core/dist` do `npm run test:documents` thực hiện trước.
