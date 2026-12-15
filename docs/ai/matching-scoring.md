# Matching Lost & Found

Matching xếp hạng các bài Found có khả năng liên quan đến một bài Lost. Repo có hai chiến lược. `semantic` dùng SigLIP 2 cho đồ vật thông thường rồi kết hợp với vị trí và thời gian ở Core. `document_fuzzy` đối chiếu các trường định danh cho giấy tờ. Hai chiến lược dùng thang điểm riêng. [Route matching](../../apps/core/src/modules/matching/routes.ts)

## Tính năng và luồng xử lý

1. Worker semantic nhận sự kiện đăng bài Lost hoặc Found. Với mỗi bài Lost còn hạn, Core lấy tối đa 200 bài Found đang mở, hiển thị và có ít nhất một ảnh đã xuất bản, ưu tiên bài cùng danh mục cụ thể trước khi xét thứ tự đăng gần nhất. Tập ứng viên bỏ qua bài của chính chủ Lost, bài chủ Lost đã ẩn, bài đã có claim ở trạng thái `pending`, `approved` hoặc `rejected` của họ, và các danh mục giấy tờ.
2. Core che thông tin nhạy cảm rồi gửi **tiêu đề, mô tả và ảnh đại diện** đến `POST /rank` nội bộ. Core dùng ảnh đã xử lý đầu tiên đọc được của mỗi bài và chuyển thành WebP tối đa 224 px mỗi cạnh. Lost có thể thiếu ảnh. Nếu Core không đọc được ảnh ở cả hai phía, worker bỏ qua cặp. Với Found, Core ưu tiên ghi chú riêng, rồi dùng mô tả công khai. Nếu mô tả rỗng, Core dùng tiêu đề. Tọa độ và thời gian dùng để tính điểm ở Core.
3. Worker gộp điểm thành phần, áp dụng `LF_MATCHING_MIN_SCORE` (mặc định `0.90`), xếp theo điểm giảm dần rồi theo ID khi hòa, và xét tối đa 5 ứng viên cho mỗi lượt. Worker kiểm tra lại trạng thái bài và dữ liệu đã dùng. Sự kiện Lost có thể tạo thông báo cho các ứng viên đạt điều kiện. Sự kiện Found chỉ tạo thông báo cho bài Found kích hoạt sự kiện nếu bài đó nằm trong nhóm đã chọn.
4. App đọc `GET /api/v1/me/posts/{postId}/match-suggestions` bằng phiên của chủ bài Lost. Ở chế độ `semantic`, API đọc tối đa 10 bài còn đủ điều kiện từ các thông báo đã tạo, theo thời điểm thông báo mới nhất. Mỗi mục gồm `postId` và `title`. Thứ hạng theo điểm dùng trong worker, còn thứ tự hiển thị dùng thời điểm thông báo.

[Điều kiện ứng viên](../../apps/core/src/modules/matching/suggestion-posts.ts) · [Chọn ứng viên và xếp hạng](../../apps/core/src/modules/matching/semantic-suggestions.ts) · [Worker](../../apps/core/src/modules/matching/semantic-worker.ts) · [Hợp đồng API](../api/core/v1/components/schemas/MatchSuggestions.yaml)

## Công thức điểm cho đồ vật thông thường

### Tiêu đề, mô tả và ảnh

SigLIP 2 dùng checkpoint `google/siglip2-base-patch16-224` và adapter LoRA theo cấu hình dịch vụ. Matcher mã hóa tiêu đề và mô tả riêng bằng text encoder, giới hạn mỗi chuỗi ở 64 token. Tiền xử lý chuẩn hóa Unicode và khoảng trắng, ưu tiên chi tiết đồ vật trước bối cảnh và giữ dấu tiếng Việt. Vision encoder mã hóa từng ảnh. Các embedding được chuẩn hóa L2, nên cosine giữa hai embedding là tích vô hướng và nằm trong `[-1, 1]`.

| Thành phần | Cách tính |
|---|---|
| `titleScore` | Cosine giữa hai embedding tiêu đề. |
| `textScore` | Cosine giữa hai embedding mô tả. |
| `T`, điểm văn bản | `(2 × titleScore + textScore) / 3`. Nếu thiếu điểm tiêu đề, Core dùng điểm mô tả. |
| `imagePairScore` | Cosine giữa hai embedding ảnh, khi đọc được cả hai ảnh. |
| `crossModalScore` | So mô tả Lost với ảnh Found, ảnh Lost với mô tả Found, hoặc lấy trung bình hai cosine nếu dùng được cả hai chiều. |

