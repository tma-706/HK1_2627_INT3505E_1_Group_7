# UC08 · Bài viết của tôi

**Đặc tả 0.4 · Chờ duyệt · 08/12/2026** · [Giao diện 0.3](uc-08-ui.md)

## Mục tiêu, phạm vi và nguồn

- Người mất đồ và người nhặt dùng cùng quyền thành viên để theo dõi bài Lost và Found đã xuất bản của mình. Tiền điều kiện là tài khoản đã xác thực email, có CoreSession hợp lệ và đủ quyền chức năng. Core xác định chủ thể từ phiên.
- Phạm vi gồm danh sách, bộ đếm tương tác chờ duyệt, hai trạng thái độc lập, chi tiết và lịch sử thuộc quyền đọc. UC04 cung cấp điểm vào Hồ sơ. UC05–06 tạo bài, UC10 và UC15–18 tạo thay đổi nghiệp vụ, UC20 theo dõi trạng thái đọc thông báo, UC22 và UC26 thay đổi trạng thái hiển thị. Chỉnh bài, gửi hoặc duyệt tương tác, trao trả, chat và danh sách yêu cầu nhận đồ đã gửi thuộc các luồng tương ứng.
- Nguồn nghiệp vụ là mô tả UC-08 trong hội thoại và yêu cầu tiếp theo về cách đếm tương tác. TC1–TC5 lần lượt là danh sách chính chủ, số tương tác chờ duyệt, hai nhóm trạng thái, chi tiết và lịch sử đúng quyền, và bảo mật dữ liệu. Đối chiếu trang 2 của `docs/requirements/LOST&FOUND.pdf` tại `5438d8be` và mục SCR-03, FR-PRF-01, FR-PRF-05–07, FR-PRF-10–13 và PR-01/05/09 trong SRS tại `f32e7c6e`. SCR-03 của SRS còn có tab Yêu cầu nhận đồ. Bản này áp dụng phần bài đăng của màn đó.
- Nguồn kỹ thuật là [Core REST v1.0.0 · OpenAPI 3.1.0](../../../api/core/v1/openapi.yaml), [ghi chú UC08](../../../api/core/v1-notes.md#uc08--bài-viết-của-tôi) và [nghiệm thu Core UC08](../../../core-api/acceptance-tests.md#uc08) trong diff trên `1225f19132af060dfde452a7bd53578a458f5bfb`. Blob của `paths/posts.yaml` là `86ac585422bee7fb1284466faccd2f1a15142f7d`, `MyPost.yaml` là `bb22836eb21f7df12e8f838dd5cefaf3b3b4e954` và ghi chú API là `f0bf47ba20a1cedeea850dfdde8802fe91a14d4d`. Bối cảnh triển khai theo [tài liệu dự án](../../../../.agents/lost-and-found-context.md) và baseline kiến trúc trên `implementation/infrastructure` tại `a30357eb`. Giao diện dùng [hướng dẫn UI 0.2 · Chờ duyệt](../../../design/ui-guidelines.md), blob `579a82cf46bafbfc40461766d27bae5c88c1ee13`.

- Bản 0.2 bổ sung đọc vị trí riêng theo [GEO v1](../../../core-api/geo.md) và `getMyPostLocation` ở hợp đồng `d27ca283`, được làm rõ trong diff hiện tại. Bản 0.1 và bằng chứng nghiệm thu đã pin thuộc [đợt chạy UC08 0.1](../../runs/uc-08-0.1/approval.md).

## Luồng chính

**Kích hoạt.** Thành viên đã đăng nhập chọn “Bài viết của tôi” từ Hồ sơ.

1. **M1 · Người dùng và Mobile.** Từ [điểm vào trên Hồ sơ](uc-08-ui.md#ho-so-mo-bai), Mobile mở SCR-03 ở tab Bài mất theo mặc định, hiện [đang tải danh sách](uc-08-ui.md#scr-03-dang-tai) và gọi `listMyPosts` với `type=lost`, `limit=20` và trang đầu. [SCN-UC08-01](#scn-uc08-01)
2. **M2 · Core.** Kiểm phiên, quyền chức năng và quyền theo chủ thể. Trả bài đã xuất bản thuộc tài khoản hiện tại, gồm cả Hidden và Removed. Sắp theo `publishedAt DESC, postId DESC`. Trả từng bài với bộ đếm chờ duyệt và hai trường trạng thái. [SCN-UC08-01](#scn-uc08-01) · [SCN-UC08-02](#scn-uc08-02)
3. **M3 · Mobile.** Hiện [Bài mất](uc-08-ui.md#scr-03-bai-mat) hoặc [Bài nhặt](uc-08-ui.md#scr-03-bai-nhat) với tiêu đề, ảnh đã xử lý hoặc ảnh thay thế, ngày đăng, trạng thái xử lý, trạng thái hiển thị và số mục “chờ duyệt”. Bộ đếm đúng loại bài được hiển thị kể cả khi bằng 0. [SCN-UC08-02](#scn-uc08-02) · [SCN-UC08-03](#scn-uc08-03)
4. **M4 · Người dùng, Mobile và Core.** Chọn một bài, thấy [đang tải chi tiết](uc-08-ui.md#chi-tiet-dang-tai). Mobile gọi `getMyPost`. Core kiểm lại quyền tác giả. Với `200`, Mobile hiện chi tiết và bắt đầu tải [lịch sử](uc-08-ui.md#lich-su-dang-tai) qua `listMyPostInteractionHistory` cho đúng `postId`. [SCN-UC08-04](#scn-uc08-04)
5. **M5 · Core và Mobile.** Core lọc sự kiện theo bài và quyền đọc, sắp theo `occurredAt DESC, eventId DESC`. Mobile hiện [chi tiết và lịch sử](uc-08-ui.md#chi-tiet-lich-su) dưới dạng nhãn loại sự kiện và thời điểm. Quay lại danh sách giữ tab và vị trí cuộn còn hợp lệ trong phiên. [SCN-UC08-04](#scn-uc08-04)

**Sau khi hoàn tất.** Người dùng quan sát được bài, trạng thái, bộ đếm và lịch sử trong phạm vi quyền hiện hành. Các lượt đọc giữ nguyên dữ liệu nghiệp vụ.

## Luồng thay thế

- **A1 · Đổi tab tại M3.** Chọn [Bài mất](uc-08-ui.md#scr-03-bai-mat) hoặc [Bài nhặt](uc-08-ui.md#scr-03-bai-nhat). Khởi động lại từ [trang đầu của tab đích](uc-08-ui.md#scr-03-dang-tai) với `type` tương ứng. Nếu `200` và trang đầu rỗng, hiện [tab rỗng](uc-08-ui.md#scr-03-rong) và cho đổi tab hoặc kéo làm mới. [SCN-UC08-01](#scn-uc08-01)
- **A2 · Tải thêm và làm mới tại M3 hoặc M5.** Khi có `nextCursor`, cuộn tới cuối để [tải thêm bài](uc-08-ui.md#scr-03-tai-them) hoặc [tải thêm lịch sử](uc-08-ui.md#lich-su-tai-them). Giữ mục hiện có, nối kết quả đúng ngữ cảnh và loại ID lặp. `nextCursor: null` kết thúc. Kéo làm mới danh sách hiển thị [đang làm mới](uc-08-ui.md#scr-03-lam-moi), bỏ cursor và thay bằng trang đầu khi thành công. [SCN-UC08-05](#scn-uc08-05)
- **A3 · Lịch sử rỗng tại M5.** `200` với trang đầu rỗng hiển thị [chưa có sự kiện](uc-08-ui.md#lich-su-rong). Chi tiết và bộ đếm vẫn theo `getMyPost`. [SCN-UC08-04](#scn-uc08-04)
- **A4 · Tương tác đổi trạng thái sau M3 hoặc M5.** Lần tải kế tiếp dùng trạng thái Core đã ghi. Áp dụng [quyết định về bộ đếm Chờ duyệt](#quyet-dinh-bo-dem-cho-duyet) cho danh sách và chi tiết bài. Thao tác đọc và trạng thái đọc thông báo UC20 giữ nguyên số đếm. [Danh sách có bộ đếm](uc-08-ui.md#scr-03-bai-nhat) · [SCN-UC08-03](#scn-uc08-03)

- **A5 · Xem vị trí riêng từ chi tiết tại M4–M5.** Tác giả chọn “Xem vị trí riêng” sau khi chi tiết tải thành công. Mobile gọi `getMyPostLocation` theo đúng bài và phiên đang mở. Với `200`, [vùng vị trí riêng](uc-08-ui.md#chi-tiet-vi-tri-rieng) hiện tọa độ điểm Found hoặc tọa độ tâm và bán kính Lost. Với `location: null`, hiện “Bài này chưa có vị trí đã xác nhận”. [SCN-UC08-10](#scn-uc08-10)

## Luồng ngoại lệ

- **E1 · Phiên không hợp lệ ở bất kỳ lượt đọc nào.** `401` kèm Bearer challenge. Mobile xóa dữ liệu UC08 đang hiển thị, hủy áp dụng phản hồi đang chờ của phiên cũ và hiện [yêu cầu đăng nhập](uc-08-ui.md#phien-het-han). Đăng nhập UC02 xong, tải lại danh sách cho phiên hiện hành. [SCN-UC08-06](#scn-uc08-06) · [SCN-UC08-08](#scn-uc08-08)
- **E2 · Thiếu quyền chức năng khi Core kiểm phiên.** `403` đưa đến [không thể truy cập](uc-08-ui.md#khong-co-quyen). Xóa dữ liệu riêng của lượt xem bị từ chối và cho quay lại màn trước đủ quyền. [SCN-UC08-06](#scn-uc08-06)
- **E3 · Bài ngoài quyền hoặc không tồn tại tại M4–M5.** Cả hai nhận cùng `404 RESOURCE_NOT_FOUND`, kể cả khi có cursor lịch sử. Xóa dữ liệu chi tiết và lịch sử của bài đang mở. Hiện cùng [thông báo bài không khả dụng](uc-08-ui.md#bai-khong-kha-dung) và tải lại danh sách khi quay về. [SCN-UC08-06](#scn-uc08-06)
- **E4 · Lỗi mạng, quá thời gian chờ của Mobile hoặc `503` tại M1, M4, M5 hoặc A2.** Lỗi trang đầu danh sách hiện [thử lại danh sách](uc-08-ui.md#scr-03-loi). [Lỗi làm mới](uc-08-ui.md#scr-03-loi-lam-moi) hoặc [lỗi tải thêm](uc-08-ui.md#scr-03-loi-tai-them) xuất hiện trong danh sách đang xem và giữ các mục đã tải của ngữ cảnh hiện hành. Lỗi chi tiết hiện [thử lại chi tiết](uc-08-ui.md#chi-tiet-loi). Lỗi lịch sử giữ chi tiết và hiện [thử lại trang đầu](uc-08-ui.md#lich-su-loi) hoặc [thử tải thêm lần nữa](uc-08-ui.md#lich-su-loi-tai-them). Thử lại đúng yêu cầu bị lỗi. [SCN-UC08-07](#scn-uc08-07)
- **E5 · Query, ID hoặc cursor bị Core từ chối `400`.** Với trang tiếp theo, bỏ cursor và cho tải lại từ đầu [trong đúng tab](uc-08-ui.md#cursor-khong-hop-le) hoặc [trong đúng lịch sử bài](uc-08-ui.md#lich-su-cursor-khong-hop-le). Khi gặp lỗi tham số, [danh sách](uc-08-ui.md#scr-03-khong-mo-duoc) và [chi tiết](uc-08-ui.md#chi-tiet-khong-mo-duoc) cho quay lại để mở từ ngữ cảnh hợp lệ. [Lịch sử trang đầu](uc-08-ui.md#lich-su-khong-mo-duoc) cho tải lại mà vẫn giữ chi tiết. · [SCN-UC08-05](#scn-uc08-05) · [SCN-UC08-07](#scn-uc08-07)

- **E6 · Lỗi khi xem vị trí riêng tại A5.** Mạng, timeout hoặc `503` giữ chi tiết và lịch sử, vùng vị trí cho thử lại. Với `400`, đóng vùng vị trí và dùng trạng thái tham số chi tiết của E5. Với `401`, `403` hoặc `404`, xóa dữ liệu vị trí và áp dụng E1–E3 tương ứng. [SCN-UC08-10](#scn-uc08-10)

Mobile áp dụng kết quả khi còn đúng tài khoản, phiên, tab hoặc `postId`, và thế hệ yêu cầu hiện hành. Đổi tab, làm mới, mở bài khác, thoát màn hoặc đổi phiên làm phản hồi cũ mất hiệu lực đối với màn hiện tại. Quy tắc áp dụng với cả thành công và lỗi, kể cả khi phản hồi cũ đến sau phản hồi mới. [SCN-UC08-08](#scn-uc08-08)

## Giao diện đi kèm

[Giao diện UC08 0.2](uc-08-ui.md) ghi điểm vào, trạng thái của SCR-03, màn chi tiết chưa có SCR ID, lịch sử, vị trí riêng và các đường phục hồi. UC02 sở hữu màn đăng nhập khi xác thực lại.

<a name="quyet-dinh-bo-dem-cho-duyet"></a>
## Quyết định về bộ đếm Chờ duyệt

Bộ đếm thể hiện số mục tác giả có thể xét ngay. Core tính mỗi ID còn quyền đọc và có thể xét một lần, dùng cùng quy tắc cho danh sách và chi tiết bài. Sửa nội dung trên cùng ID, đọc chi tiết hoặc đánh dấu thông báo đã đọc giữ nguyên số đếm.

Khi tác giả chọn đối tác, các yêu cầu hoặc phản hồi còn hợp lệ được giữ chờ kết quả trao trả. Chúng vẫn đọc được trong lịch sử và danh sách tương tác nhưng tạm thời ra khỏi bộ đếm. Nếu một bên hủy trước hạn, chỉ các mục còn hợp lệ được đưa về **Chờ duyệt** và được đếm lại. Nếu lượt hoàn tất hoặc hết hạn, các mục đã hết hiệu lực tiếp tục nằm ngoài bộ đếm. Quy tắc áp dụng cho cả bài Nhặt được và Bị mất, kể cả khi hợp đồng lưu trạng thái giữ chờ bằng một trường riêng. [Luồng UC10](../uc-10/uc-10-spec.md) · [SCN-UC08-03](#scn-uc08-03)

## Bàn giao triển khai

- **Core và Mobile.** `GET /api/v1/me/posts` dùng `MyPostPage`. `GET /api/v1/me/posts/{postId}` dùng `MyPost`. `GET /api/v1/me/posts/{postId}/interaction-history` dùng `MyPostInteractionHistory`. Hai danh sách mặc định 20, tối đa 50. Cursor gắn với truy vấn, chủ thể và thứ tự, thêm `postId` với lịch sử. Mỗi trang kiểm quyền hiện hành. Trang tiếp theo phản ánh dữ liệu Core còn cho xem sau mốc cursor. [Operations và ví dụ](../../../api/core/v1/paths/posts.yaml) · [MyPost](../../../api/core/v1/components/schemas/MyPost.yaml) · [Sự kiện](../../../api/core/v1/components/schemas/MyPostInteractionEvent.yaml)
- **Trạng thái.** Mobile ánh xạ `open` → Đang mở, `pendingReturnConfirmation` → Chờ xác nhận trao trả, `closed` → Đã đóng và `returned` → Đã trao trả. Trường hiển thị ánh xạ `visible` → Đang hiển thị, `hidden` → Đã ẩn và `removed` → Đã gỡ. Giữ nhãn “Xử lý” và “Hiển thị” riêng. `newClaimCount` áp dụng cho Found và `newResponseCount` cho Lost. Trường còn lại bằng 0.
- **Dữ liệu và bảo mật.** `CoreSession` xác định quyền chức năng và quyền theo tài nguyên. Chi tiết có phạm vi riêng của tác giả, có thể gồm ghi chú riêng Found và ảnh đã xử lý theo quyền bài. Lịch sử dùng bốn trường `eventId`, `interactionId`, `type`, `occurredAt`. Mobile dựng nhãn theo `type`, ví dụ `claimReviewed` thành “Đã xét duyệt yêu cầu nhận đồ” và `returnUpdated` thành “Đã cập nhật việc trao trả”. Kết quả cụ thể cần dữ liệu và quyền của API tương tác tương ứng. Dùng `no-store` ở ranh giới HTTP, xóa dữ liệu riêng khi đổi phiên. [Phân quyền](../../../core-api/domain-rules.md#phân-quyền-và-dữ-liệu-trả-về) · [Lỗi chuẩn](../../../api/core/v1/components/responses.yaml)
- **Nguồn thay đổi và đo lường.** Những lần đọc UC08 dùng dữ liệu nghiệp vụ đã ghi ở Core. Nếu Worker làm hết hạn claim qua nghiệp vụ Claims, UC08 đọc trạng thái và lịch sử đã commit trong lần tải sau. PR-05 đo từ khi yêu cầu trang 20 mục đến khi trang hiển thị trên Mobile. Core ghi độ trễ theo mẫu đường dẫn để phân tích. [Quy tắc SEC/PERF](../../../api/core/v1-notes.md#uc08--bài-viết-của-tôi)

- **GEO.** `GET /api/v1/me/posts/{postId}/location` dùng `MyPostLocation` và `Cache-Control: no-store`. Mobile giữ vị trí trong bộ nhớ của ngữ cảnh hiện hành và bỏ khi đóng vùng vị trí, rời bài hoặc đổi phiên. Chỉnh vị trí thuộc UC09. [API vị trí](../../../api/core/v1/paths/posts.yaml) · [Nghiệm thu GEO](../../../core-api/acceptance-tests.md#geo-v1)

## Kịch bản chấp nhận

<a name="scn-uc08-01"></a>
### SCN-UC08-01 · Danh sách đúng chủ thể và đúng tab

A có Lost, Found và bản nháp. B có bài đã xuất bản. A mở từ Hồ sơ, chuyển qua từng tab và thử với tài khoản mới. Đạt khi từng tab chỉ có bài đã xuất bản đúng loại của A, tài khoản mới thấy rỗng và Core trả `200` với `items: []`, `nextCursor: null`. **Nguồn** M1–M3, A1, TC1, TC5, FR-PRF-01/05–07/12. **SEC** quyền theo phiên và chủ thể. **Lớp** Mobile, `listMyPosts`.

<a name="scn-uc08-02"></a>
### SCN-UC08-02 · Hai nhóm trạng thái độc lập

Tác giả có mẫu bao phủ bốn trạng thái xử lý và ba trạng thái hiển thị, gồm bài Đang mở/Đã ẩn và Đã trao trả/Đã gỡ. Mở danh sách và chi tiết các bài. Đạt khi hai nhãn chữ khớp đúng từng trường và quyền chủ bài giữ nguyên ở cả hai màn. **Nguồn** M2–M4, TC1, TC3–TC4. **SEC** quyền theo bài khi bị ẩn hoặc gỡ. **Lớp** Mobile, `listMyPosts`, `getMyPost`.

<a name="scn-uc08-03"></a>
### SCN-UC08-03 · Bộ đếm theo việc chờ duyệt

A sở hữu một bài mỗi loại, có mục `pending`, đã xử lý và ngoài quyền đọc. Đọc chi tiết, lịch sử, đánh dấu thông báo đã đọc, rồi sửa trên cùng ID hoặc chuyển trạng thái và tải lại từ thiết bị thứ hai. Đạt khi mỗi ID có thể xét ngay được tính một lần, trường trái loại bằng 0 và số giữ nguyên sau lượt đọc. Chọn một đối tác và kiểm các mục được giữ chờ không còn được tính. Hủy trước hạn để kiểm đếm lại mục còn hợp lệ. Thử hoàn tất hoặc hết hạn để kiểm các mục đã kết thúc không quay lại bộ đếm. **Nguồn** M3–M4, A4, TC2, quyết định đếm `pending`. **SEC** đếm trong phạm vi quyền. **Lớp** Mobile, `listMyPosts`, `getMyPost`, dịch vụ tương tác và UC20.

<a name="scn-uc08-04"></a>
### SCN-UC08-04 · Chi tiết và lịch sử trong quyền đọc

A mở bài của mình với sự kiện hợp lệ, sự kiện ngoài quyền hoặc sự kiện của bài khác. Mở thêm bài chưa có sự kiện. Đạt khi bài đúng chi tiết, chỉ sự kiện hợp lệ hiện theo đúng thứ tự và mỗi payload sự kiện có đúng bốn trường đã định. Bài còn trống cho thấy trạng thái rỗng ngay trong chi tiết. Quay lại khôi phục tab và vị trí cuộn. **Nguồn** M4–M5, A3, TC4–TC5. **SEC** giảm trường, quyền theo đối tượng. **Lớp** Mobile, `getMyPost`, `listMyPostInteractionHistory`.

<a name="scn-uc08-05"></a>
### SCN-UC08-05 · Phân trang, làm mới và ràng buộc cursor

A có hơn 20 mục, trong đó có thời điểm trùng. Cuộn, kéo làm mới, rồi thử sử dụng cursor từ phiên của chủ thể khác, tab khác hoặc bài khác do A sở hữu. Đạt khi trang mặc định 20, giới hạn 50, thứ tự theo khóa phụ ổn định, không lặp ID trên màn, dừng đúng khi hết và cursor sai phạm vi trả `400` với cách tải lại từ đầu. Kiểm với ít nhất 1.000 bài của A theo PR-09. **Nguồn** A2, E5, TC1, TC4–TC5, FR-PRF-10–11, PR-09. **SEC** truy vấn và chủ thể. **Lớp** Mobile, hai GET phân trang.

<a name="scn-uc08-06"></a>
### SCN-UC08-06 · Phiên và từ chối truy cập

Dùng phiên hết hạn, phiên thiếu quyền chức năng và phiên hợp lệ của B. Thử ID bài của A và ID không tồn tại, kể cả lịch sử có cursor. Đạt khi `401` kèm Bearer challenge, `403` chung, hoặc cùng `404 RESOURCE_NOT_FOUND` cho hai ID ngoài phạm vi. Kiểm `Cache-Control: no-store` trên phản hồi riêng, nội dung và thông báo không tiết lộ sự tồn tại hoặc dữ liệu của A. **Nguồn** E1–E3, TC5, FR-PRF-01. **SEC** xác thực, quyền chức năng, che giấu tài nguyên, dữ liệu riêng. **Lớp** Mobile, Core.

<a name="scn-uc08-07"></a>
### SCN-UC08-07 · Phục hồi lỗi đọc

A có phiên hợp lệ. Giả lập mạng lỗi và `503` cho trang đầu, làm mới, trang tiếp theo, chi tiết và lịch sử. Đạt khi lỗi hiển thị đúng vùng, dữ liệu còn quyền ở vùng khác giữ nguyên, thao tác thử lại dùng đúng bộ lọc, bài và cursor còn hợp lệ. `400` ở trang đầu hoặc chi tiết dẫn về cách mở lại hợp lệ. **Nguồn** E4–E5, FR-PRF-13. **SEC** giữ dữ liệu trong đúng ngữ cảnh. **Lớp** Mobile và ba GET.

<a name="scn-uc08-08"></a>
### SCN-UC08-08 · Phản hồi đến muộn

A đổi tab, kéo làm mới, rời chi tiết hoặc chuyển sang phiên B trong lúc có yêu cầu đang chờ. Trả phản hồi cũ, gồm cả `401` của phiên A, sau phản hồi đúng ngữ cảnh. Đạt khi chỉ màn, tab, bài và phiên mới nhận dữ liệu hoặc lỗi của mình. **Nguồn** ràng buộc ngữ cảnh cuối phần ngoại lệ, E1, TC1, TC4–TC5. **SEC** cô lập phiên và dữ liệu hiển thị. **Lớp** Mobile.

<a name="scn-uc08-09"></a>
### SCN-UC08-09 · Thời gian hiển thị trang

Tài khoản đã đăng nhập mở tab đầu và tải các trang 20 bài. Ghi thời gian yêu cầu đến khi hiển thị trên thiết bị ít nhất 4 GB RAM, mạng 4G hoặc Wi-Fi ổn định, rồi so với độ trễ Core theo mẫu đường dẫn. Mục tiêu dự thảo là p95 ≤ 2 giây theo PR-05, kiểm thêm tải 200 phiên hoạt động đồng thời theo PR-01. Chốt cấu hình tải và cửa sổ đo trước nghiệm thu. **Nguồn** M1–M3, A2, SRS PR-01/05 và TBD-02. **PERF** trải nghiệm Mobile và độ trễ Core. **Lớp** Mobile, Core, môi trường nghiệm thu.

<a name="diem-cho-duyet"></a>
<a name="scn-uc08-10"></a>
### SCN-UC08-10 · Vị trí riêng của bài đã xuất bản

A mở lần lượt bài Found, bài Lost và bài lịch sử thiếu tọa độ của mình, gồm bài bị ẩn. Đạt khi hành động xem vị trí trả đúng dữ liệu của revision đã xuất bản hoặc thông báo chưa có vị trí. Khi yêu cầu gặp lỗi tạm thời, thử lại được tại vùng vị trí. Với B có đủ quyền chức năng, bài của A và ID vắng cùng trả `404`. Đổi bài, đóng vùng vị trí hoặc đổi phiên trước khi phản hồi về phải bỏ kết quả cũ. Kiểm `no-store` và dữ liệu riêng chỉ nằm trong bộ nhớ của ngữ cảnh sở hữu. **Nguồn** A5, E6, GEO-03. **SEC** quyền theo đối tượng và giảm dữ liệu. **Lớp** Mobile, `getMyPostLocation`.

## Phê duyệt và nghiệm thu

- **Q1 · Đã duyệt ngày 30/11/2026 trong hội thoại.** Phạm vi gồm đặc tả 0.1, tài liệu UI 0.1 và 26 khung minh họa. Hành vi đã duyệt gồm điểm vào từ Hồ sơ, tab Bài mất mặc định, lịch sử ngay dưới chi tiết và quay lại danh sách ở tab và vị trí cuộn trước đó. Mobile tải lịch sử sau khi tải chi tiết thành công. Áp dụng cho M1, M4–M5 và SCN-UC08-01/04.
- **Q2 · PERF.** Chủ sản phẩm và nhóm nghiệm thu xác nhận PR-01/05/09, tải và cửa sổ đo. SCN-UC08-09 sẵn sàng thiết kế phép đo, nghiệm thu mục tiêu chờ cấu hình và bản chạy thực. Chưa có ngưỡng riêng cho API chi tiết hoặc lịch sử.
- SCN-UC08-01 đến 08 có tiêu chí để triển khai và viết bài kiểm thử. Đã đối chiếu operation, mã lỗi, schema, liên kết và bản render của các khung. Cần chạy Core, Mobile và dữ liệu mẫu trên bản triển khai để xác nhận kết quả, gồm dữ liệu lịch sử do các UC liên quan sinh ra.

- **Q3 · GEO 0.2 chờ duyệt.** SCN-UC08-10 cần kiểm trên Core và Mobile. Minh họa dùng dữ liệu tổng hợp.

## Khoảng giờ Lost và nhãn Found

Kiểm `getMyPost` với một Lost có `occurredUntil` và một Lost cũ chỉ có `occurredAt`. Chi tiết hiện khoảng giờ khi có mốc cuối, còn danh sách dùng mốc đầu. Với Found, API chính chủ có thể trả `publicLocationLabel` đã duyệt. Ghim riêng vẫn đọc qua `getMyPostLocation`. [MyPost](../../../api/core/v1/components/schemas/MyPost.yaml) · [Hiển thị Mobile](../../../../apps/mobile/src/features/posts/MyPostsFlow.tsx)
