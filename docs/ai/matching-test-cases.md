# Kiểm thử xếp hạng Lost → Found

Dữ liệu đầu vào nằm trong [lost_found_10_test_cases.jsonl](../../notebooks/lost_found_10_test_cases.jsonl). Mỗi dòng có một bài Lost, các bài Found liên quan theo nhãn và một bài Found gây nhiễu. Dùng `report_id` để đối chiếu kết quả với `expected.relevant_found_report_ids`.

Worker nền chấm điểm matching. Khi cosine ảnh đạt ngưỡng và điểm chéo vắng mặt hoặc lớn hơn `-0.95`, tỷ lệ ảnh, văn bản, địa điểm và thời gian là 35/30/20/15. Khi dùng điểm ảnh–mô tả, tỷ lệ lần lượt là 5/60/20/15. Cặp thiếu ảnh đọc được ở cả hai phía bị bỏ qua. Worker áp dụng ngưỡng thông báo, còn API đọc tối đa 10 bài từ thông báo đã tạo. [Worker](../../apps/core/src/modules/matching/semantic-worker.ts) · [Điểm ngữ cảnh](../../apps/core/src/modules/matching/matching-context.ts) · [API](../../apps/core/src/modules/matching/routes.ts)

## 10 ca kiểm thử từ JSONL

Với TC01–TC07, mục tiêu là có ít nhất một bài đúng ở hạng 1, cả hai bài đúng nằm trong top 10 và cả hai xếp trên bài gây nhiễu của ca. Ghi lại từng tiêu chí riêng để thấy ca nào vẫn tìm được đồ nhưng xếp hạng chưa tốt. Hai bài đúng có thể đổi thứ tự.

| Ca | Bài Lost | Bài Found đúng | Bài gây nhiễu | Điều cần kiểm tra |
|---|---|---|---|---|
| TC01 | `lost_test_00001` | `found_test_00001`, `found_test_00002` | `found_test_00043` | Mũ len đen chóp mềm, vành lông. Mũ lưỡi trai đen Starter sai kiểu dù cùng loại và màu. Một bài đúng thiếu nhãn vị trí. |
| TC02 | `lost_test_00005` | `found_test_00003`, `found_test_00004` | `found_test_00021` | Củ sạc trắng hai cổng USB-C xếp dọc. Bài Lost có `2h` và `ib`, một bài đúng bỏ dấu. Củ sạc đen có thêm USB-A là bài sai. |
| TC03 | `lost_test_00008` | `found_test_00005`, `found_test_00006` | `found_test_00167` | Lost gõ không dấu. Tai nghe hồng có dây liền và đệm sáng xếp trên tai nghe đen. Một bài đúng thiếu nhãn thời gian. |
| TC04 | `lost_test_00014` | `found_test_00007`, `found_test_00008` | `found_test_00037` | `BT` tương ứng Bluetooth. Đồng hồ trùng bối cảnh cổng trường và buổi trưa vẫn xếp dưới tai nghe có móc nhỏ và dây nối. |
| TC05 | `lost_test_00018` | `found_test_00009`, `found_test_00010` | `found_test_00085` | Lost thiếu địa điểm và thời gian. `Ô` và `dù` đều khớp đồ gấp đen cán ngắn, có dây đeo cổ tay. Ô đen khác kiểu xếp sau. |
| TC06 | `lost_test_00024` | `found_test_00013`, `found_test_00014` | `found_test_00170` | Mô tả nhiễu có `giầy`, `ktx`, `9h`. Giày trắng buộc dây có viền đế tương phản xếp trên laptop cùng khu ký túc xá. |
| TC07 | `lost_test_00033` | `found_test_00019`, `found_test_00020` | `found_test_00133` | `Banh rổ` và `bóng rổ` cùng chỉ quả bóng cam có chữ Solimo. Bóng đá cùng vị trí hội thảo xếp sau. |
| TC08 | `lost_test_00011` | Không có | `found_test_00139` | Ba lô trẻ em xanh đậm có họa tiết khác ba lô đen vải trơn ở cùng khu tự học. |
| TC09 | `lost_test_00041` | Không có | `found_test_00026` | Ví dài xanh rêu khác ví dài màu be dù trùng mốc 9 giờ. |
| TC10 | `lost_test_00044` | Không có | `found_test_00021` | Củ sạc đen một cổng USB-C có đèn báo nhỏ khác củ sạc đen nhiều cổng USB-C và USB-A. |

