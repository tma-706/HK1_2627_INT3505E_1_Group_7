# Báo cáo tình trạng OCR, che ảnh và đối sánh giấy tờ trước khi sửa độ tin cậy matching

**Ngày ghi nhận:** 15/12/2026, múi giờ Việt Nam.
**Dự án:** Campus Lost & Found — môn SOA.
**Mốc mã nguồn đối chiếu:** nhánh `staging/sprint-3`, commit `4c50672`.
**Phạm vi:** tình trạng quan sát và kết quả kiểm tra **trước bản sửa matching theo từng trường**.

> Đây là báo cáo về một mốc trước đó, không phải mô tả toàn bộ working tree hiện tại. Sau mốc này đã có thay đổi matching riêng ở local. Báo cáo chỉ dùng kết quả cũ: các ca chỉ khớp tên được 85/100, mức bằng chứng `weak`. Không dùng kết quả sau sửa để kết luận cho phiên bản trước sửa.
>
> Bản sửa preview ảnh nhấp nháy là thay đổi frontend riêng, đã được cài thử trên điện thoại. Cần phân biệt nó với bản sửa matching ra đời sau đó.

## 1. Tóm tắt để người tiếp nhận nắm nhanh

Có bốn vấn đề cần tách biệt:

| Vấn đề | Biểu hiện | Điều đã xác nhận ở mốc báo cáo |
| --- | --- | --- |
| Preview nhấp nháy | `blx.jpg` đã có ảnh che nhưng ảnh tải lại liên tục | Có nguyên nhân trong frontend: token URL đổi theo mỗi lần polling làm component ảnh bị tạo lại. Đã có bản sửa frontend local, chưa ghi nhận xác nhận cuối cùng của người dùng sau cài. |
| Redaction bị chặn trên hệ thống | `tsv.jpg` bị báo “Ảnh chưa đủ rõ để che an toàn” trên app | Đây là nhãn chung của `blocked`, không phải bằng chứng riêng rằng ảnh mờ. API local xử lý file gốc được; chưa lấy được lý do chặn của đúng job trên server. |
| Matching thất bại khi integrate | Tài khoản khác tạo Lost rồi thấy “Chưa xử lý được đối sánh giấy tờ” | Theo code, UI nhận trạng thái `failed` của job đối sánh. Chưa có log/metadata job thực tế để chốt exception nào trên deployment. |
| Giảm điểm matching quá rộng | Chỉ so tên nhưng vẫn bị trừ điểm vì một trường OCR khác chưa chắc chắn | Đã xác nhận từ dữ liệu và code local: profile có cờ không chắc chắn toàn hồ sơ, nên một lỗi ở nơi cấp hoặc niên khóa cũng có thể làm giảm điểm phép so tên. |

**Kết luận tại mốc trước sửa:** OCR và matching qua API local đã hoạt động trên các mẫu được thử. Chưa thể kết luận toàn bộ tích hợp Core–PostgreSQL–worker–service trên Render hoạt động đúng. Cảnh báo chất lượng OCR và lỗi runtime `failed` là hai nhóm vấn đề khác nhau.

## 2. Môi trường trên máy kiểm thử

| Thành phần | Thông tin |
| --- | --- |
| Máy phát triển | Windows, PowerShell |
| Repository | `G:\SOA-group-repo` |
| Nhánh/mốc pull | `staging/sprint-3` tại `4c50672` |
| Ảnh đầu vào local | `G:\redaction-service\data\input\manual` |
| Ảnh được kiểm tra | `blx.jpg`, `tsv.jpg` |
| Điện thoại | Android thật, kết nối USB; Redmi Note 13 Pro |
| Package Android | `vn.campus.lostfound.staging` |
| Phiên bản APK | `1.1.4`, `versionCode=24` |
| Core mà APK gọi | `https://campus-lost-found-staging-lelr.onrender.com` |
| Redaction local | `http://127.0.0.1:8010` |
| Matching local | `http://127.0.0.1:8020` |
| Tài nguyên lúc bắt đầu kiểm tra | RAM trống khoảng 2,6 GB; Docker Desktop đang tắt |

