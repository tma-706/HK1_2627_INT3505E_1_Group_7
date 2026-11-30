# Đánh giá sáu nguyên lý SOA của Campus Lost & Found Core API

Đo ngày 30/11/2026 trên [hợp đồng thiết kế v1.0.0](../api/core/v1/openapi.yaml) ở commit `1225f19`. Hợp đồng dùng OpenAPI 3.1.0 và có 84 đường dẫn, 97 operation, 8 nhóm tài liệu nghiệp vụ. Mỗi operation là một cặp HTTP method và đường dẫn. Tám nhóm là tám file `paths/*.yaml` được khai báo từ file gốc. Đơn vị triển khai được xác định bằng cấu hình triển khai và bằng chứng vận hành.

## Cơ sở chọn thước đo

- ISO/IEC 18384-1 và 18384-2 cung cấp thuật ngữ, nguyên lý và kiến trúc tham chiếu cho SOA. OASIS SOA Reference Model §3.2–3.3 liên hệ mô tả dịch vụ với khả năng được biết đến, tiếp cận và sử dụng. Sáu nguyên lý của nhóm dùng cách gọi của Thomas Erl. [ISO/IEC 18384-1](https://www.iso.org/obp/ui/?_escaped_fragment_=iso%3Astd%3Aiso-iec%3A18384%3A-1%3Aed-1%3Av1%3Aen) · [ISO/IEC 18384-2](https://www.iso.org/standard/63105.html) · [OASIS SOA RM 1.0](https://docs.oasis-open.org/soa-rm/v1.0/soa-rm.pdf) · [Thomas Erl, Principles of Service-Orientation](https://www.thomaserl.com/wp-content/uploads/2017/09/Erl_SOABook2_Ch08-2.pdf)
- ISO/IEC 25010:2023 cung cấp mô hình chất lượng, trong đó modularity, reusability và interoperability là các đặc tính con liên quan. ISO/IEC 25023:2016 cung cấp phương pháp đo chất lượng sản phẩm và để dự án xác định ngưỡng theo bối cảnh. Hai phép đo ISO liên quan nhất là MMo-1-G (*Coupling of components*), khảo sát các thành phần có yêu cầu độc lập và xem chúng đã được triển khai độc lập tới đâu, và MRe-1-G (*Reusability of assets*), lấy số tài sản được thiết kế và triển khai để tái sử dụng chia số tài sản trong phạm vi. Áp dụng nguyên dạng cần kiểm kê thành phần hoặc tài sản và bằng chứng triển khai. Các tỷ lệ đo từ OpenAPI ở dưới là chỉ số của dự án. [ISO/IEC 25010:2023](https://www.iso.org/standard/78176.html) · [ISO/IEC 25023:2016, mục 8.8.1–8.8.2](https://www.iso.org/standard/35747.html) · [Hướng dẫn áp dụng của AgID](https://www.agid.gov.it/sites/default/files/repository_files/guida_tecnica_metriche_software.pdf)
- Trong nghiên cứu thực nghiệm, Perepletchikov và Ryan dùng các phép đo coupling cấu trúc và kiểm tra quan hệ với công sức bảo trì. Một nghiên cứu tại WETSoM 2010 đề xuất đo reusability của dịch vụ tổng hợp dựa trên mức phù hợp giữa mô tả, logic và nhu cầu tiêu thụ. Đồ thị tham chiếu schema và số use case ở đây bổ sung bằng chứng ở tầng hợp đồng. [IEEE TSE 2011](https://doi.org/10.1109/TSE.2010.61) · [ACM WETSoM 2010](https://doi.org/10.1145/1809223.1809233)

## 1. Loose Coupling · Kết nối lỏng lẻo

**Đo.** Đếm cặp nhóm có hướng mà một operation hoặc tham số cấp path trong nhóm nguồn đi qua `$ref` đến một file `paths/` khác. Kết quả **0/56 cặp có hướng**. Đếm thêm cặp nhóm không có hướng cùng dùng ít nhất một schema nghiệp vụ, kể cả qua tham chiếu bắc cầu. Kết quả **4/28 cặp (14,3%)**, qua **9 schema**. `Problem` là schema lỗi dùng ở cả **8 nhóm** và được thống kê riêng. Các mẫu số là 8 × 7 và 8 × 7 ÷ 2.

**Bằng chứng.** Bốn cặp là Chat–Kiểm duyệt, Tương tác–Kiểm duyệt, Tương tác–Bài đăng và Kiểm duyệt–Bài đăng. Ví dụ `PublicPhoto` xuất hiện trong chuỗi tham chiếu của 13 operation thuộc Bài đăng, Tương tác và Kiểm duyệt. Thay đổi không tương thích với schema này có thể ảnh hưởng cả ba nhóm. Ngoài các tham chiếu schema, có một liên kết điều hướng qua ranh giới nhóm được ghi bằng `Location`, từ báo cáo tin nhắn sang đọc biên nhận báo cáo.

**Ở runtime.** Đếm số đích gọi đồng bộ khác nhau của từng đơn vị triển khai bằng dependency map và trace. Nếu đo MMo-1-G, bắt đầu từ danh sách thành phần có yêu cầu độc lập và kiểm tác động khi thay đổi từng thành phần. [Mô hình chất lượng ISO/IEC 25010](https://www.iso.org/standard/78176.html) · [Thực nghiệm coupling SOA](https://doi.org/10.1109/TSE.2010.61)

## 2. Service Reusability · Khả năng tái sử dụng

**Đo.** Số schema được ít nhất hai operation tham chiếu, trực tiếp hoặc bắc cầu, chia tổng schema mà các operation tham chiếu. Kết quả **40/103 (38,8%)**. Mỗi schema chỉ được tính một lần cho một operation. Số operation có ít nhất hai mã `x-use-cases` khác nhau chia tổng operation là **47/97 (48,5%)**. Toàn bộ operation có mã use case và tổng cộng có 30 mã riêng biệt.

**Bằng chứng.** `Problem` được tham chiếu bởi 97 operation. `confirmUpload` gắn với 7 use case. Đếm theo đường dẫn tham chiếu bao gồm `RegistrationCredentials`, được operation đăng ký tham chiếu trực tiếp dù file gốc chỉ liệt kê 102 mục trong `components.schemas`.

**Ở runtime.** Đo số operation được gọi bởi ít nhất hai ứng dụng hoặc quy trình tiêu thụ độc lập, chia số operation đang sử dụng trong cùng cửa sổ quan sát. Use case trong YAML thể hiện mục đích sử dụng ở thiết kế. [ISO/IEC 25023:2016](https://www.iso.org/standard/35747.html) · [OpenAPI Components Object](https://spec.openapis.org/oas/v3.1.0.html#components-object)

## 3. Service Autonomy · Tính tự chủ

**Đo.** **Chưa đo được tỷ lệ triển khai độc lập từ OpenAPI.** Chỉ số phù hợp là số đơn vị tuyến nghiệp vụ có thể nâng cấp và rollback độc lập trong một bài kiểm tra, chia tổng đơn vị đã xác định. Một lần kiểm đạt khi các đơn vị còn lại giữ nguyên phiên bản và kịch bản quan trọng của chúng vẫn chạy. Có thể đo thêm số đơn vị sở hữu riêng quyền ghi dữ liệu chia tổng đơn vị trong phạm vi.

**Bằng chứng thiết kế.** **0/97** operation có `servers` riêng ở cấp operation hoặc path. Tất cả dùng gateway `/api/v1`. [Compose local](../../compose.core.yaml#L89) cấu hình một tiến trình Core cho backend nghiệp vụ và một tiến trình Worker cùng build từ `apps/core`. Cấu hình Core có hai điều kiện khởi động trực tiếp là `migrate` và `object-store-init`. Cùng gateway vẫn có thể định tuyến đến nhiều đơn vị triển khai. [ISO/IEC 18384-2](https://www.iso.org/standard/63105.html)

## 4. Service Abstraction · Tính trừu tượng

**Đo.** Số operation có từ khóa chỉ công nghệ triển khai hoặc trường có tên gắn với backend, chia tổng operation. Quét tên trường, chuỗi mô tả và cấu trúc khai báo, đi theo `$ref` và bỏ các giá trị ví dụ. Danh mục trong script gồm các tên như `S3`, `MinIO`, `PostgreSQL`, `x-amz-*` và `storageKey`. Kết quả **0/97 dấu hiệu từ khóa**. Thước đo bổ sung cho lỗi là số khai báo phản hồi 4xx/5xx chỉ có media type `application/problem+json` chia tổng khai báo 4xx/5xx, **507/507**.

**Ngoại lệ có ý nghĩa.** Client phải hiểu cơ chế upload trực tiếp. Bốn operation cấp `UploadGrant`, yêu cầu gửi `formFields` bằng POST đến `uploadUrl`. `confirmUpload` nhận `objectVersion` tùy chọn và mô tả việc chốt phiên bản object. Đây là phần phụ thuộc vào giao thức lưu trữ nhìn thấy được ngay cả khi hợp đồng không nêu hãng. Tỷ lệ 507/507 kiểm tra media type khai báo. Việc thẩm định RFC 9457 đầy đủ cần đối chiếu nội dung phản hồi và hành vi HTTP. [Media](../api/core/v1/paths/media.yaml) · [UploadGrant](../api/core/v1/components/schemas/UploadGrant.yaml) · [UploadConfirmation](../api/core/v1/components/schemas/UploadConfirmation.yaml) · [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457.html)

## 5. Service Discoverability · Khả năng khám phá

**Đo.** Số operation có `operationId` duy nhất và không rỗng, `summary`, `description`, cùng ít nhất một tag và tất cả tag đều được khai báo kèm mô tả, chia tổng operation. Kết quả **97/97**. Swagger UI và `/openapi.json` có cấu hình ở mock. Chưa tìm thấy cấu hình `/.well-known/api-catalog` trong phạm vi ứng dụng, tài liệu và hạ tầng của repo. Độ bao phủ catalog ở môi trường triển khai chưa đo.

**Ở runtime.** Nếu dự án có publisher và danh sách API cần công bố, đo số API tìm được từ catalog với liên kết mô tả dùng được chia tổng API cần công bố. RFC 9727 cho phép khai báo danh mục API tại URI well-known. [Swagger UI mock](../api/core/v1/swagger-ui.html) · [OpenAPI Operation Object](https://spec.openapis.org/oas/v3.1.0.html#operation-object) · [RFC 9727](https://www.rfc-editor.org/rfc/rfc9727.html)

## 6. Service Composability · Khả năng kết hợp

**Đo.** Số operation có Response Object khai báo ít nhất một OpenAPI Link Object chia tổng operation là **0/97**. Trong các operation có header `Location` ở phản hồi 2xx, **23/23** có ít nhất một mẫu URI trong mô tả khớp với một GET trong hợp đồng, tính cả tiền tố gateway. Đây là đối chiếu mẫu URI và đích điều hướng tại thời điểm thiết kế.

**Bằng chứng.** `requestPasswordReset → getEmailRequestStatus`, `publishPostDraft → getMyPost`, `confirmUpload → getUploadStatus` và `reportMessage → getMyReportReceipt`. Chuỗi upload đầy đủ còn có POST đến nơi lưu trữ và các điều kiện về quyền, trạng thái và thời hạn.

**Ở runtime.** Đo số workflow ưu tiên chạy qua tất cả các bước và đạt điều kiện kết quả chia số workflow trong bộ nghiệm thu. OpenAPI Link Object mô tả quan hệ từ response tới operation kế tiếp. Arazzo mô tả workflow nhiều bước, ánh xạ đầu ra và điều kiện thành công. `Location` là cơ chế điều hướng của HTTP. [OpenAPI Link Object](https://spec.openapis.org/oas/v3.1.0.html#link-object) · [Arazzo 1.0.1](https://spec.openapis.org/arazzo/v1.0.1.html) · [RFC 9110 §10.2.2](https://www.rfc-editor.org/rfc/rfc9110.html#name-location)

## Chạy lại

Dùng Python 3.9 trở lên và PyYAML, từ gốc repo.

```sh
python docs/core-api/measure-soa-contract.py
```

[Script đo](measure-soa-contract.py) trả JSON với mẫu số, danh sách schema, cặp nhóm và đích điều hướng. Lần đo này phân giải được 202 đích `$ref` phân biệt từ tài liệu gốc. Phạm vi số liệu giới hạn ở baseline YAML v1.0.0. Công thức và mẫu số là lựa chọn cho baseline này. Báo cáo không gán điểm tổng hợp hoặc xếp hạng đạt chuẩn ISO.
