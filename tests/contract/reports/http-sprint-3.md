# Báo cáo functional contract · cập nhật Sprint 3 ngày 15/12/2026

Baseline: `b5cef53`, nhánh làm việc `test-functional-contract-sprint3`. Các kết quả dưới đây là kiểm thử local; trạng thái GitHub Actions cần đọc từ run/artifact của đúng commit, không suy ra từ local.

## Kết quả local

| Kiểm tra | Kết quả |
| --- | --- |
| Redocly bundle + Spectral `spectral:oas`, fail cả warning | PASS, không error/warning |
| Functional HTTPS: operation có phản hồi thành công hợp lệ | 68/68 |
| Lượt kiểm HTTP, gồm polling | 536 |
| Cặp operation–status được xác thực | 206/399 |
| Nhóm/kịch bản thất bại | 0 |
| Document HTTP/ASGI: parser và RapidFuzz thật, OCR tổng hợp | 19/19 |
| SigLIP2 HTTP handler, inference cố định, không GPU | 9/9 |
| Cleanup đúng stack test | PASS, exit 0 |

Evidence local: `.local/contract/http/lf-contract-e1ecf8c94672/summary.json`, `summary.md`, `infrastructure.json`. Số lượt gọi phụ thuộc polling; không gọi số lượt HTTP là số kịch bản độc lập. Phủ mọi operation thành công không đồng nghĩa phủ toàn bộ mã phản hồi.

## Các lỗi hợp đồng đã xử lý

- Ví dụ `getReturnRequest` thiếu trường bắt buộc `viewerItemRole`.
- Operation danh mục thiếu description và dùng tag chưa khai báo toàn cục; component `ReturnRequest` không được tham chiếu đã bỏ khỏi danh sách component OpenAPI, không xóa file schema.
- `renewLostSearch` khi bài đóng trả 409 có Problem JSON nhưng OpenAPI chỉ mô tả response rỗng: dùng response `conflict` chuẩn.
- JSON hỏng ở `createDraftPhotoUpload`, `dismissFoundPost`, `restoreFoundPost` trả đúng 400 nhưng thiếu `Cache-Control: no-store`. Hai module Core được đăng ký lại hook `registerSessionErrors`, giữ assertion header nguyên trạng.

Thay đổi ứng dụng chỉ là import/gọi hook lỗi chung trong `draft-images.ts` và `dismissal-routes.ts`. Không sửa DB/migration, logic matching, policy che ảnh hoặc tài khoản deployment.

## Phạm vi mới

- Lost có ảnh riêng tư: chủ đọc được bytes WebP; người khác bị che tài nguyên.
- Gia hạn Lost có tính gọi lặp, từ chối người khác và bài đóng.
- Người nhặt nhận được thông báo khi có claim; trao trả theo ba bước và endpoint xác nhận tương thích.
- Matching semantic qua worker: kết quả hợp lệ, lọc tác giả, ngưỡng, xóa/khôi phục; upstream lỗi, dữ liệu sai hoặc timeout không tạo gợi ý giả và job có retry.
- OCR nhiều ảnh/nhiều thẻ: giữ riêng region, approval bắt buộc, chặn publication khi blocked, retry có giới hạn và phục hồi khi được thử lại.
- Profile Found thiếu định danh: `insufficientData` có thể đi cùng HTTP 200; Lost hợp lệ vẫn nhận gợi ý rỗng. Không coi đây là điểm 0 hoặc lỗi HTTP. Đây là kiểm hợp đồng, chưa sửa hay xác minh dữ liệu Found trên Render.

## Giới hạn và CI

Core, worker, PostgreSQL/RLS, HTTPS và S3-compatible chạy thật trong project test dùng một lần. Email/Google certificate network và AI inference của lượt Core dùng fixture tổng hợp. Provider document dùng RapidFuzz/parser thật nhưng OCR được thay bằng pipeline tổng hợp; provider SigLIP2 dùng handler/normalizer thật và matcher cố định.

Không đánh giá chất lượng OCR/embedding, hiệu năng AI, dữ liệu nhóm, Render/Supabase hay UI APK thực tế. Không truy cập/reset job staging. Tunnel và hai service tự host thử trên máy đã dừng.

Workflow `.github/workflows/contract-lint.yml` chạy khi có PR vào hoặc push lên `staging/sprint-3`, và hỗ trợ chạy thủ công. Artifact chỉ gồm log lint/provider và summary/infrastructure đã giới hạn; không upload manifest, token, TLS private key hoặc mailbox test. Workflow security của nhóm giữ nguyên.

---

## Báo cáo lịch sử ngày 14/12 — giữ để đối chiếu

# Báo cáo functional HTTP contract · Sprint 3

