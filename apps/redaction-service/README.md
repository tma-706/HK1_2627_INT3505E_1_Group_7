# OCR & Redaction Service — Campus Lost & Found

Module đọc chữ trong ảnh giấy tờ và che các vùng nhạy cảm để phục vụ hệ thống Lost & Found. Luồng hiện tại chạy cục bộ trên **CPU**, sử dụng model pretrained, không cần GPU hay huấn luyện thêm.

Hai đầu ra được tách riêng:

- **Dữ liệu nội bộ cho backend:** toàn bộ nội dung OCR, tọa độ chữ, điểm tin cậy, vùng đã che và cảnh báo.
- **Ảnh đã xử lý:** che mã định danh, địa chỉ, QR/mã vạch và khuôn mặt theo policy. Ảnh vẫn cần được kiểm tra trước khi công khai.

**Trạng thái:** đã có CLI và REST API nội bộ. Core/Worker điều phối OCR, preview, duyệt ảnh và publication; đối sánh giấy tờ thuộc service RapidFuzz riêng. Xem [handout tích hợp và chạy APK qua Wi-Fi](../../docs/document-integration-handout.md).

Trong monorepo, service nằm tại `apps/redaction-service/` và dùng venv riêng `.venv/`. Xem [chuẩn bị môi trường và điểm ghép Worker](INTEGRATION.md) trước khi tích hợp; các lệnh dưới đây chạy từ thư mục service.

## 1. Chức năng hiện có

| Chức năng | Cách xử lý |
| --- | --- |
| Đọc chữ trong ảnh | PaddleOCR phát hiện vùng chữ và đọc lần đầu; VieSVTR đọc lại từng dòng để bổ sung tiếng Việt |
| Lưu kết quả OCR | Giữ cả hai kết quả đọc, confidence và tọa độ; không thay thế ảnh gốc bằng text đã che |
| Ghép dòng thành hàng | Gom các mảnh chữ dựa trên vị trí để áp dụng policy |
| Gom OCR theo tài liệu | Dò viền tài liệu, khoảng trống OCR và field lặp lại; xuất từng nhóm trong `documents` |
| Che mã định danh | Rule theo nhãn, dạng số/chữ–số, các mảnh số và ngữ cảnh |
| Che địa chỉ | Rule theo nhãn, dấu hiệu hành chính và các dòng tiếp nối |
| Che QR/mã vạch | Phát hiện trực tiếp từ ảnh bằng OpenCV |
| Che khuôn mặt | YuNet phát hiện mặt; tô đen vùng mặt có nới biên |
| Giữ thông tin phục vụ tìm kiếm | Họ tên, tên trường và ngày tháng được giữ theo policy mặc định |
| Cảnh báo chất lượng | Ghi nhận OCR yếu/rỗng, hai model đọc số khác nhau và vùng nhạy cảm chưa định vị được |
| Kiểm soát đầu ra | Chặn ghi vào `public/` với một số lỗi quan trọng; lưu ảnh vào vùng nội bộ |

Phân loại thông tin nhạy cảm hiện dùng **rule và hình học trên kết quả OCR**. GLiNER là thử nghiệm riêng, chưa tham gia luồng chính.

## 2. Luồng xử lý

```text
Thư mục ảnh JPG / JPEG / PNG
          |
          v
Chỉnh hướng EXIF, chuyển RGB, thu nhỏ theo max-side
          |
          v
PaddleOCR: phát hiện vùng chữ + nhận dạng lần đầu + word box
          |
          v
Kiểm tra hướng chữ; có thể xoay 90 độ và OCR lại
          |
          v
Cắt/nắn từng dòng -> VieSVTR đọc tiếng Việt
          |
          v
Gom theo tài liệu -> ghép hàng trong từng nhóm -> áp dụng policy
          |
          v
Phát hiện QR/mã vạch và khuôn mặt -> ghép mask
          |
          v
Đánh giá cảnh báo -> lưu JSON nội bộ + mask + ảnh đã xử lý
```

OCR và phát hiện mặt chạy bằng model cục bộ. Các model được khởi tạo trước vòng lặp xử lý ảnh; pipeline chính không gọi LLM hoặc dịch vụ OCR bên ngoài.

## 3. Công nghệ và model