Với TC08–TC10, `has_match: false` nghĩa là dữ liệu không có bài Found đúng. Lệnh CLI bên dưới xếp hạng toàn bộ ứng viên, nên có thể trả bài gây nhiễu. Ghi bài đứng đầu, điểm và hạng của bài gây nhiễu để phân tích ca không có đáp án. Không tính Recall@10 cho ba ca này. Trên app, danh sách phụ thuộc vào các thông báo mà worker tạo.

## Kiểm thử điểm tổng hợp bằng `score_fixture`

Mỗi dòng JSONL có một `score_fixture` độc lập với tập ứng viên chung. Fixture thêm ảnh theo từng kịch bản, tọa độ, bán kính Lost và mốc giờ ISO 8601 theo múi giờ `+07:00`. `mocked_siglip_scores` là điểm thành phần cố định để kiểm thử công thức Core. `expected.score` và `expected_score_order` là giá trị kỳ vọng từ các đầu vào cố định này. Dùng ảnh và mô tả để chạy SigLIP 2 thật sẽ cho bộ điểm thành phần riêng.

| Ca | Tín hiệu hoặc điều kiện được kiểm tra |
|---|---|
| TC01 | Hai ảnh khớp dùng 35% ảnh. Ảnh khớp yếu có điểm chéo dùng 5% ảnh và 60% văn bản. |
| TC02 | Lost không có ảnh. So mô tả Lost với ảnh Found. Một bài Found nằm đúng cuối khoảng. |
| TC03 | Found không có ảnh trong fixture. So ảnh Lost với mô tả Found. Bài đúng vượt ngưỡng gợi ý, bài gây nhiễu có điểm chéo âm mạnh bị lọc. |
| TC04 | Ứng viên gây nhiễu trùng ảnh minh họa có cosine ảnh bằng 1 và điểm chéo dưới `-0.95`. Kiểm tra ứng viên này xếp sau bài đúng và bị lọc ở ngưỡng gợi ý. |
| TC05 | Lost thiếu ảnh và tọa độ. Dùng ảnh Found để khớp chéo, bỏ trọng số địa điểm rồi chuẩn hóa lại. |
| TC06 | Cố định các điểm mô hình và vị trí. Found đúng cuối khoảng xếp trên Found muộn hơn 24 giờ. |
| TC07 | Cố định điểm mô hình và giờ. Found trong bán kính xếp trên Found cách tâm từ hai đến ba lần bán kính. |
| TC08 | Lost không tải ảnh và ảnh Found không đọc được. Cặp bị loại trước khi tạo điểm. |
| TC09 | Không có đáp án đúng, có ảnh Found và thiếu tọa độ Lost. |
| TC10 | Không có đáp án đúng. Điểm ảnh–ảnh đúng `0.70` dùng bộ trọng số ảnh–ảnh. Lost chỉ có một mốc giờ và Found nằm ngoài ba lần bán kính. |

Chạy từ gốc repo với dependencies Core đã cài. Lệnh dùng trực tiếp hàm `contextualScore` sau khi build. Các điểm được so với sai số tối đa `0.000001` và thứ hạng được đối chiếu theo từng fixture.