Ngày kiểm tra: 14/12/2026. Baseline source: `c55d4f1`, nhánh `staging/sprint-3` cùng các sửa lỗi khai báo OpenAPI được ghi trong [báo cáo lint](lint-sprint-3.md).

## Kết quả sau sửa header

**PASS.** Sau khi bổ sung hook cho hai module Core, toàn bộ suite HTTP chạy lại đạt, gồm nguyên ba ca từng thất bại.

| Chỉ số | Trước sửa | Sau sửa |
| --- | --- | --- |
| Operation có ca HTTP thành công | 66/66 | **66/66** |
| Lượt gọi/kiểm phản hồi, gồm polling | 452 | **455** |
| Phản hồi fail contract | 3 | **0** |
| Cặp operation–status kiểm đạt | 194/388 | **199/388** |
| Ba ca JSON hỏng thiếu header | Fail | **Đều đạt HTTP 400 và `Cache-Control: no-store`** |
| Verdict suite | FAIL | **PASS, exit 0** |

Số lượt gọi khác nhau do polling; các test không bị xóa hoặc nới assertion. Sửa đổi backend chỉ nằm trong:

- `apps/core/src/modules/posts/draft-images.ts`: import và gọi `registerSessionErrors(app)` trong `registerDraftUploads`.
- `apps/core/src/modules/posts/dismissal-routes.ts`: import và gọi cùng helper trong `registerDismissalRoutes`.

Hai module đã được đăng ký trong scope riêng bằng `app.register` tại `api.ts`. Hook dùng chung đặt `no-store` từ `onRequest`, trước khi parser từ chối JSON hỏng, và dùng lại chính sách trả lỗi của các route riêng tư khác. Không thêm hook toàn ứng dụng, không sửa nghiệp vụ hoặc file database/migration.

Evidence sau sửa: `.local/contract/http/lf-contract-c3850f753830/summary.json`, `summary.md`, `infrastructure.json`. Container/network/volume của project test được dọn sau lượt chạy. Báo cáo trước sửa được giữ nguyên về số liệu trong phần dưới để đối chiếu.

## Kết quả trước sửa — giữ lại để đối chiếu

**Trước sửa, suite trả FAIL vì 3 phản hồi thiếu header bắt buộc. Không bỏ qua hoặc whitelist các lỗi này.**

| Chỉ số | Kết quả lượt local trước sửa |
| --- | --- |
| Operation có ít nhất một ca HTTP thành công hợp lệ | **66/66** |
| Lượt gọi/kiểm tra phản hồi HTTP, gồm các lần poll | **452**, trong đó 449 đạt và 3 fail |
| Cặp operation–HTTP status kiểm đạt đầy đủ hợp đồng | **194/388** cặp được OpenAPI khai báo |
| Cặp operation–status đã gọi nhưng fail header | 3 cặp HTTP `400` liệt kê dưới đây |
| SigLIP2 HTTP handler thật với matcher cố định | **9 test đạt** |
| Lint OpenAPI | Đạt, không có error/warning |
| Cleanup project test | Đạt, exit `0`, đã xóa container/network/volume test |

Số lượt HTTP phụ thuộc thời gian xử lý nền và có thể thay đổi giữa các lần chạy. Không coi 452 lượt gọi là 452 kịch bản độc lập. Độ phủ 66/66 operation **không có nghĩa** đã kiểm đủ 388 mã phản hồi hoặc mọi tổ hợp dữ liệu/đồng thời.

Evidence trước sửa nằm tại `.local/contract/http/lf-contract-dad3d55929d0/`: `summary.json`, `summary.md`, `infrastructure.json`. Các file này bị Git ignore. Workflow upload đúng các summary/infrastructure; không upload manifest, secret, TLS key, mailbox hoặc toàn bộ log thô.

## Ba lỗi đã phát hiện — đã xử lý trong lượt sau

| Operation | Request gây lỗi | Phản hồi quan sát | Yêu cầu OpenAPI |
| --- | --- | --- | --- |
| `createDraftPhotoUpload` | `POST /api/v1/post-drafts/{draftId}/uploads`, tài khoản hợp lệ, `Content-Type: application/json`, body JSON hỏng `{` | HTTP `400`, thiếu `Cache-Control` | Response `invalidRequest` yêu cầu `Cache-Control: no-store` |
| `dismissFoundPost` | `PUT /api/v1/me/dismissed-found-posts/{postId}`, tài khoản hợp lệ, body JSON hỏng | HTTP `400`, thiếu `Cache-Control` | Như trên |
| `restoreFoundPost` | `DELETE /api/v1/me/dismissed-found-posts/{postId}`, tài khoản hợp lệ, body JSON hỏng | HTTP `400`, thiếu `Cache-Control` | Như trên |

