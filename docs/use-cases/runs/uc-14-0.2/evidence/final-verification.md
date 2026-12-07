# UC-14 0.2 · Nghiệm thu ứng viên

Revision `447989698ab7fe669414dd32025c0f31fee133ad2bbe86fb8c0dec0adf4aba49`. Kiểm đủ 270 hash theo manifest sau hai sửa chữa. Các tệp JavaScript Core đã kiểm hash trùng giữa build local và container đang chạy. Android dùng bundle Hermes của ứng viên trong APK debug. [Manifest](repair-002-source.json) · [Build](build-identity.txt) · [Sửa chữa](repairs.md)

## Chia sẻ và đích web

- Khách mở chi tiết từ Bảng tin, hủy bảng chia sẻ và trở về đúng chi tiết. Thành viên mở từ Tìm bài đăng và quay lại đúng điểm vào. Ứng dụng nhận thử nghiệm trên Android nhận nguyên URL Core cho cả hai nhóm. Khi bài bị ẩn sau lúc mở chi tiết, lượt đọc khi bấm Chia sẻ trả 404 và không mở bảng. [Android](android.log)
- Qua Nginx và Core cùng PostgreSQL, kho ảnh và Worker local, khách, thành viên và tác giả đọc cùng bản công khai. Web hiển thị bốn trường theo duyệt, xử lý ảnh thiếu hoặc lỗi, quay lại bản văn bản mới sau các lỗi ảnh liên tiếp và xóa nội dung khi bài mất quyền công khai. URL API lịch sử trên cùng gateway vẫn trả JSON. [Core và browser](runtime.log) · [Ảnh 404 liên tiếp](photo-retry.log) · [Trang 390 × 820](web-390x820.png)
- Ca có điều khiển trên Mobile và Chrome xác minh lỗi tạm thời, giữ đúng ID, chạm lặp, điều hướng và phản hồi đến muộn. Sau khi lượt đầu hết thời gian và thử lại nhận 200, phản hồi 404 muộn từ lượt đầu không ghi đè kết quả hiện hành. Ca Chrome bổ sung dùng trang từ Core đã build và thay transport có chủ đích để mô phỏng phản hồi đến sau khi hủy. [Mobile](mobile-controlled.log) · [Mobile thử lại](mobile-retry-race.log) · [Chrome thử lại](browser-retry-race.log)
- Build Core, 30/30 ca QA nhanh, kiểm kiểu client và kiểm khai báo OpenAPI trong build Compose đã chạy. Stack local dùng chứng chỉ thử nghiệm. Bảng hệ thống đã kiểm trên Android emulator bằng ứng dụng nhận tổng hợp. iOS, chuyển gửi tới người nhận bên ngoài và thao tác với trình đọc màn hình chưa được xác minh. Khôi phục trang sau khi thu hồi đã kiểm bằng sự kiện trình duyệt có điều khiển. [QA](qa.log) · [Client](clients.log) · [Compose](stack.log) · [Build Compose](stack-network-retry.log)

## SCN-UC14-05 · Phép đo local

- Profile Sprint 1 `uc14-share` đạt 6/6 hành trình và 12/12 lượt HTTP, với 4 hành trình/giây và p95 7,85 ms mỗi lượt HTTP. p95 cả hành trình là 14,26 ms. Phép đo tuần tự bổ sung hoàn tất 12/12 cặp HTTP, gồm 6 cặp cho khách và 6 cho thành viên ở lượt lấy URL. [Sprint 1](performance-summary.json) · [Số liệu HTTP phân nhóm](timings.json)
- Với Chrome headless ở viewport 390 × 820, đo từ chạm liên kết thử nghiệm tới khung hình hiển thị bản công khai hoặc thông báo không khả dụng. Trung vị lần lượt 69,0 ms và 56,6 ms, với 8 mẫu mỗi nhóm và không quan sát lỗi. Mẫu từ gateway local, không giới hạn tốc độ mạng. Ngưỡng riêng của UC14 chưa được phê duyệt. [Số liệu trình duyệt](click-timings.json)
