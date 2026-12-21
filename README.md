# FlowerShop

Ứng dụng soạn caption tiếng Việt qua Groq và đăng một ảnh lên Threads. GitHub Pages phục vụ giao diện. Supabase Edge Functions xử lý OAuth và gọi API. Postgres lưu trạng thái bài và token Threads. Storage lưu ảnh trong bucket riêng tư và cấp URL đọc có thời hạn.

Có thể đặt thêm `GROQ_API_KEY_2` trong .env hoặc Supabase Edge Function Secrets. Backend dùng key dự phòng khi Groq trả 429.

## Cấu hình

1. Trong GitHub Settings → Pages, chọn GitHub Actions. Với repo nptror/Postting, địa chỉ mặc định là `https://nptror.github.io/Postting/`.
2. Trong Supabase Edge Functions → Secrets, đặt `APP_URL` bằng URL Pages đầy đủ, gồm cả đường dẫn và dấu / cuối. Thêm `THREADS_APP_ID`, `THREADS_APP_SECRET`, `GROQ_API_KEY`. Mẫu nằm trong [.env.production.example](.env.production.example). Các biến kết nối Supabase của Edge Function do nền tảng cung cấp.
3. Trong Meta → Threads → Redirect Callback URLs, thêm chính xác giá trị `APP_URL`. Trình duyệt gửi mã OAuth và state tới API để đổi token ở server. API kiểm tra origin và phiên ứng dụng qua X-Session. Trình duyệt lưu mã phiên trong localStorage. Dùng lại cùng trình duyệt để xem kết quả đăng.
4. Trong GitHub Settings → Secrets and variables → Actions, thêm variable `SUPABASE_PROJECT_REF` (project ID) cùng hai repository secrets `SUPABASE_ACCESS_TOKEN` và `SUPABASE_DB_URL` (Transaction pooler, mật khẩu đã URL-encode).
5. Push lên main hoặc chạy workflow thủ công. Sau khi test thành công, workflow tạo schema và bucket bằng migration, triển khai function flowershop rồi xuất bản thư mục dist. Pull request chỉ chạy test.

## Kiểm tra cục bộ

Chạy `npm ci`, đặt `GROQ_API_KEY` trong `.env`, rồi chạy `npm run dev` và mở [FlowerShop trên máy](http://127.0.0.1:8188). Mỗi lần tải ảnh hoặc tạo lại caption, server gửi bản ảnh thu nhỏ cho Groq. Ảnh lưu trong bộ nhớ đến khi xóa hoặc tắt server. Nút đăng chỉ mô phỏng trong bản local.

Dùng Node 24, chạy `npm ci` và `npm test`. Đặt biến môi trường SUPABASE_PROJECT_REF rồi chạy `npm run build` để tạo dist. Các test dùng cơ sở dữ liệu cục bộ và API mô phỏng. Lệnh `npm run migrate` áp dụng migration vào database do SUPABASE_DB_URL chỉ định.
