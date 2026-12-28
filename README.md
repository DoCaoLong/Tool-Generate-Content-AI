# Content Studio

Workspace tạo nội dung theo dự án với giao diện hội thoại, xác thực người dùng và lịch sử được lưu trên MongoDB.

## Setup

1. Cài dependency: `npm install`
2. Sao chép `.env.example` thành `.env.local`, sau đó cấu hình MongoDB và `AUTH_SECRET`.
3. Chạy local: `npm run dev`

Open http://localhost:3000

## Environment

- `MONGODB_URI`: connection string MongoDB.
- `MONGODB_DB`: tên database, mặc định `content_writer`.
- `AUTH_SECRET`: chuỗi bí mật ngẫu nhiên tối thiểu 32 ký tự dùng để ký session và mã hoá API key AI của user. Giữ nguyên giá trị này: đổi thì mọi user bị đăng xuất và phải nhập lại API key.
- `SORSA_API_KEY`: API key server-side của Sorsa. Dùng khi Admin chọn Sorsa. Biến này chỉ là dự phòng, key nhập ở Admin được ưu tiên hơn.
- `TWITTERAPIS_API_KEY`: API key server-side của TwitterAPIs (`api.twitterapis.com`). Dùng khi Admin chọn TwitterAPIs. Biến này chỉ là dự phòng, key nhập ở Admin được ưu tiên hơn.
- `REGISTER_ACCESS_CODE`: mã truy cập bắt buộc khi tìm bài mẫu ở tab Khám phá. Mặc định `content-studio`.
- `PORT`: cổng production (`next start` / PM2). Mặc định `3004`. Dev vẫn dùng `next dev -p 3000`.
- `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY`: Cloudflare Turnstile cho login, đăng ký và `/admin`. Production bắt buộc. Local có thể để trống.
- `ADMIN_USERNAME` / `ADMIN_PASSWORD`: tài khoản trang quản trị `/admin`.

## Deploy server

Trên máy chủ, trong thư mục project:

```bash
chmod +x deploy.sh
./deploy.sh
```

Script cài dependency, build, rồi chạy bằng PM2 (`create-content`). Cổng lấy từ `PORT` trong `.env`. Nếu không có git, script build bản đã upload.

Tab Nucleus lấy danh sách và chi tiết chiến dịch InfoFi từ API công khai `https://api.nucleus.codes/v1/projects/`, không cần thêm biến môi trường.
