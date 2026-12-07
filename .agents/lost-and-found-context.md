# Mục lục kỹ thuật · Campus Lost & Found

Chọn nguồn theo phần việc đang làm. Khi ghi bằng chứng, nêu UC, operation, phiên bản đặc tả hoặc revision và môi trường đã kiểm.

- **Hành vi và phạm vi.** Bắt đầu từ [đặc tả use case](../docs/use-cases/detail/) và quyết định liên quan. [Phạm vi Core](../docs/core-api/scope.md) ánh xạ UC sang operation. [Quy tắc nghiệp vụ](../docs/core-api/domain-rules.md) mô tả quyền, trạng thái và các bất biến.
- **HTTP và tích hợp.** [OpenAPI Core REST v1](../docs/api/core/v1/openapi.yaml) định nghĩa giao diện dưới `/api/v1`. Tra các schema và path được tham chiếu, [ghi chú v1](../docs/api/core/v1-notes.md) và [hợp đồng nội bộ](../docs/core-api/integration-contracts.md) khi phần việc chạm Worker, Media hoặc Matching.
- **Kiến trúc, code và dữ liệu.** Dùng [tổng quan kiến trúc và quy ước codebase](../docs/project-overview.md#tổ-chức-codebase), [mô hình dữ liệu](../docs/core-api/data-model.md) và [migration](../db/migrations/). Đối chiếu các mô tả triển khai trong tài liệu với mã, cấu hình và schema của checkout hiện tại.
- **Giao diện.** Dùng [ngôn ngữ thiết kế Mobile](../docs/design/ui-guidelines.md), thiết kế của UC và [GEO v1](../docs/core-api/geo.md) đối với thao tác vị trí.
- **Chạy và kiểm chứng.** Dùng [hướng dẫn chạy Core](../docs/core-api/README.md), [kịch bản nghiệm thu](../docs/core-api/acceptance-tests.md) và [chiến lược kiểm thử](../docs/testing-and-delivery.md). Mock phục vụ smoke test và đối chiếu hợp đồng. Dùng stack thật để xác minh quyền theo tài nguyên, ghi dữ liệu, Worker hoặc hiệu năng.

## Khi cần đối chiếu nguồn lịch sử

Baseline triển khai đã rà soát thuộc nhánh `implementation/infrastructure` tại `f44919453e5d6f116ffd5e914f8abaf7b84d8ac3`. Xem `docs/architecture/implementation-baseline.md`, `docs/infrastructure/local-stack.md` và `docs/infrastructure/acceptance.md` trên ref đó khi cần tái hiện quyết định hoặc môi trường của baseline. Giữ các đầu vào đã ghim trong hồ sơ nghiên cứu theo chính revision của lần chạy. Hợp đồng thử nghiệm `0.3.0` thuộc nghiên cứu riêng.
