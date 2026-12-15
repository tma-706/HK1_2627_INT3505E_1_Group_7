# Fine-tuning SigLIP 2 cho Lost & Found

## Kiến trúc và huấn luyện

Dự án dùng checkpoint `google/siglip2-base-patch16-224`. Vision Encoder xử lý ảnh 224 × 224, còn Text Encoder xử lý tiêu đề và mô tả. Hai encoder đưa dữ liệu vào cùng không gian embedding 768 chiều. Các vector được chuẩn hóa L2 trước khi so sánh.

Toàn bộ trọng số gốc được giữ cố định. LoRA chỉ cập nhật adapter ở `q_proj` và `v_proj` của hai block cuối Text Encoder, với rank 8, alpha 16 và dropout 0,05. Tổng cộng có **49.152 tham số huấn luyện**, khoảng **0,0131%** mô hình.

| Giai đoạn | Mục tiêu |
|---|---|
| Baseline | Đo chất lượng của checkpoint gốc. |
| Run 1 | Học liên kết ảnh–mô tả và giữ embedding văn bản gần mô hình gốc. |
| Run 2 | Huấn luyện từ adapter khởi tạo với bốn loss bên dưới. |

```text
L = L_image_text + 0.15 × L_retrieval + 0.25 × L_noise + 0.10 × L_preserve
```

`L_image_text` dùng sigmoid loss để học cặp ảnh–mô tả. `L_retrieval` học xếp bài Found đúng lên trên bài gây nhiễu. `L_noise` kéo embedding của câu viết tắt, không dấu hoặc sai chính tả về gần câu gốc. `L_preserve` hạn chế lệch khỏi embedding của mô hình gốc. Run 2 chọn checkpoint dựa trên Recall@5 và MRR của tập validation, đồng thời theo dõi khả năng truy xuất ảnh từ văn bản sạch và nhiễu. [Hướng dẫn fine-tuning](handout-finetune-siglip2-lost-and-found.md)

## Cách tính điểm ghép cặp

SigLIP 2 chấm ảnh và văn bản cho các bài báo đồ vật thông thường. Core bổ sung điểm địa điểm và thời gian, sau đó áp dụng ngưỡng gợi ý mặc định **0,90** lên điểm tổng hợp.

| Thành phần | Cách tính |
|---|---|
| Văn bản `T` | Tính cosine riêng giữa hai tiêu đề và giữa hai mô tả. Lấy `T = (2 × cosine tiêu đề + cosine mô tả) / 3`. |
| Ảnh–ảnh | Tính cosine giữa hai ảnh nếu đọc được cả hai. |
| Khớp chéo `C` | So mô tả Lost với ảnh Found và ảnh Lost với mô tả Found ở các chiều có dữ liệu. Nếu có cả hai chiều, lấy trung bình cosine. Với cosine thu được là `c`, tính `C = tanh((exp(logit_scale) × c + logit_bias) / 2)`. |
| Địa điểm `G` | Dùng khoảng cách `d` từ tâm khu vực Lost đến điểm Found và bán kính Lost `R`. Điểm là `1` khi `d ≤ R`, `0` khi `R < d ≤ 2R`, `−0,5` khi `2R < d ≤ 3R` và `−1` khi `d > 3R`. |
| Thời gian `H` | Dùng số giờ `gap` từ mốc Found tới khoảng thời gian Lost. Điểm là `2 / (1 + gap / 24) − 1`. Found nằm trong khoảng thì đạt `1`, còn cách đầu mút gần nhất 24 giờ thì đạt `0`. |

| Tín hiệu ảnh | Điểm ảnh | Ảnh | Văn bản | Địa điểm | Thời gian |
|---|---|---:|---:|---:|---:|
| Cosine ảnh–ảnh từ `0,70`, điểm chéo vắng mặt hoặc lớn hơn `−0,95` | Cosine ảnh–ảnh | 45% | 20% | 20% | 15% |
| Chỉ một phía có ảnh | `C` | 5% | 60% | 20% | 15% |
| Hai phía có ảnh, cosine dưới `0,70` hoặc điểm chéo từ `−0,95` trở xuống | `(C + 1) / 2` | 5% | 60% | 20% | 15% |

Điểm tổng là trung bình có trọng số của các thành phần dùng được. Khi thiếu tọa độ hoặc bán kính, Core bỏ phần địa điểm và chia lại theo tổng trọng số còn lại. Cặp thiếu tín hiệu ảnh ở cả hai phía bị loại. Việc giảm trọng số ảnh khi điểm chéo rất thấp giúp hạn chế gợi ý sai do nhiều bài dùng chung ảnh minh họa.

Ví dụ, hai ảnh có cosine `0,96` và dùng bộ trọng số 45/20/20/15. Nếu điểm văn bản là `0,84`, địa điểm và thời gian đều đạt `1`, điểm tổng là **0,950**. Khi mốc Found cách khoảng Lost 24 giờ, chỉ riêng điểm thời gian giảm từ `1` xuống `0` cũng làm điểm tổng còn **0,800**. [Công thức trong Core](../../apps/core/src/modules/matching/matching-context.ts) · [Mã suy luận SigLIP 2](../../notebooks/siglip2_matching.py) · [Các ca kiểm thử](matching-test-cases.md)

## Kết quả chạy

Ảnh chụp kết quả khi trọng số ảnh–ảnh còn ở mức 45%. 

![Bảng điểm với trọng số ảnh–ảnh 35%](image-1.png)
