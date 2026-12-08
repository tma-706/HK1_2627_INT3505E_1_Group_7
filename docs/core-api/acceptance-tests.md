# Nghiệm thu Core API

Kiểm cú pháp và tham chiếu bằng lệnh bundle/lint ở [hướng dẫn chạy](README.md). Dùng mock cho smoke test request/response. Khi có backend, chạy lại các kịch bản dưới đây trên dữ liệu tổng hợp, theo phiên bản OpenAPI đã chốt cho cụm và lưu kết quả theo UC, `operationId` và commit triển khai.

| UC | Thao tác và dữ liệu | Kết quả mong đợi |
| --- | --- | --- |
| UC01–04 | Tạo tài khoản, xác minh email, cấp và thu hồi phiên, đọc/sửa hồ sơ, đổi và đặt lại mật khẩu. Dùng hai tài khoản và đồng hồ điều khiển. | Phiên hợp lệ chỉ đọc/sửa dữ liệu đúng chủ thể. Phiên đã thu hồi bị từ chối. Kiểm hạn xác minh 15 phút, hạn reset 30 phút, token dùng một lần, gửi lại tối đa 3 lượt/15 phút và cửa sổ khóa theo baseline. |
| UC11–14 | Dựng bài Found công khai, bài đóng, bài ẩn và bài Lost có trạng thái Open + Visible. Gọi Bảng tin, tìm kiếm, chi tiết, trang sau và URL chia sẻ. | Các luồng công khai chỉ trả Found Open + Visible và cùng nội dung đã xử lý. Mobile gửi `type=found` ở mọi trang UC11 và UC12. Cursor đúng truy vấn tiếp tục đúng thứ tự, cursor sai phạm vi trả lỗi hợp đồng. |
| UC05–07, UC09, UC23 | Tạo draft, xin grant, xác nhận hai lần, gửi khóa lặp với payload khác, rà soát văn bản rồi xuất bản. Thử revision cũ và ảnh của tài nguyên khác. | Cùng grant hợp lệ được trả lại theo baseline. Payload khác với cùng khóa trả 409. Xác nhận lặp giữ cùng nguồn và kết quả hiện hành. Chỉ xuất bản khi nội dung đúng revision và đủ điều kiện. Bản công khai dùng ảnh đã loại EXIF/GPS và văn bản đã duyệt. |
| UC15–19 | Tạo claim hoặc phản hồi, đi qua mốc quota, duyệt hai yêu cầu đồng thời, rồi thử xem/gửi chat từ hai bên và người ngoài. | Chỉ một quyết định có hiệu lực và quyền chat được ghi cùng trạng thái. Người ngoài bị từ chối. Khi bài đóng, đã trao trả hoặc lượt chat bị hủy/hết hạn, kiểm quyền đọc và từ chối gửi trong chat đã chuyển sang chỉ đọc. |
| UC10 · thiết kế 08/12 | Cả hai loại bài và hai thứ tự xác nhận; nhắc khi còn 24 và 12 giờ; đúng hạn 168 giờ; quyền hủy của mỗi bên và giới hạn với người ngoài; cạnh tranh giữa xác nhận, hủy và hết hạn; báo cáo, đóng và mở lại. | Hạn tính từ lúc chọn. Hai xác nhận trước hạn đưa bài rời Bảng tin. Hủy hoặc hết hạn giữ bài mở và chat của lượt chỉ đọc. Mục chờ quay về chờ duyệt hoặc hết hiệu lực theo lý do. Thông báo đến đúng người, đúng mục hoặc chat và không phát trùng. Khi hai hộp xác nhận cùng mở, lượt đến sau phải đọc lại hệ quả hoàn tất trước khi ghi. [SCN-UC10-01–09](../use-cases/detail/uc-10/uc-10-spec.md#kich-ban-nghiem-thu) |
| UC20–21, UC25 | Phát lại cùng sự kiện. Đọc/đánh dấu thông báo bằng tài khoản khác. Cho adapter gợi ý trả dữ liệu cũ sau khi bài đổi revision hoặc bị ẩn. | Xử lý lặp giữ nhất quán inbox và gửi. Chủ thể khác không đọc được inbox. Gợi ý và dữ liệu phản hồi tuân thủ quyền, trạng thái và phiên bản hiện hành. |
| UC22, UC26–30 | Thử báo cáo trùng, đạt ngưỡng báo cáo hợp lệ, duyệt cùng lúc, truy cập bằng scope sai, đổi credential khiếu nại và xét lại. | Áp dụng ngưỡng và phạm vi báo cáo theo hợp đồng. Scope giới hạn chỉ dùng được cho khiếu nại liên quan. Quyết định, biện pháp và audit có kết quả nhất quán. |
| Các UC có xử lý nền | Mô phỏng rollback, giao việc lặp, lỗi tạm thời và kết quả đến muộn. | Thay đổi và outbox cùng commit hoặc rollback. Xử lý lặp giữ nhất quán kết quả. Việc đến muộn kiểm lại trạng thái và revision trước khi ghi. |

## UC11 · Bảng tin

1. Dùng dữ liệu mẫu có ít nhất hai bài nhặt đủ điều kiện, một bài mất đủ điều kiện và các bài nhặt lần lượt có trạng thái “Chờ xác nhận trao trả”, “Đã đóng”, “Đã trao trả”, “Đã ẩn” và “Đã gỡ”. Gọi `GET /api/v1/posts?type=found&limit=1` với khách và người dùng đã đăng nhập. Cả hai nhận `200`, `Cache-Control: no-store` và cùng danh sách công khai đã che. Chỉ bài nhặt đủ điều kiện xuất hiện trên mọi trang.
2. Dùng hai bài đủ điều kiện trùng `publishedAt` để kiểm thứ tự phụ theo `postId` giảm dần. Tải trang kế bằng `nextCursor`, giữ cả `type=found` và `limit=1`. Với dữ liệu ổn định, kiểm không lặp hoặc bỏ sót bài. Trang cuối trả `nextCursor: null`. Đổi hoặc bỏ `type` với cursor cũ trả `400`.
3. Chuyển một bài nhặt nằm sau cursor sang trạng thái ẩn trước khi tải trang kế. Core loại bài đó khỏi kết quả. Khi chỉ còn bài mất hoặc bài nhặt không đủ điều kiện, trang đầu trả `200` với `items: []` và `nextCursor: null`. Mobile hiển thị danh sách trống cho kết quả này. Khi Core trả `503`, Mobile hiển thị lỗi tải.
4. Kiểm endpoint dùng chung bằng `type=lost` và truy vấn bỏ `type`. Kết quả đầu là trang rỗng. Kết quả sau chỉ gồm Found đủ điều kiện. Khi kiểm UC12, dùng cùng dữ liệu và xác nhận truy vấn từ Mobile luôn có `type=found`, kể cả khi để trống tiêu chí hoặc tải trang tiếp theo.
5. Khi nghiệm thu Mobile, dùng phản hồi `PublicPostPage` có bài nhiều ảnh công khai, bài có `photos: []`, mã khu vực hiện hành và mã lịch sử, cùng hai mốc `occurredAt` và `publishedAt` khác nhau. Với khách và thành viên, thẻ A chỉ hiện tiêu đề, toàn bộ ảnh công khai theo thứ tự khi có, nhãn vùng tìm thấy và thời gian từ `occurredAt`. Khi có hai ảnh, cả hai nằm trên cùng hàng. Bài thiếu ảnh dùng hình thay thế. Thứ tự giữ theo phản hồi Core và khi chạm thẻ, Mobile chuyển đúng `postId` sang UC13.

## UC12 · Tìm bài báo nhặt

1. Dùng các bài nhặt công khai cùng khớp từ khóa, cùng các bài mất và bài nhặt ở từng trạng thái bị loại trong UC11. Với khách và thành viên, gọi `GET /api/v1/posts?type=found&limit=1`, rồi gọi với từ khóa và tải hết các trang của từng truy vấn. Kiểm cùng bản đã che, chỉ gồm bài `open` và `visible` loại `found`, có `Cache-Control: no-store`. Gửi lại với Matching tạm ngưng và đối chiếu kết quả trên dữ liệu ổn định.
2. Dùng từ khóa chỉ xuất hiện trong tiêu đề, trong mô tả đã che và trong phần riêng tư. Kiểm chuỗi con, khác biệt hoa thường và thao tác cắt khoảng trắng ở Mobile. Dùng ngày campus 24/11/2026 với `from=2026-11-24T00:00:00%2B07:00` và `to=2026-11-25T00:00:00%2B07:00`. Đặt `occurredAt` trước, đúng tại và sau mỗi biên, với `publishedAt` lệch ngày. Kiểm cận đầu gồm và cận cuối loại trừ. Kiểm từ khóa và ngày dùng riêng hoặc kết hợp bằng AND. Mốc không hợp lệ hoặc `from >= to` trả `400`. Mobile chỉ gửi mốc ngày khi chọn đủ hai đầu mút.
3. Gửi lại `nextCursor` cùng truy vấn và giữ thứ tự `publishedAt DESC, postId DESC`. Đổi từ khóa, mốc ngày hoặc loại bài cùng cursor cũ trả `400`. Dùng từ khóa không khớp để kiểm `200` với `items: []` và `nextCursor: null`. Kiểm Mobile giữ tiêu chí khi nhận `503` hoặc lỗi mạng, bỏ phản hồi của truy vấn cũ và tải lại từ trang đầu khi cursor bị từ chối. Ẩn một bài sau khi trả kết quả, rồi mở chi tiết qua UC13 để kiểm Core đánh giá lại phạm vi công khai.
4. Dùng điểm đại diện công khai trong, trên biên và ngoài vòng. Dùng hai bài cùng tiểu khu nhưng ghim riêng khác nhau, một bài cũ thiếu tiểu khu và một bài có tiểu khu thiếu điểm đại diện. Cả hai bài cùng tiểu khu phải có cùng kết quả lọc vị trí qua nhiều vòng tròn, kể cả sau khi thay ghim riêng. Bài thiếu hình học chỉ bị loại khi lọc vòng. Kiểm dữ liệu công khai, quyền role feed và telemetry để xác nhận ghim riêng và tham số vị trí được bảo vệ. Đối chiếu lọc chính xác theo `areaId` hiện hành hoặc lịch sử, riêng và kết hợp với vòng tròn, từ khóa và ngày.
5. Gửi tâm trong, trên và ngoài biên campus. Kiểm vòng vượt biên với tâm hợp lệ, bán kính 50 và 400 m hợp lệ, bán kính ngoài khoảng hoặc có phần thập phân trả `400`. Kiểm `400` khi bộ ba thiếu hoặc lặp, tọa độ sai miền, hoặc `type` khác `found` hay bị bỏ. Tải trang kế với cùng giá trị số dù khác cách viết. Đổi từng tham số, bỏ vòng hoặc đổi phiên bản hình học với cursor vòng cũ trả `400`. Cursor không có vòng vẫn dùng được khi cập nhật hình học.

6. **Nghiệm thu nguồn ghi khi đưa bộ lọc vùng vào sản phẩm.** Công bố một bài Found qua Mobile với tiểu khu đã chọn và một bài không chọn. Kiểm cả hai trong tìm kiếm thường và chỉ bài có tiểu khu khớp khi lọc vòng. Checkout 03/12/2026 mới xác minh bộ lọc với fixture, vì luồng công bố chưa ghi tiểu khu. [SCN-UC12-07](../use-cases/detail/uc-12/uc-12-spec.md#scn-uc12-07)

## UC13 · Chi tiết bài nhặt công khai

1. **SCN-UC13-01.** Mở cùng Found Open + Visible từ Bảng tin và Tìm bài đăng bằng khách, thành viên và tác giả. Kiểm đúng `postId`, cùng `200`, `Cache-Control: no-store` và cùng bản `PublicPost`. Đối chiếu mô tả đã xử lý, `occurredAt` khác `publishedAt`, trạng thái, khu vực hiện hành hoặc lịch sử, nhãn công khai và avatar tùy chọn. Dùng bài có ít nhất một ảnh đã xử lý. Gắn dữ liệu riêng tổng hợp vào bài và kiểm JSON, ảnh và metadata để xác nhận câu hỏi xác minh, ghi chú, câu trả lời, phản hồi riêng, thông tin liên hệ, ghim riêng và bản gốc đều nằm ngoài bản công khai. Kiểm dữ liệu bài giữ nguyên sau lượt đọc. Trên Mobile, cả hai điểm vào chỉ hiện bốn nội dung theo M3 của UC13, kể cả với phản hồi có mô tả, trạng thái và tác giả.
2. **SCN-UC13-02.** Giữ thẻ và URL ảnh, sau đó đóng hoặc ẩn bài. Kiểm chi tiết và URL ảnh đều trả `404`. So sánh với ID vắng, ID Lost và ảnh thuộc bài khác hoặc revision cũ. Dùng fixture cũ thiếu ảnh hoặc ảnh không tải được để kiểm chi tiết vẫn đọc được. Mô phỏng lỗi phụ thuộc để kiểm `503`. Kiểm Mobile tải lại đúng ID khi nhận `503` hoặc lỗi mạng và quay về đúng điểm vào.
3. **SCN-UC13-03.** Khách chọn yêu cầu nhận đồ, đăng nhập qua UC02 rồi trở lại đúng bài. Nếu bài bị ẩn trong khi đăng nhập, lượt đọc lại trả `404`. Khi kết nối UC15, kiểm thứ tự tải lại chi tiết rồi gọi `getClaimQuestions`. Tài khoản đủ điều kiện mở được biểu mẫu. Tác giả ở lại chi tiết và thấy thao tác chưa khả dụng. Kiểm hủy đăng nhập, thử lại khi lỗi tạm thời và xác nhận `submitClaim` chỉ được gọi sau khi người dùng gửi biểu mẫu.
4. **SCN-UC13-04.** Đo p95 Mobile ≤ 2 giây cho từng nhóm điểm vào và người xem trên stack thật, từ khi chạm thẻ đến khi nội dung chính và ảnh đầu tiên đã hiển thị. Dùng điều kiện và cỡ mẫu trong [đặc tả UC13](../use-cases/detail/uc-13/uc-13-spec.md#bàn-giao-và-nghiệm-thu).

## UC14 · Chia sẻ bài đăng

1. **TC1–TC2.** Với bài Found Open + Visible, khách và thành viên lấy cùng `shareUrl` từ `getPublicPost`. Mở chính URL đã nhận từ một phiên khách và một phiên thành viên. Kiểm cùng bài, cùng phạm vi công khai và dữ liệu bài giữ nguyên. Khi Mobile đã nối bảng chia sẻ, kiểm cả hai nhóm thấy danh sách ứng dụng tương thích do hệ điều hành cung cấp và chuyển đúng URL sang ứng dụng đã chọn.
2. **TC3.** Gắn dấu hiệu tổng hợp vào thông tin cá nhân riêng, ghi chú, câu hỏi xác minh, yêu cầu nhận đồ, câu trả lời, phản hồi, tin nhắn và ảnh gốc. Kiểm URL, URL ảnh, phản hồi chi tiết và đích chia sẻ theo phạm vi công khai. Kiểm ảnh là bản đã xử lý, loại metadata riêng tư. Kiểm `Cache-Control: no-store` trên các phản hồi chi tiết và ảnh công khai `200` và `404`. Nếu đích đã chốt có xem trước, kiểm cả nội dung xem trước.
3. **TC4.** Lưu URL bài và ảnh trước khi thay đổi fixture. Với từng trường hợp chờ xác nhận trả đồ, đóng, đã trả, ẩn hoặc gỡ, mở lại hai URL bằng khách và thành viên. Kiểm Core trả cùng `404 RESOURCE_NOT_FOUND` như với ID vắng. Kiểm đích đã tích hợp loại nội dung bài khỏi giao diện. Dùng `503` để kiểm lỗi tạm thời riêng với trường hợp bài mất điều kiện công khai.

## UC01

| Kịch bản | Kết quả mong đợi |
| --- | --- |
| Gửi đăng ký hợp lệ, rồi gửi lại với email cho cùng kết quả chuẩn hóa. Lặp lại với hai yêu cầu đồng thời. | Core chỉ tạo một tài khoản chưa xác thực và một việc gửi thư ban đầu. Cả hai yêu cầu trả biên nhận `202` với `status: received`. |
| Dùng đồng hồ điều khiển và ba liên kết riêng để xác thực ngay trước, đúng tại và sau mốc hết hạn 15 phút. | Token còn hạn trả `204` và kích hoạt tài khoản. Token hết hạn trả `410`, giữ tài khoản chưa xác thực và khách có thể yêu cầu gửi lại. Token đã dùng không kích hoạt lần nữa. |
| Sau đăng ký, gửi bốn yêu cầu gửi lại cho cùng email đã chuẩn hóa trong 15 phút. | Ba yêu cầu đầu trả `202`. Yêu cầu thứ tư trả `429` kèm `Retry-After` và không xếp việc gửi thư mới. |
| Giả lập lỗi gửi thư liên tiếp ở Worker. | Worker thử lại tối đa ba lần sau lần đầu rồi ghi thất bại. Các lần thử lại không trừ lượt gửi lại của khách. Biên nhận vẫn là `received` và tài khoản vẫn chưa xác thực. |
| Thử đăng nhập bằng mật khẩu đúng trước và sau khi xác thực email. | Trước khi xác thực, Core không cấp phiên và thao tác yêu cầu đăng nhập bị từ chối. Sau khi xác thực, Core có thể cấp phiên nếu đáp ứng các điều kiện của UC02. |

## UC02

1. **Tiêu chí 1.** Đăng nhập với tài khoản đã xác thực ở hai vai trò `member` và `admin`. Kiểm `200`, vai trò và phiên trong phản hồi. Dùng phiên để thử thao tác hợp quyền và thao tác thiếu quyền với từng tài khoản, kể cả Admin thiếu quyền quản trị tương ứng.
2. **Tiêu chí 2–3.** Dùng hai email tổng hợp, một thuộc tài khoản đã xác thực với mật khẩu sai và một chưa đăng ký. Hai chuỗi có cùng kết quả công khai. Bốn lần đầu trả `401 INVALID_CREDENTIALS`. Lần thứ năm trong 15 phút trả `429 LOGIN_TEMPORARILY_LOCKED` và `Retry-After: 900`. Mobile báo khóa. Kiểm các biến thể hoa/thường của email, dữ liệu sai định dạng không tính lượt, lần sai đã đủ 15 phút rời cửa sổ, đăng nhập thành công đặt lại chuỗi và các yêu cầu đồng thời tại ngưỡng giữ đúng một mốc hết khóa.
3. **Tiêu chí 4.** Dùng đồng hồ kiểm soát để thử mật khẩu đúng ngay trước, đúng tại và sau mốc hết khóa. Khi còn khóa, `429` báo thời gian còn lại và giữ mốc cũ. Tại hoặc sau mốc, tài khoản đủ điều kiện đăng nhập được. Thử Admin có và thiếu quyền mở khóa tạm. Kiểm audit và xác nhận mở khóa tạm vẫn giữ khóa quản trị đang có hiệu lực.
4. **Tiêu chí 5.** Từ chi tiết bài Found công khai, Khách chọn thao tác cần định danh, chuyển đến UC02 rồi quay lại đúng bài. Thử claim với bài Found và trường hợp sai loại hoặc thiếu quyền. Khi bài bị ẩn hoặc đóng trong lúc đăng nhập, tải lại chi tiết trả `404` và Mobile dừng thao tác. Kiểm quyết định cuối ở endpoint được bảo vệ.
5. **Tiêu chí 6.** Dùng mật khẩu đúng của tài khoản chưa xác thực và chưa khóa tạm. Core trả `403` chung và thao tác cần `CoreSession` vẫn bị chặn. Hoàn tất UC01 rồi thử lại để kiểm điều kiện cấp phiên.

## UC03

1. **Tiêu chí 1, 6.** Gửi yêu cầu với email của tài khoản đủ điều kiện và email chưa đăng ký. Cùng nhận `202`, `Location` và biên nhận `received`. Tra cứu hai biên nhận nhận `200` cùng cấu trúc và trạng thái. Kiểm chỉ hộp thư của tài khoản đủ điều kiện nhận liên kết, hạn 30 phút tính từ lúc Core cấp token. Kiểm API, giao diện và log theo luồng để xác nhận bí mật không bị lộ.
2. **Tiêu chí 2–4.** Dùng đồng hồ điều khiển và token riêng cho các mốc ngay trước, đúng tại và sau 30 phút. Với token còn hạn, `204` xác nhận mật khẩu mới có hiệu lực. Với token hết hạn hoặc đã dùng, `410` yêu cầu liên kết mới và giữ mật khẩu đang có hiệu lực. Thử mở biểu mẫu trước hạn rồi gửi sau hạn. Với hai yêu cầu đồng thời cùng token, chỉ một yêu cầu trả `204`, yêu cầu còn lại trả `410`. Khi giao dịch cập nhật thất bại, mật khẩu và trạng thái token giữ nguyên.
3. **Tiêu chí 5.** Gửi lượt đầu và ba lượt gửi lại cho cùng email chuẩn hóa trong 15 phút. Lượt gửi lại thứ tư trả `429` và `Retry-After` làm tròn lên đến lúc lượt gửi lại cũ nhất đủ 15 phút. Kiểm đúng mốc hết chờ, các yêu cầu đồng thời tại ngưỡng, email chưa đăng ký và các biến thể email cho cùng kết quả chuẩn hóa. Kiểm yêu cầu bị từ chối không tạo việc gửi mới hoặc kéo dài thời gian chờ.
4. **Ngoại lệ UC20.** Giả lập lỗi gửi tạm thời rồi thành công, và lỗi liên tiếp đến hết lượt. Worker dùng cùng việc gửi và token, thử lại tối đa ba lần sau lần đầu. Kiểm trạng thái thất bại nội bộ khi hết lượt, biên nhận vẫn `received`, hạn token và hạn mức gửi lại của khách không đổi.
5. **Ranh giới giao dịch và cửa sổ.** Ép giao dịch tiếp nhận thất bại sau khi ghi việc gửi. Kiểm biên nhận, lượt tiếp nhận, token và việc gửi cùng rollback. Dùng đồng hồ để lượt đầu đủ 15 phút trong khi cả ba lượt gửi lại chưa đủ 15 phút. Yêu cầu mới vẫn trả `429`. Khi cả cửa sổ trống, lượt tiếp theo được tính là lượt đầu.
6. **Phạm vi credential.** Dùng mã biên nhận UC03 và token xác thực email UC01 ở `resetPassword`. Cả hai bị từ chối và mật khẩu giữ nguyên. Kiểm mở liên kết reset không thay đổi mật khẩu hay tiêu thụ token.

<a name="uc04"></a>

## UC04 · Quản lý hồ sơ cá nhân

Dùng hai tài khoản tổng hợp, hai phiên cùng chủ thể, một Admin có quyền tra cứu, một Admin thiếu quyền, đồng hồ điều khiển và hộp thư kiểm thử. Nguồn tiêu chí là [UC04](../use-cases/detail/uc-04/uc-04-spec.md).

1. **Quyền và đầu ra công khai.** Kiểm GET/PATCH hồ sơ theo chủ phiên, thử gửi ID tài khoản khác và ID upload của người khác. Kiểm `401` khi phiên hết hạn hoặc đã thu hồi và `403` khi còn phiên nhưng không đủ điều kiện. Kiểm bảng tin và chi tiết bài chỉ trả tên và URL avatar đã xử lý trong `author`. Kiểm Admin có quyền tra cứu tạo bản ghi audit, Admin thiếu quyền nhận `403`.
2. **Tên và ảnh.** Thử tên 1 và 50 ký tự, tên dài 51 ký tự, tên rỗng, toàn khoảng trắng và từng loại dữ liệu cá nhân bị cấm. Tên sai trả `400` kèm lý do cho `displayName`. Thử JPEG, PNG và WebP hợp lệ, kể cả ảnh có EXIF/GPS, cùng tệp đúng 10.000.000 byte và tệp vượt 1 byte. Thử tệp giả MIME, hỏng và sai checksum. Đọc trạng thái upload và xác minh bản công khai không còn EXIF/GPS. Gửi tên hợp lệ cùng ID ảnh lỗi, chưa sẵn sàng hoặc sai mục đích và kiểm cả tên lẫn ảnh cũ đều giữ nguyên.
3. **Giao dịch và Mobile.** Gây lỗi trước commit khi lưu cả hai trường và kiểm hồ sơ giữ nguyên. Gửi đồng thời từ hai phiên để kiểm lần commit sau thắng với trường trùng và trường bị bỏ qua giữ giá trị hiện hành. Kiểm hủy sau khi chọn ảnh, đổi trạng thái phiên/tài khoản giữa lúc mở biểu mẫu và lúc lưu, và mất phản hồi trước/sau commit.
4. **Mật khẩu và phiên.** Kiểm Mobile yêu cầu hai lần nhập khớp, chính sách 15–128 ký tự, từ chối mật khẩu mới trùng sau NFC và bốn lần nhập sai đầu trả `422`. Kiểm lần sai thứ năm trả `429` và `Retry-After: 900`. Thử mật khẩu đúng khi đang khóa, tại mốc hết khóa, yêu cầu sai đồng thời ở ngưỡng và lần sai đã đúng 15 phút trước. Trong thời gian khóa vẫn lưu tên hoặc ảnh được. Sau `204`, kiểm phiên đang gọi còn dùng được, phiên khác đã bị thu hồi, mật khẩu cũ không đăng nhập được và email UC20 đến hộp thư với nội dung không chứa mật khẩu. Kiểm audit, lưu trữ và telemetry không chứa mật khẩu thô.
5. **Hiệu năng.** Đo p95 ≤ 3 giây từ thao tác “Lưu” tới khi hiển thị kết quả với sửa tên, sửa ảnh và sửa cả hai. Ghi thời gian upload/xử lý còn lại sau lúc bấm, thời gian PATCH, cửa sổ đo, tải và điều kiện mạng. Xác nhận cấu hình tải trước khi dùng kết quả làm bằng chứng nghiệm thu.

<a name="uc05"></a>

## UC05 · Đăng bài báo mất riêng tư

| Ca | Thao tác | Kết quả mong đợi |
| --- | --- | --- |
| UC05-01 | Dùng các biên 0/1/100/101 ký tự cho tiêu đề và 0/1/2.000/2.001 cho mô tả. Tạo Lost bỏ `categoryId` và thử lại với mã cũ hợp lệ. Kiểm thời điểm sai và nháp chưa chọn hoặc chọn sai vùng. | Core chấp nhận đúng biên và gán `uncategorized` khi bỏ trường. Lỗi nêu trường trong `Problem.errors`. Nháp thiếu vùng lưu được, xác nhận nháp đó trả `422` cho `location` và chưa tạo bài hay sự kiện. |
| UC05-02 | Thử 0, 5 và 6 ảnh, ID trùng hoặc của nháp khác, tệp đúng 10.000.000 byte và tệp vượt 1 byte. Thử JPG/PNG/WEBP, MIME giả và tệp hỏng. | Chỉ gắn 0–5 ảnh khác nhau thuộc nháp. Dữ liệu khai báo sai được báo theo trường. Tệp thực sai có trạng thái `rejected` và `failureCode` theo upload. Ảnh chưa `ready` hoặc sai quyền chặn xác nhận bằng `422`. |
| UC05-03 | Tác giả xem trước nháp và xác nhận với `{}`. Gọi các API câu hỏi cho cùng nháp và bài. Lặp với phiên thiếu, phiên bị khóa và người dùng khác. | Chỉ tác giả đủ quyền xem trước và nhận `201` cùng `Location` chính chủ và `no-store`. Lost có mảng câu hỏi rỗng và đường ghi câu hỏi trả `404`. Phiên thiếu hoặc sai nhận `401`, phiên hợp lệ thiếu quyền chức năng nhận `403`, tài nguyên ngoài quyền nhận `404`. |
| UC05-04 | Thử feed và tìm kiếm có và không có `type`, URL chi tiết/chia sẻ và URL ảnh công khai với bài mới lẫn Lost lịch sử mang `visibility: visible`. Thử phản hồi mới khi chỉ có ID. | Chỉ Found đủ điều kiện xuất hiện công khai. `type=lost` trả trang rỗng. Đường công khai của Lost và phản hồi ngoài quyền trả `404`. Bài Lost và ảnh được phép đọc qua luồng chính chủ. |
| UC05-05 | Gửi xác nhận đồng thời, gây lỗi trước commit, rồi phát lại sự kiện và đưa kết quả revision cũ về Worker. Đọc gợi ý bằng hai tác giả. | Mỗi nháp tạo một bài và một sự kiện cho revision ban đầu. Yêu cầu cạnh tranh trả `409`, rollback không để lại bài hoặc sự kiện. Worker xử lý độc lập, bỏ kết quả cũ và chỉ trả gợi ý Found cho tác giả Lost. |

Kiểm thêm Lost có hai mốc bằng nhau, mốc cuối trước mốc đầu và bài lịch sử chỉ có mốc đầu. [SCN-UC05-13](../use-cases/detail/uc-05/uc-05-spec.md#scn-uc05-13)

## UC06

| Ca | Thao tác | Kết quả mong đợi |
| --- | --- | --- |
| UC06-01 | Lưu nháp Found bỏ `categoryId` và chưa có câu hỏi. Thử xuất bản, thử lưu 4 câu qua UC07, rồi lưu 1 hoặc 3 câu hợp lệ và thử lại. | Tạo nháp thành công và Core gán mã `uncategorized`. Yêu cầu xuất bản trả `422` cho trường `verificationQuestions` khi bản nháp thiếu câu hỏi. UC07 từ chối mảng 4 câu. Xuất bản với 1 hoặc 3 câu hợp lệ thành công khi các điều kiện khác đều đạt. |
| UC06-02 | Đọc bản xem trước với câu hỏi về màu ví lộ trong mô tả hoặc ảnh đã xử lý, khu vực nhặt trùng khu vực công khai, hoặc thời gian trùng thời gian hiển thị. Sửa thành câu hỏi về chi tiết chỉ thấy khi mở ví và đọc lại. | Tác giả thấy `VERIFICATION_QUESTION_TOO_EASY` theo đúng ID câu hỏi và trường nguồn trước khi xác nhận. Khi chi tiết chỉ có trong phần đã che, tọa độ riêng hoặc ghi chú riêng, cảnh báo theo nguồn đó vắng mặt. Bản xem trước đủ điều kiện và không phát hiện câu hỏi dễ trả mảng rỗng. |
| UC06-03 | Giữ nguyên câu hỏi dễ rồi xác nhận đăng với bản nháp hợp lệ. Sau đó thử với bản còn rủi ro cao hoặc ảnh chưa `ready`. Sửa văn bản chưa đạt rồi chờ Worker hoàn tất ảnh và thử xuất bản lại. | Cảnh báo tư vấn cho phép đăng. Văn bản hoặc ảnh chưa đạt trả `422` và chưa tạo bài. Sau khi văn bản đạt và ảnh sẵn sàng, dữ liệu công khai dùng bản đã xử lý. |
| UC06-04 | Đăng Found với một chuỗi mẫu duy nhất trong `privateNote`. Đọc bản nháp và bài bằng phiên tác giả, thử lại bằng người dùng khác, rồi kiểm feed, chi tiết, chia sẻ và payload adapter AI. | Chỉ tác giả thấy chuỗi mẫu. Các phản hồi công khai và dữ liệu gửi AI bên thứ ba đều bỏ ghi chú. Phiên ngoài phạm vi nhận phản hồi che giấu tài nguyên. |
| UC06-05 | Gửi hai yêu cầu xác nhận xuất bản cùng bản nháp có mã `uncategorized`, rồi kiểm tra bài và hàng đợi UC21. | Chỉ một bài được tạo với `status: open` và `visibility: visible`. Core ghi bền vững sự kiện UC21 cùng revision đã xuất bản. Yêu cầu tranh chấp trả `409`. Cặp bài đủ điều kiện tiếp tục được xét khi thiếu tín hiệu danh mục. |

Kiểm lưu nháp Found thiếu ảnh rồi thử xuất bản khi các điều kiện khác đã đạt. Core trả `422 PHOTO_REQUIRED` tại `photoUploadIds`. Bổ sung một ảnh đã xử lý rồi xuất bản và đọc lại đủ ảnh, tiêu đề, mô tả, vị trí công khai và thời điểm nhặt. Với UC09, bản sửa bỏ ảnh cuối cùng trả `422` và giữ revision hiện hành.

Kiểm thêm giới hạn nhãn, bản gốc theo tác giả, xem trước qua che văn bản và bản công khai đã duyệt. Request tạo review chỉ nhận tiêu đề và mô tả. [SCN-UC06-13](../use-cases/detail/uc-06/uc-06-spec.md#scn-uc06-13)

## UC07

| ID | Thao tác | Kết quả mong đợi |
| --- | --- | --- |
| UC07-01 | Lưu trên nháp và bài Found chưa có claim. Thử 1 và 3 câu dài 1 và 200 ký tự Unicode. Thử 0 và 4 câu, câu rỗng hoặc dài 201 ký tự, chuỗi toàn khoảng trắng, NUL và body thêm trường đáp án. | Đầu vào hợp lệ trả `200` với mảng ID và nội dung theo thứ tự lưu. Đầu vào sai trả `400` và giữ nguyên dữ liệu đã lưu. Không có đáp án mẫu trong dữ liệu lưu hoặc phản hồi. |
| UC07-02 | Dùng tác giả, khách, người đủ điều kiện claim và người ngoài quyền. Thử GET/PUT của chủ bài, GET dành cho người claim, rồi kiểm bảng tin, tìm kiếm và chi tiết công khai. | Tác giả đọc bộ câu hỏi và sửa trước khi khóa. Người đủ điều kiện chỉ đọc qua API claim. Các API công khai bỏ câu hỏi. API riêng trả `Cache-Control: no-store` và yêu cầu phiên hợp lệ. |
| UC07-03 | Gửi claim sai, rồi sửa câu. Ghi thành công claim đầu tiên, thử sửa ngay và thử lại sau khi claim bị rút, hết hạn hoặc bị bác. | Claim lỗi chưa khóa câu hỏi. Từ lần ghi thành công đầu tiên, mọi lần sửa trả `409 VERIFICATION_QUESTIONS_LOCKED`. Tác giả vẫn đọc được bộ câu hỏi. |
| UC07-04 | Sửa câu hỏi song song với gửi claim bằng bộ ID cũ. Thử cả hai thứ tự commit. | Nếu claim ghi trước, PUT trả `409`. Nếu PUT ghi trước, claim dùng bộ ID cũ trả `422`. API không ghi claim tham chiếu đến câu hỏi đã thay thế. |
| UC07-05 | Yêu cầu UC25 cho nháp và bài đủ điều kiện. Cho AI lỗi, thay revision hoặc ghi claim đầu tiên trong khi chờ gợi ý cho bài. | AI lỗi trả câu mẫu chung. UC25 không ghi vào bộ câu hỏi. Kết quả của revision cũ hoặc bài đã khóa bị từ chối, và không có dữ liệu riêng hoặc đáp án trong payload AI. |

## UC08

- Với phiên của A, gọi `listMyPosts` khi A có cả Lost và Found đã xuất bản, có bản nháp và B cũng có bài. Chỉ nhận bài đã xuất bản của A. Kiểm cả bốn giá trị `status` và ba giá trị `visibility`, gồm bài Hidden và Removed trong danh sách và chi tiết chính chủ. Lọc từng `type`. Tài khoản chưa có bài hoặc bộ lọc không khớp nhận `200` với `items: []` và `nextCursor: null`.
- Tạo nhiều bài trùng `publishedAt` và nhiều sự kiện trùng `occurredAt`. Kiểm thứ tự theo cặp khóa, mặc định 20, tối đa 50, và duyệt hết trang bằng cursor. Cursor của tài khoản khác, bộ lọc khác hoặc bài khác mà người gọi sở hữu trả `400`. Quyền được kiểm lại trên mỗi trang.
- Trên bài Found và Lost, tạo tương tác `pending` thuộc quyền tác giả, tương tác đã xử lý và tương tác ngoài quyền đọc. Chỉ đếm các mục `pending` thuộc quyền trên đúng bài. Trường không áp dụng bằng 0. Danh sách và chi tiết trả cùng số đếm khi dữ liệu giống nhau.
- Mở chi tiết, lịch sử và đánh dấu thông báo UC20 đã đọc, rồi kiểm bộ đếm giữ nguyên. Sửa hoặc gửi lại trên cùng ID khi trạng thái vẫn là `pending` tính một mục. Tải lại từ phiên khác của tác giả sau khi tương tác vào `pending`, được duyệt, bị từ chối, bị rút, hết hạn hoặc bị thay thế theo vòng đời tương ứng. Số đếm phản ánh các mục có thể xét. Ở baseline v1, kiểm mục chuyển `superseded` khi chấp nhận. Ở thiết kế đích, mục giữ chờ không được đếm và chỉ được đếm lại khi quay về chờ duyệt theo UC10. [Quy tắc bộ đếm](../api/core/v1-notes.md#uc08--bài-viết-của-tôi)
- Gọi `getMyPost` và `listMyPostInteractionHistory` bằng phiên đủ quyền chức năng của B với ID bài của A và ID không tồn tại. Cả hai trường hợp trả cùng `404 RESOURCE_NOT_FOUND` và `no-store`, kể cả khi lịch sử được gọi kèm cursor. Kiểm `401` kèm Bearer challenge khi thiếu phiên hoặc phiên hết hiệu lực, và `403` khi phiên thiếu quyền chức năng.
- Trên bài của A, chuẩn bị sự kiện thuộc và ngoài phạm vi đọc. Chỉ nhận sự kiện hợp lệ của bài đã chọn với bốn trường đã định. Bài chưa có sự kiện phù hợp trả `200` với trang rỗng. Phản hồi riêng tư của ba operation có `Cache-Control: no-store`.
- Đo từ lúc yêu cầu trang 20 bài đến khi Mobile hiển thị trang. Đối chiếu mục tiêu đề xuất PR-05 p95 ≤ 2 giây và tải 200 phiên hoạt động đồng thời theo PR-01. Kiểm tính đúng của phân trang với ít nhất 1.000 bài thuộc một người dùng theo PR-09. [Điều kiện đo](../api/core/v1-notes.md#uc08--bài-viết-của-tôi)

## Smoke test mock

Chạy mock trước, rồi thực hiện các lệnh sau. Kết quả lần lượt là `200`, `200`, `401` và `404`.

```sh
base=http://127.0.0.1:4010/api/v1
curl -i "$base/posts?limit=20"
curl -i "$base/me/profile" -H 'Authorization: Bearer demo-core-session'
curl -i "$base/me/profile"
curl -i "$base/posts/item-123" -H 'Prefer: code=404'
```

## GEO v1

Nguồn kỳ vọng là [GEO v1](geo.md) và [OpenAPI bài đăng](../api/core/v1/paths/posts.yaml). Chạy các kịch bản dữ liệu và quyền trên Core thực. Dùng test double cho lỗi SDK và kiểm mốc UX trên thiết bị Android.

1. **GEO-01 · Migration và tương thích.** Chạy chuỗi migration trên DB sạch và DB đã áp dụng đến 007, với bài cũ có mã `library`, `gym` và mã chưa biết. Chạy lại migration. Mã và thứ tự bài cũ giữ nguyên, GET chính chủ trả `location: null`, lọc từng mã cho đúng bài Open + Visible. Sau khi ghi vị trí mới, rollback ứng dụng rồi bật lại và kiểm dữ liệu đã ghi vẫn đọc được. Dùng lại cursor sau khi đổi `areaId` phải nhận `400`.
2. **GEO-02 · Ghi, xuất bản và sửa.** Kiểm tọa độ trên biên, ngoài biên, sai miền, vị trí sai loại bài, bán kính bằng 0, bằng mức tối đa và vượt tối đa. Vòng Lost có tâm hợp lệ vẫn được chấp nhận khi giao biên. Nháp lưu được khi thiếu vị trí; xuất bản bài mới thiếu vị trí hợp lệ bị từ chối. Sửa trường khác của bài cũ giữ mã và vị trí vắng. Đọc vị trí đã xuất bản trong lúc revision sửa chưa đạt kiểm tra. Tạo claim/phản hồi cạnh tranh với cập nhật và kiểm khóa `409 IDENTIFICATION_FIELDS_LOCKED` trong giao dịch.
3. **GEO-03 · Quyền và dữ liệu tối thiểu.** Tác giả đọc điểm Found hoặc vùng Lost của revision đã xuất bản qua `getMyPostLocation` với `no-store`, kể cả bài ẩn/gỡ. Tài khoản đủ quyền chức năng nhận cùng `404` khi hỏi bài ngoài quyền hoặc ID vắng. Kiểm feed, tìm kiếm, chi tiết, chia sẻ, thông báo, giải thích gợi ý và telemetry đều loại tọa độ/bán kính riêng. Kiểm GPS mẫu không được lưu vào DB hoặc cache ứng dụng. Nếu bật tác vụ dọn, dùng đồng hồ kiểm soát để kiểm mốc đã duyệt và vị trí revision hiện hành.
4. **GEO-04 · GPS, bản đồ và Core.** Trong bộ lọc UC12, thử GPS bị từ chối, hết thời gian, lỗi và ngoài vùng. Kiểm camera, chọn thủ công, thử lại nền và giữ giá trị đang nhập. Khi chỉ nền bản đồ lỗi, Core còn lưu nháp thiếu vị trí. Khi Core cũng mất kết nối, Mobile báo chưa lưu và giữ biểu mẫu. Kiểm mốc chờ GPS 5 giây và nền bản đồ 30 giây trên thiết bị Android.
5. **GEO-05 · Tín hiệu khoảng cách UC21.** Với điểm Found ở trong, trên biên và ngoài vòng Lost, kiểm tín hiệu lần lượt bằng 0, xấp xỉ 0 theo dung sai phép tính và dương. Kiểm thiếu tọa độ ở mỗi phía cho tín hiệu chưa xác định. Giữ trọng số khu vực 20/100. Chỉ dùng nhãn “gần” sau khi ngưỡng được duyệt.