| Thành phần | Vai trò |
| --- | --- |
| Python | Môi trường hiện tại: Python 3.12.13 trên Windows |
| PaddleOCR / PaddlePaddle | Chạy `PP-OCRv5_mobile_det` và `latin_PP-OCRv5_mobile_rec` trên CPU |
| VieSVTR v7 / ONNX Runtime | Đọc lại các dòng chữ tiếng Việt trên CPU |
| OpenCV Contrib | Xử lý hình học, QR/mã vạch và chạy YuNet |
| YuNet ONNX | Phát hiện vị trí khuôn mặt, không nhận diện danh tính |
| Pillow / NumPy | Đọc, biến đổi ảnh và tạo mask |
| psutil | Theo dõi RAM của tiến trình |

VieSVTR được ghim revision `61bcfb92a1010a01b8d7ed59961419667abe655f`. Đường dẫn và revision nằm trong `redaction_service/paths.py`.

## 4. Chuẩn bị môi trường

Chạy các lệnh dưới đây từ **thư mục gốc chứa README này**. Ví dụ dùng PowerShell trên Windows.

### Máy đang có sẵn môi trường

Nếu đã có `.venv/` và đầy đủ model thì dùng trực tiếp, không cần tạo lại môi trường:

```powershell
.\.venv\Scripts\python.exe --version
```

### Máy mới clone source

Tạo virtual environment và cài các dependency đã khai báo:

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

`requirements.txt` tham chiếu `requirements/vi.txt`. Các phiên bản đang phản ánh môi trường phát triển hiện tại; chưa xác nhận việc dựng lại từ đầu trên mọi hệ điều hành. Cài thư viện xong vẫn phải chuẩn bị model ở bước tiếp theo.

OpenCV hiện được cung cấp bởi `opencv-contrib-python`. Tránh cài thêm các biến thể OpenCV khác vào cùng môi trường. `requirements/ner.txt` dành cho thử nghiệm NER, không cần cài để chạy pipeline chính.

## 5. Chuẩn bị model

**`models/` được Git ignore. Clone repo không tự mang theo model.** Môi trường hiện có đã lưu model cục bộ; máy mới cần nhận bộ model từ nhóm hoặc chuẩn bị từ nguồn tương ứng.

Cấu trúc cần có:

```text
models/
├── official_models/
│   ├── PP-OCRv5_mobile_det/          # Trọn bộ file model PaddleOCR
│   └── latin_PP-OCRv5_mobile_rec/    # Trọn bộ file model PaddleOCR
├── viesvtr/
│   ├── revision.txt
│   ├── viesvtr/                     # Mã Python, gồm infer.py và các phụ thuộc
│   ├── weights/
│   │   └── viesvtr_v7.onnx
│   ├── LICENSE
│   └── provenance.json
└── yunet/
    ├── face_detection_yunet_2023mar.onnx
    ├── LICENSE
    └── provenance.json
```

Cách đơn giản nhất để tái lập môi trường nhóm là chép nguyên các thư mục model tương ứng từ máy đang chạy được, giữ nguyên cấu trúc và metadata nguồn. Không cần chép model GLiNER cho pipeline chính.

- PaddleOCR dùng đường dẫn model cục bộ được cấu hình trong `redaction_service/ocr.py`.
- VieSVTR cần cả mã tiền xử lý/giải mã và file ONNX; chỉ chép weight là chưa đủ. `revision.txt` phải khớp revision trong code.
- Chưa có script dựng tự động toàn bộ model OCR từ máy trắng trong repo này.

Riêng YuNet có script tải model đã ghim revision và kiểm tra SHA256:

```powershell
.\.venv\Scripts\python.exe scripts/download_face_model.py
```

Lệnh tải YuNet cần Internet. Nếu bật che mặt mà thiếu model hoặc checksum không khớp, chương trình báo lỗi trước khi xử lý ảnh. Luồng inference chính dùng các model đã chuẩn bị cục bộ.

## 6. Chạy xử lý ảnh

Tạo thư mục input nếu chưa có:

```powershell
New-Item -ItemType Directory -Force data/input/manual
```

Đặt ảnh vào `data/input/manual/`, sau đó chạy:

```powershell
.\.venv\Scripts\python.exe -m redaction_service --images data/input/manual --out outputs/redaction/manual
```