Hai service Python được chạy bằng môi trường `.venv` đã có. Redaction dùng model có sẵn trên máy và giới hạn 2 luồng CPU. Không bật toàn bộ bộ Docker/Core/PostgreSQL để thực hiện các kiểm tra được ghi nhận trong báo cáo này.

**Hai môi trường đang tách nhau:**

- APK trên điện thoại gọi Core trên Render.
- Các API local ở cổng 8010/8020 được gọi bằng script kiểm tra và adapter Core trên máy Windows.
- Chỉ bật Python local không làm APK hoặc Core Render tự chuyển sang gọi chúng. `127.0.0.1` trên máy Windows cũng không phải `127.0.0.1` của server Render.

## 3. Nghiệp vụ và luồng triển khai cần kiểm thử

### 3.1. Tình huống sử dụng

- Người đăng **Lost** có thể chỉ nhập text, không có ảnh. Thông tin có thể rất ít, ví dụ loại giấy tờ và họ tên, hoặc thêm năm sinh/lớp.
- Người đăng **Found** có ảnh và thông tin bài đăng. Với nhóm giấy tờ/thẻ, hệ thống OCR để có thêm nội dung in trên giấy tờ.
- Sau khi OCR/che ảnh, người đăng Found kiểm tra và duyệt preview trước khi xuất bản.
- Khi có Lost hoặc Found mới, worker đối sánh với các bài phía đối diện đủ điều kiện.
- Đối với giấy tờ, nhánh đang kiểm tra dùng trích xuất field và RapidFuzz; không phải nhánh embedding SigLIP2/pgvector.

### 3.2. Luồng ở môi trường triển khai

```text
Android APK
    │ HTTPS
    ▼
Core trên Render
    │ tạo job, lưu trạng thái
    ▼
Worker có cấu hình xử lý giấy tờ
    ├── HTTP → Redaction Service: OCR + tạo ảnh che
    └── HTTP → Matching Service: tạo profile + RapidFuzz
    │
    ▼
PostgreSQL: trạng thái job, profile, gợi ý, thông báo
    │
    ▼
Android đọc trạng thái/preview/gợi ý qua Core
```

Các biến cấu hình liên quan:

```text
LF_DOCUMENT_SERVICE_URL     # origin của API OCR/che ảnh
LF_MATCHING_SERVICE_URL     # origin của API matching giấy tờ
LF_INTERNAL_SERVICE_TOKEN   # bí mật dùng chung cho các lời gọi nội bộ
```

Không đưa giá trị token vào báo cáo. Các URL cần được kiểm tra trên đúng tiến trình Core/worker đang thực hiện job.

Giao thức tại mốc này:

```text
Redaction: document-redaction-v2
Matching:  document-fuzzy-v2
```

## 4. Vấn đề A — ảnh preview nhấp nháy

### 4.1. Biểu hiện người dùng báo

Với `blx.jpg`, ảnh đã che xuất hiện trên màn hình kiểm tra nhưng nhấp nháy/tải lại liên tục.

### 4.2. Nguyên nhân tìm được trong code

1. `DocumentPhotoReview` gọi lại API trạng thái ảnh mỗi 2 giây.
2. Backend tạo lại URL preview có token và hạn dùng mới.
3. Kiểu URL đang dùng cho storage Supabase là `/_media/preview?token=...`.
4. `SignedPreviewImage` dùng `previewResource(uri)` làm React key của component giữ ảnh.
5. `previewResource` cũ chỉ chuẩn hóa chữ ký S3 `X-Amz-*`. Với URL `?token=...`, nó trả nguyên URL.
6. Token mới làm key đổi, component bị gỡ/tạo lại và tải lại ảnh, dù ảnh che bên dưới không thay đổi.

Đây là vấn đề nhận diện tài nguyên/cache preview ở frontend. Việc URL đổi không đồng nghĩa service đang OCR lại ảnh sau mỗi 2 giây.

### 4.3. Bản sửa frontend riêng đã làm