Trước sửa, mã HTTP đúng nhưng response chưa đạt toàn bộ hợp đồng. Đây không phải lỗi fixture, OCR hoặc model. JSON hỏng bị parser từ chối trước khi `sessionHandler` đặt header; hai nhóm route chưa đăng ký hook xử lý lỗi/phiên chung. Đã khắc phục bằng hook ở mục kết quả sau sửa. Bộ test giữ nguyên yêu cầu header.

Ở lượt phát hiện ban đầu, chưa sửa Core và suite cố ý fail đúng hợp đồng. Sau khi người phụ trách đồng ý sửa, đã thực hiện thay đổi nhỏ trong hai module Core nêu trên và chạy lại đạt. Không chỉnh database hoặc nghiệp vụ ứng dụng. Kết quả mới vẫn là local; chưa có lượt CI trên GitHub vì chưa commit/push.

## Các nhóm đã chạy

- Đăng ký/xác minh OTP, nhận biên nhận gửi mail, đăng nhập/phiên, hồ sơ/avatar và bytes WebP, đổi/reset mật khẩu, grant dùng một lần, session bị thu hồi, rate limit và tài khoản bị hạn chế.
- Google challenge → JWT → xác nhận tạo tài khoản → đăng nhập lại, sai audience và confirmation dùng lại. Dùng public key của test issuer; thư viện Google vẫn xác minh JWT thật.
- Lost/Found: CRUD nháp phù hợp, upload thật, hoàn tất upload gọi lặp, review/manual review văn bản, câu hỏi, publication, đọc công khai/riêng và kiểm tài khoản không sở hữu.
- Claim, duyệt claim, lịch sử, danh sách/chi tiết chat, gửi/đọc tin, hủy cặp gọi lặp, chặn gửi sau hủy, đồng ý trao trả hai phía, đóng/mở lại và xác nhận trao trả tương thích.
- Semantic matching: hai tác giả khác nhau, không lấy Found của chính tác giả Lost, tối đa 5 kết quả, ngưỡng điểm, xóa/hoàn tác gợi ý và loại khỏi feed theo người xem.
- AI upstream: `503`, JSON sai, ID ngoài tập ứng viên, ID trùng, điểm ngoài `[-1,1]` và timeout thật theo adapter. Đây là thử xử lý lỗi, không phải đo hiệu năng AI.
- Giấy tờ: Lost text-only với field tùy chọn, hai ảnh/mỗi ảnh hai vùng thẻ không bị gộp mất ID, không trả OCR gốc ra DTO, không được đăng khi chưa duyệt, job không khớp bị từ chối, blocked không được duyệt/đăng, giới hạn retry và phục hồi khi yêu cầu thử lại.
- Ma trận âm theo operation phù hợp: thiếu phiên, JSON hỏng, ID tài nguyên không tồn tại; mọi response vẫn được so với schema/header thay vì chỉ kiểm status.

## Cái gì chạy thật, cái gì chưa được chứng minh?

Core/Worker và migrations được build/chạy từ source hiện tại với PostgreSQL thật, RLS thật, S3-compatible có versioning và HTTPS gateway trong project dùng một lần. Không chạy vào DB staging/Supabase hoặc project demo.

Trong lượt Core, các adapter OCR/RapidFuzz/SigLIP2 gọi fixture HTTPS có bearer token và dữ liệu cố định; email gửi vào mailbox local; public key Google lấy từ issuer test. Không bypass session/quyền trong Core và không đưa fixture vào production.

Riêng `test_siglip_http.py` mở HTTP server bằng **handler production**, `read_request` và normalizer thật. Chỉ instance matcher và các import ML không dùng được thay thế. Chín ca gồm ready/route, token, response, candidates rỗng, input/ID sai, giới hạn body/candidate, inference exception và busy lock. Không tải weight, cài Torch hoặc dùng GPU.

Chưa chứng minh OCR/RapidFuzz/model inference thật, chất lượng gợi ý, UI Android/Google consent, deployment Render/Supabase thật hoặc hiệu năng AI. Những lượt đó phải được báo cáo riêng; không suy ra từ contract test.

## Chạy lại và CI

```sh
npm ci --prefix tests/contract --ignore-scripts --no-audit --no-fund
npm run test:contract:lint
npm run test:contract:http
python tests/contract/test_siglip_http.py
```

Functional cần Docker Linux containers và OpenSSL. Trên Linux có thể dùng `python3` cho test provider. Workflow `.github/workflows/contract-lint.yml` có ba job tương ứng, trigger Push/PR vào `staging/sprint-3`, giữ artifact 14 ngày. Chưa commit/push hoặc chạy GitHub Actions trong lượt này; kết quả nêu trên là local.