```powershell
npm.cmd --prefix apps/core run build
if ($LASTEXITCODE -ne 0) { throw 'Build Core thất bại.' }

@'
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { contextualScore } from './apps/core/dist/modules/matching/matching-context.js';

const cases = readFileSync('notebooks/lost_found_10_test_cases.jsonl', 'utf8')
  .split(/\r?\n/).filter(line => line.trim()).map(JSON.parse);

function context({ latitude, longitude, radiusM, occurredAt, occurredUntil }) {
  return { latitude, longitude, radius: radiusM, occurredAt: new Date(occurredAt),
    occurredUntil: occurredUntil === null ? null : new Date(occurredUntil), photoKeys: [] };
}

const report = [];
for (const testCase of cases) {
  const fixture = testCase.score_fixture;
  const ranked = fixture.candidates.flatMap(candidate => {
    const actual = contextualScore(candidate.mocked_siglip_scores, context(fixture.query), context(candidate));
    if (candidate.expected.score === null) {
      assert.equal(actual, undefined, `${testCase.test_case_id} ${candidate.report_id} should be excluded`);
      report.push({ case: testCase.test_case_id, candidate: candidate.report_id, mode: candidate.expected.mode });
      return [];
    }
    assert.ok(Math.abs(actual - candidate.expected.score) <= 1e-6,
      `\${testCase.test_case_id} \${candidate.report_id}: expected \${candidate.expected.score}, got \${actual}`);
    return [{ candidate: candidate.report_id, mode: candidate.expected.mode, expected: candidate.expected.score, actual }];
  }).sort((left, right) => right.actual - left.actual || left.candidate.localeCompare(right.candidate));
  assert.deepEqual(ranked.map(item => item.candidate), fixture.expected_score_order, testCase.test_case_id);
  report.push(...ranked.map(item => ({ case: testCase.test_case_id, ...item })));
}
console.table(report);
'@ | node --input-type=module -
if ($LASTEXITCODE -ne 0) { throw 'Kiểm thử điểm matching thất bại.' }
```

## Chạy thủ công bằng PowerShell

Chạy từ gốc repo. Đoạn lệnh tạo một tập ứng viên chung gồm 23 bài Found sau khi bỏ trùng theo `report_id`. Matcher chấm cả tập để vẫn đo được hạng của bài gây nhiễu ngoài top 10. Đặt `$includeImages = $true` và kiểm tra `$imageRoot` nếu muốn chạy lượt thứ hai với ảnh Found. Các bài Lost trong file đều có `images: []`, nên lượt đó kiểm tra ảnh–mô tả khi có ảnh Found.

