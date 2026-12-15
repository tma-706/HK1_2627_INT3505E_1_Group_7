# Bộ bài đăng mẫu Lost & Found

Bộ dữ liệu có **43 bài về đồ vật**, gồm 10 bài Lost và 23 bài Found duy nhất lấy từ [10 ca JSONL](../../../notebooks/lost_found_10_test_cases.jsonl), cùng **5 cặp Lost–Found mới**. Các cặp mới gồm ví dài xanh, ba lô xanh lam, tai nghe USB, bộ sạc USB và giày xám. Nội dung là dữ liệu mô phỏng cho môi trường kiểm thử.

- [posts.json](posts.json) chứa nội dung bài, thời điểm theo múi giờ Việt Nam, vùng mất hoặc điểm nhặt, đường dẫn ảnh và câu hỏi xác minh của bài Found. `matchingCases` lưu ID bài Lost, các bài Found được gắn nhãn đúng và bài gây nhiễu nếu có.
- Thư mục `images/` chứa 21 ảnh JPEG, dùng chung được giữa các bài nói về cùng món đồ. [image-credits.json](image-credits.json) lưu nguồn và giấy phép của từng ảnh.
- Các tọa độ nằm trong vùng phục vụ VNU Xuân Thủy. Dữ liệu ưu tiên tọa độ và mốc giờ từ `score_fixture` khi có, rồi bổ sung ngữ cảnh còn thiếu cho bài mẫu. Bài Found thiếu ảnh trong nguồn dùng ảnh gốc theo bảng ground truth. Một số bài Lost chủ ý để trống ảnh để kiểm tra khớp chéo.

## Kiểm tra và nạp qua Core

Chạy từ gốc repo với Node.js 22+ và dependencies Core đã cài.

```powershell
npm.cmd --prefix apps/core run build
node db/fixtures/matching-posts/import.mjs
```
Bỏ --case TC01 để nạp toàn bộ 43 bài. Trình nạp gửi ảnh lên kho lưu trữ và xuất bản qua API Core. Khi nạp, nó dời các ngày về gần hiện tại để bài Lost còn hạn tìm kiếm, đồng thời giữ nguyên khoảng cách giữa các mốc thời gian.

Lệnh trên kiểm tra dữ liệu cục bộ. Để nạp bài vào môi trường kiểm thử, cấu hình Core có lưu trữ ảnh, worker xử lý ảnh và hai tài khoản đã xác thực. Dùng token phiên của hai tài khoản khác nhau để bài Found đủ điều kiện ghép với bài Lost.

```powershell
$env:LF_SEED_CORE_ORIGIN = 'http://127.0.0.1:14080'
$env:LF_SEED_LOST_TOKEN = '<token tai khoan bao mat>'
$env:LF_SEED_FOUND_TOKEN = '<token tai khoan bao nhat>'
node db/fixtures/matching-posts/import.mjs --apply --case TC01
```

Để nạp toàn bộ 43 bài, chạy tiếp `node db/fixtures/matching-posts/import.mjs --apply`. Các ca bổ sung dùng ID `extra_01` đến `extra_05`.

Trình nạp tải tệp lên kho ảnh theo lượt tải do Core cấp, chờ ảnh sẵn sàng rồi xuất bản qua API. Bài Found được đăng trước bài Lost để worker có sẵn tập ứng viên. Ngày của toàn bộ bộ dữ liệu được dời cùng một khoảng sao cho mốc mới nhất rơi vào ngày hôm qua tại Việt Nam. Giờ trong ngày và chênh lệch giữa các mốc được giữ để bài Lost còn hạn tìm kiếm khi thử.

File `.local/matching-post-seed-state.json` lưu ánh xạ ID bộ dữ liệu sang ID bản nháp và ID bài đã xuất bản. Giữ file này để tiếp tục sau lỗi và bỏ qua bài đã nạp. Dùng `--state <duong-dan>` cho môi trường thử nghiệm khác. Nếu kết nối đứt lúc tạo nháp hoặc xuất bản, đối chiếu bản nháp và bài đã đăng trên Core trước khi chỉnh file trạng thái.
