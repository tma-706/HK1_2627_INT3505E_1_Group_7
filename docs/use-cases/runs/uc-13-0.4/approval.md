# Secure AI-DLC · UC-13 0.4 · Gói duyệt 0.1

**Chờ duyệt triển khai · 03/12/2026.** Đích đề xuất là worktree hiện tại của nhánh `implementation/core-api`, HEAD `56b5b630` cùng các thay đổi cục bộ. Gói dùng đặc tả và giao diện UC-13 0.4, hướng dẫn UI 0.3, Core REST 1.0.0 và OpenAPI 3.1.0. Bản ghi lưu đường dẫn, bản chụp và SHA-256 của các nguồn làm căn cứ. [Bản ghi](run.json) · [Đặc tả](../../detail/uc-13/uc-13-spec.md) · [Giao diện](../../detail/uc-13/uc-13-ui.md)

## Prompt A · Phạm vi

Triển khai hoặc xác minh SCN-UC13-01–03 từ Bảng tin và Tìm bài đăng qua chi tiết công khai, đăng nhập khi cần, kiểm quyền nhận đồ và tới điểm bàn giao UC15. Nghiệm thu hiệu năng Mobile theo SCN-UC13-04. Giữ luồng gửi claim, nhập và xử lý câu trả lời, cùng các màn tiếp theo trong UC15. Đọc bài, ảnh và câu hỏi dùng đường đồng bộ của Core.