- Dùng `uploadId + jobId` làm định danh ổn định cho ảnh che.
- Với preview ảnh Lost thông thường, dùng `uploadId`.
- Giữ nguyên URL có token khi thực hiện request ảnh.
- Khi request lỗi và có URL mới, vẫn cho phép phục hồi tải ảnh.

Các file liên quan:

```text
apps/mobile/src/shared/ui/SignedPreviewImage.tsx
apps/mobile/src/shared/ui/preview-resource.ts
apps/mobile/src/features/posts/DocumentPhotoReview.tsx
apps/mobile/src/features/posts/LostPostFlow.tsx
apps/core/src/modules/media/supabase-storage.ts
```

Kiểm tra mô phỏng giữ ảnh khi token xoay, thay ảnh, phục hồi request lỗi và kiểm tra TypeScript đã qua. Đây chưa phải phép đo trực tiếp bằng quay màn hình trên điện thoại.

APK thử giữ phần native của 1.1.4, thay bundle Hermes từ code sửa frontend và ký bằng cùng chứng chỉ. Đã xác minh cấu hình backend/Google, ảnh tĩnh, phiên bản Hermes và chữ ký trước cài. Không gỡ app, không xóa dữ liệu đăng nhập.

```text
File APK thử local:
.local/apk-downloads/Lost-and-Found-v1.1.4-preview-fix-arm64.apk

SHA-256 của APK có sửa preview đã cài:
3e3adf6d20ee34a39a204a3b4a58467813605d95a270e40744df9f2168c00249
```

Hash APK cài trên điện thoại đã được đối chiếu khớp file thử. Phiên bản vẫn hiện 1.1.4; tên phiên bản không đủ để phân biệt APK gốc và APK thử này.

## 5. Vấn đề B — `tsv.jpg` bị chặn khi che trên deployment

### 5.1. Biểu hiện người dùng báo

App hiển thị:

> Ảnh chưa đủ rõ để che an toàn. Hãy chụp rõ hơn hoặc tách các thẻ thành ảnh riêng.

Trong khi đó, chạy file gốc `tsv.jpg` ở local vẫn tạo được ảnh che.

### 5.2. Thông báo thực sự có nghĩa gì?

Trong frontend, mọi job có trạng thái `blocked` đều dùng chung câu trên. Do đó không thể suy từ câu thông báo ra kết luận duy nhất là ảnh bị mờ.

Worker đánh dấu `blocked` khi service trả `publication_status=blocked` hoặc danh sách `blocking_reasons` không rỗng. Một số lý do có thể chặn:

| Mã lý do | Ý nghĩa |
| --- | --- |
| `empty_ocr` | Không đọc được nội dung chữ để xử lý |
| `identifier_value_missing` | Có dấu hiệu trường mã số nhưng chưa xác định được giá trị |
| `unresolved_sensitive_span` | Chưa xác định được vùng nhạy cảm an toàn, hoặc vùng cần che chồng lên vùng phải giữ |
| `document_grouping_unresolved` | Chưa phân chia được các vùng giấy tờ một cách chắc chắn |
| `unassigned_document_text` | Còn chữ chưa gán được vào vùng giấy tờ |
| `too_many_documents` | Số vùng giấy tờ vượt giới hạn xử lý |

Chưa có `blocking_reasons` của đúng job trên server để xác định trường hợp nào đã xảy ra.

### 5.3. Kết quả API local trước sửa matching

Kiểm tra dùng file gốc, đi qua HTTP Redaction API và adapter Core thật:

| Ảnh | `publication_status` | `blocking_reasons` | Kết luận giới hạn |
| --- | --- | --- | --- |
| `blx.jpg` | `needs_review` | `[]` | Service tạo được ảnh che, chờ người dùng kiểm tra |
| `tsv.jpg` | `needs_review` | `[]` | Service tạo được ảnh che, chờ người dùng kiểm tra |

`needs_review` không có nghĩa mọi nội dung OCR/mặt nạ đã được xác nhận đúng, và cũng chưa phải trạng thái đã duyệt để xuất bản.

