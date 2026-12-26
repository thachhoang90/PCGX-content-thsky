# Quét đạo văn

Ứng dụng kiểm tra văn bản tiếng Việt đã có trên mạng hay chưa, có bản cài Windows và bản web. Tìm trên Google (qua Serper) và Bing (qua DataForSEO), so khớp theo âm tiết, tô màu đoạn trùng theo từng nguồn.

## Cấu trúc

| Thư mục | Nội dung |
| --- | --- |
| `packages/core` | Lõi dùng chung: chuẩn hóa tiếng Việt, tách câu, chọn câu truy vấn, so khớp, điều phối quét, bộ mẫu thử |
| `app` | Giao diện React dùng chung; `app/electron` là phần riêng của bản Windows |
| `worker` | Máy chủ nhỏ trên Cloudflare Workers + D1: đăng nhập, tài khoản, hạn mức, bộ nhớ đệm, giữ khóa API |
| `docs` | Hướng dẫn cài đặt, mô tả thuật toán |
| `.github/workflows` | Kiểm thử, phát hành bộ cài Windows lên Releases, đưa bản web lên GitHub Pages |

## Lệnh thường dùng

```
npm ci                      # cài thư viện
npm test                    # chạy bộ kiểm thử lõi
npm run typecheck           # kiểm tra kiểu TypeScript
npm -w app run dev          # chạy giao diện trong trình duyệt (http://localhost:5173)
npm -w app run start        # chạy bản Windows (Electron)
npm -w app run dist:win     # đóng gói bộ cài .exe (chạy trên Windows)
npm -w worker run dev       # chạy máy chủ thử trên máy (http://localhost:8787)
```

Chạy thử không cần tài khoản: mở ứng dụng, bấm "Dùng thử với dữ liệu mẫu".

Cài đặt máy chủ và khóa API: xem [docs/HUONG_DAN_CAI_DAT.md](docs/HUONG_DAN_CAI_DAT.md). Thuật toán và giới hạn: xem [docs/THUAT_TOAN.md](docs/THUAT_TOAN.md).

## Bảo mật

- Khóa API chỉ nằm trong phần bí mật (secrets) của Worker, không bao giờ nằm trong kho mã hay ứng dụng.
- Máy chủ không nhận toàn văn tài liệu: chỉ nhận cụm 8 đến 12 âm tiết để tìm kiếm. Bản web nhờ máy chủ tải hộ trang nguồn, nội dung trang không được lưu.
- Lịch sử quét lưu trên máy người dùng.
