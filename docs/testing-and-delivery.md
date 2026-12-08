# Chiến lược kiểm thử và quy trình bàn giao

## Chiến lược kiểm thử

Mỗi kịch bản nghiệm thu liên kết UC, `operationId` hoặc lớp xử lý, vai trò, trạng thái trước thao tác và kết quả quan sát được. Các ca lỗi tập trung vào dữ liệu riêng tư, chuyển trạng thái, hết hạn, gọi lặp và thao tác đồng thời. [Nghiệm thu Core](core-api/acceptance-tests.md) · [Ánh xạ UC và operation](core-api/scope.md#ánh-xạ-uc-sang-operationid)

- **Unit và component.** Dùng Node test runner cho validator, miền nghiệp vụ, hàm đọc và nhánh dự phòng. Đặt file test theo module hoặc hành vi trong `tests/unit/<lớp>/` và ghi mã UC trong tên ca khi cần truy vết. Cô lập đồng hồ, storage, mail hoặc AI khi test chỉ cần hành vi của một thành phần.
- **Hợp đồng.** Lint OpenAPI bằng Spectral trên nhánh nghiệm thu và bundle các tham chiếu để kiểm tài liệu, mock và kiểu client. Kiểm phản hồi Core thật theo operation, status và schema. Mock cung cấp ví dụ HTTP và smoke test trong quá trình tích hợp. [Workflow Core API](https://github.com/tma-706/HK1_2627_INT3505E_1_Group_7/blob/c4b44dcfabea5198bc3e44f7650ccacf72ea579b/.github/workflows/core-api.yml)
- **Tích hợp và hồi quy.** Dùng Compose qua Nginx HTTPS với PostgreSQL, Worker, kho đối tượng và Mailpit. Dùng tài khoản và dữ liệu tổng hợp để kiểm công bố và quyền đọc, khóa câu hỏi sau claim, retry của Worker và migration trên DB sạch hoặc nâng cấp. Dùng fixture hoặc stub có kiểm soát ở đường biên AI. [Workflow tích hợp](https://github.com/tma-706/HK1_2627_INT3505E_1_Group_7/blob/c4b44dcfabea5198bc3e44f7650ccacf72ea579b/.github/workflows/sprint-1-integration.yml)
- **Luồng Mobile.** Kiểm APK Android trên thiết bị hoặc emulator với mạng tắt. Bao phủ tài khoản cục bộ, bảng tin, đăng bài, ảnh, tìm kiếm và chọn vị trí. Với UC-14, mở một bài mẫu có nhiều ảnh, chọn **Chia sẻ** và kiểm Android mở bảng chia sẻ ở cả hai chế độ **Từng ảnh kèm chữ** và **Ảnh tổng hợp**. Đối chiếu bản xem trước của Android và quay lại chi tiết. Test Node kiểm dữ liệu chuyển tới module native. [Cách build APK](../README.md#apk-android-chạy-offline) · [Test UC-14 APK](../tests/unit/mobile/offline-post-share.test.mjs)
- **Hiệu năng.** Đo p50/p95, tỷ lệ lỗi và throughput theo kịch bản. Tách mốc HTTP khỏi thời gian xử lý nền và mốc hiển thị trên Mobile. Ghi cùng kết quả cấu hình tải, số mẫu và ngưỡng đã duyệt. Baseline tải thấp phục vụ so sánh hồi quy ở cùng điều kiện. [Kế hoạch đo Core](../tests/performance/core-api/test-plan.md) · [Báo cáo Sprint 1](sprint-1-test-results.md)
- **AI.** Đo Recall@K và MRR theo dạng truy vấn, kiểm dữ liệu phân chia theo đồ vật. Kiểm khớp revision, quyền truy cập và nhánh không có ảnh, không có ứng viên, timeout hoặc kết quả cũ trong kịch bản tích hợp. [Thiết kế và đánh giá mô hình](ai/siglip2.md)

### Kiểm thử bảo mật

- **Kiểm thử quyền theo tài nguyên.** Xác nhận quyền của khách, tác giả, người gửi tương tác, người ngoài và Admin theo operation. Rà phản hồi, cache và log để phát hiện dữ liệu gốc, tọa độ riêng, token hoặc URL đã ký xuất hiện ngoài phạm vi quyền. Bao phủ hết hạn, thu hồi phiên và thay đổi quyền giữa hai yêu cầu.
- **Semgrep · SAST.** Quét mã ứng dụng với bộ luật phù hợp cho TypeScript và Python. Xem xét kết quả theo mức độ, đường đi dữ liệu và phạm vi ảnh hưởng. Lưu phiên bản bộ luật và báo cáo theo commit để truy vết kết quả trong CI. [Semgrep Code](https://docs.semgrep.dev/semgrep-code/overview)
- **OWASP ZAP · DAST.** Quan sát lưu lượng HTTP của các kịch bản hồi quy trên gateway của stack test cô lập. Dùng OpenAPI để đối chiếu độ bao phủ route. Chạy với dữ liệu tổng hợp và bối cảnh phiên khách, thành viên và quản trị phù hợp. Lưu cảnh báo theo môi trường và operation để nhóm kiểm tra. [ZAP Passive Scan](https://www.zaproxy.org/docs/desktop/start/features/pscan/) · [ZAP và OpenAPI](https://www.zaproxy.org/faq/how-can-you-use-zap-to-scan-apis/)

Kết quả unit, contract và tích hợp xác nhận những kịch bản được liệt kê trong báo cáo của bản build. Bằng chứng SAST và DAST gồm báo cáo Semgrep và ZAP theo đúng commit và môi trường. Báo cáo nghiệm thu Sprint 1 ghi nhận unit, contract, tích hợp và baseline hiệu năng. [Kết quả Sprint 1](sprint-1-test-results.md)

## Phát triển song song dựa trên API spec

1. **Chốt hành vi và phiên bản hợp đồng.** Định nghĩa UC, tác nhân, quyền, trạng thái, kịch bản nghiệm thu và các yêu cầu bảo mật/hiệu năng áp dụng. Chốt operation, schema, mã lỗi và ví dụ trên OpenAPI. Gắn phiên bản hợp đồng và revision nguồn cho mỗi đợt bàn giao.
2. **Triển khai theo đường biên.** APK tái dùng kiểu sinh từ OpenAPI khi phù hợp và chạy các thao tác được hỗ trợ bằng SQLite. Core triển khai route, quyền, nghiệp vụ, migration và outbox. Worker xử lý email và ảnh. Matching dùng hợp đồng nội bộ với ID và revision.
3. **Tích hợp trước khi hợp nhất.** Với Core, kiểm status, schema và toàn luồng qua Gateway trên stack test. Với APK, kiểm kiểu client và hành vi offline trên Android. Thay đổi hợp đồng cập nhật operation, schema, consumer bị ảnh hưởng và kịch bản tương ứng trong cùng đợt bàn giao. [Hợp đồng Core](api/core/v1/openapi.yaml) · [Giao diện nội bộ](core-api/integration-contracts.md)

## CI/CD

Trên `acceptance/sprint-1`, chạy `npm run check:clients` và `npm run test:qa:fast` để kiểm kiểu client, build Core và chạy các test hồi quy nhanh. Báo cáo Sprint 1 dẫn kết quả CI theo SHA của bản được đo. [Báo cáo Sprint 1](sprint-1-test-results.md) · [Baseline Android kết nối Core](../tests/performance/android/README.md)

- **Workflow dùng để lập báo cáo.** Các workflow GitHub Actions được lưu theo commit nguồn để tra cứu cấu hình kiểm thử. [Workflow Core API](https://github.com/tma-706/HK1_2627_INT3505E_1_Group_7/blob/c4b44dcfabea5198bc3e44f7650ccacf72ea579b/.github/workflows/core-api.yml) · [Workflow hiệu năng Core](https://github.com/tma-706/HK1_2627_INT3505E_1_Group_7/blob/28b0be61a074f164c15f775ad8fb9d7ab58a6aa9/.github/workflows/performance-core-api.yml)
- **Điều kiện hợp nhất và phát hành.** Build, lint, unit, contract và các luồng nghiệm thu áp dụng phải đạt. Với kiểm thử bảo mật và hiệu năng, đối chiếu phạm vi quét, mức độ lỗi và các ngưỡng đã duyệt với báo cáo của bản build. Ghi phạm vi bỏ qua hoặc thiếu bằng chứng trong kết quả.
- **Quy trình phát hành.** Chọn bản build theo commit đã qua kiểm tra. Áp dụng migration có thứ tự, gồm 012–016 với checkout hiện tại, rồi triển khai Core API và Worker tương thích với schema, rồi kiểm readiness và smoke test qua gateway. Đối chiếu phiên bản Mobile với hợp đồng. Khi cần quay lui, dùng bản ứng dụng tương thích với schema đã áp dụng và kiểm lại các luồng đọc/ghi liên quan. Workflow được dẫn ở đây cung cấp bằng chứng CI. Việc triển khai mỗi môi trường theo cấu hình và hồ sơ phát hành tương ứng. [Hướng dẫn Core](core-api/README.md) · [Compose Core](../compose.core.yaml)