Các cảnh báo local ghi nhận:

```text
blx.jpg:
- uncertain_span_alignment

tsv.jpg:
- digit_models_disagree
- low_ocr_confidence
```

| Cảnh báo | Diễn giải |
| --- | --- |
| `uncertain_span_alignment` | Chưa chắc chắn khi ánh xạ đoạn chữ cần che về vị trí tương ứng trên ảnh. Đây là vấn đề định vị mặt nạ, không tự chứng minh tên/ngày sinh bị đọc sai. |
| `digit_models_disagree` | Hai nhánh OCR đọc ra chuỗi số khác nhau tại một dòng. |
| `low_ocr_confidence` | Một số dòng có điểm tin cậy OCR dưới ngưỡng cấu hình; ngưỡng mặc định trong code là 0.8. Không có nghĩa toàn bộ giấy tờ đều đọc sai. |

Những cảnh báo trên không tạo lý do chặn ở hai lần chạy local được ghi nhận. Policy chặn không bị nới lỏng để làm test qua.

**Cần đối chiếu trên deployment:** cùng file thật sự hay ảnh đã đổi/nén; hash/kích thước đầu vào; version code/policy/model; thời điểm job được tạo; `blocking_reasons` và `review_reasons` của chính job lỗi. Chưa xác minh được các yếu tố này trên server.

## 6. Vấn đề C — matching giấy tờ báo thất bại khi integrate

### 6.1. Kịch bản người dùng báo

1. Tài khoản A đăng Found giấy tờ, có ảnh.
2. Tài khoản B đăng Lost giấy tờ, có thể chỉ nhập text về chủ thẻ.
3. Người dùng xem gợi ý của bài Lost và thấy:

   > Chưa xử lý được đối sánh giấy tờ.

Thông báo này do người dùng quan sát trên app. Khi người kiểm tra mở lại điện thoại sau đó, bài Lost đang xem đã đóng nên chưa tái hiện trực tiếp thông báo trên một bài đang mở. Không tạo bài mới hoặc mở lại bài đã đóng để thay đổi dữ liệu thử của người dùng.

### 6.2. Theo code, thông báo tương ứng với trạng thái nào?

UI hiển thị câu trên khi API trả `strategy=document_fuzzy`, `state=failed`.

```json
{
  "strategy": "document_fuzzy",
  "state": "failed",
  "items": []
}
```

Phân biệt các trạng thái:

| Trạng thái | Ý nghĩa |
| --- | --- |
| `disabled` | Nhánh chưa được bật trong cấu hình |
| `processing` | Job đang chờ/đang xử lý |
| `insufficientData` | Chưa có đủ thông tin nhận dạng để đối sánh |
| `ready`, `items=[]` | Xử lý xong nhưng chưa có gợi ý phù hợp |
| `failed` | Job xử lý gặp lỗi và không hoàn thành |

Ở nhánh xử lý exception thông thường, worker retry rồi đặt `failed` tại lần thử thứ tư. Câu thông báo trên không phải cách thể hiện điểm thấp hoặc hai bài không trùng nhau. Cũng chưa có bằng chứng việc đổi tài khoản là nguyên nhân lỗi.

### 6.3. Điểm thiếu quan sát trong worker

`apps/core/src/modules/matching/worker.ts` bắt exception và cập nhật `queued`/`failed`, nhưng không ghi nguyên nhân cụ thể trong nhánh này. Không có đủ dữ liệu để phân biệt:

- Thiếu/sai token nội bộ, HTTP 401.
- Service URL sai, service tắt, tunnel không còn hoạt động, lỗi mạng hoặc timeout.
- API trả dữ liệu không đúng hợp đồng/version.
- Lỗi ở các bước đọc nguồn OCR, ghi profile, ghi gợi ý hoặc tạo thông báo sau khi lấy được job.
- Quyền PostgreSQL/RLS hoặc tình trạng dữ liệu thực tế khác môi trường thử.

Đây là các hướng điều tra, không phải những nguyên nhân đã được xác nhận trên Render. Việc Core có thể trả `/ready` thành công không đủ chứng minh hai Python service đều truy cập được từ worker.

