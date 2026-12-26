# Hướng dẫn cài đặt máy chủ và khóa API

Làm một lần. Các bước dưới đây chạy trên máy Windows của anh, trong thư mục mã nguồn đã tải từ GitHub về. Cần cài Node.js 22 (nodejs.org) và Git trước.

```
git clone https://github.com/<tài khoản>/<tên kho>.git
cd <tên kho>
npm ci
```

## 1. Cloudflare (máy chủ, miễn phí)

1. Tạo tài khoản miễn phí tại dash.cloudflare.com.
2. Đăng nhập Cloudflare từ máy: `npx wrangler login` (trình duyệt mở ra, bấm Allow).
3. Tạo cơ sở dữ liệu: `npx wrangler d1 create qdv`. Lệnh in ra một dòng `database_id = "..."`. Mở `worker/wrangler.toml`, thay dãy `00000000-...` bằng mã đó.
4. Tạo bảng: `npm -w worker run db:init:remote`
5. Tạo chuỗi bí mật ký phiên đăng nhập:
   - Sinh chuỗi ngẫu nhiên: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
   - Nhập vào Worker: `cd worker` rồi `npx wrangler secret put SESSION_SECRET`, dán chuỗi vừa sinh.
6. Đưa máy chủ lên: `npx wrangler deploy`. Lệnh in ra địa chỉ dạng `https://quet-dao-van.<tên>.workers.dev`. Ghi lại địa chỉ này.
7. Tạo tài khoản quản trị: `npm run create-admin -- --username thach --name "Hoàng Ngọc Thạch"`. Lệnh hỏi mật khẩu (không hiện khi gõ).

Kiểm tra: mở `https://quet-dao-van.<tên>.workers.dev/health` trên trình duyệt, thấy `"ok":true` là được.

## 2. Serper (kết quả Google)

1. Đăng ký tại serper.dev, có 2.500 lượt miễn phí. [CẦN KIỂM CHỨNG hạn dùng tín dụng trên trang của họ]
2. Vào mục API Key, sao chép khóa.
3. Trong thư mục `worker`: `npx wrangler secret put SERPER_KEY`, dán khóa.

## 3. DataForSEO (kết quả Bing, chỉ dùng dự phòng)

1. Đăng ký tại dataforseo.com.
2. Trong trang quản lý, mục API Access, lấy API login và API password (khác mật khẩu đăng nhập trang).
3. Trong thư mục `worker`:
   - `npx wrangler secret put DATAFORSEO_LOGIN`
   - `npx wrangler secret put DATAFORSEO_PASSWORD`

Có thể bỏ qua bước này lúc đầu: ứng dụng vẫn quét bằng Google, mục Bing sẽ báo chưa cấu hình.

## 4. GitHub (bộ cài Windows và bản web)

1. Trong kho: Settings > Secrets and variables > Actions > tab Variables > New repository variable: tên `QDV_API_URL`, giá trị là địa chỉ Worker ở bước 1.6. Bộ cài và bản web sẽ điền sẵn địa chỉ này ở màn đăng nhập.
2. Bản web: Settings > Pages > Source chọn GitHub Actions. Kho riêng tư cần gói GitHub trả phí mới bật được Pages [CẦN KIỂM CHỨNG theo gói hiện tại của anh]. Nếu không bật được, vẫn dùng bản Windows bình thường.
3. Bộ cài: mỗi lần số phiên bản trong `app/package.json` đổi và mã được đẩy lên nhánh main, GitHub tự build và tạo bản phát hành ở mục Releases. Bộ cài chưa ký số nên Windows SmartScreen cảnh báo lần đầu: bấm "More info" rồi "Run anyway".

## 5. Tạo tài khoản cho người khác

Đăng nhập bằng tài khoản quản trị, vào mục Quản trị > Tài khoản > Tạo tài khoản. Đặt hạn mức lượt tìm mỗi tháng và chế độ được phép. Gửi cho người đó tên đăng nhập, mật khẩu và đường tải bộ cài (hoặc địa chỉ bản web).

## Chạy thử trên máy (không tốn tiền)

```
cd worker
copy NUL .dev.vars
```

Mở `.dev.vars`, ghi hai dòng:

```
SESSION_SECRET="một chuỗi ngẫu nhiên dài ít nhất 32 ký tự"
MOCK_SEARCH="1"
```

Rồi:

```
npm run db:init:local
npm run create-admin -- --username thach --local
npm run dev
```

Máy chủ thử chạy ở `http://localhost:8787`, trả kết quả tìm kiếm giả lập. Mở ứng dụng, ở màn đăng nhập bấm "Đổi máy chủ" và nhập địa chỉ này.

## Chi phí theo dõi ở đâu

- Mục Quản trị > Nhật ký dùng: số lượt Google, Bing theo từng người và ước tính tiền (theo đơn giá đặt trong `worker/wrangler.toml`: `PRICE_GOOGLE`, `PRICE_BING`).
- Số dư thật xem trên trang quản lý của Serper và DataForSEO.

## Thử phần phát hiện AI (giai đoạn 5)

1. Mở mục Phát hiện AI, dán một văn bản dài trên 300 âm tiết, bấm "Phân tích văn phong (nhanh)". Phần này chạy ngay, không cần mạng.
2. Bấm "Chấm bằng mô hình trên máy". Lần đầu ứng dụng tải khoảng 500 MB từ Hugging Face; máy cần mạng và khoảng 2 GB RAM trống. Mỗi câu mất khoảng 1 đến vài giây tùy máy [CẦN KIỂM CHỨNG].
3. Chuẩn bị ít nhất 5 bài chắc chắn do người viết (ví dụ bài đã đăng trước năm 2022) và 5 bài do AI viết (nhờ ChatGPT, Claude, Gemini viết cùng chủ đề). Chấm từng bài rồi bấm "Đây là văn người viết" hoặc "Đây là văn AI viết".
4. Báo lại cho tôi: điểm của từng bài, máy chạy có chậm hay lỗi gì, và sau hiệu chỉnh ứng dụng tách đúng được bao nhiêu phần trăm. Tôi sẽ chỉnh trọng số theo số liệu đó.
