# UC-11 · Điều chỉnh gói duyệt 0.1

Ngày 01/12/2026, người yêu cầu chỉ định bỏ mô tả cả ở chi tiết mở từ Bảng tin và thay nút “Về bảng tin” bằng biểu tượng. Yêu cầu trực tiếp này cập nhật A4, SCN-UC11-08 và Prompts A, B, D, E, F của gói đã duyệt ở đúng hành vi dưới đây.

- Chi tiết mở từ Bảng tin hiển thị tiêu đề, ảnh công khai đầu tiên nếu có, nhãn khu vực, thời gian nhặt và các thao tác hiện hành của chi tiết. Mobile ẩn mô tả và thông tin người đăng, gồm khi tiếp tục xem sau đăng nhập. Core tiếp tục đọc lại dữ liệu công khai qua `getPublicPost`.
- Đặt biểu tượng mũi tên quay lại ở đầu thanh tiêu đề, với vùng chạm 48 × 48 và nhãn hỗ trợ “Quay lại bảng tin”. Điều hướng này mở Bảng tin và tải lại trang đầu. Kiểm cả trạng thái chi tiết đang tải, không khả dụng, lỗi và thành công.
- SR-UC11-04 kiểm thêm rằng mô tả nằm ngoài nội dung hiển thị của chi tiết nguồn feed và biểu tượng gọi đúng luồng quay lại. API dùng chung tiếp tục cung cấp projection hiện hành. Phạm vi schema và các SR còn lại của gói 0.1 được áp dụng cho run này.

Mẫu điều hướng được đối chiếu với [Android Developers](https://developer.android.com/develop/ui/compose/components/app-bars) và [Apple Human Interface Guidelines](https://developer.apple.com/design/human-interface-guidelines/toolbars?changes=_3).