### 6.4. Thử tái hiện lỗi xác thực ở local

Cố ý dùng token sai khi worker gọi Matching API local cho kết quả:

| Lần thử | Kết quả worker | Trạng thái job mô phỏng |
| --- | --- | --- |
| 1 | `retry` | `queued` |
| 4 | `failed` | `failed` |

Điều này xác nhận một lỗi giao tiếp nội bộ có thể dẫn tới trạng thái giống lỗi người dùng báo. **Không chứng minh token trên server đang sai.**

## 7. Vấn đề D — giảm điểm quá rộng do cờ không chắc chắn toàn hồ sơ

Đây là vấn đề chất lượng/cách chấm điểm local, tách biệt với job runtime thất bại.

### 7.1. Luồng xử lý tại mốc trước sửa

```text
Ảnh → OCR → hồ sơ theo từng giấy tờ
                    ↓
        fields + inputConflicts + uncertain
                    ↓
      RapidFuzz so các trường có ở cả hai phía
                    ↓
     tính điểm và mức bằng chứng weak/moderate/strong
```

Các trường tham gia tính điểm và trọng số:

| Trường | Trọng số |
| --- | ---: |
| `holderName` — họ tên | 5 |
| `schoolName` — trường | 3 |
| `classCode` — lớp | 3 |
| `dateOfBirth` — ngày sinh | 5 |
| `birthYear` — năm sinh | 2 |
| `academicYear` — niên khóa | 2 |
| `documentNumber` — mã giấy tờ | 8 |
| `issuer` — nơi/cơ quan cấp | 2 |

Chỉ các trường có giá trị ở cả hai phía mới vào mẫu số; trường Found có nhưng Lost không cung cấp không tự động bị tính là thiếu/sai. Khi cả hai bên có ngày sinh đầy đủ, code tránh tính trùng thêm năm sinh.

Tên, trường và nơi cấp dùng so chuỗi gần giống sau chuẩn hóa. Các trường còn lại so giá trị đã chuẩn hóa theo quy tắc tương ứng.

### 7.2. Vì sao chỉ so tên vẫn được 85 và `weak`?

Trong code trước sửa, khi một trong hai hồ sơ có `uncertain=true` hoặc `inputConflicts` không rỗng, matcher trừ 15 điểm và hạ mức bằng chứng xuống `weak` cho cả cặp. Chưa kiểm tra xem trường bị nhiễu có thực sự tham gia phép so hay không.

```python
if (lost.get("uncertain") or found.get("uncertain")
        or lost.get("inputConflicts") or found.get("inputConflicts")):
    level, score = "weak", max(0, score - 15)
```

Kết quả kiểm tra profile thực tế ở mốc trước sửa:

| Ảnh | Cờ OCR ở cấp document | Profile matching | Khác biệt ghi nhận giữa các bản trích xuất |
| --- | --- | --- | --- |
| `blx.jpg` | `uncertain=false` | `uncertain=true` | `inputConflicts=["issuer"]` |
| `tsv.jpg` | `uncertain=true` | `uncertain=true` | `inputConflicts=["academicYear"]`, kèm cảnh báo chất lượng OCR |

Ở `blx.jpg`, cờ không chắc chắn của profile được sinh vì khác biệt ở nơi cấp; không nên quy kết nó chỉ do cảnh báo căn chỉnh mặt nạ. Ở `tsv.jpg`, có cả cảnh báo chất lượng OCR và khác biệt niên khóa.

Ví dụ test chỉ có tên:

```text
Lost: chỉ cung cấp họ tên
Found: OCR có cùng họ tên, kèm một trường khác chưa chắc chắn

Điểm so tên trước phạt: 100
Hồ sơ Found có cờ không chắc chắn toàn hồ sơ: trừ 15
Kết quả trước sửa: 85/100, weak
```

85 không phải “OCR chính xác 85%” hoặc “85% là đúng chủ”. Đây là điểm xếp hạng theo công thức. Chỉ khớp tên vốn đã là bằng chứng yếu vì nhiều người có thể trùng tên.

