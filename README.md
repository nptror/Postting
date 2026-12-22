# FlowerShop

Ứng dụng soạn caption tiếng Việt qua Groq và đăng một ảnh lên Threads. GitHub Pages phục vụ giao diện. Supabase Edge Functions xử lý OAuth và gọi API. Postgres lưu trạng thái bài và token Threads. Storage lưu ảnh trong bucket riêng tư và cấp URL đọc có thời hạn.

Có thể đặt thêm `GROQ_API_KEY_2` trong .env hoặc Supabase Edge Function Secrets. Backend dùng key dự phòng khi Groq trả 429.

## Cấu hình

1. Trong GitHub Settings → Pages, chọn GitHub Actions. Với repo nptror/Postting, địa chỉ mặc định là `https://nptror.github.io/Postting/`.
2. Trong Supabase Edge Functions → Secrets, đặt `APP_URL` bằng URL Pages đầy đủ, gồm cả đường dẫn và dấu / cuối. Thêm `THREADS_APP_ID`, `THREADS_APP_SECRET`, `GROQ_API_KEY`. Mẫu nằm trong [.env.production.example](.env.production.example). Cấu hình thêm hai secret trong phần bảo mật bên dưới trước khi deploy.
3. Trong Meta → Threads → Redirect Callback URLs, thêm chính xác giá trị `APP_URL`. Trình duyệt gửi mã OAuth và state tới API để đổi token ở server. API kiểm tra origin và phiên ứng dụng qua X-Session. Mã phiên nằm trong `sessionStorage` của tab hiện tại. Tải lại cùng tab để xem kết quả.
4. Trong GitHub Settings → Secrets and variables → Actions, đặt variable `SUPABASE_PROJECT_REF` và ba secrets `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_URL` (pooler của tài khoản migration), `FLOWERSHOP_TOKEN_KEY`.
5. Push lên main hoặc chạy workflow thủ công. Sau khi test thành công, workflow tạo schema và bucket bằng migration, triển khai function flowershop rồi xuất bản thư mục dist. Pull request chỉ chạy test.

## Kiểm tra cục bộ

Chạy `npm ci`, đặt `GROQ_API_KEY` trong `.env`, rồi chạy `npm run dev` và mở [FlowerShop trên máy](http://127.0.0.1:8188). Mỗi lần tải ảnh hoặc tạo lại caption, server gửi bản ảnh thu nhỏ cho Groq. Ảnh lưu trong bộ nhớ đến khi xóa hoặc tắt server. Nút đăng chỉ mô phỏng trong bản local.

Dùng Node 24, chạy `npm ci` và `npm test`. Đặt biến môi trường SUPABASE_PROJECT_REF rồi chạy `npm run build` để tạo dist. Các test dùng cơ sở dữ liệu cục bộ và API mô phỏng. Lệnh `npm run migrate` áp dụng migration vào database do SUPABASE_DB_URL chỉ định.

## Bảo mật trước lần deploy dùng migration 0004

1. Sao lưu database. Tạo một login PostgreSQL riêng trong Supabase bằng `CREATE ROLE flowershop_runtime LOGIN NOINHERIT;` nếu chưa có. Đặt mật khẩu ngẫu nhiên riêng qua `\password flowershop_runtime` trong psql với tài khoản quản trị. Không gán quyền admin hay thêm vào nhóm khác. Migration cấp quyền trên schema flowershop.
2. Trong Supabase → Edge Functions → Secrets, đặt `FLOWERSHOP_DB_URL` theo mẫu pooler ở [.env.production.example](.env.production.example), dùng login vừa tạo và URL-encode mật khẩu. Giữ URL quản trị cho migration trong GitHub Actions. Backend vẫn dùng service role của Supabase để truy cập Storage.
3. Tạo một khóa ngẫu nhiên 32 byte, mã hóa Base64 một lần. Trên PowerShell có thể dùng `node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64'))" | Set-Clipboard`. Lưu cùng giá trị `FLOWERSHOP_TOKEN_KEY` vào Supabase Edge Functions Secrets và GitHub Actions Secrets của môi trường github-pages. Sao lưu khóa trong trình quản lý mật khẩu, sau đó xóa clipboard. Không đổi riêng một bên. Đổi khóa cần mã hóa lại dữ liệu hoặc kết nối lại Threads.
4. Chạy workflow. Dùng `npm run migrate` qua workflow để mã hóa token cũ trong cùng giao dịch với migration. Chạy riêng file SQL 0004 sẽ bỏ qua bước này. Phiên web cũ hết hiệu lực. Kết nối lại Threads, kiểm tra kho và lịch trước khi bật tự động đăng.
5. Migration kiểm tra job `flowershop-due` đang bật mỗi phút. Sau deploy, kiểm tra thêm lịch sử chạy tại Supabase → Cron → Jobs. Không bật lịch thật khi kiểm thử. Kiểm tra trạng thái bằng `SELECT jobname,active,schedule FROM cron.job WHERE jobname='flowershop-due';` và xem sự kiện bằng `SELECT event,created FROM flowershop.activity ORDER BY created DESC LIMIT 20;` với quyền quản trị.

### Giới hạn mặc định

- Phiên chờ đăng nhập có hạn 15 phút. Sau OAuth, mã phiên được đổi và có hạn 12 giờ. Khi mở tab mới có thể cần kết nối lại. Đóng tab không tắt lịch. Đăng xuất thu hồi phiên hiện tại, xóa token của phiên và dừng lịch thuộc phiên đó. Lệnh đã gửi sang Meta có thể vẫn hoàn tất.
- Mỗi phút theo đồng hồ máy chủ, tối đa 120 phiên mới toàn ứng dụng, 10 yêu cầu kết nối mỗi phiên, 30 yêu cầu tải ảnh và 12 yêu cầu tạo caption mỗi tài khoản, tính cả yêu cầu lỗi.
- Tối đa 200 MiB ảnh đã lưu mỗi tài khoản, gồm cả ảnh đăng thủ công và ảnh đã đăng. Ảnh cũ không có số byte được tính 8 MiB mỗi ảnh. Tệp tạm chưa xác nhận trong Storage nằm ngoài giới hạn này.
- Một ảnh tự động mỗi ngày theo UTC+7. Lượt được giữ từ lúc bắt đầu xử lý, ngay cả khi tạo caption lỗi. Cho phép thử lại cùng ảnh. Đăng thủ công không dùng lượt này.
- Token Threads được mã hóa AES-256-GCM. Mã phiên chỉ lưu dạng băm ở server. Trình duyệt vẫn cần JavaScript để đọc phiên trong tab. Chỉ đặt ứng dụng tin cậy trên cùng origin GitHub Pages.
