# Giao diện tích hợp Core API

Endpoint và schema HTTP ở [OpenAPI v1](../api/core/v1/openapi.yaml). Các giao diện dưới đây mô tả dữ liệu và hành vi Core cần để triển khai adapter và test double. Tên giao diện, định dạng message hoặc giao thức nội bộ cần được thống nhất khi triển khai từng tích hợp.

| Giao diện | Dữ liệu vào và kết quả Core cần | Lỗi và mô phỏng |
| --- | --- | --- |
| HTTP vào Core | Request theo `/api/v1`. Core lấy chủ thể và quyền từ credential phù hợp với operation. Phản hồi dùng schema của operation, với `Problem` cho lỗi được khai báo. | Kiểm Bearer thiếu/hết hiệu lực, scope thiếu, tài nguyên ngoài phạm vi, quota và `Retry-After` khi đặc tả yêu cầu. Mock HTTP và ví dụ có trong [hướng dẫn chạy](README.md). |
| Cấp quyền ghi và đọc object | Đích upload, chủ thể, mục đích và thông tin file. Core nhận grant có hạn và kiểm phiên bản đối tượng khi xác nhận. Quyền đọc gắn với quyền tài nguyên, mục đích và thời hạn. | Giả lập grant quá hạn, object thiếu, sai phiên bản và file không đạt kiểm tra. Cùng lần xác nhận hợp lệ chỉ chốt một nguồn và một tác vụ. |
| Phát việc bất đồng bộ và nhận kết quả | ID sự kiện, tài nguyên, phiên bản và dữ liệu tối thiểu cho việc cần chạy. Core cập nhật kết quả theo đúng trạng thái và phiên bản hiện hành. | Giả lập giao lặp, đến sai thứ tự, lỗi tạm thời và kết quả cũ. Việc phát lại giữ nguyên ID sự kiện. Kiểm giao dịch rollback không tạo sự kiện để phát. |
| Che dữ liệu và tạo bản xem trước | Tham chiếu nguồn, phiên bản và mục đích xử lý. Core nhận trạng thái, đề xuất vùng hoặc đoạn che, và tham chiếu bản dẫn xuất khi có. | Giả lập lỗi xử lý, đề xuất bỏ sót và kết quả cũ. Core kiểm điều kiện xuất bản và đúng revision. Kiểm luồng chỉnh thủ công trước khi công khai. |
| Đối sánh và gợi ý câu hỏi | Dữ liệu đã xử lý được phép dùng, kèm định danh và phiên bản. Core nhận danh sách đề xuất hoặc trạng thái không khả dụng. | Giả lập không có kết quả, phụ thuộc lỗi, bài đã ẩn/đóng và revision cũ. Core kiểm lại quyền và trạng thái trước khi trả gợi ý. |
| Gửi email và thông báo | ID việc, người nhận, mục đích hoặc loại sự kiện và dữ liệu tối thiểu cần gửi. Core giữ trạng thái inbox và quyền xem theo chủ thể. | Giả lập lỗi gửi tạm thời, giao lặp và kênh bị tắt. Phản hồi endpoint xin email xác thực/reset giữ cùng dạng biên nhận theo hợp đồng. |

Dùng fixture tổng hợp cho adapter và giữ thông tin truy cập môi trường trong cấu hình cục bộ. Xem [phạm vi](scope.md) cho realtime, thời hạn media và tùy chọn thông báo.

## OCR và matching tài liệu — bản tích hợp local

Core gọi Redaction `/v1/analyses` bằng bytes ảnh, nhận policy `document-redaction-v2`; kết quả mới bổ sung vùng chip tiếp xúc và ký hiệu contactless nhìn thấy được. Approval gắn với upload, source version, job và policy hiện hành. Preview/approval cũ không được dùng thay cho kết quả policy mới. OCR gốc chỉ ở backend.

Mỗi ảnh có các vùng tài liệu riêng, tối đa 30 vùng/ảnh. Bài có tối đa 5 ảnh; matching nhận tối đa 150 vùng, namespace ID theo `image_id:document_id`. Vùng chồng lấn/không phân định được bị giữ để kiểm tra hoặc chặn ảnh, không coi toàn cảnh là một danh tính chắc chắn.

Matching `/v1/profiles` dùng `document-fuzzy-v2`, trả tối đa 151 profile gồm các thẻ và một profile thông tin nhập tay nếu có. Caption chung không bổ sung chéo dữ liệu vào nhiều thẻ. Loại thẻ được suy ra riêng từ nhãn OCR nhận biết được, nếu không thì dùng category bài. Core chọn ứng viên theo các category có trong profile; `/v1/rank` nhận tối đa 31 profile/post và 100 candidate/lần gọi. Adapter chia lô và chọn kết quả tốt nhất cho mỗi post, không cắt ngầm thẻ hoặc cộng bằng chứng từ hai thẻ khác chủ.

Migration 023 thêm ID ảnh vào projection OCR và xếp lại job matching của bài đang mở; giữ nguyên RLS và điều kiện đọc đúng rendition đã được duyệt. OCR của rendition v1 đã xuất bản vẫn đọc được để đối sánh. Không tự đổi ảnh đã xuất bản sang policy mới hoặc tự duyệt ảnh thay người đăng.

## UC05 · Bàn giao bài Lost cho Matching

Core hiện lưu bài Lost và sự kiện UC21 theo revision trong cùng giao dịch. Worker hiện xử lý email và ảnh. Khi tích hợp UC21, Worker sẽ đọc sự kiện sau commit, xử lý lặp theo ID sự kiện và chỉ gửi dữ liệu đã qua xử lý được phép dùng. Thông báo hoặc gợi ý có tham chiếu cặp đối sánh chỉ gửi cho tác giả Lost, với ứng viên Found còn đủ điều kiện công khai. Core kiểm lại quyền, trạng thái và revision trước khi áp dụng kết quả. [Hợp đồng UC21](../api/core/v1/paths/ai.yaml)

## GEO v1

APK Android dùng MapLibre để đọc gói PMTiles OpenFreeMap quanh VNU Xuân Thủy được đóng gói sẵn. GPS ở bộ lọc UC12 chỉ chỉnh camera. Core kiểm vùng bằng cấu hình campus có phiên bản và xử lý lưu nháp, xuất bản, sửa và đọc vị trí độc lập với SDK. Màn thử GEO dùng mẫu GPS để mô phỏng từ chối, ngoài vùng, hết thời gian và lỗi. [Nguồn nền bản đồ và timeout](geo.md#bản-đồ-và-vận-hành)

Trong thực nghiệm UC21, Core/Worker tin cậy tính khoảng cách từ revision cho phép dùng. Giao diện nội bộ với Matching dùng tín hiệu đã xử lý, kèm ID và revision, có trạng thái chưa xác định khi thiếu tọa độ. Core kiểm lại revision và quyền trước khi áp dụng. [Quyền riêng tư và Matching](geo.md#quyền-riêng-tư-lưu-giữ-và-matching)