## 8. Ma trận kiểm tra local đã thực hiện trước sửa matching

### 8.1. Kiểm tra HTTP service thật qua adapter Core

| Trường hợp | Kết quả cũ |
| --- | --- |
| `/ready` của Redaction | Sẵn sàng, `document-redaction-v2` |
| `/ready` của Matching | Sẵn sàng, `document-fuzzy-v2` |
| Gọi Matching không có token | HTTP 401, đúng cơ chế xác thực |
| OCR/che `blx.jpg` | `needs_review`, không có lý do chặn |
| OCR/che `tsv.jpg` | `needs_review`, không có lý do chặn |
| Tạo profile Found từ OCR hai ảnh | Thành công |
| Lost chỉ có tên, không ảnh | Có gợi ý, 85/100, `weak` |
| Lost viết tên không dấu | Có gợi ý, 85/100, `weak` |
| Lost viết tên hoa | Có gợi ý, 85/100, `weak` |
| Lost điền trường họ tên riêng | Có gợi ý, 85/100, `weak` |
| Lost không có tên/mã nhận dạng | `insufficientData`, không có gợi ý, không lỗi runtime |
| Nhiều ảnh giấy tờ | Giữ các profile riêng; không gộp tất cả thành một chủ thẻ |

Tên trong ca positive được lấy từ kết quả OCR mẫu để kiểm tra luồng xử lý; không phải bộ đánh giá độc lập với nhiều người/vật khác nhau. Chưa đo precision, recall, tỷ lệ nhầm người cùng tên hoặc chất lượng trên dữ liệu đa dạng.

### 8.2. Kiểm tra worker với biên database mô phỏng

| Trường hợp | Kết quả |
| --- | --- |
| Lost mới → Found đã có | Worker trả `matched`, job mô phỏng `completed`, có một cặp gợi ý |
| Found mới → Lost đã có | Worker trả `matched`, job mô phỏng `completed`, có một cặp gợi ý |
| Token sai tại lần thử đầu | `retry`/`queued` |
| Token sai tại lần thử thứ tư | `failed` |

**Giới hạn quan trọng:** worker và HTTP adapter là code thật, RapidFuzz API là server local thật; database trong các ca này được mô phỏng bằng bộ nhớ. Chưa xác nhận cú pháp SQL chạy thực tế, grant/RLS, transaction/locking hoặc persistence trên PostgreSQL thật. Không được diễn giải các ca này thành “đã pass toàn bộ end-to-end deployment”.

## 9. Dữ liệu cần lấy để điều tra integration tiếp

### 9.1. Phía Core/worker và hai Python service

- Commit/image đang chạy của từng thành phần, không chỉ commit đã pull trên máy phát triển.
- Host của `LF_DOCUMENT_SERVICE_URL`, `LF_MATCHING_SERVICE_URL` trên đúng worker.
- Kết quả gọi `/ready` từ chính môi trường worker; HTTP status khi gọi API có xác thực.
- Token có được cấu hình đúng và khớp giữa các bên hay không; không chia sẻ giá trị token trong báo cáo.
- Bước cuối cùng worker chạy được và mã lỗi thực tế ở bước tiếp theo.
- Mã job/post/revision và thời điểm thử để đối chiếu, không cần xuất toàn bộ OCR hay thông tin cá nhân.

### 9.2. Truy vấn đọc để người có quyền kiểm tra job

Các câu dưới đây chỉ là hướng dẫn chẩn đoán, **chưa được chạy trên database nhóm trong đợt kiểm tra này**. Không có `UPDATE`, `DELETE`, migration hay thao tác reset job.

Đọc lý do job redaction bị chặn:

```sql
SELECT job_id, upload_id, status, policy_version, attempts,
       review_reasons,
       ocr_private->'blocking_reasons' AS blocking_reasons,
       updated_at
FROM public.document_processing_jobs
WHERE status IN ('blocked', 'failed')
ORDER BY updated_at DESC
LIMIT 10;
```

Đọc các job đối sánh thất bại:

