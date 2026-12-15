# Handout benchmark OCR tiếng Việt

## Luồng che địa chỉ và mã định danh mới

Theo yêu cầu mới, chạy module `redaction_service` cho thử nghiệm Lost & Found:

```powershell
.\venv\Scripts\python -m redaction_service --images data/input/manual --out outputs/redaction/manual
```

Ảnh đã che ở `outputs/redaction/manual/public/`; toàn bộ OCR ở `outputs/redaction/manual/private/ocr/` chỉ dành cho backend. JSON lưu cả hai lượt đọc, mọi dòng kể cả dòng có số, polygon, confidence, các hàng đã ghép và lý do che. Backend chưa được tích hợp trong repo này; không đưa thư mục `private` ra frontend.

Policy ở `configs/redaction_policy.json`, không chứa tên người, tên trường hay địa chỉ cụ thể. Nhãn chỉ là một tín hiệu. Mã không nhãn được xét theo chuỗi số dài, mã chữ–số, các nhóm số cùng hàng; không buộc MSSV có đúng 10 chữ số. Mảnh số ngắn chưa rõ được che theo hướng thận trọng và ghi vào `review_reasons`. Địa chỉ xét nhãn, dấu hiệu hành chính và dòng tiếp theo gần/cùng lề. Họ tên, tên trường, chữ thông thường và ngày tháng được giữ theo phạm vi đã chốt. Có thể đổi `redact_dates` trong policy nếu muốn che ngày tháng. Mã vạch/QR được dò để che vì có thể chứa chính mã định danh.

Đây vẫn là heuristic trên kết quả OCR: có thể sót vùng không phát hiện, mã ngắn hoặc địa chỉ không có dấu hiệu rõ; `publication_status` ban đầu là `unreviewed`. Kiểm tra ảnh trước khi dùng công khai. Đã mở và kiểm tra cả hai ảnh blx/tsv sau thay đổi; 18 kiểm thử đạt. Lần chạy mới: blx 7,55 giây (có xoay và OCR lại), tsv 4,06 giây, RSS đỉnh 0,83 GB. Số đo này chưa warm-up, không so trực tiếp với benchmark bên dưới.

Baseline `benchmarks/benchmark_ocr.py` và các số liệu cũ được giữ nguyên nội dung. `benchmarks/benchmark_vi.py` chỉ cập nhật import và đường dẫn sau khi chuyển thư mục. Phần dưới ghi quy trình benchmark theo handout ban đầu, với policy che mặc định khác luồng mới. Báo cáo cũ trong `docs/reports/` ghi đường dẫn tại thời điểm đo; tra `docs/reports/reorganization_manifest.json` để đối chiếu vị trí mới.

Dec 8, 2026 · @Isaac Tran

## Tóm tắt

Benchmark này trả lời một câu: OCR có sẵn, chạy CPU trên laptop (Intel 7 150U, RAM 16 GB), có đủ tốt để đọc MSSV và che chữ trên thẻ không. Không train, không GPU, chưa ghép vào code của nhóm.

**Có phải chụp ảnh, nhưng chỉ ở vòng 2.** Vòng 1 script tự tạo ảnh. Vòng 2 in 6 thẻ giả ra rồi chụp 30 tấm bằng điện thoại. Không dùng thẻ sinh viên hay CCCD thật.

| Vòng | Ảnh | Để biết | Thời gian ước tính |
| --- | --- | --- | --- |
| 1 | 10 thẻ giả script tự tạo | Cài đặt ổn chưa, nhanh hay chậm | 15 phút |
| 2 | 30 ảnh tự chụp | OCR có đọc được ảnh giống thực tế không | 45–60 phút |

Thư mục gốc là `G:\redaction-service`. Giữ nguyên `benchmarks/benchmark_ocr.py` làm baseline; dùng `benchmarks/benchmark_vi.py` để đọc tiếng Việt, xuất field và che chữ. Thẻ giả để in ở `data/templates/the_gia_de_in.pdf`.

## Bước 1: Cài đặt và chạy thử

Bước này không cần chụp ảnh. Cần Windows, Python 3.11 hoặc 3.12, và cắm sạc laptop khi đo.

