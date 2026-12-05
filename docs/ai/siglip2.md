# Kiến trúc AI và đối sánh bằng SigLIP 2

## Từ ảnh và mô tả tới embedding

SigLIP 2 là mô hình hai encoder. Nhánh ảnh nhận ảnh đồ vật và nhánh văn bản nhận mô tả tiếng Việt đã tiền xử lý. Hai nhánh đưa dữ liệu về cùng không gian embedding 768 chiều trong cấu hình nghiên cứu. Cosine similarity dùng để xếp hạng theo ảnh hoặc mô tả. Mô hình nền của thiết kế là `google/siglip2-base-patch16-224`, với ảnh đầu vào 224 × 224 pixel. [Model card](https://huggingface.co/google/siglip2-base-patch16-224) · [Transformers SigLIP 2](https://huggingface.co/docs/transformers/model_doc/siglip2)

```mermaid
flowchart LR
    Photo["Ảnh đồ vật"] --> Vision["Vision encoder · đóng băng khi fine-tune"]
    Caption["Mô tả tiếng Việt"] --> Text["Text encoder · LoRA"]
    Vision --> ImageVector["Embedding ảnh · 768 chiều"]
    Text --> TextVector["Embedding văn bản · 768 chiều"]
    ImageVector --> Similarity["Cosine similarity"]
    TextVector --> Similarity
    Similarity --> Ranking["Xếp hạng ứng viên UC21"]
```

## Dữ liệu và fine-tuning

Báo cáo đính kèm `tong-quan-data-moi-truong-siglip2.md` ngày 02/12/2026 mô tả thí nghiệm trên Kaggle Notebook với Python 3.13, PyTorch, Transformers và PEFT. Nhánh ảnh giữ cố định. LoRA điều chỉnh text encoder để gần nhau hơn khi cùng một đồ vật được mô tả bằng văn phong báo mất, báo nhặt, viết tắt, bỏ dấu hoặc có lỗi nhẹ. Báo cáo ghi batch size 32, LoRA rank 8, alpha 16, dropout 0,05 và 49.152 tham số huấn luyện. Các đích query/value ở block 10–11 là cấu hình theo báo cáo, cần đối chiếu với cấu hình adapter gốc khi tái lập.

Đơn vị phân chia dữ liệu là đồ vật (`item_id`). Một đồ vật có thể có nhiều ảnh và biến thể mô tả. Các cặp huấn luyện gồm ảnh–văn bản, mô tả cùng đồ vật ở các văn phong khác nhau, và văn bản chuẩn–văn bản nhiễu. Theo thống kê V2 trong báo cáo, khoảng 1.200 đồ vật tạo 7.200 mẫu theo nhiệm vụ, chia thành 6.000 train, 600 validation và 600 test dự kiến. Số mẫu theo nhiệm vụ tính từng cặp, còn số đồ vật tính theo ID. Các nhãn nhóm của tập nghiên cứu phục vụ đánh giá mô hình. Phạm vi ứng dụng theo quyết định sản phẩm về [danh mục đồ vật](../core-api/scope.md#pham-vi-danh-muc).

Để tái lập, hồ sơ thí nghiệm cần manifest với nguồn và giấy phép, kiểm trùng ID và ảnh giữa các tập, cấu hình môi trường và tiền xử lý, phiên bản base model, checkpoint LoRA và quy tắc chọn checkpoint. Các nguồn ảnh/caption liệt kê trong báo cáo là nguồn tham khảo. Nguồn và quy mô sử dụng thực tế phụ thuộc vào manifest. [Handout thiết kế thí nghiệm](https://github.com/tma-706/HK1_2627_INT3505E_1_Group_7/blob/5438d8be44360ca264e5759dc41c16554f9141bc/docs/ai/handout-finetune-siglip2-lost-and-found.md)

## Kết quả thực nghiệm

Trong bảng theo nhiệm vụ của báo cáo, Run 2 Best tăng 25/30 phép đo so với baseline, giữ nguyên 3 và giảm 2. Recall@10 của mô tả không dấu tăng từ 68% lên 75%, mô tả nhiễu tăng từ 85,67% lên 88,33%. Recall@1 của truy xuất đồ vật từ ảnh tăng từ 75% lên 81%. Recall@1 của mô tả báo mất đầy đủ và mô tả nhiễu hỗn hợp đều giảm 1 điểm phần trăm. Recall@K đo tỷ lệ truy vấn có đồ vật đúng trong K vị trí đầu. MRR đo trung bình nghịch đảo thứ hạng của kết quả đúng đầu tiên.

Báo cáo còn ghi một lượt đối chiếu riêng với Recall@1 85%, Recall@5 94,33%, Recall@10 96,33% → 96,67% và MRR 0,891785 → 0,891217. Báo cáo để ngỏ giao thức gộp của lượt đo này. Giữ các số theo đúng phạm vi đo khi so sánh. Đánh giá khả năng tổng quát hóa yêu cầu checkpoint cố định và tập test độc lập đã kiểm đối với manifest. Đánh giá sản phẩm bổ sung chất lượng xếp hạng trên dữ liệu bài đăng thực tế được phép dùng và các trường hợp thiếu ảnh.

## Tích hợp các feature hỗ trợ AI

Core hiện ghi sự kiện Matching cùng giao dịch công bố. Phần chuyển sự kiện sang Matching, index runtime và API trả đề xuất vẫn thuộc thiết kế. Tích hợp UC25 hiện dùng câu hỏi dự phòng tại điểm đăng ký route của Core. [Worker](../../apps/core/src/worker.ts) · [Điểm đăng ký API](../../apps/core/src/api.ts)

- **UC21 · Đối sánh.** Khi công bố hoặc cập nhật bài, Core phát sự kiện gắn với ID và revision. Worker chuyển văn bản đã xử lý, ảnh dẫn xuất được phép dùng, và tín hiệu thời gian/khu vực theo hợp đồng nội bộ. Matching lọc ứng viên Found hợp lệ và dùng tín hiệu embedding, thời gian và khu vực để xếp hạng cho bài Lost. Baseline V4 đề xuất ảnh 35%, văn bản 30%, khu vực 20%, thời gian 15%, tối đa 5 ứng viên từ ngưỡng 65/100. Cách tính khi thiếu tín hiệu và ngưỡng GEO thuộc nghiệm thu mô hình và tích hợp. Core kiểm quyền tác giả Lost, trạng thái ứng viên Found và revision trước khi trả gợi ý. Người dùng tự đánh giá ứng viên và xác minh quyền sở hữu qua luồng claim. [OpenAPI AI](../api/core/v1/paths/ai.yaml) · [Tín hiệu GEO](../core-api/geo.md#quyền-riêng-tư-lưu-giữ-và-matching)
- **UC23 · Che văn bản.** Thành phần xử lý riêng tư đề xuất che thông tin nhạy cảm và cho tác giả xem trước, sửa thủ công. Core kiểm bản xử lý khớp nội dung hiện hành trước khi công bố.
- **UC24 · Tự động che vùng ảnh.** Luồng dự kiến tự xử lý từng ảnh khi tác giả nhấn **Xem trước**. Hiện Worker kiểm và chuẩn hóa ảnh, bỏ metadata trước khi dùng bản đã xử lý cho xem trước và xuất bản. Bản gốc nằm trong kho riêng. [UC24](../use-cases/detail/uc-24/uc-24-sequence.md)
- **UC25 · Gợi ý câu hỏi.** Core có giao diện nhận câu hỏi từ provider với mô tả và bản ảnh đã xử lý. Khi provider thiếu, hết thời gian hoặc trả kết quả thiếu, Core dùng câu mẫu chung. Tác giả chọn và chỉnh câu hỏi, rồi tự xem xét câu trả lời ở UC16. [Mã provider và câu mẫu](../../apps/core/src/modules/posts/verification-suggestions.ts)

SigLIP 2 cung cấp embedding cho UC21. Che văn bản, xử lý ảnh nhạy cảm và gợi ý câu hỏi dùng các thành phần theo nhiệm vụ riêng. Matching là ranh giới thuật toán và chỉ mục dẫn xuất. Core giữ quyền công bố, dữ liệu gốc, ghi chú riêng, câu trả lời claim, quyết định và trạng thái trao trả. [Hợp đồng tích hợp](../core-api/integration-contracts.md)
