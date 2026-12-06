# UC-15 0.2 · Bản ghi soạn và kiểm chứng

**06/12/2026 · Chờ duyệt đặc tả 0.2 và giao diện 0.1.** Đích kiểm là Mobile staging HTTPS và Core REST 1.0.0, OpenAPI 3.1.0. Baseline Git `759bce7e0c080805037c8ce932ed9dbc8d41158a`, nhánh `codex/staging-android-verification-radius`. [Đặc tả](../../detail/uc-15/uc-15-spec.md) · [Giao diện](../../detail/uc-15/uc-15-ui.md)

## Nguồn

- **Hành vi.** Mục tiêu, tiền điều kiện, luồng chính/phụ và ba tiêu chí chấp nhận từ yêu cầu ngày 06/12/2026. Người yêu cầu xác nhận cùng ngày rằng đích là bài Found, số câu là 1–3 theo danh sách đã lưu và điểm chuyển UC13 → UC15 theo Mobile staging. Bản đầu vào UC15 0.1 chưa commit được cập nhật tại chỗ thành 0.2. Đối chiếu [UC07 0.2](../../detail/uc-07/uc-07-spec.md) blob `9b1f170e79e79bb86ac31daa9524aafdc27e47e1` và [UC13 0.5](../../detail/uc-13/uc-13-spec.md) blob `84fafd6232191146a2e94cc3d476eed171cdd197`.
- **Hợp đồng.** [OpenAPI](../../../api/core/v1/openapi.yaml) blob `8dea917b99ad3a72409b828e9ec5e40992e30cef`. Bản đầu vào có diff UC15 chưa commit ở [Interactions](../../../api/core/v1/paths/interactions.yaml) blob `1c7ad598f9ef809cc9d2e24b21f986001b21da76`, [Ghi chú v1](../../../api/core/v1-notes.md) blob `90f8a129e2636d2617daa5f50855bc2d5280bba1` và [Phạm vi Core](../../../core-api/scope.md) blob `25cf09e84e421f79df0a82ac34b54369afd262b5`. [Quy tắc nghiệp vụ](../../../core-api/domain-rules.md) blob `2f99856d6c0afdd9b1f84121cc2091ac79620749`.
- **Giao diện và thực thi.** [UI 0.3, chờ duyệt](../../../design/ui-guidelines.md) blob `ef20b8ed64ac38bf4664295b846a807b923a69a7`. [RegistrationFlow](../../../../apps/mobile/RegistrationFlow.tsx) blob `bba6810c991af2e12909aa7590f89947f964f661`, [ClaimChatFlow](../../../../apps/mobile/claims/ClaimChatFlow.tsx) blob `c5ab4c347acb76cc4bf91f52cb6609f39a969ed7`, [ClaimChatUI](../../../../apps/mobile/claims/ClaimChatUI.tsx) blob `9e5207ff0d4e227b10e4629cc7ee29eb43944abf`, [MobileUI](../../../../apps/mobile/MobileUI.tsx) blob `c627b0456d4251ea6d4f24c652167dcb2b225afe` và [handler Core](../../../../apps/core/src/modules/claims/verification-claims.ts) blob `d74c41dcfb0c08d0b21c69df92954890a32a9b5c`.

## Kiểm tra

- `npm run test:contract -- --spec-only` đạt. Redocly bundle và biên dịch schema của 100 operation. Đối chiếu Bearer, quyền theo tài nguyên, schema, `Location`, `no-store` và các lỗi của bốn operation UC15.
- `npm run check:clients` đạt. `node --test --test-isolation=none tests/core-claims.unit.test.mjs tests/uc-13-core.test.mjs tests/uc-13-mobile.test.mjs` đạt 17/17 trên bản Core build của checkout. Đây là kiểm thử với dữ liệu mô phỏng và route cục bộ, gồm quyền đọc, lỗi quota, câu hỏi cũ, ghi sự kiện và biên nhận `201`.
- 24 PNG dựng cục bộ bằng SVG mẫu nội bộ và raster hóa qua Sharp ở tỷ lệ 2×. Đã mở tờ tổng hợp và ảnh chi tiết để kiểm màu, chữ tiếng Việt, độ vừa khung và trạng thái nút. Kiểm 209 liên kết cục bộ, 28 anchor trạng thái, liên kết hai chiều với 7 SCN và kích thước 780 × 1480 của toàn bộ PNG. `git diff --check` đạt.

## Giới hạn

- Chưa có thiết bị Android hiện trong ADB. Thiếu bằng chứng về bàn phím, TalkBack, cỡ chữ lớn, cuộn và điều hướng trên thiết bị ở SCN-01/02/05/06/07.
- Chưa chạy ca tranh chấp, biên 30 ngày hoặc mất phản hồi qua Gateway và PostgreSQL thật. [Suite Core hiện có](../../../../tests/core-verification-questions.mjs) · [Suite liên luồng claim](../../../../tests/core-claim-chat.mjs)
- Điểm đặt GET khác mô tả UC13 0.5. Theo quyết định 06/12/2026, SCN-02 dùng cách staging mở màn gửi trước, rồi kiểm điều kiện qua GET ngay trong màn gửi. Giao thông báo cần nghiệm thu riêng ở UC20. APK offline chưa hỗ trợ claim.
