# Hướng dẫn thiết kế UI Lost & Found

**Phiên bản 0.3 · Chờ duyệt · 03/12/2026**

Giúp người dùng tìm, đăng và nhận lại đồ với ít thao tác nhất có thể. Mỗi màn ưu tiên nội dung cần để quyết định và cho thấy rõ bước tiếp theo. Dùng các mẫu Mobile quen thuộc, bố cục dễ quét và thành phần nhất quán để người dùng thao tác tự tin ngay từ lần đầu. [Nguyên tắc thiết kế Apple](https://developer.apple.com/design/human-interface-guidelines/design-principles) · [Bố cục và hiển thị theo nhu cầu](https://developer.apple.com/design/human-interface-guidelines/layout)

## Tối giản thao tác

- Giữ một hành động chính theo mục tiêu của màn. Chỉ đặt nút xác nhận ở bước thực sự lưu, xuất bản, chia sẻ hoặc thay đổi dữ liệu. Cho quay lại mà vẫn giữ nháp hoặc bộ lọc đã áp dụng theo quy tắc của UC.
- Ưu tiên thao tác thường dùng trên màn chính. Đưa vùng tròn và khoảng ngày vào **Bộ lọc**, hiển thị số nhóm đã áp dụng và gửi một lần qua **Xem kết quả**. Gộp các trường liên quan, đặt lỗi cạnh trường và giữ phần đã nhập khi thử lại.
- Rút gọn tiêu đề và hướng dẫn. Dùng khoảng trắng và thứ bậc chữ để phân nhóm. Bỏ mô tả lặp, biểu tượng trang trí và nhãn không giúp nhận diện hoặc thao tác. Giữ cảnh báo quyền riêng tư, trạng thái xử lý và các bước xác minh cần thiết.
- Ưu tiên mẫu hệ thống cho quyền thiết bị, trình chọn ảnh và các thao tác nền tảng tương ứng. Với nút chỉ có biểu tượng, cung cấp nhãn cho trình đọc màn hình. Giữ vùng chạm ít nhất 48 × 48 đơn vị logic trên Mobile, đặt trạng thái lỗi bằng chữ và hỗ trợ tăng cỡ chữ. [Android Developers · Kiểm thử khả năng tiếp cận](https://developer.android.com/codelabs/basic-android-kotlin-compose-test-accessibility)

## Bố cục và thành phần

| Bề mặt | Cách bố trí |
| --- | --- |
| Xác thực | Đầu trang gọn, tên sản phẩm và hành động hiện tại. Biểu mẫu một cột, nhãn đặt trên trường. Nêu bước tiếp theo khi chờ email xác thực hoặc reset. |
| Bảng tin và tìm kiếm | Thẻ ưu tiên ảnh món đồ, tiêu đề, địa điểm và thời gian. Bảng tin giữ điều hướng dưới cùng. Tìm kiếm ưu tiên từ khóa và dùng màn lọc riêng cho vùng và ngày. Quy tắc hình ảnh trống và chi tiết cần đối chiếu với đặc tả từng UC. |
| Đăng bài và xem trước | Nhóm thông tin vật phẩm, vị trí và ảnh theo việc người dùng đang làm. Hiện các trường riêng tư với nhãn rõ. Bản xem trước Found cho biết nội dung sẽ công khai và giữ cảnh báo của tác giả ở vùng riêng. |
| Hồ sơ và Bài của tôi | Dùng thành phần điều hướng và nút chung. Tách Bài mất và Bài nhặt bằng tab có nhãn. Hiện vị trí và lịch sử riêng ở chi tiết theo quyền. |
| Đang tải, rỗng, lỗi và xác nhận | Giữ bố cục ổn định. Đặt phản hồi cạnh vùng đang xử lý, giữ kết quả trước đó khi tải thêm thất bại và cho thử lại ngay tại chỗ. Hộp xác nhận ghi rõ hậu quả của thao tác. |

Lấy `Screen`, `Header` và `Button` làm điểm tham chiếu triển khai. Header Mobile dùng lề ngang 18, tiêu đề 20/800 và nút quay lại 48 × 48. Nút dùng chiều cao tối thiểu 50 và bo góc 18, chữ 15/700, có ba mức chính, phụ và dạng chữ. Dùng phông hệ thống hỗ trợ tiếng Việt, cho phép xuống dòng, tôn trọng vùng an toàn và cho cuộn khi bàn phím mở. [Thành phần Mobile](../../apps/mobile/src/shared/MobileUI.tsx)

## Màu theo vai trò

| Vai trò | Màu và cách dùng |
| --- | --- |
| Tương tác chính | Tím hồng `#92294C`, chữ trắng `#FFFFFF` trên nút chính. |
| Bề mặt | Nền `#FBF8F7`, thẻ trắng `#FFFFFF`, viền `#E9DFE5`, vùng dịu `#F4EBEF`. |
| Văn bản | Chữ chính `#291E2C`, chữ phụ `#695C68`. |
| Phản hồi | Lỗi dùng `#A33245` kèm nhãn cụ thể. Đang chờ và bị khóa có trạng thái bằng chữ hoặc nhãn hỗ trợ. |
| Bản đồ | Android dùng MapLibre với nền OpenFreeMap đóng gói trong APK. Viền campus và vùng chọn dùng xanh `#1E4BDD`. Kiểm độ phân biệt của viền campus, tâm và vòng tròn trên nền bản đồ khi thu phóng. [GEO v1](../core-api/geo.md#bản-đồ-và-vận-hành) |

## Kiểm tra trải nghiệm

- So với luồng hiện tại bằng số lần chạm, số màn phải chuyển và số trường phải nhập lại trong ba hành trình **Tìm bài**, **Đăng bài** và **Bài của tôi**. Ghi rõ thao tác nào được bỏ hoặc gộp và hành vi nào được giữ để bảo vệ quyền riêng tư.
- Kiểm một lượt thành công và một lượt cần phục hồi cho mỗi hành trình. Kiểm trên Android với chữ lớn, bàn phím mở và TalkBack. Xác nhận người dùng thấy được hành động chính, lỗi tại chỗ và đường quay lại. [Kịch bản nghiệm thu](../core-api/acceptance-tests.md)
- Ghi phiên bản hướng dẫn và trạng thái phê duyệt trong tài liệu UI của UC. Các minh họa dùng UI 0.2 vẫn được ghi theo phiên bản đã dùng. Cập nhật hình sau khi đối chiếu bản Mobile và chốt thay đổi hiển thị liên quan.
