# Content Checker PCGX

Ứng dụng quét đạo văn tiếng Việt (tên cũ: Quét đạo văn, đổi tên từ bản 1.0.5).

Ứng dụng kiểm tra văn bản tiếng Việt đã có trên mạng hay chưa, có bản cài Windows và bản web. Tìm trên Google (qua Serper), Brave Search (dự phòng, từ 1.0.6) và Bing (qua DataForSEO), so khớp theo âm tiết, tô màu đoạn trùng theo từng nguồn. Có chế độ quét theo phân đoạn (từng câu hoặc từng đoạn) và proxy cho mạng cơ quan ở bản Windows.

## Cấu trúc

| Thư mục | Nội dung |
| --- | --- |
| `packages/core` | Lõi dùng chung: chuẩn hóa tiếng Việt, tách câu, chọn câu truy vấn, so khớp, điều phối quét, bộ mẫu thử |
| `app` | Giao diện React dùng chung; `app/electron` là phần riêng của bản Windows |
| `server-php/qdv-api` | Máy chủ nhỏ PHP + MySQL cho hosting chia sẻ (StableHost, cPanel): đăng nhập, tài khoản, hạn mức, bộ nhớ đệm, giữ khóa API |
| `worker` | Cùng máy chủ đó, bản cho Cloudflare Workers + D1 (cách cũ) |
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
npm -w worker run dev       # chạy máy chủ Cloudflare thử trên máy (http://localhost:8787)
bash server-php/test.sh     # chạy thử máy chủ PHP với SQLite và kết quả tìm kiếm giả lập
```

Chạy thử không cần tài khoản: mở ứng dụng, chọn thẻ "Dùng thử" rồi bấm "Vào dùng thử". Quét thật không cần máy chủ: chọn thẻ "Khóa API riêng" và nhập khóa Serper hoặc khóa Brave Search. Chế độ Dùng thử chỉ so với trang mẫu, không tìm trên mạng.

Kế hoạch nâng cấp theo đợt: xem [docs/KE_HOACH_NANG_CAP.md](docs/KE_HOACH_NANG_CAP.md).

Cài đặt máy chủ và khóa API: xem [docs/HUONG_DAN_CAI_DAT.md](docs/HUONG_DAN_CAI_DAT.md). Thuật toán và giới hạn: xem [docs/THUAT_TOAN.md](docs/THUAT_TOAN.md).

## Bảo mật

- Khóa API nằm trên máy chủ (tệp `config.php` hoặc bảng settings của bản PHP, phần bí mật của bản Cloudflare), không bao giờ nằm trong kho mã. Ứng dụng không hiện lại khóa.
- Chế độ khóa riêng: bản Windows mã hóa khóa bằng tài khoản Windows; bản web giữ khóa trong trình duyệt.
- Máy chủ không nhận toàn văn tài liệu: chỉ nhận cụm 8 đến 12 âm tiết để tìm kiếm. Bản web nhờ máy chủ tải hộ trang nguồn, nội dung trang không được lưu.
- Lịch sử quét lưu trên máy người dùng.
- Khóa bản quyền (từ 1.0.2): kho chỉ chứa khóa công khai của quản trị trong `app/src/lib/licenseConfig.ts`. Khóa bí mật nằm trên máy quản trị, đã mã hóa bằng mật khẩu. Xem mục Khóa bản quyền trong [docs/HUONG_DAN_CAI_DAT.md](docs/HUONG_DAN_CAI_DAT.md).
