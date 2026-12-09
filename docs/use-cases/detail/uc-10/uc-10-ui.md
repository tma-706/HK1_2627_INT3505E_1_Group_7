# UI UC10 · Đóng bài và xác nhận trao trả

**Giao diện 0.3 · Chờ duyệt · 08/12/2026** · [Đặc tả 0.3](uc-10-spec.md)

## Cơ sở thiết kế

Theo hướng dẫn Lost & Found **0.3 · Chờ duyệt**. Đối chiếu mã Mobile tại `1d6274d`: điểm vào **Bài của tôi** và chi tiết trong `MyPostsFlow`, hội thoại trong `ConversationScreen`, cùng `Screen`, `Header` và `Button` của `MobileUI`. Giữ lề 18, tiêu đề 20, nút cao tối thiểu 50, vùng chạm tối thiểu 48 × 48, màu tím hồng cho thao tác chính và nhãn chữ cho trạng thái. Mỗi màn hoặc trạng thái có ảnh và anchor riêng. Các màn nền phù hợp dùng ảnh từ UC08 và UC19. Các ảnh tạm UC10 dựng cục bộ bằng dữ liệu mẫu, rộng 390 đơn vị logic. Bố cục, chữ lớn và TalkBack cần kiểm trên Android. Các màn UC10 chưa có ID SCR trong nguồn rà soát, nên dùng anchor theo chức năng. [Hướng dẫn UI](../../../design/ui-guidelines.md) · [Bài của tôi](../../../../apps/mobile/src/features/posts/MyPostsFlow.tsx) · [Hội thoại](../../../../apps/mobile/src/features/claims/ConversationScreen.tsx) · [Thành phần dùng chung](../../../../apps/mobile/src/shared/ui/MobileUI.tsx)

## Kịch bản UX

