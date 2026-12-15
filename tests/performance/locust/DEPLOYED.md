# Deployed Performance trên Render và Supabase

Trong GitHub Actions, chọn **Deployed Performance (Render + Supabase)** rồi **Run workflow** trên nhánh đã duyệt. Chỉ chạy trên hạ tầng test riêng được chủ tài khoản cho phép. Workflow không triển khai Core. SHA trong báo cáo là mã nguồn của bài test. Ghi commit đang chạy trên Render vào LF_PERF_REVISION.

## Chọn bài

- `pilots` chạy tuần tự 5 bài. Tổng cửa sổ đo tối đa 1.800 giây, chưa tính tạo dữ liệu, khởi động, warm-up và chờ request kết thúc.
- `load` tăng tới 75 VU trong 30 giây rồi giữ 330 giây.
- `stress` bắt đầu ở 75, tăng lên 125, 175, 250 VU trong 360 giây đo.
- `spike` chạy 75 → 400 → 75 VU trong 180 giây đo.
- `soak` giữ 50 VU trong 420 giây.
- `breaking-point` bắt đầu ở 50 VU, kiểm tra từng mức tới 1.000 VU, tối đa 480 giây kể cả xác nhận. Mỗi mức cần đủ người dùng, ít nhất 50 mẫu API và tỷ lệ lỗi tối đa 1%.
- `baseline` chạy discovery-1, discovery-3, check-5, check-10, check-25 lần lượt 120 giây mỗi bài. Có thể chọn riêng.
- `smoke-discovery` là mặc định. `smoke` chạy đủ 7 luồng. `all` chạy smoke, pilots rồi baseline. Khi một bài thất bại, workflow dừng và lưu kết quả đã có.

Dùng chung pilot.py, locustfile.py, fixtures.mjs và reporting.py với regression. Mỗi 10 người có 6 người tìm kiếm, 2 người đăng bài và một cặp nhận–trả. Dữ liệu mới cho mỗi bài, kể cả 200 cặp × 160 bài khi chạy một pilot hoặc baseline. Các bài trong cùng lượt dùng chung database nên số bản ghi tích lũy. Riêng pilots tạo khoảng 160.000 bài mẫu trước khi tính bài do người dùng ảo đăng. Kiểm tra dung lượng, hạn mức và chi phí trước khi chạy. Dịch vụ xử lý ảnh, giấy tờ và độ trễ mạng thực tế có thể ảnh hưởng kết quả.

## Cấu hình của chủ hạ tầng

1. Tạo Core Render riêng với hostname dạng `core-perf-xxxx.onrender.com`, dùng project Supabase test trống đã chạy migration của phiên bản Core, bucket test riêng, worker ảnh và dịch vụ xử lý giấy tờ. Public gateway phải cùng origin với Core để nhận POST /_media/upload. Tắt tích hợp gửi thông báo ra người dùng thật. Xác nhận quyền chạy tới mức VU đã chọn.
2. Dùng role riêng `perf_seed` có LOGIN, đặt mật khẩu ngẫu nhiên bằng trình quản lý database. Trên **database test trống**, thay URL ví dụ rồi chạy SQL dưới đây với quyền quản trị. Không cấp quyền quản trị cho runner.

```sql
CREATE TABLE public.perf_target (origin text PRIMARY KEY, run_id text);
REVOKE ALL ON public.perf_target FROM PUBLIC, anon, authenticated;
INSERT INTO public.perf_target(origin) VALUES ('https://core-perf-xxxx.onrender.com');
GRANT USAGE ON SCHEMA public TO perf_seed;
GRANT SELECT, UPDATE(run_id) ON public.perf_target TO perf_seed;
GRANT SELECT(account_id) ON public.identity_accounts TO perf_seed;
GRANT SELECT(post_id, status, author_display_name), UPDATE(public_subarea_id) ON public.posts TO perf_seed;
GRANT SELECT(post_id, status) ON public.post_returns TO perf_seed;
CREATE POLICY perf_seed_posts ON public.posts FOR INSERT TO perf_seed
  WITH CHECK (author_display_name = 'Campus Fixture');
CREATE POLICY perf_seed_area ON public.posts FOR UPDATE TO perf_seed
  USING (author_display_name = 'Campus Fixture')
  WITH CHECK (author_display_name = 'Campus Fixture');
GRANT INSERT ON public.identity_accounts, public.identity_sessions, public.posts,
  public.post_interactions, public.post_returns, public.published_verification_questions TO perf_seed;
```

3. Trong Settings → Environments, tạo `performance`, giới hạn nhánh tin cậy và bật phê duyệt trước khi chạy. Đặt các giá trị sau trực tiếp trên GitHub.

| Loại | Tên | Giá trị |
| --- | --- | --- |
| Variable | LF_PERF_CORE | HTTPS origin đúng với perf_target, không có dấu / cuối |
| Variable | PERF_PGHOST | Host Supabase Session Pooler của project test, cổng 5432 |
| Variable | PERF_PGUSER | perf_seed.<project-ref> |
| Secret | PERF_PGPASSWORD | Mật khẩu của perf_seed |
| Secret | PERF_PG_CA_PEM | Chuỗi CA PEM xác thực TLS của pooler |
| Variable | LF_PERF_REVISION | Commit Core đang triển khai, tùy chọn |
| Variable | LF_PERF_MAILBOX | Chỉ cần cho smoke và all. HTTPS origin Render riêng dạng mail-perf-xxxx.onrender.com, cung cấp API hộp thư và danh tính giả tương thích với regression |

4. Với smoke-account và smoke-google, cấu hình Core test dùng mailbox và nhà cung cấp danh tính thử nghiệm tương ứng. Chỉ chạy pilots nếu chưa có các dịch vụ giả lập này. Không cần khóa quản trị Render hay Supabase service role trong Actions.
5. Mỗi lần dispatch hoặc rerun dùng một bản database trống mới. Giao dịch đầu tiên kiểm tra marker và ghi run ID. Không xóa marker để tái sử dụng database cũ. Sau khi tải báo cáo, chủ hạ tầng hủy bản test dùng một lần và bucket test hoặc khôi phục từ snapshot trống. Workflow không tự xóa dữ liệu trên cloud.

## Báo cáo

Tải artifact trong 14 ngày và mở index.html. Mỗi bài có report.html, summary.json, samples.csv, concurrency.csv và thống kê theo thao tác. summary.csv chỉ có khi có số đo ngoài smoke. P50 và P95 tổng hợp lấy từ HTTP Core thành công, req/s tính cả lỗi. Nếu thiếu số liệu, xem kết quả từng bài và bước đầu tiên thất bại. Kiểm tra lại bằng `python recompute.py .` trong thư mục đã giải nén.
