# UC-15 · Giao diện gửi yêu cầu nhận đồ

**Giao diện 0.3 · Chờ duyệt · 08/12/2026** · [Đặc tả 0.4](uc-15-spec.md)

## Nguồn thiết kế

Minh họa dùng dữ liệu mẫu và dựng cục bộ từ mã Mobile staging HTTPS tại `759bce7`. Hình PNG mô phỏng khung 390 × 740 đơn vị logic, phông hệ thống tương đương và vùng an toàn. Đã đối chiếu vị trí tiêu đề, nhãn hành động, màu và trạng thái từ `ClaimForm`, `ClaimList`, `ClaimDetail`, `Page` và `ReadStatus`. Dùng hướng dẫn UI **0.3 · Chờ duyệt** cho bố cục, trạng thái và khả năng tiếp cận. Hình tĩnh chưa kiểm được bàn phím, cuộn, TalkBack hay cỡ chữ lớn trên thiết bị. [Hướng dẫn UI](../../../design/ui-guidelines.md#bố-cục-và-thành-phần) · [MobileUI](../../../../apps/mobile/src/shared/MobileUI.tsx) · [Màn claim](../../../../apps/mobile/src/features/claims/ClaimChatFlow.tsx) · [Trạng thái dùng chung](../../../../apps/mobile/src/features/claims/ClaimChatUI.tsx)

Bản 0.2 áp dụng yêu cầu vuốt xuống và danh sách kiểu Messenger cho các màn do UC15 sở hữu. Hình của các trạng thái này theo thiết kế mới, dùng mẫu danh sách Tin nhắn của UC19. [Bản ghi sửa đổi](../../runs/uc-15-0.3/verification.md)

Màn gửi và màn chi tiết yêu cầu chưa có SCR ID được xác nhận. **Yêu cầu của tôi** dùng quy ước lịch sử của SCR-03. Chi tiết bài và đăng nhập dùng màn của UC13 và UC02. Các ảnh dùng nút quay lại vùng chạm 48 × 48, nút văn bản cao tối thiểu 50 và lỗi bằng chữ. Biểu mẫu cho cuộn tới nút gửi khi bàn phím mở và đọc câu hỏi làm nhãn ô nhập.

**Bổ sung 08/12 · Chờ duyệt.** Chi tiết yêu cầu còn hiệu lực trong thời gian trao trả hiển thị **Đang chờ kết quả trao trả**, hạn và diễn biến có thể xảy ra. Xem [ảnh trạng thái và thông báo](../uc-10/uc-10-ui.md#chon-nguoi). Các ảnh khác tiếp tục minh họa luồng gửi hiện hành.

## Vuốt xuống và cuộn danh sách

- **Màn gửi, danh sách và chi tiết yêu cầu.** Vuốt xuống từ đầu vùng nội dung để lấy dữ liệu mới hoặc thử lại lượt đọc bị lỗi. Cử chỉ hoạt động cả khi nội dung rỗng, có lỗi hoặc ngắn hơn màn hình. Hiện chỉ báo phía trên trong lúc chờ. TalkBack có hành động tương đương trên vùng nội dung. Với biểu mẫu, giữ câu trả lời theo ID nếu câu hỏi vẫn còn và phiên còn quyền. Lỗi phiên hướng về UC02, lỗi quyền hoặc tài nguyên hướng quay lại. Khi đang gửi hoặc chưa rõ kết quả, đối chiếu qua **Yêu cầu của tôi**.
- **Yêu cầu của tôi.** Dùng danh sách dọc kiểu Tin nhắn. Mỗi hàng hiện loại yêu cầu, trạng thái và giờ gửi, chạm hàng để xem chi tiết. Mục gửi mới nhất nằm đầu. Khi cuộn gần cuối và còn cursor, tự nạp mục cũ hơn, nối vào cuối theo `claimId` và giữ vị trí đọc. Hết cursor thì dừng. Chỉ báo tải thêm nằm dưới danh sách.
- **Khi đọc gián đoạn.** Sau lỗi đọc trang đầu, vuốt xuống để thử lại trang đầu. Sau lỗi tải mục cũ, giữ những mục đã có, tạm dừng tải tự động và hướng dẫn vuốt ở đầu danh sách để thử đúng cursor. Cursor không còn hợp lệ thì lấy trang đầu. Cử chỉ thông thường lấy trang đầu của phiên hiện tại. [Mẫu Tin nhắn UC19](../uc-19/uc-19-ui.md#inbox-ready) · [SCN-UC15-06](uc-15-spec.md#scn-uc15-06)

## Kịch bản và đường đi

- **M1.** Từ [chi tiết bài](#chi-tiet-bai), thành viên chọn gửi yêu cầu để mở màn UC15. Khách đi qua [đăng nhập](#dang-nhap), trở lại đúng bài rồi chọn gửi. Mobile gọi GET và hiện [đang tải](#dang-tai) trong màn UC15, sau đó hiện [biểu mẫu](#bieu-mau) khi được cấp câu hỏi. GET thất bại vào các trạng thái E1, E2 hoặc E6 tại màn gửi.
- **M2–M3.** Điền đủ câu để [bật nút gửi](#san-sang-gui), sau đó [đang gửi](#dang-gui) và [chờ duyệt](#cho-duyet). Quay lại chi tiết hoặc xem lịch sử ở A2.
- **A2 và E5.** Từ [kết quả chưa rõ](#chua-ro), mở **Yêu cầu của tôi**. Lượt đọc có thể [đang tải](#lich-su-dang-tai), [có kết quả](#lich-su), [trống](#lich-su-trong) hoặc [gián đoạn](#lich-su-gian-doan). [Vuốt xuống](#lich-su-vuot-xuong) để làm mới, cuộn gần cuối để [nạp yêu cầu cũ](#lich-su-dang-tai-them), và chạm hàng để [đọc chi tiết](#chi-tiet-yeu-cau).
- **E1–E4, E6.** Phiên, quyền và tài nguyên dùng [phản hồi phiên](#phien-het-han), [phản hồi quyền](#thieu-quyen) hoặc [mục không khả dụng](#khong-kha-dung). `409` phân biệt [lúc đọc](#xung-dot-khi-doc) và [lúc gửi](#xung-dot-khi-gui). POST có trạng thái [hết lượt](#het-luot), [dữ liệu bị từ chối](#du-lieu-bi-tu-choi) hoặc [câu hỏi thay đổi](#cau-hoi-thay-doi). [Vuốt xuống để thử lại](#loi-tai) sau lỗi đọc tạm thời.

<a name="chi-tiet-bai"></a>
### Chi tiết bài · Điểm vào UC13

![Minh họa chi tiết bài nhặt từ Bảng tin](../../ui/uc-13/chi-tiet.png)

Màn thuộc UC13. Hình dùng nhãn UC13 0.5, còn nút của staging là **Gửi yêu cầu nhận đồ**. Tác giả có thao tác xem yêu cầu đã nhận của UC16. [M1 và A1](uc-15-spec.md#luong-chinh) · [SCN-UC15-02](uc-15-spec.md#scn-uc15-02)

<a name="dang-nhap"></a>
### Đăng nhập từ bài · UC02

![Đăng nhập từ bài nhặt](../uc-02/ui/dang-nhap-tu-bai.svg)

Màn thuộc UC02. Khi có phiên, quay lại đúng bài. Thành viên chọn **Gửi yêu cầu nhận đồ** ở chi tiết nếu hành động khả dụng. Hủy đăng nhập kết thúc ý định gửi. [A1](uc-15-spec.md#luong-thay-the) · [SCN-UC15-02](uc-15-spec.md#scn-uc15-02)

<a name="dang-tai"></a>
### Gửi yêu cầu nhận đồ · Đang tải câu hỏi

![Chỉ báo đang tải và nút Yêu cầu của tôi](ui/dang-tai.png)

Chỉ báo có nhãn **Đang tải**. Chưa hiện trường nhập hoặc nút gửi. [M1](uc-15-spec.md#luong-chinh) · [SCN-UC15-01](uc-15-spec.md#scn-uc15-01)

<a name="bieu-mau"></a>
### Gửi yêu cầu nhận đồ · Còn câu chưa trả lời

![Biểu mẫu ba câu mẫu với nút gửi tắt](ui/bieu-mau.png)

Trình tự đúng danh sách Core trả. Mỗi thẻ có một câu và một ô nhập nhiều dòng. **Gửi yêu cầu** chỉ bật khi tất cả ô có nội dung. [M2](uc-15-spec.md#luong-chinh) · [SCN-UC15-01](uc-15-spec.md#scn-uc15-01)

<a name="san-sang-gui"></a>
### Gửi yêu cầu nhận đồ · Đã điền đủ

![Biểu mẫu một câu đã điền với nút gửi bật](ui/san-sang-gui.png)

Chạm **Gửi yêu cầu** để ghi. Mũi tên quay lại kết thúc lượt nhập nếu chưa gửi. [M2 và A3](uc-15-spec.md#luong-chinh) · [SCN-UC15-01](uc-15-spec.md#scn-uc15-01)

<a name="dang-gui"></a>
### Gửi yêu cầu nhận đồ · Đang gửi

![Câu trả lời ở chế độ đọc và nút Đang gửi tắt](ui/dang-gui.png)

Tạm khóa nhập, gửi lặp và lối tắt lịch sử. Nếu rời màn, lần mở tiếp theo đọc trạng thái hiện hành. [M2](uc-15-spec.md#luong-chinh) · [SCN-UC15-03](uc-15-spec.md#scn-uc15-03) · [SCN-UC15-07](uc-15-spec.md#scn-uc15-07)

<a name="cho-duyet"></a>
### Gửi yêu cầu nhận đồ · Đang chờ tác giả duyệt

![Thông báo gửi thành công và nút chính Yêu cầu của tôi](ui/cho-duyet.png)

Sau `201`, hiện **Yêu cầu đang chờ chủ bài duyệt.** và nút chính **Yêu cầu của tôi**. Trình đọc màn hình nhận trạng thái qua vùng thông báo. [M3](uc-15-spec.md#luong-chinh) · [SCN-UC15-01](uc-15-spec.md#scn-uc15-01)

<a name="phien-het-han"></a>
### Gửi yêu cầu nhận đồ · Phiên hết hạn

![Phản hồi phiên hết hạn khi tải câu hỏi](ui/phien-het-han.png)

Minh họa GET `401`. Staging hiện thông báo đăng nhập lại, nhưng màn này chưa có nút dẫn thẳng sang UC02 khi lỗi đến từ claim API. Khi bộ quản lý phiên xác định phiên hết hạn, nó xử lý đăng nhập ở cấp ứng dụng. [E1](uc-15-spec.md#luong-ngoai-le) · [SCN-UC15-02](uc-15-spec.md#scn-uc15-02)

<a name="phien-het-han-khi-gui"></a>
#### Phiên hết hạn khi gửi

![Lỗi phiên khi gửi với phần nhập vẫn trên màn staging](ui/phien-het-han-khi-gui.png)

POST `401` dùng cùng câu báo. Staging vẫn giữ biểu mẫu tại chỗ. Hành vi rời biểu mẫu và đăng nhập lại cần rà khi duyệt E1. [SCN-UC15-02](uc-15-spec.md#scn-uc15-02)

<a name="thieu-quyen"></a>
### Gửi yêu cầu nhận đồ · Thiếu quyền

![Phản hồi tài khoản thiếu quyền chức năng](ui/thieu-quyen.png)

GET `403` hiện thông báo quyền và không nhận câu hỏi. Quay lại chi tiết. Hình dùng trạng thái đọc của staging. [E1](uc-15-spec.md#luong-ngoai-le) · [SCN-UC15-02](uc-15-spec.md#scn-uc15-02)

<a name="thieu-quyen-khi-gui"></a>
#### Thiếu quyền khi gửi

![Lỗi thiếu quyền khi gửi với phần nhập vẫn trên màn staging](ui/thieu-quyen-khi-gui.png)

POST `403` hiện lỗi chức năng. Hình ghi hiện trạng giữ biểu mẫu khi thao tác bị từ chối. [E1](uc-15-spec.md#luong-ngoai-le) · [SCN-UC15-02](uc-15-spec.md#scn-uc15-02)

<a name="khong-kha-dung"></a>
### Gửi yêu cầu nhận đồ · Mục không còn khả dụng

![Phản hồi mục không còn khả dụng](ui/khong-kha-dung.png)

GET `404` dùng thông báo chung. Nút quay lại dẫn về chi tiết và đọc trạng thái công khai hiện tại. [E1](uc-15-spec.md#luong-ngoai-le) · [SCN-UC15-02](uc-15-spec.md#scn-uc15-02)

<a name="khong-kha-dung-khi-gui"></a>
#### Mục không còn khả dụng khi gửi

![Lỗi mục không còn khả dụng sau lần gửi](ui/khong-kha-dung-khi-gui.png)

POST `404` dùng cùng câu báo. Staging còn hiển thị các ô trong lần mở hiện tại. Quay lại chi tiết để xem trạng thái của bài. [E1](uc-15-spec.md#luong-ngoai-le) · [SCN-UC15-03](uc-15-spec.md#scn-uc15-03)

<a name="xung-dot-khi-doc"></a>
### Gửi yêu cầu nhận đồ · Chưa tải được câu hỏi

![Thông báo chung và hướng dẫn vuốt xuống khi GET trả 409](ui/loi-tai.png)

GET dùng cùng lỗi cho bài ngừng nhận, claim đang chờ, thiếu câu hỏi và hết lượt. Giao diện dùng thông báo chung và giữ đường tới **Yêu cầu của tôi**. [E2](uc-15-spec.md#luong-ngoai-le) · [SCN-UC15-03](uc-15-spec.md#scn-uc15-03) · [SCN-UC15-04](uc-15-spec.md#scn-uc15-04)

<a name="xung-dot-khi-gui"></a>
### Gửi yêu cầu nhận đồ · Core từ chối ghi

![Biểu mẫu kèm thông báo chung sau khi gửi bị từ chối](ui/xung-dot-khi-gui.png)

POST `409` hiện thông báo và giữ phần đã nhập như staging. Người dùng có thể quay lại bài hoặc xem **Yêu cầu của tôi**. [E2](uc-15-spec.md#luong-ngoai-le) · [SCN-UC15-03](uc-15-spec.md#scn-uc15-03)

<a name="het-luot"></a>
### Gửi yêu cầu nhận đồ · Hết lượt

![Biểu mẫu kèm lỗi Bạn đã dùng hết lượt gửi yêu cầu](ui/het-luot.png)

POST `429` có nhãn lỗi riêng. `Retry-After` có trong hợp đồng HTTP. Client staging chưa đọc header này để hiển thị thời điểm thử lại. [E3](uc-15-spec.md#luong-ngoai-le) · [SCN-UC15-04](uc-15-spec.md#scn-uc15-04)

<a name="du-lieu-bi-tu-choi"></a>
### Gửi yêu cầu nhận đồ · Dữ liệu bị từ chối

![Thông báo gửi thất bại và các câu trả lời còn trên biểu mẫu](ui/xung-dot-khi-gui.png)

Với POST `400`, staging dùng cùng thông báo chung như lỗi ghi `409`. Nút gửi vẫn phụ thuộc các ô hợp lệ theo kiểm tra cục bộ. Thông báo theo trường là điểm cần rà nếu nâng cấp UI. [E4](uc-15-spec.md#luong-ngoai-le) · [SCN-UC15-05](uc-15-spec.md#scn-uc15-05)

<a name="cau-hoi-thay-doi"></a>
### Gửi yêu cầu nhận đồ · Câu hỏi đã đổi

![Bộ câu hỏi mới với ô trả lời trống và thông báo thay đổi](ui/cau-hoi-thay-doi.png)

Sau POST `422`, ứng dụng tự lấy bộ câu hỏi hiện hành. Giữ nội dung cho ID còn hiện hành, hiển thị ô trống cho ID mới và chờ người dùng chủ động gửi. [E4](uc-15-spec.md#luong-ngoai-le) · [SCN-UC15-05](uc-15-spec.md#scn-uc15-05)

<a name="cau-hoi-dang-tai-lai"></a>
#### Đang lấy bộ câu hỏi mới

![Chỉ báo đang lấy bộ câu hỏi mới](ui/cau-hoi-dang-tai-lai.png)

Chờ lượt GET mới. Nếu đọc được, hiển thị [bộ câu hỏi mới](#cau-hoi-thay-doi). Nếu gián đoạn, [vuốt xuống để thử lại](#loi-tai). [E4](uc-15-spec.md#luong-ngoai-le) · [SCN-UC15-05](uc-15-spec.md#scn-uc15-05)

<a name="chua-ro"></a>
### Gửi yêu cầu nhận đồ · Chưa rõ đã gửi hay chưa

![Câu trả lời ở chế độ đọc và đường tới Yêu cầu của tôi](ui/chua-ro.png)

Khi mất phản hồi POST, dừng nhập và ẩn nút gửi. Mở **Yêu cầu của tôi** để đối chiếu lịch sử. [E5](uc-15-spec.md#luong-ngoai-le) · [SCN-UC15-05](uc-15-spec.md#scn-uc15-05)

<a name="loi-tai"></a>
### Gửi yêu cầu nhận đồ · Tải câu hỏi gián đoạn

![Thông báo chưa tải được câu hỏi và hướng dẫn vuốt xuống](ui/loi-tai.png)

Lỗi mạng hoặc `503` khi GET dùng cùng bố cục và nội dung như lỗi đọc `409`. Vuốt xuống trong vùng nội dung để đọc câu hỏi của bài hiện hành. [E6](uc-15-spec.md#luong-ngoai-le) · [SCN-UC15-07](uc-15-spec.md#scn-uc15-07)

<a name="lich-su-dang-tai"></a>
### Yêu cầu của tôi · Đang tải

![Danh sách yêu cầu đang tải lần đầu](ui/lich-su-dang-tai.png)

Hiện khi mở danh sách lần đầu. Nếu thành công, hiện các yêu cầu mới nhất hoặc trạng thái rỗng. [A2](uc-15-spec.md#luong-thay-the) · [SCN-UC15-06](uc-15-spec.md#scn-uc15-06)

<a name="lich-su"></a>
### Yêu cầu của tôi · Có kết quả

![Danh sách yêu cầu dạng hàng, mục mới nhất ở đầu](ui/lich-su.png)

Chạm cả hàng để mở chi tiết. Cuộn gần cuối để nạp thêm yêu cầu cũ khi còn dữ liệu. Một lượt đọc chưa có mục khớp chưa đủ để kết luận POST chưa ghi. [A2](uc-15-spec.md#luong-thay-the) · [SCN-UC15-05](uc-15-spec.md#scn-uc15-05) · [SCN-UC15-06](uc-15-spec.md#scn-uc15-06)

<a name="lich-su-vuot-xuong"></a>
### Yêu cầu của tôi · Đang cập nhật sau khi vuốt

![Chỉ báo phía trên danh sách sau khi vuốt xuống](ui/lich-su-vuot-xuong.png)

Các mục đã đọc vẫn hiện trong lúc chờ. Khi thành công, áp dụng kết quả của phiên hiện tại. [A2](uc-15-spec.md#luong-thay-the) · [E6](uc-15-spec.md#luong-ngoai-le) · [SCN-UC15-06](uc-15-spec.md#scn-uc15-06)

<a name="lich-su-dang-tai-them"></a>
### Yêu cầu của tôi · Đang nạp yêu cầu cũ

![Chỉ báo ở cuối danh sách khi đang nạp thêm yêu cầu](ui/lich-su-dang-tai-them.png)

Mobile tự nạp khi cuộn gần cuối và còn cursor. Kết quả nối phía dưới, giữ vị trí đang xem. Khi đã nạp hết, chỉ còn các hàng đã tải. [A2](uc-15-spec.md#luong-thay-the) · [SCN-UC15-06](uc-15-spec.md#scn-uc15-06)

<a name="lich-su-loi-tai-them"></a>
### Yêu cầu của tôi · Gián đoạn khi nạp thêm

![Lỗi nạp thêm dưới các yêu cầu đã hiển thị](ui/lich-su-loi-tai-them.png)

Giữ các hàng hiện có. Vuốt xuống từ đầu danh sách để thử lượt đọc bị lỗi. [E6](uc-15-spec.md#luong-ngoai-le) · [SCN-UC15-06](uc-15-spec.md#scn-uc15-06)

<a name="lich-su-trong"></a>
### Yêu cầu của tôi · Trống

![Danh sách báo Chưa có yêu cầu nhận đồ](ui/lich-su-trong.png)

Trang trả `200` với danh sách rỗng. Có thể vuốt xuống ngay trong vùng trống hoặc quay lại. [A2](uc-15-spec.md#luong-thay-the) · [SCN-UC15-06](uc-15-spec.md#scn-uc15-06)

<a name="lich-su-gian-doan"></a>
### Yêu cầu của tôi · Lượt đọc lỗi

![Lỗi đọc danh sách kèm hướng dẫn vuốt xuống](ui/lich-su-gian-doan.png)

Vuốt xuống trong vùng nội dung để thử lại. Với lỗi phiên hoặc quyền, dùng cùng nhãn như [phiên hết hạn](#phien-het-han) và [thiếu quyền](#thieu-quyen). [E6](uc-15-spec.md#luong-ngoai-le) · [SCN-UC15-06](uc-15-spec.md#scn-uc15-06)

<a name="chi-tiet-yeu-cau"></a>
### Chi tiết yêu cầu · Đang chờ

![Chi tiết yêu cầu đang chờ, có giờ gửi và câu trả lời đã ghi](ui/chi-tiet-yeu-cau.png)

Hiển thị trạng thái, giờ gửi và câu trả lời theo thứ tự. Nhãn dạng **Câu trả lời 1** khi không đọc bộ câu hỏi chính chủ. Vuốt xuống ở đầu vùng nội dung để kiểm tra trạng thái mới nhất. Nếu được duyệt và có ID hội thoại, [Trò chuyện](../uc-19/uc-19-ui.md#claim-approved) thuộc UC19. [A2](uc-15-spec.md#luong-thay-the) · [SCN-UC15-06](uc-15-spec.md#scn-uc15-06)

<a name="chi-tiet-dang-tai"></a>
### Chi tiết yêu cầu · Đang tải

![Màn chi tiết yêu cầu đang tải](ui/chi-tiet-dang-tai.png)

Chỉ báo đọc riêng cho cặp bài và yêu cầu đã chọn. Khi có kết quả, hiện [chi tiết](#chi-tiet-yeu-cau). [A2](uc-15-spec.md#luong-thay-the) · [SCN-UC15-06](uc-15-spec.md#scn-uc15-06)

<a name="chi-tiet-gian-doan"></a>
### Chi tiết yêu cầu · Lượt đọc lỗi

![Màn chi tiết yêu cầu với lỗi đọc và hướng dẫn vuốt xuống](ui/chi-tiet-gian-doan.png)

Vuốt xuống để thử lại đúng mục hoặc quay lại danh sách. `404` dùng lời báo chung và loại nội dung riêng của mục khỏi màn. [E6](uc-15-spec.md#luong-ngoai-le) · [SCN-UC15-06](uc-15-spec.md#scn-uc15-06)