Mở PowerShell, chạy lần lượt các lệnh dưới. Mọi thư viện đều cài vào `venv`, không cài vào Python chung của máy.

```powershell
cd G:\redaction-service
.\venv\Scripts\python -m pip install onnxruntime huggingface_hub
.\venv\Scripts\python -m benchmarks.benchmark_vi
```

Workspace đã có Python 3.12 và `venv`: không tạo lại, không cài vào Python chung. Không cài `opencv-python-headless`. Model đã lưu trong `models`; VieSVTR v7 ONNX dùng CPU, revision `61bcfb92a1010a01b8d7ed59961419667abe655f`, giấy phép CC BY-NC 4.0 (phi thương mại), nguồn [ngocthua830/viesvtr](https://huggingface.co/ngocthua830/viesvtr).

**Đạt khi:** màn hình in ra phần `KẾT QUẢ`, và thư mục `outputs/benchmarks/vietnamese\da_che` có 10 ảnh đã che chữ. Kết quả phải được đối chiếu field và kiểm tra bằng mắt.

## Bước 2: In thẻ giả và chụp 30 ảnh

In `data/templates/the_gia_de_in.pdf` ở tỉ lệ 100%, cắt ra 6 thẻ, rồi chụp mỗi thẻ 5 kiểu. Đen trắng cũng được.

| Nhóm | Cách chụp | Tên file, ví dụ thẻ 2099000017 |
| --- | --- | --- |
| ro | Chụp thẳng, đủ sáng, thẻ chiếm khoảng 80% bề ngang ảnh | `2099000017_ro_1.jpg` |
| nghieng | Xoay thẻ hoặc nghiêng máy khoảng 15–30 độ | `2099000017_nghieng_1.jpg` |
| xa | Lùi ra, thẻ chiếm khoảng 25% bề ngang ảnh | `2099000017_xa_1.jpg` |
| mo | Hơi rung tay hoặc thiếu sáng, mắt vẫn đọc được | `2099000017_mo_1.jpg` |
| loa | Bọc thẻ bằng túi nilon trong hoặc băng keo trong, để đèn hắt vào | `2099000017_loa_1.jpg` |

- **Tên file phải bắt đầu bằng MSSV trên thẻ.** Script lấy đó làm đáp án để tự chấm. Tên nhóm viết không dấu, không có dấu gạch dưới.
- Chụp định dạng JPG. Với iPhone: Cài đặt → Camera → Định dạng → Tương thích nhất.
- Đặt thẻ trên vài nền khác nhau: bàn gỗ, vải, nền gạch.
- Chuyển ảnh sang laptop bằng cáp hoặc Google Drive. Zalo và Messenger có thể nén ảnh, làm sai kết quả.
- Bỏ cả 30 ảnh vào thư mục `G:\redaction-service\data\input\captured`.

Chưa có máy in thì mở PDF trên màn hình rồi chụp tạm. Ảnh kiểu này hay bị sọc, nên không dùng làm số liệu báo cáo.

## Bước 3: Chạy benchmark và soát ảnh đã che

Script tự chấm MSSV đúng hay sai. Việc còn lộ chữ hay không thì phải nhìn bằng mắt.

```powershell
cd G:\redaction-service
.\venv\Scripts\python -m benchmarks.benchmark_vi --images data/input/captured --out outputs/benchmarks/captured
```

1. Mở từng ảnh trong `outputs/benchmarks/captured\da_che`, phóng to xem còn đọc được MSSV hay ngày sinh không. Còn đọc được một chữ số của MSSV hoặc ngày sinh cũng tính là lộ. Họ tên hiện ra không tính là lộ; tên trường, tiêu đề và họ tên cần được giữ.
2. Mở `outputs/benchmarks/captured\ket_qua.csv`, ghi `co` hoặc `khong` vào cột `con_lo_chu` cho từng ảnh.
3. Lưu lại thành tên khác, ví dụ `ket_qua_da_soat.csv`, vì chạy lại script sẽ ghi đè file cũ.

Chân dung và QR chưa bị che là đúng, vì bản này chỉ xử lý chữ. Dòng "THẺ SINH VIÊN" hoặc tên trường bị che thì ghi là che nhầm, không phải lộ thông tin.

## Bước 4: Ghi kết quả và chọn bước tiếp

Điền hai bảng này. Các mục tiêu là mốc tạm, nhóm chỉnh lại được.

| Nhóm ảnh | MSSV đúng (/6) | Ảnh còn lộ chữ (/6) | Mục tiêu |
| --- | --- | --- | --- |
| ro |  |  | Đúng 6/6, lộ 0 |
| nghieng |  |  | Đúng từ 5/6, lộ 0 |
| xa |  |  | Ghi nhận |
| mo |  |  | Ghi nhận |
| loa |  |  | Ghi nhận |

| Tốc độ và RAM | Kết quả | Mục tiêu |
| --- | --- | --- |
| Trung vị mỗi ảnh (giây) |  | Dưới 5 |
| Ảnh chậm nhất (giây) |  | Dưới 10 |
| RAM đỉnh (GB) |  | Dưới 4 |

Dựa vào chỗ chưa đạt để chọn việc làm tiếp:

| Kết quả | Làm tiếp |
| --- | --- |
| Đạt hết | Thêm che mặt và QR, rồi bọc FastAPI |
| Nhóm xa sai nhiều | Thêm bước cắt thẻ rồi OCR lần hai |
| Nhóm ro sai nhiều | Báo ảnh sai và nguyên nhân từ audit; không tự đổi model hoặc hạ ngưỡng |
| Che lệch, hở vài nét chữ | Tăng phần đệm quanh vùng che |
| Nhóm mo, loa sai nhiều | Nhắc chụp lại, cho người nhặt tự gõ MSSV |
| Chậm hơn 5 giây | Thử `--threads 4`, sau đó `--max-side 1280` |

## Lỗi hay gặp

Kết quả vòng 1 và giới hạn được ghi trong `docs/reports/BAO_CAO_VI.txt`. Khi chạy với ảnh mới, giữ lại log và kiểm tra mọi ảnh đã che.

| Hiện tượng | Cách xử lý |
| --- | --- |
| `py` không chạy hoặc báo không có Python 3.12 | Cài Python 3.12 từ python.org, mở lại PowerShell |
| `ConvertPirAttribute2RuntimeAttribute` | Đang dùng PaddlePaddle 3.3, chạy lại dòng cài đặt ở Bước 1 |
| Không mở được file model | Kiểm tra đường dẫn model và revision, giữ nguyên model đã ghim |
| `DỪNG: RAM ... vượt 6.0 GB` | Thử `--max-side 1280`, vẫn bị thì gửi log |
| `Không có ảnh JPG/PNG` | Ảnh đang là HEIC, đổi sang JPG |
| Không có dòng `MSSV đúng` | Tên file chưa bắt đầu bằng đủ 10 số MSSV |

Nếu dùng git, thêm `venv/`, `models/`, `data/input/` và `outputs/` vào `.gitignore` trước lần commit đầu.

## Đầu ra benchmark tiếng Việt

Mỗi ảnh có ảnh PNG trong `<out>/da_che/` và JSON trong `<out>/fields/`: `student_id`, `full_name`, `full_name_normalized`, `date_of_birth`, `school`. Field không đọc được là `null`; họ tên chỉ lấy sau nhãn, ngày sinh xuất ISO. `audit/` và `masks/` phục vụ soát lỗi; `summary.json` ghi thời gian, RAM và phiên bản. Các file fields, audit chứa thông tin từ ảnh gốc, không phải dữ liệu công khai.

Giữ các cờ `--images`, `--out`, `--threads`, `--max-side`, `--ram-limit`; đầu ra mặc định `outputs/benchmarks/vietnamese`. Không có `--images` thì tự tạo 10 thẻ giả giống baseline. Mặc định che mọi vùng phát hiện, chỉ giữ dòng không có chữ số ở cả hai lượt đọc và khớp nguyên dòng an toàn từ 0,85 hoặc nhãn họ tên trước dấu `:` từ 0,8. Dòng không chắc thì che. Chưa làm che mặt, QR, FastAPI hay Docker.