| Điểm vào | Trạng thái và chuyển tiếp |
| --- | --- |
| Chi tiết bài của tác giả | [Bắt đầu](#bat-dau) với trao trả hoặc [đóng thường](#dong-mo-bai). Sau khi ghi, xem trạng thái mới ở cùng bài. |
| Hội thoại của tương tác được chấp nhận | [Bắt đầu](#bat-dau) hoặc [mở yêu cầu còn chờ](#cho-xac-nhan). Nếu xác nhận thành công, [xem kết quả và trở lại chat chỉ đọc](#ket-qua). |
| Thông báo của bên cần xác nhận | [Nhắc và xác nhận](#cho-xac-nhan) khi điều hướng có đủ ngữ cảnh. Nếu mở sau hạn, [hiện trạng thái hết hạn](#het-han). |
| Yêu cầu trao trả | [Hủy song phương](#huy-trao-tra), [báo cáo tranh chấp](#bao-cao) hoặc [vuốt xuống sau lỗi](#phuc-hoi). |
| Bài đã đóng của tác giả | [Mở lại](#dong-mo-bai) khi còn đủ điều kiện. Nếu đổi trạng thái hoặc mất quyền trong lúc thao tác, [phục hồi](#phuc-hoi). |

## Vuốt xuống để làm mới

Vuốt xuống từ đầu vùng nội dung trên chi tiết bài, yêu cầu trao trả, thông báo, hội thoại hoặc màn báo cáo có dữ liệu cần đối chiếu. Cử chỉ vẫn dùng được khi nội dung ngắn, rỗng hoặc có lỗi đọc tạm thời. Hiện vòng tiến trình dưới tiêu đề và giữ dữ liệu cũ nếu còn quyền đọc. Nếu chưa rõ kết quả ghi, đối chiếu trạng thái hoặc biên nhận trước khi cho gửi lại. TalkBack có hành động tương ứng trên vùng nội dung. Khi hết phiên, mất quyền hoặc tài nguyên không khả dụng, áp dụng điều hướng phục hồi tương ứng.

## Minh họa

<a name="bat-dau"></a>
### Chi tiết bài, hội thoại và xác nhận bắt đầu

<a name="chi-tiet-bai-hien-co"></a>
#### Chi tiết và lịch sử bài của tôi

![Chi tiết và lịch sử bài của tôi](../uc-08/ui/chi-tiet-lich-su.svg)

Dùng lại từ UC08.

<a name="chi-tiet-bai-tu-trao-tra"></a>
#### Chi tiết bài có thao tác UC10

![Chi tiết bài có thao tác UC10](ui/chi-tiet-bai-tu-trao-tra.png)

Minh họa tạm cho UC10.

<a name="lich-su-chat-hien-co"></a>
#### Hội thoại có lịch sử

![Hội thoại có lịch sử](../uc-19/ui/chat-history.png)

Dùng lại từ UC19.

<a name="chat-co-thao-tac-trao-tra"></a>
#### Hội thoại có thao tác Đã trao trả

![Hội thoại có thao tác Đã trao trả](ui/chat-co-thao-tac-trao-tra.png)

Minh họa tạm cho UC10.

<a name="xac-nhan-khoi-tao"></a>
#### Xác nhận bắt đầu trao trả

![Xác nhận bắt đầu trao trả](ui/xac-nhan-khoi-tao.png)

Minh họa tạm cho UC10.

**M1–M2 · SCN-UC10-01/06.** Chi tiết bài giữ nhãn xử lý và hiển thị riêng. Tác giả thấy **Đóng bài**; chỉ hai bên đủ điều kiện thấy **Đã trao trả**. Hộp xác nhận nói rõ bên kia còn phải xác nhận. Quay lại đưa người dùng về đúng màn đã mở hộp. Khi gửi, vô hiệu hóa thao tác trong lúc chờ kết quả.

<a name="cho-xac-nhan"></a>
### Chờ đối tác, thông báo nhắc và xác nhận

<a name="ben-khoi-tao-dang-cho"></a>
#### Bên khởi tạo đang chờ

![Bên khởi tạo đang chờ](ui/ben-khoi-tao-dang-cho.png)

Minh họa tạm cho UC10.

<a name="thong-bao-nhac"></a>
#### Thông báo nhắc xác nhận

![Thông báo nhắc xác nhận](ui/thong-bao-nhac.png)

Minh họa tạm cho UC10.

<a name="ben-con-lai-xac-nhan"></a>
#### Bên còn lại xác nhận

![Bên còn lại xác nhận](ui/ben-con-lai-xac-nhan.png)

Minh họa tạm cho UC10.

**M2–M3 · SCN-UC10-01/02.** Bên khởi tạo thấy **Đang chờ bên còn lại**. Bên còn lại thấy hạn theo giờ địa phương và nút xác nhận trước hạn. Thông báo nhắc chỉ hiển thị cho bên cần xác nhận. Nội dung minh họa dùng nhãn chung để tránh lộ chi tiết đồ vật. Điều hướng từ nhắc và xác định vai trò còn phụ thuộc dữ liệu nêu trong đặc tả.

<a name="ket-qua"></a>
### Đã trao trả và chat chỉ đọc

<a name="da-trao-tra"></a>
#### Bài đã trao trả

![Bài đã trao trả](ui/da-trao-tra.png)

Minh họa tạm cho UC10.

<a name="chat-chi-doc"></a>
#### Hội thoại chỉ đọc

![Hội thoại chỉ đọc](../uc-19/ui/chat-readonly.png)

Dùng lại từ UC19.

**M4 · SCN-UC10-01/06.** Sau khi Core trả kết quả, hiển thị **Đã trao trả**. Chat giữ lịch sử trong phạm vi UC19 và hiển thị **Chỉ đọc** ở vùng ô soạn. Với bài đã đóng, chat áp dụng cùng chế độ chỉ đọc.

<a name="dong-mo-bai"></a>
### Chọn lý do đóng và mở lại bài

<a name="chon-ly-do-dong"></a>
#### Chọn lý do đóng

![Chọn lý do đóng](ui/chon-ly-do-dong.png)

Minh họa tạm cho UC10.

<a name="co-the-mo-lai"></a>
#### Bài đã đóng còn đủ điều kiện mở lại

![Bài đã đóng còn đủ điều kiện mở lại](ui/co-the-mo-lai.png)

Minh họa tạm cho UC10.

<a name="het-han-mo-lai"></a>
#### Bài đã hết hạn mở lại

![Bài đã hết hạn mở lại](ui/het-han-mo-lai.png)

Minh họa tạm cho UC10.

**A1–A2 · SCN-UC10-06/07.** Chọn đúng một lý do rồi xác nhận đóng. Chi tiết bài `closed` hiển thị **Mở lại bài** khi có đủ căn cứ về quyền và thời hạn. Nếu thiếu điều kiện, trạng thái vẫn là **Đã đóng** và ẩn thao tác mở lại. Sau khi Core trả `open`, cập nhật chi tiết cùng bài.

<a name="huy-trao-tra"></a>
### Đồng ý hủy và chờ bên còn lại

<a name="ghi-y-kien-huy"></a>
#### Ghi ý kiến hủy

![Ghi ý kiến hủy](ui/ghi-y-kien-huy.png)

Minh họa tạm cho UC10.

<a name="cho-dong-y-huy"></a>
#### Chờ bên còn lại đồng ý hủy

![Chờ bên còn lại đồng ý hủy](ui/cho-dong-y-huy.png)

Minh họa tạm cho UC10.

<a name="da-huy-trao-tra"></a>
#### Bài mở lại sau khi hai bên đồng ý

![Bài mở lại sau khi hai bên đồng ý](ui/da-huy-trao-tra.png)

Minh họa tạm cho UC10.

**A3 · SCN-UC10-05.** Nêu rõ cần hai bên đồng ý. Mỗi bên có thể ghi **Đồng ý hủy** hoặc **Không đồng ý** trên yêu cầu còn chờ. Sau khi chỉ một bên đồng ý, giữ trạng thái chờ. Khi đủ hai ý kiến đồng ý, hiển thị **Đang mở**. Dữ liệu cần để khôi phục góc nhìn ý kiến hủy khi mở lại màn còn chờ bổ sung.

<a name="het-han"></a>
### Hết hạn xác nhận và cần xem xét

<a name="het-han-xac-nhan"></a>
#### Yêu cầu đã hết hạn xác nhận

![Yêu cầu đã hết hạn xác nhận](ui/het-han-xac-nhan.png)

Minh họa tạm cho UC10.

<a name="can-xem-xet"></a>
#### Yêu cầu cần xem xét sau 7 ngày

![Yêu cầu cần xem xét sau 7 ngày](ui/can-xem-xet.png)

Minh họa tạm cho UC10.

**E1 · SCN-UC10-03/04.** Từ 72 giờ, ẩn xác nhận sau khi đối chiếu lại yêu cầu. Hiện lý do và đường đến Báo cáo. Khi yêu cầu còn chờ từ mốc 7 ngày, hiển thị **Cần xem xét** theo trạng thái và mốc thời gian. Quay lại về hội thoại hoặc chi tiết bài đã dùng để mở yêu cầu.

<a name="bao-cao"></a>
### Báo cáo, biên nhận và danh sách Admin

<a name="bao-cao-tranh-chap"></a>
#### Biểu mẫu báo cáo tranh chấp

![Biểu mẫu báo cáo tranh chấp](ui/bao-cao-tranh-chap.png)

Minh họa tạm cho UC10.

<a name="bien-nhan-tranh-chap"></a>
#### Biên nhận báo cáo tranh chấp

![Biên nhận báo cáo tranh chấp](ui/bien-nhan-tranh-chap.png)

Minh họa tạm cho UC10.

<a name="danh-sach-admin"></a>
#### Danh sách cần xem xét của Admin

![Danh sách cần xem xét của Admin](ui/danh-sach-admin.png)

Minh họa tạm cho UC10.

**A4 · SCN-UC10-08.** Dùng luồng Báo cáo với ngữ cảnh tranh chấp, ghi chú tùy chọn. Gửi thành công mới hiện biên nhận và quay về yêu cầu. Chỉ Admin có quyền đọc danh sách cần xem xét. Khung danh sách minh họa dữ liệu API. Màn Mobile Admin hiện chỉ xác nhận phiên. Giao diện hàng đợi và quyết định xử lý cuối thuộc thiết kế.

<a name="phuc-hoi"></a>
### Đang tải, lỗi truy cập và vuốt xuống để làm mới

<a name="dang-tai-yeu-cau"></a>
#### Đang tải yêu cầu lần đầu

![Đang tải yêu cầu lần đầu](ui/dang-tai-yeu-cau.png)

Minh họa tạm cho UC10.

<a name="yeu-cau-khong-kha-dung"></a>
#### Yêu cầu không khả dụng

![Yêu cầu không khả dụng](ui/yeu-cau-khong-kha-dung.png)

Minh họa tạm cho UC10.

<a name="chua-ro-ket-qua"></a>
#### Chưa rõ kết quả thao tác

![Chưa rõ kết quả thao tác](ui/chua-ro-ket-qua.png)

Minh họa tạm cho UC10.

<a name="lam-moi-hoi-thoai"></a>
#### Hội thoại đang làm mới

![Hội thoại đang làm mới](../uc-19/ui/chat-refresh.png)

Dùng lại từ UC19.

<a name="lam-moi-bai-cua-toi"></a>
#### Bài của tôi đang làm mới

![Bài của tôi đang làm mới](../uc-08/ui/scr-03-lam-moi.svg)

Dùng lại từ UC08.

**E2–E4 · SCN-UC10-09.** Giữ bố cục trong khi tải. Nếu không có quyền đọc, bỏ dữ liệu riêng đang hiển thị và cho quay lại. Hết phiên dẫn đến đăng nhập UC02. Dữ liệu không hợp lệ hiện lỗi cạnh trường hoặc hành động. Khi Core trả xung đột hoặc mất phản hồi sau lượt ghi, hiện **Vuốt xuống để làm mới**. Cử chỉ đọc lại đúng ngữ cảnh trước khi cho thao tác tiếp. Giữ ghi chú trong biểu mẫu khi còn quyền và người dùng chưa rời luồng.

## Kiểm trên bản Android khi triển khai

Chạy mỗi hành trình với hai phiên khác nhau. Kiểm điểm chạm, đọc trạng thái bằng TalkBack, co giãn chữ, thứ tự focus khi mở và đóng xác nhận, bàn phím ở ghi chú Báo cáo và điều hướng Back. Đối chiếu mốc 72 giờ theo dữ liệu Core, cả khi thiết bị đổi múi giờ hoặc mở lại từ nền. [Kịch bản nghiệm thu](uc-10-spec.md#kịch-bản-nghiệm-thu)
