# Kế hoạch nâng cấp

Theo đề xuất nâng cấp v1 (27/12/2026), anh Thạch đã duyệt: làm Đợt 1 trước, màu xanh mòng két, đưa "Theo dõi bài bị sao chép" vào kế hoạch.

## Đợt 1: giao diện mới và báo cáo (bản 0.5.0, đã làm)

1. Bộ nhận diện mới: logo, menu có biểu tượng, phông Be Vietnam Pro nhúng sẵn, màu xanh mòng két, thanh hạn mức ở menu, biểu tượng ứng dụng mới.
2. Màn quét mới: kéo thả nhiều tệp (tối đa 20, quét lần lượt), thẻ Nhanh/Chuẩn/Kỹ có ước tính lượt, tùy chọn dạng nút bật tắt, tùy chọn nâng cao thu gọn, danh sách quét gần đây. Tiến trình theo 6 bước kèm nhật ký.
3. Báo cáo mới: vòng tỷ lệ chia màu theo nguồn, phân rã nguyên văn / sửa vài từ / diễn đạt lại / chỉ khớp đoạn trích / đã loại trừ, số thứ tự nguồn ngay trong văn bản, lọc theo loại trùng, nút đoạn trước / đoạn sau, ngăn so sánh bên phải tô chỗ khác từng từ.
4. Xuất PDF có logo, tên đơn vị, mã báo cáo, ngày giờ, người quét (Cài đặt > Thông tin in trên báo cáo PDF). Bản Windows lưu thẳng tệp PDF; bản web mở hộp thoại in của trình duyệt.
5. Phát hiện AI: giữ nguyên đoạn, tô từng câu theo 2 mức, thang đọc kết quả, chỉ số viết bằng lời.
6. Bản web trên điện thoại: thanh tab dưới.
7. Sửa lỗi nhỏ: xuống dòng ở tab AI, ô chọn tháng tiếng Việt, hộp xác nhận riêng thay hộp của trình duyệt, thông báo nhỏ khi lưu hoặc xuất, tìm kiếm trong Báo cáo đã quét, cảnh báo tài khoản dùng từ 80% hạn mức.

Không đổi: tên tệp chương trình "Quet Dao Van" (đổi sẽ làm bản cài cũ không tự cập nhật được và mất lịch sử trên máy). Danh sách chương trình và lối tắt Windows vẫn hiện "Quét đạo văn".

## Bản 1.0.1 (đã làm)

- Cài đặt: thư mục lưu mặc định cho tệp xuất (chung hoặc theo loại tệp), hỏi mỗi lần, chia theo tháng, mở thư mục sau khi lưu. Bản web giải thích cách trình duyệt lưu.
- Cài đặt: dọn dung lượng (bộ nhớ đệm, tệp tạm, bộ cài cập nhật, báo cáo sự cố, mô hình AI, bộ nhớ đệm tìm kiếm), xóa lịch sử quét theo mốc thời gian, tự dọn khi mở app.

## Bản 1.0.6 (đã làm)

- Quét theo phân đoạn: công tắc ở màn Quét mới, chọn theo câu hoặc theo đoạn. Báo cáo có danh sách cụm đã tìm.
- Nguồn tìm dự phòng Brave Search API: tự chuyển khi Serper chưa có khóa, hết lượt hoặc lỗi; không có Serper thì dùng Brave làm nguồn chính. Có ở chế độ khóa riêng và máy chủ PHP (chưa có ở bản Cloudflare).
- Proxy cho mạng cơ quan ở bản Windows (mục 11 của Đợt 2, phần tự nhập proxy và kiểm tra kết nối). Không xoay vòng proxy để né captcha.
- Dùng thử và màn quét báo rõ khi chưa có nguồn tìm kiếm thật, thay vì ra 0% im lặng.

## Đợt 2: nhiều tệp, proxy, quản trị, theo dõi sao chép

8. Hàng đợi quét chạy nền, Windows báo khi xong.
9. Quét từ đường link bài viết.
10. Thêm định dạng .odt, .rtf, .pptx; .doc cũ nếu đọc ổn định.
11. Mạng và proxy cho bản Windows (proxy hệ thống, tự nhập HTTP/HTTPS/SOCKS, kiểm tra kết nối). Dành cho mạng cơ quan; không dùng để vượt kiểm tra chống bot của Google.
12. Nhà cung cấp tìm kiếm thứ ba tự chuyển, giới hạn đồng thời, thử lại khi quá tải, proxy tải trang nguồn trên máy chủ (tôn trọng robots.txt, tối đa 1 yêu cầu mỗi giây cho mỗi trang).
13. Quản trị tổng quan: biểu đồ theo ngày, số dư nhà cung cấp nếu API cho đọc, nhật ký hoạt động.
14. Nút kiểm tra khóa API.
15. Đánh dấu trích dẫn hợp lệ, ghi chú người duyệt, quét lại bản sửa và so % trước sau.
16. Sao lưu và khôi phục lịch sử, kho nội bộ.
17. Theo dõi bài bị sao chép (anh đã duyệt đưa vào kế hoạch): danh sách bài đơn vị đã đăng, kiểm tra định kỳ, báo trang nào chép lại và tỷ lệ chép. Ước tính khoảng 3 lượt tìm mỗi bài mỗi lần kiểm tra [CẦN KIỂM CHỨNG khi làm]. Bản Windows phải đang mở để chạy định kỳ.

## Đợt 3: mở rộng

18. Kho nội bộ dùng chung trên máy chủ (chỉ lưu dấu vân tay văn bản).
19. Phát hiện bài dịch từ nguồn tiếng Anh qua KingOfAPI.
20. Add-in cho Word.
21. Ký số bộ cài (cần chứng chỉ ký mã trả phí).
22. Xác thực hai lớp cho tài khoản quản trị.
23. Chế độ tối.