Chạy riêng một ảnh bằng cách truyền thẳng đường dẫn file:

```powershell
.\.venv\Scripts\python.exe -m redaction_service --images data/input/manual/tsv.jpg --out outputs/redaction/tsv_only
```

Lưu ý đầu vào:

- Hỗ trợ `.jpg`, `.jpeg`, `.png`, không phân biệt hoa/thường.
- `--images` nhận một file ảnh hoặc thư mục. Khi truyền thư mục, chỉ đọc các file ngay trong đó, không duyệt thư mục con.
- Không để hai ảnh cùng phần tên trước đuôi, ví dụ `card.jpg` và `card.png`, vì sẽ trùng tên đầu ra.
- Nên chụp rõ, đủ sáng và một giấy tờ mỗi ảnh để thuận tiện cho OCR và kiểm tra.

Xem các tùy chọn:

```powershell
.\.venv\Scripts\python.exe -m redaction_service --help
```

| Tham số | Mặc định | Ý nghĩa |
| --- | --- | --- |
| `--images` | Bắt buộc | File ảnh hoặc thư mục ảnh đầu vào |
| `--out` | `outputs/redaction/latest` dưới gốc dự án | Thư mục kết quả |
| `--policy` | `configs/redaction_policy.json` dưới gốc dự án | File policy |
| `--threads` | `8` | Số thread cấu hình cho OCR/ONNX |
| `--max-side` | `1600` | Cạnh dài tối đa sau bước thu nhỏ ảnh |
| `--ram-limit` | `6` | Ngưỡng RAM RSS của tiến trình, tính theo GiB; vượt ngưỡng sẽ dừng tiến trình |

Các giá trị giới hạn phải dương. Nếu tiến trình bị dừng hoặc lỗi giữa chừng, các ảnh trước đó có thể đã có output nhưng bản tổng kết của cả lần chạy có thể chưa được ghi. Đây chưa phải cơ chế chạy job có retry/transaction.

## 7. Đọc kết quả

```text
outputs/redaction/manual/
├── public/
│   └── <ten_anh>.png              # Ảnh đã xử lý, chưa đồng nghĩa đã duyệt
└── private/
    ├── ocr/<ten_anh>.json        # OCR đầy đủ và trạng thái xử lý
    ├── masks/<ten_anh>.png       # Mask để đối chiếu
    ├── candidates/              # Ảnh bị chặn khỏi public/
    ├── previous_public/         # Ảnh public cũ khi chạy lại cùng tên
    └── summary.json             # Tổng kết lần chạy hoàn tất
```

### Các trường JSON quan trọng

| Trường | Nội dung |
| --- | --- |
| `schema_version` | Phiên bản cấu trúc output, hiện là `2` |
| `source_file` | Tên ảnh đầu vào |
| `coordinate_space` | Kích thước ảnh đã xử lý và góc xoay bổ sung |
| `full_text` | Text tiếng Việt theo thứ tự các nhóm tài liệu; phần chưa gán nhóm nằm cuối |
| `lines` | Từng dòng với `latin`, `vietnamese`, confidence, polygon và word box |
| `rows` | Hàng trong từng nhóm, có `document_id`; phân tích policy nằm trong `decision.analyses` |
| `documents` | Mảng nhóm tài liệu, mỗi nhóm có `id`, `full_text`, `latin_full_text`, `line_indices`, `row_indices`, `text_bounds` và nguồn ranh giới |
| `document_grouping` | Phương pháp/trạng thái gom, số nhóm, thời gian, các dòng chưa gán và cảnh báo |
| `dt_polys` | Polygon vùng chữ phát hiện bởi PaddleOCR |
| `redactions` | Các vùng che và lý do; có thể gồm chữ, QR/mã vạch và mặt |
| `quality_issues` | Các tín hiệu về chất lượng OCR |
| `review_reasons` | Danh sách lý do cần kiểm tra |
| `blocking_reasons` | Những lý do khiến ảnh bị chặn khỏi `public/` |
| `review_required` | Có cảnh báo được code ghi nhận hay không |
| `publication_status` | `blocked`, `needs_review` hoặc `unreviewed` |
| `public_image` | Đường dẫn tương đối đến ảnh trong `public/`, hoặc `null` khi bị chặn |
| `private_candidate` | Đường dẫn tương đối đến ảnh bị chặn, hoặc `null` |
| `archived_previous_public` | Đường dẫn tương đối đến ảnh public cũ được lưu lại, nếu có |
| `visual_detection` | Thống kê phát hiện mặt/QR và thời gian xử lý |
| `policy`, `viesvtr_revision` | Policy và revision dùng trong lần xử lý |