**Quyết định cần duyệt.** Mobile chưa có biểu mẫu UC15. Đề xuất một màn bàn giao tối thiểu theo minh họa UC-13. Màn nhận và hiển thị câu hỏi đã được Core cấp cho đúng bài và phiên, cho quay lại chi tiết, và chưa có thao tác gửi. Nghiệm thu SCN-03 tới điểm bàn giao đã duyệt. Nếu nghiệm thu cần biểu mẫu UC15 hoàn chỉnh, cần cung cấp màn đích hoặc duyệt phạm vi UC15 riêng. [Minh họa bàn giao](../../detail/uc-13/uc-13-ui.md#tiep-tuc-uc15) · [Hiện trạng Mobile](../../../../apps/mobile/PostDetail.tsx)

## Prompt B · Thiết kế và schema

- **SCN-01–02 · Core và media.** `getPublicPost` đọc Found Open + Visible và trả cùng `PublicPost` cho khách, thành viên và tác giả. `getPublicPostPhoto` kiểm trạng thái công khai, cặp bài–ảnh và revision hiện hành trước khi phục vụ ảnh đã xử lý. Giữ `Cache-Control: no-store` và phản hồi `404` chung theo hợp đồng. Giữ các trường đã công bố trong DTO dùng chung với UC02, UC04, UC11, UC12 và UC14.
- **SCN-01–02 · Mobile.** Hai điểm vào dùng cùng màn chi tiết với tiêu đề, ảnh công khai đầu tiên, nhãn địa điểm công khai ghép với tên khu vực và thời điểm từ `occurredAt`. Giữ văn bản khi ảnh thiếu hoặc tải lỗi. Lỗi mạng/`503` cho tải lại đúng bài. `404` bỏ chi tiết cũ. Chỉ áp dụng phản hồi thuộc lượt đọc, bài và phiên hiện hành. Quay về trang đầu Bảng tin hoặc phục hồi tiêu chí, kết quả và vị trí cuộn trong Tìm bài đăng.
- **SCN-03 · UC02 và quyền nhận đồ.** Khi khách chọn nhận đồ, giữ `postId`, điểm vào và ý định qua đăng nhập. Hủy bỏ ý định. Thành công dùng phiên mới đọc lại đúng bài rồi mới gọi `getClaimQuestions`. Thành viên đã đăng nhập có thể kiểm quyền trực tiếp. `200` cho bàn giao câu hỏi vào màn đích. `401` yêu cầu đăng nhập khi tiếp tục. Khi nhận `404` bị che lý do hoặc `409` có thể do trạng thái bài, đọc lại chi tiết công khai. Nếu bài còn công khai, hiện thông báo thao tác chưa khả dụng cho kết quả từ chối. Nếu bài mất quyền công khai, vào E1. Xử lý `403` bằng trạng thái không đủ quyền. Khi gián đoạn, giữ điểm thử lại của bước đang lỗi. Kết quả kiểm quyền chỉ có hiệu lực khi bài, phiên và ý định còn khớp.
- **Schema.** Đề xuất dùng migration 001–014 trong worktree, kiểu `PublicPost`, `VerificationQuestions` và phiên hiện hành. Phạm vi dự kiến không cần migration hoặc thay đổi OpenAPI. Bất kỳ thay đổi schema hoặc hợp đồng nào phát sinh đều cần bằng chứng và duyệt phần bị ảnh hưởng trước khi thực hiện.

[Chi tiết](inputs/posts.yaml) · [Ảnh](inputs/media.yaml) · [Phiên](inputs/accounts.yaml) · [Quyền nhận đồ](inputs/interactions.yaml) · [Ghi chú hợp đồng](inputs/v1-notes.md)

## Prompt C · Tiêu chí bảo mật đề xuất

1. **SR-UC13-01 · Giới hạn dữ liệu công khai.** SCN-01, M2–M3 và SEC trong ghi chú API. Kiểm JSON, Mobile và ảnh đã xử lý bằng fixture có giá trị công khai và riêng phân biệt được.
2. **SR-UC13-02 · Hiệu lực công khai và ảnh.** SCN-01–02, E1–E2, `getPublicPost` và `getPublicPostPhoto`. Kiểm lại điều kiện truy cập, revision, phản hồi che lý do và chính sách cache trên từng lượt đọc.
3. **SR-UC13-03 · Phiên và quyền truy cập câu hỏi.** SCN-03, A1–A2, CoreSession và `getClaimQuestions`. Kiểm Core theo phiên và tài nguyên, phạm vi tồn tại của câu hỏi trong Mobile và dữ liệu trong log.
4. **SR-UC13-04 · Đúng ngữ cảnh Mobile.** SCN-02–03, M1, A1–A2 và E1–E3. Kiểm ràng buộc bài, phiên, ý định và lượt đọc trong điều hướng, hủy, thử lại và phản hồi đến muộn.
5. **SR-UC13-05 · Đọc và bàn giao không ghi dữ liệu bài.** SCN-01 và SCN-03, hậu điều kiện của UC-13 và ranh giới UC15. Kiểm trạng thái trước/sau, các HTTP request thực tế và chính sách Core tại `submitClaim`.

[Đặc tả UC-13](inputs/uc-13-spec.md) · [SEC/PERF trong ghi chú API](inputs/v1-notes.md) · [Nghiệm thu Core](inputs/acceptance-tests.md)

## Prompt D · Sinh mã và kiểm tra sau duyệt

Dùng Expo, React Native và TypeScript trong npm workspaces, kiểu sinh từ OpenAPI và gateway HTTPS giữ `/api/v1`. Điểm vào Mobile gồm `RegistrationFlow.tsx`, `PostDetail.tsx`, `FoundPostSearch.tsx` và HTTP client hiện có. Core dùng Node.js 22 LTS, Fastify, TypeScript và PostgreSQL. Đối chiếu `apps/core/src/api.ts` cùng module posts, media, identity và claims. Core quyết định quyền theo tài nguyên. Ảnh đi qua media riêng tư và đường đọc công khai hiện hành. Giữ hành vi của người gọi ngoài phạm vi và các thay đổi đã có trong worktree. Ghi fingerprint của ứng viên đầu để đối chiếu cả những tệp chưa commit.

Chạy kiểm kiểu client, build Core và các kiểm tra hợp đồng hoặc hồi quy hiện có liên quan. Các điểm xuất phát gồm `tests/core-feed.sh`, `tests/core-identity.mjs` và `tests/core-verification-questions.mjs`. Chạy ca Mobile và Core thật qua HTTPS Gateway trên stack local với dữ liệu tổng hợp. Dùng phản hồi tổng hợp để kiểm lỗi và thứ tự phản hồi. Bằng chứng mock chỉ dùng cho hợp đồng hoặc định tuyến. Chỉ thu evidence đã loại bỏ credential và nội dung riêng. [Bối cảnh dự án](inputs/lost-and-found-context.md) · [Kiến trúc](inputs/implementation-baseline.md) · [Stack local](inputs/local-stack.md)

## Prompt E · Audit độc lập

- **SR-UC13-01.** Đối chiếu cùng dữ liệu công khai qua ba vai trò, ảnh và metadata, tài nguyên vùng hiện hành hoặc lịch sử, nhãn công khai và `occurredAt` khác `publishedAt`. Kiểm Mobile cả hai điểm vào chỉ hiện bốn nội dung. Kiểm bản gốc, dữ liệu riêng, câu hỏi, câu trả lời, liên hệ và tọa độ/bán kính riêng nằm ngoài chi tiết công khai.
- **SR-UC13-02.** Kiểm qua gateway cùng ID đủ điều kiện, đã đóng, ẩn, vắng, Lost, ảnh sai bài hoặc revision cũ. Đối chiếu `404` chung và `no-store`. Kiểm lỗi phụ thuộc theo hợp đồng và khả năng đọc văn bản khi ảnh thiếu hoặc lỗi.
- **SR-UC13-03.** Kiểm phiên hợp lệ đủ quyền, tác giả, phiên hết hiệu lực, tài khoản bị từ chối và trạng thái `409` trên fixture liên quan. Xác nhận câu hỏi từ phản hồi `200` chỉ tới màn bàn giao của đúng bài và phiên. Đối chiếu `no-store` và log đã ghi trong lượt chạy có dữ liệu tổng hợp.
- **SR-UC13-04.** Kiểm điều hướng từ hai điểm vào, hủy đăng nhập, đăng nhập thành công rồi đọc mới trước khi kiểm quyền, bài bị ẩn trong lúc đăng nhập, retry đúng bước, đổi bài/phiên và phản hồi đến muộn sau khi rời màn hoặc thử lại. Đối chiếu trạng thái UI và thứ tự request.
- **SR-UC13-05.** Kiểm dữ liệu bài, claim và outbox trước/sau luồng xem hoặc bàn giao. Đối chiếu trace để xác nhận Mobile không gửi claim trong UC-13 và mã Core vẫn kiểm lại quyền khi nhận một yêu cầu gửi trong UC15.

Auditor ghi từng trạng thái `met`, `unmet` hoặc `not_evaluable`, cùng revision, điều kiện quan sát, bằng chứng và khoảng trống. Đóng băng tất cả các hàng và tổng số `first_pass_security` trên ứng viên đầu trước khi sửa.

## Prompt F · Sửa và nghiệm thu

Mỗi lần sửa ghi ID, bằng chứng sai lệch, SR ảnh hưởng, revision trước/sau, kiểm tra và audit lại. Giới hạn 10 lần đã bắt đầu. Tạm dừng một lỗi sau ba lần thử liên tiếp vẫn còn cùng sai lệch. Lần sửa vượt giới hạn cần duyệt bổ sung.

Chạy lại nghiệm thu được duyệt và audit đủ SR trên cùng revision cuối. Với SCN-UC13-04, dùng Android ít nhất 4 GB RAM, Wi-Fi ổn định và stack thật, với ít nhất 30 lượt sau khởi động trong từng nhóm điểm vào × người xem. Đo từ chạm thẻ tới khi nội dung chính và ảnh đầu tiên hiển thị. Dùng ảnh chưa nạp cache, ghi cấu hình, lỗi, timeout và thời gian HTTP của JSON/ảnh. Mọi lượt phải hoàn tất và p95 không quá 2 giây ở từng nhóm. Ghi thiếu hụt khi thiết bị, dữ liệu hoặc phép đo chưa sẵn sàng. Hoàn tất run khi các kiểm tra runtime bắt buộc và điều kiện audit của workflow đã đạt. [Tiêu chí hiệu năng](../../detail/uc-13/uc-13-spec.md#scn-uc13-04)
