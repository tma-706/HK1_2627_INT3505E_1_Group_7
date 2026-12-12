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
  "query": {"description": "Mình làm mất ví da đen có khóa kéo bạc."},
  "candidates": [
    {"postId": "found-001", "description": "Nhặt được ví da màu đen, khóa kéo kim loại bạc."},
    {"postId": "found-002", "description": "Nhặt được bình nước màu xanh."}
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

Kết quả là JSON `{"items": [...]}`, mỗi mục có `candidatePostId` và điểm cosine thô `score`, xếp giảm dần theo điểm rồi theo ID khi đồng hạng. Có thể truyền `--min-score` để bỏ ứng viên dưới ngưỡng và `--device cpu|cuda|xpu` để chọn thiết bị. Khi tích hợp vào Core, hãy hiệu chỉnh ngưỡng trên bài đăng đại diện trước khi dùng cho người thật.

Core cung cấp mô tả đã xử lý được phép dùng và danh sách bài Found còn đủ điều kiện. Script chỉ tính điểm mô tả và trả ID ứng viên. Core tiếp tục kiểm quyền tác giả Lost, trạng thái Found và revision của cả hai bài trước khi trả dữ liệu cho Mobile. [Ranh giới tích hợp](../core-api/integration-contracts.md)

## Chạy dịch vụ nội bộ và API Core

API đọc gợi ý là `GET /api/v1/me/posts/{postId}/match-suggestions`. Core xác thực phiên của tác giả bài Lost, lọc bài Found đang mở và hiển thị, rồi gửi mô tả đã che tới dịch vụ SigLIP 2. Core kiểm lại phiên, bài Lost và mô tả hiện hành của các ứng viên trước khi trả tối đa 5 gợi ý theo cosine giảm dần. Luồng xếp hạng khi đọc này hỗ trợ gallery tối đa 200 bài Found đủ điều kiện.

Tạo một khóa dịch vụ và đặt `LF_MATCHING_TOKEN` giống nhau ở tiến trình Python và Core. Ví dụ chạy dịch vụ Python từ gốc repo:

```powershell
& notebooks/.venv/Scripts/python.exe notebooks/siglip2_matching_service.py `
  --model-path 'D:\Models\siglip2-base-patch16-224' `
  --adapter-path '.local/siglip2/runs/run1_image_text/best_checkpoint' `
  --host 127.0.0.1 --port 8775
```

Với Core chạy cùng máy ở ngoài Docker, đặt `LF_MATCHING_ORIGIN=http://127.0.0.1:8775`. Khi chạy Core trong Docker Desktop, đặt `LF_MATCHING_ORIGIN=http://host.docker.internal:8775` và bind dịch vụ Python vào interface mà Docker có thể truy cập. Khi dịch vụ nằm trên máy khác, dùng origin HTTPS nội bộ. Core dùng `LF_MATCHING_MIN_SCORE` để lọc cosine, mặc định là 0,90.

Thử API với token của chủ bài Lost đã xác thực và ID bài Lost đang mở:

```powershell
Invoke-RestMethod "${coreOrigin}/api/v1/me/posts/${lostPostId}/match-suggestions" `
  -Headers @{ Authorization = "Bearer $ownerToken" }
```

Kết quả gồm `items`, mỗi mục có `candidatePostId`, `score`, `title`, `description`, `areaId` và `occurredAt`. Kết quả rỗng nghĩa là không còn ứng viên phù hợp sau khi áp dụng ngưỡng và quyền đọc. [Hợp đồng HTTP](../api/core/v1/paths/ai.yaml)
