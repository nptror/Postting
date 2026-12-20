# FlowerShop

## Deploy production qua GitHub Actions

Push lên `main` chạy test rồi triển khai web và API vào cùng một site Netlify. Supabase Postgres lưu phiên và trạng thái bài trong schema riêng. Trình duyệt tải ảnh bằng URL ký riêng cho từng tệp. Backend kiểm tra nội dung JPEG/PNG trước khi cấp URL có thời hạn cho Meta hoặc Groq. Pull request chỉ chạy test. Có thể chạy lại bằng **Actions → Test and deploy FlowerShop → Run workflow** trên nhánh main.

1. Tạo project Supabase và một site Netlify trống. Giữ chế độ deploy từ CLI cho site để tránh hai lần deploy mỗi khi push. Dùng URL **Transaction pooler** của Supabase cho `SUPABASE_DB_URL` (mã hóa URL cho ký tự đặc biệt trong mật khẩu).
2. Trong **Netlify → Environment variables**, đặt `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_URL`, `THREADS_APP_ID`, `THREADS_APP_SECRET` và `GROQ_API_KEY` cho Functions ở production. `APP_ORIGIN` mặc định dùng URL của site. Nếu đặt riêng, dùng đúng origin HTTPS của site. Xem [.env.production.example](.env.production.example).
3. Trong GitHub **Settings → Environments → production**, tạo ba secrets `NETLIFY_SITE_ID`, `NETLIFY_AUTH_TOKEN` và `SUPABASE_DB_URL`. Workflow áp dụng migration có khóa giao dịch rồi đóng gói và deploy Functions. Migration đầu tiên tạo schema và bucket riêng tư `flowershop-images`.
4. Thêm `https://<ten-site>.netlify.app/api/callback` vào **Redirect Callback URLs** của Meta (thay hostname bằng site thật). Sau khi workflow thành công, mở site và kết nối Threads. Deploy và test tự động chỉ dùng dữ liệu mô phỏng để kiểm thử đăng bài.

Phần dưới mô tả cấu hình Worker hiện có dùng để phát triển cục bộ hoặc triển khai Cloudflare riêng. Luồng production ở trên không yêu cầu tài khoản Cloudflare.

Soạn và đăng một ảnh lên Threads từ Cloudflare Worker. D1 lưu phiên trình duyệt, tài khoản, token dài hạn và kết quả đăng. R2 lưu ảnh trong bucket riêng. Worker phục vụ URL HTTPS chứa UUID ngẫu nhiên cho Meta và Groq trong 24 giờ tính từ lần xử lý gần nhất. Chủ phiên có thể xem ảnh sau thời hạn này. Model mặc định dùng thị giác. Khi chọn model văn bản khác qua GROQ_MODEL, backend chỉ gửi ý chính và giọng văn.

## Chạy cục bộ

Dùng Node 24 và npm. Trong PowerShell chạy:

```powershell
npm ci
Copy-Item .dev.vars.example .dev.vars
npm run migrate
npm run dev
```

Mở URL Wrangler hiển thị. Chạy `npm test` cho bộ kiểm tra mô phỏng và `npm run build` để kiểm tra bundle. D1 và R2 cục bộ được Wrangler mô phỏng. Trang localhost dùng được để xem giao diện. OAuth và việc tải ảnh từ phía Meta/Groq cần cùng một origin HTTPS công khai, ví dụ tên miền Worker thử nghiệm.

## Cấu hình Cloudflare và Meta

1. Tạo database bằng `npx wrangler d1 create flowershop`. Điền database_id thật vào wrangler.jsonc. Tạo bucket bằng `npx wrangler r2 bucket create flowershop-images`.
2. Đặt APP_ORIGIN trong wrangler.jsonc thành origin HTTPS chính xác của Worker, không thêm dấu gạch chéo cuối. Với môi trường dev, đặt giá trị tương ứng trong .dev.vars. Đảm bảo /media/* truy cập được từ bên ngoài khi URL chia sẻ còn hiệu lực. Không cần bật public bucket.
3. Trong Meta App Dashboard, thêm Threads API, cấu hình URI chuyển hướng chính xác `https://<ten-mien>/api/callback`. Dùng Threads App ID và Threads App Secret của ứng dụng đó. Cấp threads_basic và threads_content_publish. Trong chế độ phát triển dùng tài khoản có vai trò tester đã nhận lời mời. Xác minh yêu cầu App Review của Meta trước khi mở cho người dùng khác.
4. Trên Cloudflare chạy riêng `npx wrangler secret put THREADS_APP_ID`, `npx wrangler secret put THREADS_APP_SECRET` và `npx wrangler secret put GROQ_API_KEY`. Giá trị placeholder cho dev nằm trong .dev.vars.example. Chỉ cấp quyền D1 cho quản trị viên cần truy cập token. Ứng dụng yêu cầu kết nối lại khi quyền hết hạn.
5. Khi sẵn sàng triển khai, chạy `npx wrangler d1 migrations apply flowershop --remote` rồi `npx wrangler deploy`. Truy cập APP_ORIGIN để kết nối Threads. Không cần nhập token người dùng thủ công.

## Khôi phục khi đăng

Nút đăng lưu một yêu cầu cho mỗi mã ảnh. Worker khóa yêu cầu bằng cập nhật D1 có điều kiện, lưu container trước khi gọi publish và luôn đọc trạng thái container trước lần gọi publish tiếp theo. Nếu Meta xác nhận PUBLISHED sau timeout, gọi lại với chính creation_id đó để lấy mã bài đã xuất bản. Sau khi có mã bài, Worker chỉ truy vấn permalink. Mở lại trang bằng cùng trình duyệt để tiếp tục lần đăng đã yêu cầu. Xóa cookie sẽ mất quyền truy cập phiên.

Tham khảo [Threads posts](https://developers.facebook.com/docs/threads/posts/), [trạng thái container và khôi phục mã bài](https://developers.facebook.com/documentation/threads/troubleshooting), [cấp quyền](https://developers.facebook.com/docs/threads/get-started/get-access-tokens-and-permissions/), [token dài hạn](https://developers.facebook.com/docs/threads/get-started/long-lived-tokens/) và [Groq Vision](https://console.groq.com/docs/vision).

