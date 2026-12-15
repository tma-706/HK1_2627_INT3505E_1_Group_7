# Giao diện tích hợp Core API

Endpoint và schema HTTP ở [OpenAPI v1](../api/core/v1/openapi.yaml). Các giao diện dưới đây mô tả dữ liệu và hành vi Core cần để triển khai adapter và test double. Tên giao diện, định dạng message hoặc giao thức nội bộ cần được thống nhất khi triển khai từng tích hợp.

| Giao diện | Dữ liệu vào và kết quả Core cần | Lỗi và mô phỏng |
| --- | --- | --- |
| HTTP vào Core | Request theo `/api/v1`. Core lấy chủ thể và quyền từ credential phù hợp với operation. Phản hồi dùng schema của operation, với `Problem` cho lỗi được khai báo. | Kiểm Bearer thiếu/hết hiệu lực, scope thiếu, tài nguyên ngoài phạm vi, quota và `Retry-After` khi đặc tả yêu cầu. Xem [hướng dẫn kiểm thử](../project-overview.md#kiểm-tra-thay-đổi). |
| Cấp quyền ghi và đọc object | Đích upload, chủ thể, mục đích và thông tin file. Core nhận grant có hạn và kiểm phiên bản đối tượng khi xác nhận. Quyền đọc gắn với quyền tài nguyên, mục đích và thời hạn. | Giả lập grant quá hạn, object thiếu, sai phiên bản và file không đạt kiểm tra. Cùng lần xác nhận hợp lệ chỉ chốt một nguồn và một tác vụ. |
| Phát việc bất đồng bộ và nhận kết quả | ID sự kiện, tài nguyên, phiên bản và dữ liệu tối thiểu cho việc cần chạy. Core cập nhật kết quả theo đúng trạng thái và phiên bản hiện hành. | Giả lập giao lặp, đến sai thứ tự, lỗi tạm thời và kết quả cũ. Việc phát lại giữ nguyên ID sự kiện. Kiểm giao dịch rollback không tạo sự kiện để phát. |
| Che dữ liệu và tạo bản xem trước | Tham chiếu nguồn, phiên bản và mục đích xử lý. Core nhận trạng thái, đề xuất vùng hoặc đoạn che, và tham chiếu bản dẫn xuất khi có. | Giả lập lỗi xử lý, đề xuất bỏ sót và kết quả cũ. Core kiểm điều kiện xuất bản và đúng revision. Kiểm luồng chỉnh thủ công trước khi công khai. |
| Đối sánh và gợi ý câu hỏi | Dữ liệu đã xử lý được phép dùng, kèm định danh và phiên bản. Core nhận danh sách đề xuất hoặc trạng thái không khả dụng. | Giả lập không có kết quả, phụ thuộc lỗi, bài đã ẩn/đóng và revision cũ. Core kiểm lại quyền và trạng thái trước khi trả gợi ý. |
| Gửi email và thông báo | ID việc, người nhận, mục đích hoặc loại sự kiện và dữ liệu tối thiểu cần gửi. Core giữ trạng thái inbox và quyền xem theo chủ thể. | Giả lập lỗi gửi tạm thời, giao lặp và kênh bị tắt. Phản hồi endpoint xin email xác thực/reset giữ cùng dạng biên nhận theo hợp đồng. |

Dùng fixture tổng hợp cho adapter và giữ thông tin truy cập môi trường trong cấu hình cục bộ. Xem [phạm vi](scope.md) để biết quyết định cần chốt về vị trí, realtime, thời hạn media và tùy chọn thông báo.

## OCR và đối sánh

Mobile gửi `categoryId` qua các thao tác tạo và sửa bản nháp Lost/Found. Core dùng cùng danh mục để chọn luồng và biết lúc nào ảnh cần được duyệt. `documentDetails` chỉ nằm trong bản nháp chính chủ và dữ liệu đối sánh giấy tờ. Bản ghi bài công khai và response matching không trả OCR gốc hoặc giá trị các trường đối sánh.

- **Ảnh giấy tờ.** Chủ bản nháp tạo job sau khi xác nhận upload và đọc trạng thái tại `GET /api/v1/uploads/{uploadId}`. Worker dùng đúng phiên bản object để gọi `POST /v1/analyses` của Redaction. Core ký preview của bản đã che và chỉ dùng rendition được duyệt theo upload, source version, job và policy hiện hành khi xuất bản. Xem [cách chuẩn bị model OCR](../../apps/redaction-service/README.md#5-chuẩn-bị-model).
- **Giấy tờ.** Worker đọc sự kiện xuất bản, tạo profile từ thông tin nhập và OCR của rendition đã duyệt, rồi xếp hạng bài đối ứng. Mỗi lần ghi kiểm lease hiện hành. Thay thế kết quả của các cặp đã đối sánh và đánh dấu hoàn thành trong cùng giao dịch. Khi đọc, Core kiểm phiên, chủ bài, trạng thái hiển thị và revision.
- **Đồ vật thông thường.** Khi có bài Lost hoặc Found mới, worker dùng SigLIP 2 tự host cho các danh mục ngoài nhóm giấy tờ, gồm `uncategorized`. Mỗi lượt lấy tối đa 200 Found còn mở và hiển thị ngoài nhóm giấy tờ, ưu tiên cùng danh mục cụ thể rồi đến bài mới hơn. Core gửi tiêu đề và mô tả của mỗi bài sau khi che thông tin liên hệ. Với Found, Core dùng mô tả riêng do người nhặt nhập, hoặc mô tả công khai có nội dung nếu bài cũ chỉ có trường đó. Nếu có ảnh đã xử lý, Core gửi ảnh đầu tiên của mỗi bài ở dạng WebP tối đa 224 px mỗi cạnh. Worker gửi cả tọa độ, bán kính, thời điểm và khoảng thời gian nếu có. Core kết hợp điểm SigLIP 2 với vị trí và thời gian, lọc theo ngưỡng rồi kiểm lại dữ liệu trước khi tạo thông báo.

Ứng dụng đọc gợi ý qua `GET /api/v1/me/posts/{postId}/match-suggestions`. Response chỉ rõ `strategy` và `state`. Điểm giấy tờ từ 0 đến 100 đi kèm mức bằng chứng, còn gợi ý đồ vật thông thường lấy từ tối đa 10 thông báo phù hợp mới nhất, chỉ gồm ID và tiêu đề bài Found. Mở gợi ý không gọi lại SigLIP. [Hợp đồng API](../api/core/v1/paths/ai.yaml)

### Cấu hình và chạy

1. Áp `db/init-local.sql` đến `038_conversation_handover` trước khi chạy bản Core này. Nếu dùng `LF_IMAGE_WORKER_ENABLED=1`, chạy lại `infra/render/grant-image-worker.sql` để cấp quyền cho `core_image_worker`. Dùng worker tích hợp trong Core hoặc tiến trình worker riêng có quyền truy cập storage. Khi chạy worker riêng, cấu hình worker đó để xử lý ảnh.
2. Redaction cần model OCR cục bộ và dependencies trong `apps/redaction-service/requirements/api.txt`. Từ thư mục service chạy `python -m uvicorn redaction_service.api:app --host 127.0.0.1 --port 8010 --no-access-log`. Đặt `LF_DOCUMENT_SERVICE_URL` trỏ vào origin này cho Core và worker. Dùng cùng `LF_INTERNAL_SERVICE_TOKEN` từ 32 ký tự cho các dịch vụ Python giấy tờ và worker. [Redaction setup](../../apps/redaction-service/README.md)
3. Chạy matcher giấy tờ theo hướng dẫn service và đặt `LF_MATCHING_SERVICE_URL` cho Core và worker. Core/worker gọi các origin HTTPS khi chạy khác máy. [RapidFuzz setup](../../apps/matching-service/README.md)
4. Cài PyTorch và dependencies của SigLIP 2 trong môi trường Python riêng. Từ gốc repo chạy `python notebooks/siglip2_matching_service.py --model-path /path/to/base --adapter-path /path/to/best_checkpoint`. Đặt `LF_MATCHING_ORIGIN` vào Core, dùng cùng `LF_MATCHING_TOKEN` giữa Core và SigLIP 2. `LF_MATCHING_MIN_SCORE` lọc gợi ý của worker thông báo, mặc định là `0.90`. [Mã suy luận](../../notebooks/siglip2_matching.py) · [Dependencies](../../notebooks/requirements-siglip2.txt)

### Kiểm thử tích hợp

Sau khi build Core, chạy `node tests/integration/documents/run.mjs` với PostgreSQL riêng ở loopback đã áp migration. Đặt `LF_DOCUMENT_TEST_DISPOSABLE=1`, `LF_DOCUMENT_TEST_PGPORT`, `LF_DOCUMENT_TEST_ADMIN_PASSWORD` và các URL nội bộ ở trên. Test mặc định dùng DB `campus`, role admin `campus_admin` và các mật khẩu fixture `test-reader`, `test-identity`, `test-worker`. Dùng `LF_DOCUMENT_TEST_WORKER_ROLE=core_image_worker` để kiểm thêm role worker tích hợp. Test dùng storage trong bộ nhớ và adapter SigLIP giả lập.
