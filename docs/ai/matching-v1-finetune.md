# Fine-tuning SigLIP 2 cho đối sánh Lost → Found

Nguồn triển khai là [notebook Kaggle](../../notebooks/lost-found-finetune-siglip2-kaggle.ipynb). [Script suy luận](../../notebooks/siglip2_matching.py) dùng checkpoint xuất từ notebook để xếp hạng bài Found theo mô tả Lost.

## Dữ liệu và audit

| Dữ liệu | Vai trò |
|---|---|
| SigLIP2 V2 | Cung cấp ảnh, mô tả đồ vật và các cặp mô tả sạch–nhiễu cho Image–Text Loss và Noise Loss. |
| Matching V1 | Cung cấp báo cáo Lost/Found, truy vấn, ground truth và negative labels cho Retrieval Loss và benchmark Lost → Found. |

Notebook kiểm tra ID, split, ảnh nguồn, nhãn cặp, văn bản trùng giữa các split và độ dài token. Audit contextual negatives phân biệt ứng viên cùng danh mục và khác danh mục, đồng thời ghi trường hợp thiếu ứng viên hoặc cần fallback. Benchmark đánh giá trên toàn bộ gallery Found của từng split. Mỗi tập validation và test có 180 ứng viên và 300 truy vấn, gồm 270 truy vấn có đáp án và 30 truy vấn no-match.

## Mô hình và huấn luyện

Base model là `google/siglip2-base-patch16-224`, revision `75de2d55ec2d0b4efc50b3e9ad70dba96a7b2fa2`. Notebook đóng băng model nền và gắn LoRA vào `q_proj` và `v_proj` của hai block text cuối, với rank 8, alpha 16 và dropout 0,05. Bốn module LoRA có tổng cộng 49.152 tham số huấn luyện. Inference dùng chuẩn hóa tiếng Việt của notebook, giới hạn 64 token và embedding L2-normalized 768 chiều.

- **Run 1** dùng Image–Text Loss và preservation. Mốc tham chiếu Matching V1 dùng adapter epoch 1 được chọn trên validation của thí nghiệm Image–Text.
- **Run 2** dùng Image–Text, Retrieval, Noise và preservation với trọng số lần lượt là 1,00, 0,15, 0,25 và 0,10. Retrieval Loss kéo mô tả Lost và Found dương lại gần nhau và cộng phạt xếp hạng nếu có negative. Sampler mặc định yêu cầu hai nhóm contextual với tỷ trọng 50/50, chuyển nhóm khi thiếu ứng viên và chỉ giữ cặp dương khi cả hai nhóm rỗng.
- **Run 2A** đo tác động của Retrieval Loss bằng cách so `control` và `matching`. **Run 2B** so contextual negatives với hard negatives cùng danh mục. **Run 2C** đo tác động của Noise Loss trên các nhóm viết tắt, bỏ dấu và nhiễu hỗn hợp.

Run 2 chọn checkpoint theo **Matching V1 validation Recall@5**, dùng MRR để phân xử đồng hạng. Checkpoint phải đạt cả guardrail Object → Image Recall@10 và Noisy → Image Recall@10 trên SigLIP2 V2 validation. Precision và False Suggestion Rate được theo dõi ở ngưỡng cosine cố định lấy từ validation của base model.

## Kết quả đã ghi trong notebook

| Matching V1 validation | Recall@1 | Recall@5 | MRR |
|---|---:|---:|---:|
| Frozen SigLIP 2 | 79,63% | 88,15% | 0,8412 |
| Fine-tuned SigLIP 2 Run 1 | 82,22% | 92,59% | 0,8665 |
| Jaccard | 84,44% | 89,63% | 0,8699 |
| TF-IDF Word | 84,07% | 89,26% | 0,8699 |
| TF-IDF Character | 88,52% | 93,70% | 0,9088 |
| BM25 | 83,70% | 88,52% | 0,8611 |
| Run 2 contextual negatives, epoch 5 | 82,96% | 93,70% | 0,8752 |

Output Kaggle lưu trong notebook cho thấy Run 2 epoch 5 có **Precision 73,59% (248/337)**, **False Suggestion Rate 10,00% (3/30)** và **score gap +0,0571** trên validation tại ngưỡng cosine khoảng 0,899650. Object → Image R@10 đạt 98% và Noisy → Image R@10 đạt 90%. Đây là kết quả validation của Run 2 contextual negatives. Các phép đối chứng 2A/2B/2C cần báo cáo của cả hai nhánh cho từng run.

## Chạy suy luận bằng adapter đã fine-tune

Dùng môi trường từ [requirements của notebook](../../notebooks/requirements-siglip2.txt). Cần thư mục base checkpoint tại đúng revision ở trên và thư mục `best_checkpoint` đã tải từ Kaggle, gồm `adapter_config.json`, `adapter_model.safetensors` và `lora_manifest.json`. Ví dụ dưới đây dùng adapter Run 1 có trong workspace. Đổi `--adapter-path` sang checkpoint Run 2 đã xuất để chạy adapter đó.

Lưu dữ liệu đầu vào thành `matching-request.json` bằng UTF-8:

```json
{
  "query": {"title": "Ví da đen", "description": "Mình làm mất ví da đen có khóa kéo bạc."},
  "candidates": [
    {"postId": "found-001", "title": "Ví da đen khóa bạc", "description": "Nhặt được ví da màu đen, khóa kéo kim loại bạc."},
    {"postId": "found-002", "title": "Bình nước xanh", "description": "Nhặt được bình nước màu xanh."}
  ]
}
```

Từ gốc repo, chạy trong PowerShell:

