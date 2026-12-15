# Thiết kế bộ kiểm thử bảo mật Lost & Found

Mười tiêu chí `SEC-01` đến `SEC-10` tương ứng với `API1:2023` đến `API10:2023`. Mỗi tiêu chí có danh sách ca cần chạy và kết quả riêng. Mã kiểm thử được đặt theo luồng nghiệp vụ hoặc công cụ để dùng chung fixture và tái sử dụng các test hiện có. Một lần chạy luồng có thể cung cấp bằng chứng cho nhiều tiêu chí thông qua những assertion có mã riêng. [Ma trận 10 tiêu chí](security-acceptance-cwe.md)

## Cấu trúc đề xuất

```text
tests/
  integration/                  # Các test hiện có, bổ sung mã ca cho assertion liên quan
    cross-uc/                    # OTP và Google Identity
    workflow/                    # Claim, hội thoại, trao trả và migration
    documents/                   # Upload, OCR, che ảnh, công bố và quyền dữ liệu
    matching-suggestions/        # Gợi ý đối sánh
  security/
    scope/
      criteria.yaml              # SEC → CWE, điều kiện và bằng chứng bắt buộc
      surfaces.yaml              # Phân loại operationId, route phụ và tích hợp ngoài
      cases.yaml                 # Ca dự kiến → tiêu chí, đối tượng, biến thể và bộ chạy
    integration/                 # Các ca HTTP/DB còn thiếu, nhóm theo nghiệp vụ
      object-access.test.mjs
      public-data.test.mjs
      media-and-workers.test.mjs
    semgrep/
      rules/                     # Quy tắc phân tích mã và cấu hình
      fixtures/                  # Mẫu mã đúng/sai để kiểm tra từng quy tắc
    zap/
      passive.yaml               # Kiểm tra thụ động traffic của các luồng web/API
    probes/
      web.test.mjs               # HTTPS, header và route phụ của Core
      deployment.test.mjs        # Inventory, cấu hình Storage và quyền dịch vụ
    android/                     # Chạy luồng xác thực, upload và trao trả từ APK
    check-scope.mjs              # Kiểm tra danh mục và liên kết giữa các mã
    report.mjs                   # Tổng hợp kết quả theo ca, endpoint, luồng và SEC
```

Ba tệp YAML dùng ID ổn định để liên kết. `criteria.yaml` giữ yêu cầu và loại bằng chứng. `surfaces.yaml` tham chiếu `operationId` từ OpenAPI cho Core v1, và dùng khóa `dịch vụ + method + path` cho route ngoài hợp đồng. Tệp này cũng khai báo kết nối HTTP đi ra và cấu hình mà API dựa vào, như bucket ảnh gốc. `cases.yaml` xác định các ca phải có trước khi chạy, kể cả ca chưa viết. Nhờ vậy, báo cáo phân biệt được thiếu độ bao phủ với kết quả đạt.

## Mẫu khai báo phạm vi và ca

Ví dụ ba ca cho quyền đọc vị trí và hai ca dùng chung luồng trao trả. Các ID trong ví dụ là đề xuất.

```yaml
# cases.yaml
- id: LOC-01
  criteria: [SEC-01]
  surface: getMyPostLocation
  scenario: chủ bài có phiên hợp lệ
  expected: trả vị trí riêng của bài mẫu
  evidence: integration
- id: LOC-02
  criteria: [SEC-01]
  surface: getMyPostLocation
  scenario: tài khoản có phiên hợp lệ nhưng không sở hữu bài
  expected: trả 404 theo hợp đồng và không trả dữ liệu vị trí
  evidence: integration
- id: LOC-03
  criteria: [SEC-01]
  surface: getMyPostLocation
  scenario: chủ bài có phiên hợp lệ và bài đã được ẩn khỏi bảng tin
  expected: chủ bài vẫn đọc được vị trí riêng theo hợp đồng
  evidence: integration
- id: HANDOVER-01
  criteria: [SEC-05]
  flow: claim-to-handover
  operations: [agreeConversationHandover]
  scenario: một bên tham gia thực hiện bước dành riêng cho bên kia
  expected: thao tác bị từ chối và bài giữ nguyên trạng thái
  evidence: integration
- id: HANDOVER-02
  criteria: [SEC-06]
  flow: claim-to-handover
  operations: [agreeConversationHandover]
  scenario: cùng xác nhận nhận đồ hợp lệ được gửi lặp cho một lần trao trả
  expected: chỉ có một kết quả hoàn tất và không tạo tác dụng phụ trùng
  evidence: integration
```

