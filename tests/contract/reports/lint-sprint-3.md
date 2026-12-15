# Cập nhật lint ngày 15/12/2026

Đã chạy lại trên baseline `b5cef53` cùng các chỉnh sửa được liệt kê trong [báo cáo HTTP](http-sprint-3.md). Kết quả: PASS, không error/warning; giữ nguyên `spectral:oas` và ngưỡng fail `warn`.

---

# Báo cáo lint hợp đồng · Sprint 3

Ngày: 14/12/2026. Nhánh: `staging/sprint-3`, baseline trước thay đổi: `c55d4f1`.

## Cách kiểm tra

Redocly CLI `2.82.0` gom `docs/api/core/v1/openapi.yaml` cùng các file tham chiếu. Spectral CLI `6.17.1` dùng `extends: [spectral:oas]`, ngưỡng fail `warn`; không thêm custom rule, không tắt rule hoặc đổi schema để nới dữ liệu được phép.

## Các lỗi khai báo đã sửa

| File | Vấn đề | Cách sửa / căn cứ |
| --- | --- | --- |
| `paths/posts.yaml` | `/me/me/dismissed-found-posts/{postId}` không khớp tham chiếu và route | Sửa thành `/me/dismissed-found-posts/{postId}`, đối chiếu `modules/posts/dismissal-routes.ts` |
| `paths/posts.yaml` | Operation `listMyPosts` nằm dưới `/posts`, trùng khóa với bảng tin và thiếu mục `/me/posts` | Đổi đúng mục của `listMyPosts` thành `/me/posts`, giữ nguyên API bảng tin; đối chiếu `modules/posts/my-posts.ts` |
| `paths/posts.yaml` | `$ref: #/...` bị YAML hiểu phần sau `#` là comment, nên giá trị tham chiếu thành rỗng | Đặt JSON Pointer trong dấu nháy; hai operation dismiss/restore đọc được tham số `postId` |
| `paths/posts.yaml` | Hai ví dụ phản hồi trao trả thiếu `viewerItemRole` | Bổ sung vào ví dụ theo schema `ParticipantReturnRequest` và `participantView` trong `modules/posts/post-returns.ts`; không bỏ trường bắt buộc khỏi schema |
| `paths/communication.yaml` | Ví dụ thông báo dùng `newMessage`, ngoài enum được khai báo | Dùng ví dụ hợp lệ `claimDecision`; không mở rộng enum hoặc đổi cơ chế thông báo |
| `paths/documents.yaml` | Tag `Bài viết` chưa được định nghĩa và `listItemCategories` thiếu description | Dùng tag chung `Bài đăng`, bổ sung mô tả operation |
| `openapi.yaml` | Export component `ReturnRequest` không được operation/schema hiện hành tham chiếu | Bỏ alias export thừa; giữ file schema và hợp đồng đang dùng `ParticipantReturnRequest`. Không có generator/consumer tham chiếu alias này |

Các sửa đổi trên nằm ở tài liệu OpenAPI. Không thay code Mobile/Core/Python, database, migration, dữ liệu hay triển khai staging.

## Kết quả và giới hạn

- Lệnh `npm run test:contract:lint`: đạt, exit code `0`, không có error hoặc warning; bundle hiện có 66 operation.
- Đã cài lại dependency bằng `npm ci --prefix tests/contract --ignore-scripts`, kiểm lockfile, cú pháp Node và YAML/trigger của workflow. Môi trường local: Windows, Node `24.13.0`; workflow cấu hình Ubuntu/Node 22, chưa chạy trên GitHub.
- Đã kiểm chứng các ca sai có kiểm soát dưới đây. Mỗi fixture được tạo trong `.local/contract-gate-check/`, không thay file nguồn. `result.json` lưu kết quả; `pipefail` cũng đã được kiểm tra giữ nguyên exit code lỗi khi qua `tee`.
- Dependency và lockfile riêng cho bộ lint; workflow kiểm cả Push và Pull Request vào `staging/sprint-3`.
- Log chạy local và các fixture kiểm tra bộ lint nằm trong `.local/`, không được commit.
- Workflow đã được chuẩn bị nhưng chưa commit/push trong lượt làm việc này, nên chưa có kết quả GitHub Actions thực tế.
- Đây là lint tĩnh. Chưa dùng kết quả này để kết luận HTTP contract, functional, UI, OCR hoặc SigLIP2 đã được nghiệm thu.

| Ca kiểm chứng | Kết quả mong đợi và quan sát |
| --- | --- |
| Hợp đồng hiện hành sau sửa | Exit `0`, danh sách findings rỗng |
| Bỏ `info.description` khỏi fixture | Exit `1`, warning `info-description` vẫn chặn lượt kiểm tra |
| Ví dụ category trả `items` là chuỗi thay vì mảng | Exit `1`, error `oas3-valid-media-example` |
| Hai operation dùng cùng `operationId` | Exit `1`, error `operation-operationId-unique` |
| Tham chiếu file không tồn tại | Redocly dừng với exit `1` |