```powershell
& notebooks/.venv/Scripts/python.exe notebooks/siglip2_matching.py `
  --model-path 'D:\Models\siglip2-base-patch16-224' `
  --adapter-path '.local/siglip2/runs/run1_image_text/best_checkpoint' `
  --input 'matching-request.json' --limit 5
```

Kết quả là JSON `{"items": [...]}`, mỗi mục có `candidatePostId` và `score`, xếp giảm dần theo điểm rồi theo ID khi đồng hạng. Thêm `imagePath` vào `query` hoặc từng `candidate` để thử với ảnh. Đường dẫn tương đối tính từ thư mục chứa JSON. CLI trả thêm `titleScore` khi hai bài có tiêu đề, `textScore` cho cosine mô tả khi trả điểm thành phần và `imageScore` khi dùng ảnh. Có thể truyền `--min-score` để lọc theo `score` trong CLI và `--device cpu|cuda|xpu` để chọn thiết bị.

## Chạy dịch vụ nội bộ và API Core

API đọc gợi ý là `GET /api/v1/me/posts/{postId}/match-suggestions`. Core xác thực phiên của tác giả bài Lost và lấy các bài Found đang mở và hiển thị. Khi có media storage, Core lấy bản ảnh đã xử lý ở vị trí đầu tiên của mỗi bài, chuẩn hóa thành WebP tối đa 224 px mỗi cạnh rồi gửi cùng tiêu đề và mô tả đã che tới dịch vụ SigLIP 2 nội bộ. Ảnh riêng của bài Lost chỉ được lấy sau khi xác thực tác giả. Ảnh thiếu hoặc không đọc được sẽ được bỏ qua. Core kiểm lại phiên, tiêu đề, mô tả, ảnh, tọa độ và thời gian được dùng để tính điểm trước khi trả tối đa 10 gợi ý. Luồng này hỗ trợ gallery tối đa 200 bài Found đủ điều kiện.

`titleScore` và `textScore` là cosine giữa hai tiêu đề và giữa hai mô tả. Khi hai bài đều có ảnh và tiêu đề, điểm SigLIP2 bằng `0.50 × titleScore + 0.25 × textScore + 0.25 × imageScore`, với `imageScore` là cosine ảnh–ảnh. Khi cả hai bài thiếu ảnh, chuẩn hóa trọng số văn bản về `2/3` cho tiêu đề và `1/3` cho mô tả. Khi chỉ một bài có ảnh, dịch vụ cộng vào điểm văn bản `0.25 ×` chênh lệch giữa cosine ảnh–mô tả của ứng viên và cosine ảnh–mô tả trung bình của nhóm cùng kiểu so sánh. Một ứng viên duy nhất trong nhóm này giữ điểm văn bản. Với đầu vào cũ thiếu tiêu đề một phía, trọng số ảnh quay về `--image-weight` (mặc định `0.15`).

Core tính `score = 0.70 × điểm SigLIP2 + 0.15 × điểm không gian + 0.15 × điểm thời gian` khi có đủ dữ liệu. Các thành phần nằm trong `[-1, 1]`.

- Không gian dùng khoảng cách Haversine từ tâm Lost đến điểm Found trên tọa độ WGS84. Với bán kính Lost là `R`, điểm lần lượt là `1` khi khoảng cách ≤ `R`, `0` khi `R < d ≤ 2R`, `-0.5` khi `2R < d ≤ 3R` và `-1` khi `d > 3R`.
- Thời gian dùng thời điểm Found và khoảng `occurredAt` đến `occurredUntil` của Lost. Nếu Lost chỉ có một mốc, hai đầu khoảng cùng dùng mốc đó. Gọi `gapHours` là số giờ đến đầu mút gần nhất khi Found ở ngoài khoảng, hoặc `0` khi ở trong khoảng. Điểm bằng `2 / (1 + gapHours / 24) − 1`.
- Khi thiếu một thành phần, Core chia lại trọng số theo tỷ lệ giữa các thành phần còn lại. Tọa độ và bán kính chỉ được dùng trong Core. Dịch vụ SigLIP2 vẫn nhận tiêu đề, mô tả và ảnh. Core trả tối đa 10 kết quả theo điểm cuối giảm dần.

Tạo một khóa dịch vụ và đặt `LF_MATCHING_TOKEN` giống nhau ở tiến trình Python và Core. Ví dụ chạy dịch vụ Python từ gốc repo:

```powershell
& notebooks/.venv/Scripts/python.exe notebooks/siglip2_matching_service.py `
  --model-path 'D:\Models\siglip2-base-patch16-224' `
  --adapter-path '.local/siglip2/runs/run1_image_text/best_checkpoint' `
  --host 127.0.0.1 --port 8775
```

Với Core chạy cùng máy ở ngoài Docker, đặt `LF_MATCHING_ORIGIN=http://127.0.0.1:8775`. Khi chạy Core trong Docker Desktop, đặt `LF_MATCHING_ORIGIN=http://host.docker.internal:8775` và bind dịch vụ Python vào interface mà Docker có thể truy cập. Khi dịch vụ nằm trên máy khác, dùng origin HTTPS nội bộ.

Thử API với token của chủ bài Lost đã xác thực và ID bài Lost đang mở:

```powershell
Invoke-RestMethod "${coreOrigin}/api/v1/me/posts/${lostPostId}/match-suggestions" `
  -Headers @{ Authorization = "Bearer $ownerToken" }
```

Kết quả gồm `items`, mỗi mục có `candidatePostId`, `score`, `title`, `description`, `areaId` và `occurredAt`. Kết quả rỗng nghĩa là không còn bài Found đủ điều kiện hiển thị. [Hợp đồng HTTP](../api/core/v1/paths/ai.yaml)