Tọa độ ứng với **ảnh sau chỉnh hướng và thu nhỏ**, không mặc nhiên là tọa độ ảnh gốc lúc upload. Các đường dẫn output trong JSON tính tương đối từ thư mục `--out`, không phải URL frontend.

`full_text` là nội dung OCR để xử lý tiếp, chưa phải bộ field chuẩn hóa như `full_name`, `date_of_birth`, `document_number`. Pipeline chưa tự tạo các field matching đó.

### Ảnh có nhiều giấy tờ

Luồng chính tự động gom OCR ngay sau khi nhận dạng. Một ảnh đầu vào vẫn có một JSON, chứa các nhóm riêng trong `documents`. Backend đọc OCR của từng nhóm như sau:

```python
for document in result["documents"]:
    text = document["full_text"]
    lines = [result["lines"][i] for i in document["line_indices"]]
```

Chỉ số tham chiếu tới mảng `lines`/`rows` cấp ngoài; tọa độ vẫn thuộc ảnh đã chỉnh hướng/thu nhỏ, không chuyển sang ảnh crop. `document_1` là ID cục bộ trong ảnh, không phải danh tính người. Gom theo giấy tờ không tự đối chiếu hai mặt của cùng một giấy tờ hoặc phân biệt chủ thẻ với người ký.

Bộ gom dùng viền tứ giác nhìn thấy trong ảnh; khi viền không đủ rõ, dùng các khoảng trống theo hai chiều trên tọa độ OCR đã khử nghiêng, kèm bằng chứng field lặp lại. Hỗ trợ nhiều nhóm và nhiều cách bố trí; không cố định số thẻ, vị trí hoặc tên người/địa danh. Các panel nằm trong một tờ có viền ngoài rõ được ưu tiên giữ thành một tài liệu. Không thêm model hoặc chạy OCR lần thứ hai để gom nhóm.

`document_grouping.status` là `multiple_regions`, `single_region`, `unresolved` hoặc `empty`. `single_region` chỉ nói rằng chưa tách ra nhiều vùng, không chứng minh ảnh có đúng một giấy tờ. Các trường hợp nhiều nhãn họ tên nhưng không tách rõ, hoặc một dòng OCR băng qua nhiều tài liệu sẽ báo `document_grouping_unresolved`. Dòng ngoài các vùng/không gán được chắc chắn vẫn giữ trong `lines` và `unassigned_line_indices`; không gán đại cho một người. Mọi dòng OCR được giữ đúng một lần trong các nhóm hoặc danh sách chưa gán.

Ranh giới suy ra từ hình học vẫn là heuristic: ảnh chồng thẻ, thẻ chạm nhau, mất viền, OCR thiếu nhãn hoặc một detection gộp chữ từ hai thẻ có thể không tách được. Khi `unresolved`, backend cần kiểm tra trước khi dùng các nhóm để tạo hồ sơ. Cảnh báo gom không thay thế các cảnh báo về OCR/redaction.

### Ý nghĩa trạng thái

| Trạng thái | Điều kiện hiện tại | Nơi lưu ảnh |
| --- | --- | --- |
| `blocked` | Có `unresolved_sensitive_span`, `identifier_value_missing` hoặc `empty_ocr` | `private/candidates/`; `public_image = null` |
| `needs_review` | Có cảnh báo khác nhưng không thuộc nhóm chặn | `public/`, vẫn cần duyệt |
| `unreviewed` | Chưa ghi nhận cảnh báo | `public/`, vẫn chưa được duyệt |

**Không có trạng thái `approved` trong pipeline hiện tại.** `review_required = false` chỉ có nghĩa là code chưa ghi nhận cảnh báo, không xác nhận ảnh đã che đầy đủ. Tên thư mục `public/` cũng không thay thế bước duyệt.