```powershell
$source = 'notebooks/lost_found_10_test_cases.jsonl'
$includeImages = $false
$imageRoot = '.local/siglip2/data'
$modelPath = 'D:\Models\siglip2-base-patch16-224'
$adapterPath = '.local/siglip2/runs/run1_image_text/best_checkpoint'
$casePath = Join-Path $env:TEMP ('matching-cases-' + [guid]::NewGuid() + '.json')

$cases = @(Get-Content -LiteralPath $source -Encoding UTF8 |
  Where-Object { $_.Trim() } | ForEach-Object { ConvertFrom-Json -InputObject $_ })
$galleryById = [ordered]@{}
foreach ($case in $cases) {
  foreach ($post in (@($case.positive_examples) + @($case.negative_example))) {
    if ($galleryById.Contains($post.report_id)) { continue }
    $candidate = @{ postId = $post.report_id; title = $post.title; description = $post.description }
    if ($includeImages -and $post.images.Count -gt 0) {
      $candidate.imagePath = (Resolve-Path -LiteralPath (Join-Path $imageRoot $post.images[0]) -ErrorAction Stop).Path
    }
    $galleryById[$post.report_id] = $candidate
  }
}
$gallery = @($galleryById.Values)

try {
  $report = foreach ($case in $cases) {
    @{
      query = @{ title = $case.query.title; description = $case.query.description }
      candidates = $gallery
    } | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $casePath -Encoding UTF8

    $result = & .\notebooks\.venv\Scripts\python.exe .\notebooks\siglip2_matching.py `
      --model-path $modelPath --adapter-path $adapterPath --input $casePath `
      --device cpu --limit $gallery.Count
    if ($LASTEXITCODE -ne 0) { throw "Matcher lỗi ở $($case.test_case_id)." }

    $items = @((($result -join "`n") | ConvertFrom-Json).items)
    $rankedIds = [string[]]@($items | ForEach-Object { $_.candidatePostId })
    $expected = @($case.expected.relevant_found_report_ids)
    $positiveRanks = @($expected | ForEach-Object { [array]::IndexOf($rankedIds, [string]$_) + 1 })
    $negativeRank = [array]::IndexOf($rankedIds, [string]$case.negative_example.report_id) + 1
    $bothInTop10 = $null
    $aboveNegative = $null
    if ($case.expected.has_match) {
      $bothInTop10 = @($positiveRanks | Where-Object { $_ -ge 1 -and $_ -le 10 }).Count -eq $expected.Count
      $aboveNegative = $negativeRank -gt 0 -and @($positiveRanks | Where-Object { $_ -ge 1 -and $_ -lt $negativeRank }).Count -eq $expected.Count
    }
    [pscustomobject]@{
      Case = $case.test_case_id
      HasMatch = $case.expected.has_match
      Top1 = $items[0].candidatePostId
      Top1Score = [Math]::Round($items[0].score, 4)
      Top1Relevant = if ($case.expected.has_match) { $expected -contains $items[0].candidatePostId } else { $null }
      PositiveRanks = $positiveRanks -join ', '
      NegativeRank = $negativeRank
      BothInTop10 = $bothInTop10
      BothAboveNegative = $aboveNegative
    }
  }
  $report | Format-Table -AutoSize
} finally {
  if (Test-Path -LiteralPath $casePath) { Remove-Item -LiteralPath $casePath }
}
```

Result:
```sh
Case HasMatch Top1             Top1Score Top1Relevant PositiveRanks NegativeRank BothInTop10 BothAboveNegative
---- -------- ----             --------- ------------ ------------- ------------ ----------- -----------------
TC01     True found_test_00001    0.9552         True 1, 2                     3        True              True
TC02     True found_test_00003    0.9834         True 1, 3                     2        True             False
TC03     True found_test_00006    0.9764         True 3, 1                     2        True             False
TC04     True found_test_00007    0.9794         True 1, 2                     9        True              True
TC05     True found_test_00010    0.9552         True 2, 1                     5        True              True
TC06     True found_test_00013    0.9008         True 1, 2                    15        True              True
TC07     True found_test_00019    0.9350         True 1, 2                    13        True              True
TC08    False found_test_00026    0.7653                                       7
TC09    False found_test_00026    0.8138                                       1
TC10    False found_test_00021    0.9367                                       1
```

Lượt này đo xếp hạng SigLIP2 trên tập ứng viên rút từ 10 ca. Tiêu đề được bổ sung cho bộ kiểm thử. Hai trường gốc `location` và `time` vẫn là nhãn tổng hợp, ví dụ `study` và `noon_12`. Tọa độ và mốc giờ dùng để kiểm công thức nằm trong `score_fixture`.

Lệnh mẫu dùng Run 1 trong workspace. Để đối chiếu với một backend cụ thể, đặt `$adapterPath` và `$modelPath` theo checkpoint mà backend đó dùng và ghi tên checkpoint cùng kết quả. [Cấu hình demo Run 2](../../infra/demo/README.md)

### Kết quả chạy kiểm thử với lost-test-0001 với các bài đăng khác trên tập thử nghiệm
```powershell
npm.cmd run test:matching -- --lost lost_test_00001 --fixture-gallery --top 23
```
![Kết quả gallery với bộ trọng số trước khi cập nhật TC03 và TC04](image.png)

```PowerShell
npm.cmd run test:matching -- --live
```

![Kết quả kiểm thử trước khi cập nhật TC03 và TC04](image-1.png)
`title`, `description` và `imagePair` là cosine similarity trực tiếp giữa các embedding đã chuẩn hóa của SigLIP 2.\

crossModal = tanh((exp(logit_scale) × cosine + logit_bias) / 2)\

`actual` là điểm tổng hợp có trọng số. Trong lượt --live, điểm địa điểm dựa trên khoảng cách và bán kính tìm kiếm, còn điểm thời gian dựa trên độ lệch so với khoảng thời gian mất.

### Kết quả chạy kiểm thử ghép thêm thời gian, địa điểm
![alt text](image-2.png)
Core dùng 60% văn bản, 5% khớp chéo, 20% địa điểm và 15% thời gian khi tín hiệu ảnh yếu. Hai ảnh có cosine cao vẫn chuyển sang bộ trọng số này nếu điểm khớp chéo từ −0,95 trở xuống. Khi chỉ một phía có ảnh, Core giữ điểm khớp chéo âm để bài gây nhiễu như TC03 vẫn bị lọc.