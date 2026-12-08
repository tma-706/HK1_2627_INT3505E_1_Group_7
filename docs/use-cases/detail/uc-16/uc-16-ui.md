# UI UC16 · Duyệt yêu cầu nhận đồ

**Giao diện 0.3 · Chờ duyệt · 08/12/2026** · [Đặc tả UC16 0.4](uc-16-spec.md) · [Bản ghi kiểm tra](../../runs/uc-16-0.3/verification.md)

## Cơ sở thiết kế

Mobile Android staging tại `8b6f26c` mở từ **Chi tiết bài** của tác giả bài Found. `AppNavigator` nối `PostDetail` với `ClaimReviewList`, `ClaimDetail` và `ConversationScreen`. Ảnh dựng từ mã ở chiều rộng logic 390, dùng dữ liệu mẫu, thành phần chung `Screen`, `Header`, `Button` và mẫu `Page`, `ReadStatus` của claim. Hướng dẫn UI **0.3 · Chờ duyệt** cung cấp phân cấp nút, màu tím hồng, thẻ trắng, vùng chạm 48 × 48 cho Back, nút cao tối thiểu 50 và lỗi bằng chữ. Các màn claim và điểm vào Chi tiết bài dùng anchor theo chức năng vì chưa tìm thấy SCR ID đã xác nhận cho các trạng thái này. [Hướng dẫn UI](../../../design/ui-guidelines.md) · [Điều hướng](../../../../apps/mobile/src/AppNavigator.tsx) · [Chi tiết bài](../../../../apps/mobile/src/features/feed/PostDetail.tsx) · [MobileUI](../../../../apps/mobile/src/shared/MobileUI.tsx) · [Màn claim](../../../../apps/mobile/src/features/claims/ClaimChatFlow.tsx) · [Thành phần claim](../../../../apps/mobile/src/features/claims/ClaimChatUI.tsx)