Khi chạy lại cùng tên trong cùng thư mục output, ảnh public cũ được chuyển vào `private/previous_public/` trước khi ghi kết quả mới. Nên dùng thư mục output riêng cho từng lần kiểm tra để dễ đối chiếu.

## 8. Điều chỉnh policy

Sửa `configs/redaction_policy.json` hoặc truyền file riêng qua `--policy`.

| Cấu hình | Giá trị hiện tại | Vai trò |
| --- | --- | --- |
| `redact_faces` | `true` | Bật che khuôn mặt |
| `redact_dates` | `false` | Giữ ngày tháng theo policy hiện tại |
| `detect_machine_readable_codes` | `true` | Bật dò QR/mã vạch |
| `min_ocr_confidence` | `0.8` | Ngưỡng tạo cảnh báo OCR yếu |
| `face_score_threshold` | `0.7` | Ngưỡng phát hiện mặt |
| `face_max_side` | `640` | Cạnh dài tối đa ảnh đưa vào bộ dò mặt |
| `face_margin_ratio` | `0.2` | Biên nới vùng che mặt mỗi phía |
| `group_documents` | `true` | Bật gom OCR theo tài liệu (policy v5) |
| `document_min_area_ratio` | `0.04` | Diện tích tối thiểu của viền tài liệu so với ảnh |
| `document_min_lines` | `3` | Số dòng tối thiểu để một vùng có thể tham gia tách |
| `document_gap_min_heights` | `1.0` | Khoảng trống tối thiểu tính theo chiều cao chữ |
| `document_row_gap_heights` | `8.0` | Giới hạn ghép nhãn/giá trị xa nhau trong một nhóm; khoảng xa cần có nhãn trống |
| `identifier_labels`, `address_labels` | Danh sách nhãn | Tín hiệu nhận biết mã và địa chỉ |

Rule xét cả nhãn, cấu trúc chuỗi và vị trí; không chỉ che khi gặp một nhãn cố định. Ví dụ, một hàng có ngày sinh và MSSV cần giữ phần ngày sinh, chỉ che mã. Nếu không định vị chính xác được vùng nhạy cảm trong hàng trộn, hệ thống ghi cảnh báo và có thể chặn ảnh.

Mã ngắn, số không nhãn và địa chỉ thiếu cấu trúc rõ có thể bị che thừa hoặc bỏ sót. Sau khi đổi policy, chạy kiểm thử và kiểm tra ảnh đại diện trước khi dùng kết quả mới.

## 9. Kiểm thử và công cụ kiểm tra

Chạy bộ kiểm thử có sẵn:

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
```

Các test kiểm tra logic policy, ngày/địa chỉ, ánh xạ vùng che, trạng thái xuất ảnh và xử lý hình ảnh. Một số test thuộc benchmark/NER thử nghiệm; unit test không thay thế đánh giá OCR trên ảnh thực tế.

Kiểm tra lại policy/mask trên JSON OCR đã lưu, không chạy lại model OCR:

```powershell
.\.venv\Scripts\python.exe -m benchmarks.replay_redaction --ocr-dir outputs/redaction/manual/private/ocr --images data/input/manual --out outputs/verification/span_policy
```

Giữ ảnh nguồn tương ứng và dùng thư mục output riêng. Hướng dẫn benchmark cũ ở [docs/benchmark_guide.md](docs/benchmark_guide.md); policy, số đo và phạm vi của benchmark cũ có thể khác pipeline hiện tại.

## 10. Cấu trúc source

```text
redaction_service/
├── __main__.py       # Điểm chạy python -m redaction_service
├── cli.py            # Tham số CLI, điều phối và tổng kết
├── ocr.py            # Khởi tạo model, đọc dòng và cảnh báo chất lượng
├── layout.py         # Ghép dòng thành hàng
├── documents.py      # Gom OCR theo vùng tài liệu và báo trường hợp chưa tách rõ
├── policy.py         # Rule cho mã, địa chỉ và phần thông tin giữ lại
├── text_regions.py   # Offset text và ánh xạ giữa kết quả đọc
├── projection.py     # Chiếu span ký tự sang vùng chữ
├── masking.py        # Áp dụng policy và tạo mask chữ
├── faces.py          # Phát hiện khuôn mặt bằng YuNet
├── visual.py         # Kết hợp mask mặt và QR/mã vạch
├── publication.py    # Trạng thái, lưu ảnh và JSON
├── common.py         # Tiện ích ảnh, text, JSON, theo dõi RAM
├── paths.py          # Đường dẫn tài nguyên và revision
└── semantic.py       # Thử nghiệm NER riêng, chưa dùng trong CLI chính

