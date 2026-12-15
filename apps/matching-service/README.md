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

Tests: cài `httpx`, rồi `python -m unittest discover -s tests -v`. Hướng dẫn đầy đủ và giới hạn: [giao diện tích hợp](../../docs/core-api/integration-contracts.md#ocr-và-đối-sánh).