Giao diện 0.2 dùng hàng liền nhau theo mẫu danh sách Tin nhắn của UC19 và thay các thao tác đọc thủ công bằng vuốt xuống. Đây là thiết kế chờ triển khai trên màn duyệt staging. PNG dựng cục bộ bằng System.Drawing với font tiếng Việt và màu MobileUI. Thanh trạng thái, chỉ báo và hộp xác nhận Android là minh họa. Điểm vào của người gửi và hội thoại dùng ảnh từ UC15 và UC19. [Giao diện UC15 0.2](../uc-15/uc-15-ui.md) · [Quy tắc hiển thị UC19 0.5](../uc-19/uc-19-ui.md#quy-tac-hien-thi)

## Chọn người và giữ các yêu cầu khác chờ kết quả

Trước khi chấp nhận, hiện hậu quả, hạn 7 ngày và việc giữ các yêu cầu khác. Người được chọn có **Mở hội thoại** ở chi tiết. Các yêu cầu còn lại hiển thị **Đang chờ kết quả trao trả** kèm hạn. Người gửi xem trạng thái ở chi tiết yêu cầu của mình. Các ảnh chấp nhận và hết hiệu lực bên dưới minh họa bố cục bản 0.2; xem [ảnh thay thế cho nội dung và trạng thái](../uc-10/uc-10-ui.md#chon-nguoi).

## Quy tắc hiển thị

- Mỗi hàng có avatar mặc định, trạng thái bằng chữ và thời điểm gửi. Chạm cả hàng để mở chi tiết. TalkBack đọc trạng thái, thời gian và hành động mở yêu cầu. Dữ liệu lấy từ bản tóm tắt claim.
- Vuốt xuống ở đầu vùng nội dung để làm mới hoặc thử lại, kể cả khi nội dung rỗng hay ngắn. Khi vuốt, hiện chỉ báo gần đầu vùng nội dung. TalkBack có thao tác tương đương. Lỗi phiên và quyền dùng đường quay lại hoặc đăng nhập theo E1.
- Cuộn gần cuối để tải thêm khi có cursor. Hiện vòng tiến trình phía dưới hàng cuối và nối trang theo ID duy nhất, giữ vị trí đang xem. Khi trang sau lỗi, giữ dữ liệu, hiện hướng dẫn ở đầu danh sách và dừng tự tải. Khi hết cursor, danh sách kết thúc sau hàng cuối.

## Kịch bản UX

- **Xem và đối chiếu.** [Chi tiết bài](#chi-tiet-bai) → [tải danh sách](#danh-sach-dang-tai) → [danh sách](#danh-sach), [rỗng](#danh-sach-trong) hoặc [lỗi](#danh-sach-loi). [Cuộn gần cuối](#danh-sach-trang-sau) để tải yêu cầu cũ hơn, [vuốt xuống ở đầu danh sách](#danh-sach-vuot-xuong) để làm mới. Chạm hàng → [tải chi tiết](#chi-tiet-dang-tai) → [đang chờ](#dang-cho) hoặc [đã kết thúc](#da-ket-thuc). Back từ chi tiết về danh sách của bài.
- **Quyết định.** [Đang chờ](#dang-cho) → [xác nhận chấp nhận](#xac-nhan-chap-nhan) hoặc [xác nhận từ chối](#xac-nhan-tu-choi) → [đang ghi](#dang-ghi) → [đã chấp nhận](#da-chap-nhan) hoặc [đã từ chối](#da-tu-choi). **Quay lại** trong hộp xác nhận đóng hộp và giữ chi tiết. Quay lại danh sách sau quyết định cho thấy [trạng thái cập nhật](#danh-sach-sau-chap-nhan). Chỉ claim có ID hội thoại có điểm vào chat.
- **Đọc và khôi phục.** Vuốt xuống để thử lại sau [lỗi trang đầu](#danh-sach-loi), [lỗi tải thêm](#danh-sach-loi-tai-them) hoặc [lỗi chi tiết](#chi-tiet-loi). Khi Core từ chối, hiện [hết phiên](#het-phien), [thiếu quyền](#thieu-quyen) hoặc [mục không khả dụng](#khong-kha-dung). POST mất phản hồi hoặc xung đột → [đọc lại chi tiết](#doi-chieu-ket-qua) → kết quả mới, [hết hiệu lực](#het-hieu-luc) hoặc [còn chờ](#ket-qua-con-cho). Tác giả có thể [vuốt xuống kiểm lại](#chi-tiet-vuot-xuong) hoặc quay về danh sách. Khi hết phiên, quay ra và đăng nhập qua UC02.
- **Kết quả cho người gửi.** **Yêu cầu của tôi** mở [lịch sử và chi tiết](#nguoi-gui). Người gửi được chấp nhận và tác giả mở [cùng hội thoại](#tro-chuyen) qua UC19. [Thông báo kết quả](#thong-bao-uc20) là điểm nghiệm thu UC20 sau khi có Consumer và inbox hỗ trợ.

## Minh họa

<a name="chi-tiet-bai"></a>
### Chi tiết bài · Điểm vào của tác giả

![Chi tiết bài nhặt với nút Yêu cầu nhận đồ](ui/chi-tiet-bai.png)

Chọn **Yêu cầu nhận đồ** để xem các yêu cầu của bài. Quay lại từ danh sách trở về đúng bài. [M1](uc-16-spec.md#luong-chinh) · [SCN-UC16-03](uc-16-spec.md#scn-uc16-03)

<a name="danh-sach-dang-tai"></a>
### Yêu cầu nhận đồ · Đang tải

![Danh sách đang tải](ui/danh-sach-dang-tai.png)

Chỉ báo có nhãn **Đang tải** khi mở danh sách. [M1](uc-16-spec.md#luong-chinh) · [SCN-UC16-06](uc-16-spec.md#scn-uc16-06)

<a name="danh-sach"></a>
### Yêu cầu nhận đồ · Có dữ liệu

![Các hàng yêu cầu liền nhau với trạng thái và giờ gửi](ui/danh-sach.png)

Hàng mới nhất ở trên. Chạm bất kỳ vị trí nào trên hàng để mở yêu cầu tương ứng. [M1](uc-16-spec.md#luong-chinh) · [SCN-UC16-03](uc-16-spec.md#scn-uc16-03)

<a name="danh-sach-trang-sau"></a>
### Yêu cầu nhận đồ · Tự tải yêu cầu cũ hơn

![Danh sách có vòng tiến trình ngay dưới các hàng khi cuộn gần cuối](ui/danh-sach-trang-sau.png)

Vòng tiến trình ở cuối trong khi Core lấy trang cũ hơn. Các kết quả mới nối phía dưới, giữ vị trí đang đọc. [A2](uc-16-spec.md#luong-thay-the) · [SCN-UC16-06](uc-16-spec.md#scn-uc16-06)

<a name="danh-sach-vuot-xuong"></a>
### Yêu cầu nhận đồ · Vuốt xuống làm mới

![Chỉ báo làm mới ở đầu danh sách sau khi vuốt xuống](ui/danh-sach-vuot-xuong.png)

Vuốt xuống từ đầu vùng nội dung để đọc trang đầu. Trong lúc chờ, giữ danh sách đang xem. [A2](uc-16-spec.md#luong-thay-the) · [SCN-UC16-06](uc-16-spec.md#scn-uc16-06)

<a name="danh-sach-trong"></a>
### Yêu cầu nhận đồ · Rỗng

![Chưa có yêu cầu nhận đồ](ui/danh-sach-trong.png)

Vuốt xuống trên vùng nội dung rỗng để đọc lại. Danh sách có claim đã kết thúc hiển thị hàng tương ứng. [A2](uc-16-spec.md#luong-thay-the) · [SCN-UC16-03](uc-16-spec.md#scn-uc16-03)

<a name="danh-sach-loi"></a>
### Yêu cầu nhận đồ · Lỗi đọc

![Lỗi đọc danh sách hướng dẫn vuốt xuống để thử lại](ui/danh-sach-loi.png)

Vuốt xuống để thử lại trang đầu. [E4](uc-16-spec.md#luong-ngoai-le) · [SCN-UC16-06](uc-16-spec.md#scn-uc16-06)

<a name="danh-sach-loi-tai-them"></a>
### Yêu cầu nhận đồ · Lỗi tải thêm

![Hướng dẫn vuốt xuống để thử tải thêm và các hàng đã tải vẫn hiện](ui/danh-sach-loi-tai-them.png)

Giữ các hàng đã có. Khi đã về đầu danh sách, vuốt xuống thử lại cursor vừa lỗi. Nếu cursor hết hiệu lực, vuốt xuống lần sau để lấy trang đầu. [E4](uc-16-spec.md#luong-ngoai-le) · [SCN-UC16-06](uc-16-spec.md#scn-uc16-06)

<a name="chi-tiet-dang-tai"></a>
### Chi tiết yêu cầu · Đang tải

![Chi tiết yêu cầu đang tải](ui/chi-tiet-dang-tai.png)

Chờ chi tiết và bộ câu hỏi dùng để ghép nhãn. Tác giả có thể quay lại danh sách. [M1](uc-16-spec.md#luong-chinh) · [SCN-UC16-06](uc-16-spec.md#scn-uc16-06)

<a name="dang-cho"></a>
### Chi tiết yêu cầu · Đang chờ đối chiếu

![Trạng thái đang chờ, câu hỏi, câu trả lời và hai nút quyết định](ui/dang-cho.png)

**Chấp nhận** là nút chính, **Từ chối** là nút phụ. Các câu được ghép theo `questionId`. [M1–M2](uc-16-spec.md#luong-chinh) · [SCN-UC16-01](uc-16-spec.md#scn-uc16-01) · [SCN-UC16-06](uc-16-spec.md#scn-uc16-06)

<a name="thieu-cau-hoi"></a>
### Chi tiết yêu cầu · Dùng nhãn câu trả lời theo thứ tự

![Chi tiết đang chờ với nhãn Câu trả lời 1 và Câu trả lời 2](ui/thieu-cau-hoi.png)

Khi lượt đọc câu hỏi lỗi, chi tiết dùng nhãn thứ tự cho câu trả lời đã đọc. Vuốt xuống ở đầu chi tiết để lấy lại chi tiết và câu hỏi. [E4](uc-16-spec.md#luong-ngoai-le) · [SCN-UC16-06](uc-16-spec.md#scn-uc16-06)

<a name="xac-nhan-chap-nhan"></a>
### Chi tiết yêu cầu · Xác nhận chấp nhận

![Hộp xác nhận chấp nhận nêu hậu quả đối với bài và hội thoại](ui/xac-nhan-chap-nhan.png)

**Chấp nhận** gửi quyết định. **Quay lại** giữ nguyên màn. Staging báo bài ngừng nhận yêu cầu và hai bên có thể chat. Trạng thái các claim chờ còn lại được xác nhận khi đọc lại danh sách. [M2–M3](uc-16-spec.md#luong-chinh) · [SCN-UC16-01](uc-16-spec.md#scn-uc16-01)

<a name="xac-nhan-tu-choi"></a>
### Chi tiết yêu cầu · Xác nhận từ chối

![Hộp xác nhận từ chối báo yêu cầu này sẽ kết thúc](ui/xac-nhan-tu-choi.png)

**Từ chối** gửi quyết định cho claim đang xem. **Quay lại** đóng hộp xác nhận. [A1](uc-16-spec.md#luong-thay-the) · [SCN-UC16-02](uc-16-spec.md#scn-uc16-02)

<a name="dang-ghi"></a>
### Chi tiết yêu cầu · Đang ghi quyết định

![Hai nút quyết định đang tạm khóa](ui/dang-ghi.png)

Giữ nội dung, làm mờ hai nút quyết định và tạm dừng làm mới trong khi POST đang chờ. Back vẫn khả dụng. Lần mở lại đọc trạng thái qua GET. [M2](uc-16-spec.md#luong-chinh) · [E3](uc-16-spec.md#luong-ngoai-le) · [SCN-UC16-04](uc-16-spec.md#scn-uc16-04)

<a name="da-chap-nhan"></a>
### Chi tiết yêu cầu · Đã chấp nhận

![Kết quả Đã chấp nhận và nút Trò chuyện](ui/da-chap-nhan.png)

Ở luồng mới, sau `200` Mobile mở đúng hội thoại từ **Chấp nhận và mở hội thoại**. Trở về chi tiết sẽ thấy kết quả **Đã chấp nhận** và đường vào lại chat. Back từ chi tiết về danh sách của bài. [M4](uc-16-spec.md#luong-chinh) · [SCN-UC16-01](uc-16-spec.md#scn-uc16-01)

<a name="da-tu-choi"></a>
### Chi tiết yêu cầu · Đã từ chối

![Kết quả Đã từ chối trên chi tiết](ui/da-tu-choi.png)

Màn giữ câu trả lời và trạng thái, kết thúc thao tác trên claim này. Quay lại danh sách để xem yêu cầu khác. [A1](uc-16-spec.md#luong-thay-the) · [SCN-UC16-02](uc-16-spec.md#scn-uc16-02)

<a name="danh-sach-sau-chap-nhan"></a>
### Yêu cầu nhận đồ · Sau khi chấp nhận

![Ba hàng yêu cầu hiển thị Đã chấp nhận, Hết hiệu lực và Đã từ chối](ui/danh-sach-sau-chap-nhan.png)

Trang đầu đọc lại sau khi quay về. Các claim khác còn hợp lệ hiện **Đang chờ kết quả trao trả** kèm hạn. Ảnh bản 0.2 bên trên dùng lại bố cục hàng; nội dung đích ở [ảnh giữ chờ](../uc-10/uc-10-ui.md#chon-nguoi). Mục đã từ chối trước đó vẫn hiện **Đã từ chối**. [M4](uc-16-spec.md#luong-chinh) · [SCN-UC16-01](uc-16-spec.md#scn-uc16-01)

<a name="het-hieu-luc"></a>
### Chi tiết yêu cầu · Hết hiệu lực

![Kết quả Hết hiệu lực trên chi tiết](ui/het-hieu-luc.png)

Ở thiết kế đích, chỉ hiện **Hết hiệu lực** khi có kết quả kết thúc hoặc tới hạn theo UC10. Ảnh minh họa bản 0.2 dùng bố cục chi tiết chỉ đọc. Chi tiết chỉ còn phần đọc theo quyền, với đường quay lại danh sách. [E2](uc-16-spec.md#luong-ngoai-le) · [SCN-UC16-04](uc-16-spec.md#scn-uc16-04)

<a name="da-ket-thuc"></a>
### Chi tiết yêu cầu · Đã rút hoặc hết hạn

![Chi tiết ở trạng thái đã rút](ui/da-ket-thuc.png)

Khi claim còn thuộc phạm vi được đọc, chi tiết dùng nhãn **Đã rút** cho `withdrawn` hoặc **Hết hạn** cho `expired`. Ảnh dùng trường hợp **Đã rút**. Cả hai trạng thái dùng cùng bố cục đọc. [A2](uc-16-spec.md#luong-thay-the) · [SCN-UC16-03](uc-16-spec.md#scn-uc16-03)

<a name="chi-tiet-loi"></a>
### Chi tiết yêu cầu · Lỗi đọc

![Lỗi đọc chi tiết hướng dẫn vuốt xuống để thử lại](ui/chi-tiet-loi.png)

Vuốt xuống để thử đọc lại đúng claim. Back về danh sách. [E4](uc-16-spec.md#luong-ngoai-le) · [SCN-UC16-06](uc-16-spec.md#scn-uc16-06)

<a name="chi-tiet-vuot-xuong"></a>
### Chi tiết yêu cầu · Vuốt xuống làm mới

![Chỉ báo làm mới ở đầu chi tiết sau khi vuốt xuống](ui/chi-tiet-vuot-xuong.png)

Đọc lại đúng claim và bộ câu hỏi. Nút quyết định tạm khóa trong lúc đối chiếu trạng thái. [A2](uc-16-spec.md#luong-thay-the) · [SCN-UC16-06](uc-16-spec.md#scn-uc16-06)

<a name="het-phien"></a>
### Chi tiết yêu cầu · Phiên hết hiệu lực

![Thông báo phiên đăng nhập đã hết hạn](ui/het-phien.png)

Sau khi GET bị từ chối, chi tiết bỏ câu trả lời và nút quyết định. Quay ra rồi đăng nhập qua UC02. [E1](uc-16-spec.md#luong-ngoai-le) · [SCN-UC16-03](uc-16-spec.md#scn-uc16-03) · [Đăng nhập](../uc-15/uc-15-ui.md#dang-nhap)

<a name="thieu-quyen"></a>
### Chi tiết yêu cầu · Tài khoản thiếu quyền

![Thông báo tài khoản không có quyền thực hiện thao tác](ui/thieu-quyen.png)

`403` hiển thị lỗi quyền chức năng. Cùng thông báo có thể xuất hiện trên danh sách khi GET danh sách trả `403`. [E1](uc-16-spec.md#luong-ngoai-le) · [SCN-UC16-03](uc-16-spec.md#scn-uc16-03)

<a name="khong-kha-dung"></a>
### Chi tiết yêu cầu · Mục không còn khả dụng

![Thông báo mục này không còn khả dụng](ui/khong-kha-dung.png)

`404` dùng một thông báo cho tài nguyên vắng hoặc ngoài quyền. Khi lỗi ở danh sách, thông báo xuất hiện dưới tiêu đề **Yêu cầu nhận đồ**. [E1](uc-16-spec.md#luong-ngoai-le) · [SCN-UC16-03](uc-16-spec.md#scn-uc16-03)

<a name="doi-chieu-ket-qua"></a>
### Chi tiết yêu cầu · Đang đối chiếu quyết định

![Thông báo chưa xác nhận được kết quả và chỉ báo đang tải](ui/doi-chieu-ket-qua.png)

Sau lỗi POST, staging đọc lại chi tiết và tạm ẩn nút quyết định trong lượt đọc. Khi GET thành công, trạng thái trả về quyết định hành động tiếp theo. [E2–E3](uc-16-spec.md#luong-ngoai-le) · [SCN-UC16-04](uc-16-spec.md#scn-uc16-04)

<a name="ket-qua-con-cho"></a>
### Chi tiết yêu cầu · Vẫn đang chờ sau lượt đọc lại

![Thông báo chưa xác nhận kết quả bên trên chi tiết vẫn đang chờ](ui/ket-qua-con-cho.png)

Nút quyết định xuất hiện khi GET trả `pending`. Người dùng có thể vuốt xuống để kiểm lại hoặc chủ động xác nhận một lượt mới. Core tiếp tục kiểm xung đột của mọi lượt ghi. Một lần GET thấy đang chờ chưa chứng minh POST trước đã thất bại. [E3](uc-16-spec.md#luong-ngoai-le) · [SCN-UC16-04](uc-16-spec.md#scn-uc16-04)

<a name="nguoi-gui"></a>
### Chi tiết yêu cầu · Góc nhìn người gửi

![Góc nhìn người gửi với trạng thái Đã chấp nhận và nút Trò chuyện](../uc-19/ui/claim-approved.png)

Người gửi đọc đúng claim của mình từ **Yêu cầu của tôi**. Khi `rejected` hoặc `superseded`, dùng lần lượt nhãn **Đã từ chối** hoặc **Hết hiệu lực** và không có điểm vào chat. Người gửi thấy các câu trả lời của mình theo nhãn thứ tự. [M4](uc-16-spec.md#luong-chinh) · [SCN-UC16-05](uc-16-spec.md#scn-uc16-05) · [Lịch sử UC15](../uc-15/uc-15-ui.md#lich-su)

<a name="tro-chuyen"></a>
### Trò chuyện · Điểm bàn giao UC19

![Minh họa hội thoại của hai bên sau chấp nhận](../uc-19/ui/chat-empty.png)

**Trò chuyện** chuyển sang màn UC19. Back trở lại cùng chi tiết claim và đọc lại. Bố cục chat thuộc UC19. [M4](uc-16-spec.md#luong-chinh) · [SCN-UC16-01](uc-16-spec.md#scn-uc16-01) · [Giao diện UC19](../uc-19/uc-19-ui.md#chat-empty)

<a name="thong-bao-uc20"></a>
### Thông báo · Điểm nghiệm thu UC20

![Minh họa một người gửi nhận thông báo yêu cầu đã được chấp nhận](ui/thong-bao-uc20.png)

**Minh họa đề xuất, chờ UC20.** Mỗi người gửi thấy kết quả của claim mình. Ảnh dùng trường hợp **Đã chấp nhận**. Biến thể **Đã từ chối** và **Hết hiệu lực** dùng cùng vị trí trạng thái. Câu chữ và điều hướng từ thông báo cần chủ sở hữu UC20 duyệt. Worker và inbox tại bản nền chưa phát hoặc đọc `claimDecision`. [M4](uc-16-spec.md#luong-chinh) · [SCN-UC16-05](uc-16-spec.md#scn-uc16-05) · [UC20](../uc-20/uc-20-sequence.md)