configs/              # Policy chính và cấu hình thử nghiệm
requirements/         # Phụ thuộc OCR tiếng Việt và NER thử nghiệm
scripts/              # Script tải YuNet
tests/                # Kiểm thử
benchmarks/           # Baseline, benchmark và công cụ kiểm tra lại mask
docs/                 # Hướng dẫn, báo cáo lịch sử
data/input/           # Ảnh đầu vào cục bộ, Git ignore
data/templates/       # Tài liệu/thẻ giả phục vụ kiểm tra
models/               # Model cục bộ, Git ignore
outputs/              # Kết quả cục bộ, Git ignore
```

## 11. Hướng tích hợp với hệ thống chung

Đây là hướng tích hợp tiếp theo, **chưa phải API đã triển khai**:

1. Backend lưu ảnh gốc ở vùng riêng và tạo job xử lý.
2. Worker/module gọi pipeline OCR và redaction bằng model đã load.
3. Backend lưu OCR đầy đủ, cảnh báo và trạng thái ở vùng có kiểm soát truy cập.
4. Chỉ xuất bản ảnh sau khi kiểm tra trạng thái và hoàn tất quy trình duyệt.
5. Nhánh matching có thể dùng OCR để trích trường, chuẩn hóa và đối chiếu; nhánh SigLIP2 xử lý mô tả/ảnh theo thiết kế của hệ thống chung.

Không phục vụ cả `outputs/`, `private/` hay `data/input/` bằng static hosting. File JSON OCR vẫn chứa thông tin gốc dù ảnh đã được che. Nếu cần API thường trực, cần bổ sung lớp API/worker, xác thực, quản lý job và tái sử dụng model giữa các request.

## 12. Giới hạn hiện tại

- OCR có thể thiếu dấu, đọc sai ký tự/số hoặc bỏ sót vùng mờ, lóa, nghiêng và chữ nhỏ.
- Confidence là tín hiệu của model, không phải xác suất mọi nội dung trên giấy tờ đã được đọc đúng.
- Phát hiện mặt và QR/mã vạch có thể bỏ sót; không phát hiện được không chứng minh ảnh không chứa chúng.
- Che mặt chỉ che vùng phát hiện được, không tự che toàn bộ khung chân dung, tóc hoặc quần áo.
- Gom OCR theo vùng tài liệu chưa tạo thành hồ sơ chuẩn hóa; ảnh chồng thẻ/ranh giới mơ hồ có thể chưa tách được. Phải đọc trạng thái gom và các dòng chưa gán.
- Rule vẫn có thể che nhầm hoặc bỏ sót, đặc biệt với mã không nhãn và địa chỉ không rõ cấu trúc.
- Chưa có API, lưu trữ tập trung, job retry, matching hoặc quy trình duyệt hoàn chỉnh.
- Không công bố số đo độ chính xác/tốc độ tổng quát từ các thử nghiệm cục bộ chưa cùng điều kiện.

## 13. Git và giấy phép model

`.gitignore` loại `.venv/`, `venv/`, `.python/`, `models/`, `.cache/`, `.deps/`, bytecode, dữ liệu cục bộ trong `data/`, `outputs/`, báo cáo trong `docs/reports/`, tài liệu cũ trong `docs/archive/` và file `.env` bí mật. Hai file `.gitkeep` giữ cấu trúc input/output rỗng. Source benchmark, helper NER và tài liệu hướng dẫn benchmark vẫn được giữ để đối chiếu và chạy các test liên quan.

VieSVTR trong bộ model hiện tại có giấy phép **CC BY-NC 4.0**, theo `models/viesvtr/LICENSE` và `provenance.json`. YuNet tải bằng script đi kèm giấy phép MIT và metadata nguồn. Khi chia sẻ bộ model, giữ giấy phép và thông tin nguồn tương ứng; kiểm tra điều kiện sử dụng trước khi triển khai thương mại.