Trong hai ca trao trả, danh sách `operations` chứa thao tác mà assertion đang kiểm tra. Luồng đầy đủ khai báo thêm các thao tác như tạo và duyệt claim. Ca dương xác nhận từng vai trò thực hiện được bước dành cho mình và sản phẩm về đúng trạng thái cuối. [Hợp đồng API](../api/core/v1/openapi.yaml) · [Suite workflow hiện có](../../tests/integration/workflow/run.mjs)

## Quy tắc bao phủ

| Đối tượng | Đơn vị tính và ca cần có |
| --- | --- |
| Endpoint | Một ca là một tổ hợp `SEC × operationId × biến thể có ý nghĩa`. Với phân quyền, xét từng vai trò có kết quả khác nhau. Với trường dữ liệu nhạy cảm, xét từng hình chiếu dữ liệu như bảng tin, chi tiết, gợi ý hoặc ảnh. Với thao tác ghi bị từ chối, xác nhận thêm trạng thái liên quan. |
| Luồng API | Một ca là một biến thể có điểm bắt đầu và trạng thái cuối rõ ràng. Ví dụ đăng ký → xác minh → đăng nhập, tải ảnh → OCR → duyệt → công bố, claim → hội thoại → trao trả. Thêm ca cho lỗi hoặc chuyển trạng thái bị cấm có liên quan đến tiêu chí. |
| Code, client hoặc triển khai | Một ca gắn với quy tắc, adapter, cấu hình có hiệu lực hoặc hành vi API được quan sát từ Android/web. Ví dụ nguồn URL của từng adapter với SEC-07, quyền bucket và vai trò DB với SEC-08, cách OCR/Matching báo lỗi với SEC-10. |

`check-scope.mjs` đối chiếu OpenAPI với danh mục thao tác đã phân loại, kể cả thao tác mới. Mốc hiện tại là 68 thao tác Core v1, 8 route Core ngoài v1 và 7 endpoint nội bộ. Các tích hợp đi ra cũng có mục tương ứng. Mỗi cặp bề mặt và tiêu chí áp dụng cần có ca dự kiến. Mục không áp dụng cần lý do. Việc có tên trong danh mục SEC-09 được tính vào bao phủ danh mục. Bằng chứng chạy cho tiêu chí hành vi đến từ assertion hoặc kiểm tra thực sự đo điều kiện đó. [Danh mục API và tích hợp](../api/current-api-inventory.md)

## Cách chạy và tổng hợp

| Lần chạy đề xuất | Nội dung |
| --- | --- |
| Mỗi pull request | Đối chiếu phạm vi, kiểm tra Semgrep với fixture quy tắc và chạy integration trên PostgreSQL tạm. Tái sử dụng cách khởi tạo và migration từ `npm run test:workflow`. Dùng dữ liệu mẫu, đồng hồ kiểm soát được và dịch vụ giả lập cho email hoặc phản hồi lỗi. |
| Mỗi bản staging dùng để nghiệm thu | Chạy probe có đích xác định, thu lưu lượng từ các luồng mẫu để ZAP phân tích thụ động và kiểm tra các điều kiện phụ thuộc cấu hình triển khai. |
| Mỗi bản APK dùng để nghiệm thu | Chạy các ca API qua luồng Android được chọn, như đăng nhập/đăng xuất, upload/preview và claim/trao trả. Ghi phiên bản APK và endpoint đã dùng cùng kết quả. |

Mỗi kết quả ghi `caseId`, kết quả quan sát, môi trường, commit hoặc phiên bản hiện vật và đường dẫn bằng chứng đã lọc dữ liệu nhạy cảm. Runner tổng hợp bốn trạng thái **đạt**, **chưa đạt**, **chưa chạy** và **không áp dụng**. Một tiêu chí đạt khi mọi ca bắt buộc áp dụng đã chạy và đạt. Ca bị bỏ qua vì thiếu Docker, APK hoặc cấu hình staging vẫn nằm trong mẫu số bao phủ. Báo cáo ghi riêng số thao tác đã đối chiếu trong danh mục, số ca đã chạy trên số ca áp dụng và số ca đạt trên số ca đã chạy.

Trong repo hiện tại, có thể lấy assertion cho SEC-02 từ suite OTP, cho SEC-01, SEC-05 và SEC-06 từ suite workflow, và cho một phần SEC-01, SEC-03, SEC-04, SEC-08 và SEC-10 từ suite giấy tờ. Suite giấy tờ có lệnh chạy riêng. Khi tổng hợp, cần lấy kết quả của suite này cùng kết quả từ `npm run test:workflow`. [Suite OTP](../../tests/integration/cross-uc/identity-otp.test.mjs) · [Suite workflow](../../tests/integration/workflow/run.mjs) · [Suite giấy tờ](../../tests/integration/documents/run.mjs) · [Cách chạy suite giấy tờ](integration-contracts.md#kiểm-thử-tích-hợp)