Với `c` là cosine ảnh–mô tả thô hoặc trung bình hai chiều, SigLIP 2 dùng tham số `logit_scale` và `logit_bias` từ checkpoint để ánh xạ điểm chéo về `[-1, 1]`.

```text
logit = exp(logit_scale) × c + logit_bias
crossModalScore = tanh(logit / 2)
```

Giá trị này dùng để xếp hạng. Ví dụ, điểm tổng hợp `0.90` không biểu thị xác suất 90% hai bài nói về cùng đồ vật. [Tiền xử lý](../../notebooks/siglip2_data.py) · [Mã suy luận](../../notebooks/siglip2_matching.py)

### Điểm địa điểm và thời gian

**Địa điểm (`G`).** Tính khoảng cách Haversine `d` từ tâm vị trí Lost đến điểm Found trên tọa độ WGS84. Dùng bán kính `R` của bài Lost làm đơn vị so sánh.

| Khoảng cách | `G` |
|---|---:|
| `d ≤ R` | `1` |
| `R < d ≤ 2R` | `0` |
| `2R < d ≤ 3R` | `-0.5` |
| `d > 3R` | `-1` |

**Thời gian (`H`).** Đặt `t₀` và `t₁` là đầu và cuối khoảng xảy ra sự kiện Lost, còn `tF` là thời điểm Found. Nếu Lost chỉ có một mốc thì lấy `t₁ = t₀`. Các hiệu dưới đây tính theo giờ.

```text
gapHours = max(t₀ − tF, tF − t₁, 0)
H = 2 / (1 + gapHours / 24) − 1
```

Found xảy ra trong khoảng Lost đạt `H = 1`. Nếu cách đầu mút gần nhất 24 giờ thì `H = 0`. [Khoảng cách địa lý](../../packages/post-rules/campus-geo.ts) · [Điểm ngữ cảnh](../../apps/core/src/modules/matching/matching-context.ts)

### Trọng số động và điểm cuối

Core chọn bộ trọng số cho từng cặp Lost–Found. Điểm chéo từ `-0.95` trở xuống làm Core chuyển sang bộ trọng số ưu tiên văn bản, kể cả khi hai ảnh có cosine cao. Quy tắc này giảm ảnh hưởng của ảnh minh họa có thể được dùng lại ở nhiều bài. Ngưỡng thông báo `0.90` mặc định áp dụng sau khi đã tính điểm cuối.

| Tình trạng ảnh | Điểm ảnh `V` | Ảnh `wV` | Văn bản `wT` | Địa điểm `wG` | Thời gian `wH` |
|---|---|---:|---:|---:|---:|
| Hai ảnh có `imagePairScore ≥ 0.70` và điểm chéo vắng mặt hoặc lớn hơn `-0.95` | `imagePairScore` | 45% | 20% | 20% | 15% |
| Có ảnh một phía | `crossModalScore` | 5% | 60% | 20% | 15% |
| Có hai ảnh và cặp cần ưu tiên văn bản | `(crossModalScore + 1) / 2` | 5% | 60% | 20% | 15% |
| Thiếu tín hiệu ảnh | Bỏ qua cặp | — | — | — | — |

Khi đủ dữ liệu ngữ cảnh, các trọng số trong mỗi dòng cộng thành 100%. Khi thiếu tọa độ hoặc bán kính, bỏ hạng địa điểm ở cả tử và mẫu. Hàm cũng có đường xử lý chỉ dùng nội dung nếu thiếu bản ghi ngữ cảnh của một bài. Kết quả cuối được giữ trong thang `[-1, 1]`.

```text
score = (wV × V + wT × T + wG × G + wH × H) / tổng trọng số dùng được
```

Ví dụ, `titleScore = 0.90`, `textScore = 0.72` cho `T = 0.84`. Nếu hai ảnh có cosine `0.96` và bài Found đúng vùng, đúng khoảng thời gian, điểm cuối bằng `0.45 × 0.96 + 0.20 × 0.84 + 0.20 × 1 + 0.15 × 1 = 0.950`. Nếu cùng bài Found nằm ngoài khoảng thời gian 24 giờ thì điểm còn `0.800`. [Công thức trong Core](../../apps/core/src/modules/matching/matching-context.ts)

## Điểm cho giấy tờ

`document_fuzzy` đối chiếu các hồ sơ có trường dữ liệu đã chuẩn hóa và loại giấy tờ tương thích. RapidFuzz đo độ gần cho tên người giữ, tên trường và đơn vị cấp. Các trường còn lại dùng so khớp chính xác sau chuẩn hóa. Nếu cả hai hồ sơ đã có ngày sinh đầy đủ, phép so bỏ qua năm sinh riêng để tránh tính hai lần cùng thông tin.

