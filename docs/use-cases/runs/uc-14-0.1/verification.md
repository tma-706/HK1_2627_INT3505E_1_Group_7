# Bản ghi kiểm tra tài liệu UC-14 0.1

**03/12/2026 · Chờ duyệt** · [Đặc tả](../../detail/uc-14/uc-14-spec.md) · [Giao diện](../../detail/uc-14/uc-14-ui.md)

## Nguồn tại thời điểm soạn

Working tree trên HEAD `cf0e530c`. Các giá trị dưới đây là Git blob ID từ `git hash-object`, gồm cả nội dung trong working diff.

- [Story](../../detail/uc-14/uc-14-story.md) `c91418527abe3119a6826ab5ca40199188a6d70e` · [Ảnh sơ đồ](../../detail/uc-14/uc-14-sequence-original.jpg) `98b0a29b84105e4ba612c2ce12e8d18d513aa271`
- [OpenAPI 3.1.0, Core 1.0.0](../../../api/core/v1/openapi.yaml) `2e068558224a55b53f66dde878b18e26092af8f9` · [Posts](../../../api/core/v1/paths/posts.yaml) `92ccb7680a5aa12184a964a31d638106318feae3` · [Media](../../../api/core/v1/paths/media.yaml) `ca4a8eba06e3fe5782353caaae441ed09677caa5` · [PublicPost](../../../api/core/v1/components/schemas/PublicPost.yaml) `603678806a6e06ef660963556eb13e7becd383d6`
- [Ghi chú SEC/PERF](../../../api/core/v1-notes.md#uc14--chia-sẻ-bài-đăng) `ef3fbbe7795a79fa420f7fb35fb32b86635831de` · [Nghiệm thu Core](../../../core-api/acceptance-tests.md#uc14--chia-sẻ-bài-đăng) `01e154bb06fd76a8924b88bec89b08f07f96e72d` · [Kế hoạch PERF Sprint 1](../../../../tests/performance/core-api-sprint-1/test-plan.md) `afd8ea5d43392eccd97b0cd0869f5d1781ea11c1`
- [UC13 0.4, chờ duyệt](../../detail/uc-13/uc-13-spec.md) `e850e3a489c54a3efd87b43f1a34e8ad1651ec81` · [Hướng dẫn UI 0.3, chờ duyệt](../../../design/ui-guidelines.md) `ef20b8ed64ac38bf4664295b846a807b923a69a7`

## Kết quả kiểm tra

- Đối chiếu TC1–TC4 qua M1–M5, A1–A2, E1–E3 và SCN-UC14-01–05. Phân biệt dữ liệu công khai, thông báo tại đích và việc gửi trong kênh ngoài.
- Kiểm YAML cho hai operation UC14, quyền khách, trường bắt buộc `shareUrl`, ba điều kiện công khai, mã HTTP và `no-store` cho `200` và `404`.
- Kiểm đường dẫn tương đối, liên kết hai chiều giữa luồng và minh họa, anchor ASCII và ID nghiệm thu. Duyệt ảnh xuất Chrome 390 × 820 cho mười trạng thái mới và dùng lại một ảnh trạng thái UC13.
- Kiểm tra tài liệu, hợp đồng và minh họa tĩnh. Nghiệm thu chia sẻ trên thiết bị, ứng dụng kênh ngoài, trang đích và số đo thực tế chờ bản tích hợp cùng các quyết định ở đặc tả.