```sql
SELECT event_id, post_id, revision, delivery_status, attempts,
       next_attempt_at, lease_until, created_at
FROM public.post_match_outbox
WHERE delivery_status = 'failed'
ORDER BY created_at DESC
LIMIT 10;
```

Nên lọc tiếp theo mã job/post đúng ca người dùng báo và đối chiếu log cùng thời điểm. Trạng thái `failed` không tự lưu được exception chi tiết nếu worker không có logging tương ứng.

## 10. Bằng chứng và cách đối chiếu mã nguồn cũ

### 10.1. Bằng chứng local còn lưu trên máy

Các đường dẫn bên dưới nằm trong `.local`, bị Git ignore và không tự có trên máy người nhận báo cáo:

```text
G:\SOA-group-repo\.local\document-debug\before-field-scope\probe-summary.json
G:\SOA-group-repo\.local\document-debug\before-field-scope\worker-probe-summary.json
G:\SOA-group-repo\.local\document-debug\before-field-scope\blx.jpg-metadata.private.json
G:\SOA-group-repo\.local\document-debug\before-field-scope\tsv.jpg-metadata.private.json
```

Hai file `*-summary.json` là báo cáo rút gọn. Hai file `*-metadata.private.json` chứa OCR riêng tư, không đưa vào repository hay đính kèm công khai. Các file `probe-summary.json` ở thư mục cha đã có thể bị ghi đè bởi lần kiểm tra sau sửa, nên để đối chiếu mốc trước sửa phải dùng bản trong `before-field-scope`.

### 10.2. Code tại commit đối chiếu

Working tree hiện tại có thể đã khác. Khi kiểm tra các nhận định về code **trước sửa**, dùng commit `4c50672`:

- [Preview ảnh và polling](https://github.com/tma-706/HK1_2627_INT3505E_1_Group_7/blob/4c50672/apps/mobile/src/features/posts/DocumentPhotoReview.tsx)
- [Component giữ ảnh preview](https://github.com/tma-706/HK1_2627_INT3505E_1_Group_7/blob/4c50672/apps/mobile/src/shared/ui/SignedPreviewImage.tsx)
- [Chuẩn hóa URL preview cũ](https://github.com/tma-706/HK1_2627_INT3505E_1_Group_7/blob/4c50672/apps/mobile/src/shared/ui/preview-resource.ts)
- [Tạo token preview storage](https://github.com/tma-706/HK1_2627_INT3505E_1_Group_7/blob/4c50672/apps/core/src/modules/media/supabase-storage.ts)
- [Pipeline OCR và quyết định chặn](https://github.com/tma-706/HK1_2627_INT3505E_1_Group_7/blob/4c50672/apps/redaction-service/redaction_service/pipeline.py)
- [Worker che ảnh](https://github.com/tma-706/HK1_2627_INT3505E_1_Group_7/blob/4c50672/apps/core/src/modules/documents/worker.ts)
- [Adapter gọi service nội bộ](https://github.com/tma-706/HK1_2627_INT3505E_1_Group_7/blob/4c50672/apps/core/src/modules/documents/providers.ts)
- [Tạo profile từ OCR/text](https://github.com/tma-706/HK1_2627_INT3505E_1_Group_7/blob/4c50672/apps/matching-service/matching_service/profiles.py)
- [Cách tính điểm matching cũ](https://github.com/tma-706/HK1_2627_INT3505E_1_Group_7/blob/4c50672/apps/matching-service/matching_service/scoring.py)
- [Worker đối sánh](https://github.com/tma-706/HK1_2627_INT3505E_1_Group_7/blob/4c50672/apps/core/src/modules/matching/worker.ts)
- [Đọc trạng thái/gợi ý giấy tờ](https://github.com/tma-706/HK1_2627_INT3505E_1_Group_7/blob/4c50672/apps/core/src/modules/matching/document-suggestions.ts)

**Không chạy migration, không sửa database nhóm, không tạo bài đăng mới hoặc reset job trên server trong các kiểm tra được mô tả ở báo cáo này.**