| Trường | Trọng số |
|---|---:|
| Số giấy tờ | 8 |
| Tên người giữ, ngày sinh | 5 mỗi trường |
| Tên trường, mã lớp | 3 mỗi trường |
| Năm sinh, niên khóa, đơn vị cấp | 2 mỗi trường |

Điểm cơ sở là `100 × tổng(trọng số × độ tương đồng) / tổng trọng số của các trường có dữ liệu ở cả hai phía`. Bộ quy tắc loại các cặp không có đủ bằng chứng tên hoặc số giấy tờ, hoặc có xung đột mạnh ở các trường định danh khi cả hai hồ sơ đều xác định. Hồ sơ không chắc chắn hoặc có mâu thuẫn nội bộ bị trừ 15 điểm và hạ mức bằng chứng xuống `weak`. Có trường xung đột thì trừ thêm 25 điểm. Điểm tối thiểu là `0`, làm tròn hai chữ số thập phân. Kết quả dùng mức bằng chứng `strong`, `moderate`, `weak` trước, rồi xếp theo điểm và ID. [Công thức giấy tờ](../../apps/matching-service/matching_service/scoring.py) · [Truy vấn kết quả](../../apps/core/src/modules/matching/document-suggestions.ts)

## Phương pháp đo chất lượng matching

Đánh giá mỗi bài Lost trên cùng một tập ứng viên Found. Dùng ID trong `expected.relevant_found_report_ids` làm nhãn đúng và ghi checkpoint, bộ trọng số, cấu hình ngưỡng, tập ứng viên cùng phiên bản mã. Tính chỉ số xếp hạng từ danh sách đủ dài **trước khi lọc theo ngưỡng thông báo**. Đo hành vi sau ngưỡng bằng một bảng riêng.

| Phép đo | Cách tính và cách đọc |
|---|---|
| **Hit@1, Hit@5, Hit@10** | Tỷ lệ truy vấn có đáp án tìm được ít nhất một bài đúng trong top `K`. Với đúng một bài liên quan trên mỗi truy vấn, Hit@K bằng Recall@K. |
| **Recall@K** | Với mỗi truy vấn có đáp án, lấy số bài đúng trong top `K` chia tổng số bài đúng của truy vấn, rồi lấy trung bình. Với hai bài đúng mà top 10 chỉ có một bài, Hit@10 bằng `1` và Recall@10 bằng `0.5`. |
| **MRR** | Trung bình `1 / hạng của bài đúng đầu tiên` trên các truy vấn có đáp án. Một truy vấn có đáp án nhưng danh sách xếp hạng không tìm được bài đúng góp `0`. |
| **So sánh với bài gây nhiễu** | Ghi hạng từng bài đúng và hạng bài gây nhiễu. Báo tỷ lệ truy vấn mà cả hai bài đúng xếp trên bài gây nhiễu được chỉ định. |
| **Precision thông báo** | Số thông báo đúng chia tổng thông báo được tạo sau ngưỡng và kiểm tra điều kiện nghiệp vụ. Ghi rõ mẫu số, đơn vị đếm là một cặp Lost–Found. |
| **Tỷ lệ truy vấn không có đáp án bị gợi ý sai** | Số truy vấn `has_match: false` phát sinh ít nhất một thông báo chia tổng số truy vấn `has_match: false`. Tách chỉ số này khỏi Recall và MRR. |

File JSONL kiểm thử cục bộ có **10 truy vấn Lost** với 7 ca có đáp án, 3 ca không có đáp án và 23 bài Found khác nhau trong tập ứng viên rút gọn. Có thể chạy cùng dữ liệu theo lượt chỉ văn bản và lượt có ảnh Found để so ảnh hưởng của khớp chéo. Các trường gốc `location` và `time` là nhãn tổng hợp. Mỗi dòng còn có `score_fixture` với ảnh, tọa độ, bán kính và mốc giờ tổng hợp, điểm thành phần SigLIP 2 giả lập, điểm cuối và thứ hạng kỳ vọng để kiểm công thức Core. Khi chọn lại trọng số hoặc ngưỡng, dùng tập validation để chọn và giữ tập test riêng để báo cáo. File này mô tả phương pháp, chưa ghi nhận kết quả thực nghiệm. [Dữ liệu 10 ca](../../notebooks/lost_found_10_test_cases.jsonl) · [Kịch bản kiểm thử](matching-test-cases.md)
