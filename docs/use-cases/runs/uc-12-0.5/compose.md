# UC-12 · Rà soát đặc tả 0.5

**02/12/2026 · Chờ duyệt.** Baseline Git `f894e266a28f64945dfa8fe887f22afef645ede7` cùng working tree. Quyết định trong hội thoại ngày 02/12/2026 giao Codex chốt phương án vùng tròn. Hợp đồng dùng tiểu khu công khai do tác giả chọn.

## Nguồn đối chiếu

- [Story 0.5](../../../../docs/use-cases/detail/uc-12/uc-12-story.md) · SHA-256 `55dcc426b954fb81c3ff10c155694e4e7b329b0d1acbf4f626a3a252a1419bbd`
- [Core REST v1.0.0 · OpenAPI 3.1.0](../../../../docs/api/core/v1/openapi.yaml) · SHA-256 `92e326ebc19b304b666b036496dc16580e1a253d29c5707f79109890780c04d4`
- [listPublicPosts / getPublicPost · working diff](../../../../docs/api/core/v1/paths/posts.yaml) · SHA-256 `6b7e3f0e8f35a72d36bfd4b8c41f01f1ff0752164a005fc52f3f22cfa202bd8a`
- [Bàn giao API · working diff](../../../../docs/api/core/v1-notes.md) · SHA-256 `2f0def545b273d343ec766e179b0158d3d8db17c9402bb97251fbc668de90302`
- [GEO v1 · working diff](../../../../docs/core-api/geo.md) · SHA-256 `fed741dc2a3aa74dbd370386965a861b7ab83e8d54dcc13c74d843e328677e5e`
- [Hướng dẫn UI 0.2 · Chờ duyệt](../../../../docs/design/ui-guidelines.md) · SHA-256 `8bb7fb7faa092e72531c65a3b7508a1e2bfac69382e9d4605da867769218950d`
- [Nghiệm thu Core · working diff](../../../../docs/core-api/acceptance-tests.md) · SHA-256 `69661b22504203d4d1595fa98e9c813540c79b345ac728cc8188e8828ee4f6f9`

## Kiểm tra

- Đối chiếu TC1–TC5 với bảy SCN, các thao tác Core công khai, GEO v1 và biên nghiệm thu. Kiểm 96 liên kết cục bộ, anchor hai chiều và 17 ảnh PNG.
- Chạy bản thử HTML trên Chromium ở 390 × 760. Kiểm màn đầu, thứ tự nút, phạm vi bài nhặt, tâm/bán kính, hủy bản nháp, ngày chưa đủ mốc và khoảng một ngày, nhãn vùng gần đúng, thử lại bản đồ, lỗi tải thêm, cursor bị từ chối, kết quả rỗng, vùng cần sửa và quay lại khi bài không còn công khai.
- Xem 17 ảnh từ bản thử. Bản đồ, lỗi và dữ liệu đều được mô phỏng. Nghiệm thu Core, quyền đọc thực, cử chỉ trên thiết bị và phép đo PERF thuộc lượt tích hợp.

[Đặc tả 0.5](../../detail/uc-12/uc-12-spec.md) · [Giao diện 0.6](../../detail/uc-12/uc-12-ui.md)
