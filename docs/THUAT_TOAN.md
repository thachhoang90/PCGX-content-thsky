# Thuật toán quét và xử lý tiếng Việt

Mã: `packages/core/src`. Kiểm thử: `packages/core/test/core.test.ts` (chạy `npm test`).

## Chuẩn hóa tiếng Việt (`normalize.ts`)

- Văn bản hiển thị: chuyển về Unicode dựng sẵn (NFC), bỏ ký tự vô hình (zero-width, soft hyphen), gộp khoảng trắng lạ.
- Khóa so khớp của mỗi âm tiết: chữ thường, tách dấu thanh khỏi chữ rồi ghi dấu thanh thành số ở cuối. Nhờ vậy các cặp sau được coi là một: `hoà`/`hòa`, `thuỷ`/`thủy`, `khoẻ`/`khỏe`, Unicode dựng sẵn/tổ hợp, chữ hoa/thường, `kỹ`/`kĩ`, `lý`/`lí`, `quý`/`quí`. Không gộp nhầm `thùy`/`thùi`.
- Nhận biết văn bản gõ bảng mã cũ TCVN3 hoặc VNI bị đọc như Unicode và cảnh báo. Chưa tự chuyển mã.

## Tách câu (`segment.ts`)

- Đơn vị so khớp là âm tiết (tiếng Việt viết cách giữa các âm tiết), không cần tách từ ghép.
- Cắt câu ở dấu chấm, chấm hỏi, chấm than, ba chấm, xuống dòng; không cắt sau viết tắt (`PGS.`, `TS.`, `BS.`, `ThS.`, `TP.`...), chữ cái tên đệm (`Trần V. Bình`), số thập phân.
- Đánh dấu phần trong ngoặc kép và mục tài liệu tham khảo để không đem đi tìm và có thể không tính vào tỷ lệ.

## Chọn câu và tạo truy vấn (`query.ts`)

1. Trọng số âm tiết: hư từ, từ phổ thông (danh sách tự soạn trong `stopwords.ts`) 0,15; số 1,6; tên riêng viết hoa 1,4; còn lại 1.
2. Câu dưới 8 âm tiết, câu trong ngoặc kép, câu thuộc tài liệu tham khảo không được chọn. Câu mở đầu bằng cụm khuôn mẫu ("Theo đó", "Như vậy", "Kính gửi"...) bị trừ điểm và bỏ phần khuôn mẫu khỏi truy vấn.
3. Cửa sổ truy vấn 10 âm tiết (8 đến 12) có tổng trọng số cao nhất, tránh bắt đầu, kết thúc bằng hư từ, hơi tránh 3 âm tiết đầu câu (phần hay bị viết lại). Câu dài có thêm cửa sổ thứ hai không chồng lên cửa sổ đầu.
4. Truy vấn giữ nguyên chữ có dấu, đặt trong ngoặc kép để tìm chính xác cụm từ.
5. Chia văn bản thành khối (Nhanh 300, Chuẩn 150, Kỹ 60 âm tiết), đóng khối sớm ở cuối đoạn văn khi khối đã đủ nửa cỡ vì nguồn chép thường đổi theo đoạn.

## Điều phối quét (`scan.ts`)

1. Lượt 1: mỗi khối một truy vấn điểm cao nhất, gửi Google theo lô 8 truy vấn.
2. Với mỗi kết quả: bỏ tên miền loại trừ; chỉ tải trang có đoạn trích khớp ít nhất một cụm 5 âm tiết với tài liệu, hoặc xuất hiện lặp lại, hoặc đứng 2 vị trí đầu (tối đa 4 trang mỗi truy vấn, trần trang theo chế độ).
3. Trang tải về được so với cả tài liệu. Câu đã được trang đó phủ trên 60% bị bỏ khỏi hàng đợi, nên bài chép nguyên một nguồn chỉ tốn 1 đến 2 lượt.
4. Lượt 2: khối đã có nguồn nhưng chưa phủ 80% thì tìm thêm (Chuẩn 1, Kỹ 2 truy vấn mỗi khối), ưu tiên cửa sổ thứ hai của câu đã tìm mà không ra kết quả.
5. Khối Google không ra kết quả nào thì gửi cùng truy vấn sang Bing.
6. Chế độ Kỹ thêm truy vấn từ khóa không ngoặc kép cho khối vẫn chưa thấy nguồn.
7. Trang không tải được: so với đoạn trích của kết quả tìm kiếm, gắn mức tin cậy thấp.
8. Hết hạn mức giữa chừng: dừng tìm, vẫn trả báo cáo phần đã quét, ghi rõ trên màn kết quả.

## Quét theo phân đoạn và nguồn tìm dự phòng (từ bản 1.0.6)

- Công tắc "Quét theo phân đoạn" thay lượt 1 (một câu mỗi khối) bằng `segmentQueries` trong `query.ts`:
  - Theo câu: mọi câu đủ điều kiện (từ 8 âm tiết, không trong ngoặc kép, không thuộc tài liệu tham khảo), theo thứ tự trong bài. Mỗi câu gửi cụm 8 đến 12 âm tiết đặc trưng nhất trong ngoặc kép, như trước.
  - Theo đoạn: mỗi đoạn văn lấy câu điểm cao nhất; đoạn dài thêm câu, cứ 60 âm tiết một câu, tối đa 3 câu mỗi đoạn.
- Để đỡ tốn lượt, lô đầu chỉ 2 truy vấn, rồi 4, rồi 8. Trang nguồn tìm được ở lô đầu được tải và so với cả bài, nên câu đã phủ trên 60% bị bỏ khỏi các lô sau. Bài chép nguyên một nguồn chỉ tốn vài lượt.
- Câu công cụ chính không ra kết quả thì gửi đúng câu đó sang Bing (nếu bật). Lượt 2 vẫn thử cửa sổ thứ hai của câu dài không ra kết quả; chế độ Kỹ vẫn có truy vấn từ khóa theo khối.
- Trần số trang tải khi quét theo phân đoạn: ít nhất 60 trang.
- Công cụ tìm chính là Google (Serper). Khi Serper chưa có khóa, hết lượt hoặc lỗi (dịch vụ trả lỗi hay không gọi được), bộ quét gửi lại đúng lô đó sang Brave Search API và dùng Brave cho phần còn lại; báo cáo ghi cảnh báo và số lượt từng công cụ. Không có Google thì Brave là công cụ chính. Không còn công cụ nào thì báo lỗi thay vì trả 0%.
- Brave: `GET https://api.search.brave.com/res/v1/web/search`, tiêu đề `X-Subscription-Token`, `search_lang=vi`, `country=ALL` (chưa thấy VN trong danh sách quốc gia của Brave), 10 kết quả, đoạn trích thêm (`extra_snippets`) nối vào đoạn trích để so khớp. Brave không nhận `search_lang` (422) thì gửi lại không có tham số này; quá tải (429) thì chờ 1,2 giây rồi thử lại một lần. Gửi 2 truy vấn một lúc. Kết quả Brave không vào bộ nhớ đệm vì điều khoản chỉ cho lưu tạm.
- Không cào trang kết quả Google, Bing và không xoay vòng proxy để né captcha.
- Chưa kiểm chứng với khóa thật: Brave có tôn trọng ngoặc kép với cụm tiếng Việt như Google không, và độ phủ trang tiếng Việt của Brave so với Google [CẦN KIỂM CHỨNG].

## So khớp (`match.ts`)

- Lập chỉ mục mọi cụm 5 âm tiết của trang nguồn, tìm các đoạn khớp nguyên văn dài nhất.
- Nối hai đoạn khớp liền nhau nếu khoảng hở mỗi bên không quá 3 âm tiết, hoặc khoảng hở dài đến 12 âm tiết nhưng chỉ do thay từ (hai bên dài bằng nhau, khác nhau không quá 3 âm tiết).
- Bỏ đoạn trùng ngắn hơn 8 âm tiết (chỉnh được trên giao diện).
- Một âm tiết khớp nhiều nguồn thì gán cho nguồn có đoạn khớp dài nhất. Tỷ lệ trùng = số âm tiết được gán nguồn chia tổng số âm tiết (trừ phần loại trừ).
- Winnowing (chọn dấu vân tay) đã có sẵn cho kho tài liệu nội bộ ở giai đoạn 6.

## Bắt đoạn viết lại (`paraphrase.ts`, giai đoạn 3)

- Sau khi tìm xong, mọi câu của tài liệu chưa được phủ quá 50% bởi so khớp nguyên văn được so với từng câu trong các trang nguồn đã tải.
- Độ giống: cosine của vectơ gồm âm tiết mang nội dung và cặp âm tiết liền nhau. Chạy hoàn toàn trên máy, không tốn tiền.
- Từ 0,55 trở lên: đánh dấu diễn đạt lại (gạch sóng trên màn kết quả, tính riêng vào tỷ lệ "diễn đạt lại"). Từ 0,40 đến 0,55: vùng xám, chỉ tính khi mô hình chữ qua KingOfAPI xác nhận cùng ý. Không bật KingOfAPI thì vùng xám không được tính.
- Ngưỡng hiệu chỉnh trên bộ mẫu nhỏ: 8 câu viết lại cho độ giống 0,47 đến 0,81; 6 câu cùng chủ đề nhưng khác ý tối đa 0,37. [CẦN KIỂM CHỨNG trên bộ mẫu lớn]
- Từ bản 0.3.0: tùy chọn so nghĩa câu ở vùng xám bằng mô hình paraphrase-multilingual-MiniLM-L12-v2 chạy trên máy (khoảng 118 MB, tải lần đầu). Độ giống nghĩa từ 0,80: tính là viết lại; 0,65 đến 0,80: hỏi lại mô hình AI qua KingOfAPI nếu có. [CẦN KIỂM CHỨNG ngưỡng]. Mô hình chỉ dùng cho câu đã qua lọc từ vựng (từ 0,40), nên câu viết lại bằng từ ngữ khác hẳn vẫn chưa bắt được.
- Câu chỉ được so với trang đã tải. Đoạn viết lại từ trang không xuất hiện trong kết quả tìm kiếm của bất kỳ câu nào sẽ không được phát hiện.

## Mô hình chữ qua KingOfAPI

- Máy chủ tự dựng câu lệnh; ứng dụng chỉ gửi cặp câu hoặc ảnh trang, nên tài khoản người dùng không dùng máy chủ để gọi mô hình tùy ý.
- Xác nhận vùng xám: tối đa 10 cặp mỗi lần, trả về đúng hoặc sai.
- Đọc PDF chụp: trang không có lớp chữ được vẽ thành ảnh JPEG trên máy rồi gửi mô hình chép lại. Ứng dụng nhắc người dùng xem lại vì mô hình có thể đọc sai hoặc tự thêm chữ.
- Ô "Tài liệu nội bộ" trên màn quét chặn mọi việc gửi nội dung qua mô hình chữ.
- Mã model của KingOfAPI lấy bằng GET /v1/models (mục Quản trị > Khóa API > Xem danh sách mã model) rồi ghi vào MODEL_CONFIRM, MODEL_OCR trong worker/wrangler.toml.
- Chọn cụm truy vấn bằng mô hình (từ 0.3.0, thử nghiệm, mặc định tắt): câu đại diện mỗi khối được gửi qua KingOfAPI (MODEL_QUERY, trống thì dùng MODEL_CONFIRM); mô hình phải chép nguyên văn cụm 6 đến 14 âm tiết từ câu, nếu không khớp thì dùng cách chấm điểm thường. Chưa so được hai cách vì cần khóa và bộ mẫu thật.
- Chưa làm: tìm web qua công cụ của Claude trên KingOfAPI (kế hoạch chỉ ghi là dự phòng, cần khóa để thử).

## Kho nội bộ và so nhiều tệp (`local.ts`, giai đoạn 6)

- Kho tài liệu nội bộ lưu trên từng máy (IndexedDB). Mỗi tài liệu được lưu dấu vân tay winnowing (cụm 5 âm tiết, cửa sổ 4). Khi quét, chỉ tài liệu có từ 2 dấu vân tay chung trở lên mới được so chi tiết.
- Nguồn từ kho được gộp vào báo cáo cùng nguồn web, ghi là "Kho tài liệu nội bộ".
- So nhiều tệp: so từng cặp, báo phần của tệp A trùng tệp B và ngược lại.
- Tự cập nhật (từ 0.3.0): bản Windows đọc latest.yml trên Releases của kho công khai, tải bản mới ở nền rồi hỏi khởi động lại. Bản 0.2.1 trở về trước chưa có tính năng này, cần cài tay bản 0.3.0 một lần.
- Chưa làm: ký số bộ cài (cần chứng thư ký mã do anh mua; khi có, thêm vào biến bí mật của GitHub là xong).

## Máy chủ và chế độ khóa riêng (từ 0.4.0)

- Máy chủ PHP + MySQL (`server-php/qdv-api`) cho hosting chia sẻ có cPanel, cùng cách gọi với bản Cloudflare: băm mật khẩu PBKDF2-SHA256 100.000 vòng, phiên ký HMAC 7 ngày, khóa tạm 15 phút sau 5 lần sai, hạn mức tháng, bộ nhớ đệm kết quả tìm kiếm 30 ngày, nhật ký dùng. Tìm nhiều câu cùng lúc bằng curl_multi. Tải trang hộ bản web: chỉ http/https, cổng 80/443, chặn địa chỉ nội bộ sau khi phân giải tên miền và ghim IP đã kiểm tra để tránh đổi DNS giữa chừng, giới hạn 6 MB, tối đa 5 lần chuyển hướng.
- Đã chạy thử trên Apache 2.4 + PHP 8.3 + MariaDB 10.11 (có .htaccess, có và không có mod_rewrite), và SQLite. Chưa thử trên chính StableHost (có thể là LiteSpeed, có ModSecurity) và PHP 7.4.
- Chế độ khóa riêng: ứng dụng gọi thẳng Serper, DataForSEO, KingOfAPI bằng khóa người dùng nhập. Bản Windows gọi qua tiến trình chính nên không bị chặn CORS, tự tải trang nguồn, khóa mã hóa bằng DPAPI qua safeStorage. Bản web gọi thẳng từ trình duyệt; không có máy chủ tải hộ nên chỉ so đoạn trích, tỷ lệ trùng thấp hơn thực tế. Có bộ nhớ đệm 400 truy vấn gần nhất trên máy, 30 ngày. Chưa biết Serper, DataForSEO, KingOfAPI có cho gọi thẳng từ trình duyệt không [CẦN KIỂM CHỨNG].

## Phát hiện nội dung AI (`ai.ts`, `app/src/workers/lm.worker.ts`, giai đoạn 5)

Điểm hiển thị là "điểm giống văn AI", không phải xác suất đã kiểm chứng. Mức tin cậy luôn ghi thấp hoặc rất thấp.

1. Văn phong (chạy ngay, không cần mô hình): độ dao động độ dài câu, mật độ cụm từ khuôn mẫu (ngoài ra, bên cạnh đó, đóng vai trò quan trọng, góp phần…), tỷ lệ câu kết thúc bằng dấu chấm, độ đa dạng từ vựng. Trọng số phỏng đoán [CẦN KIỂM CHỨNG].
2. Mô hình ngôn ngữ trên máy: Qwen2.5 0.5B Instruct bản ONNX lượng tử 8 bit (khoảng 500 MB, tải từ Hugging Face lần đầu, lưu trong bộ nhớ đệm của ứng dụng). Với mỗi câu (tối đa 40 câu), tính log-loss trung bình và entropy dự đoán; tỷ lệ loss/entropy thấp là văn "dễ đoán", dấu hiệu thường gặp ở văn AI. Giống phương pháp Binoculars nhưng dùng một mô hình thay vì hai. Văn bản không rời khỏi máy.
3. Điểm gộp: mô hình 60%, văn phong 40%.
4. Hiệu chỉnh: người dùng gắn nhãn "văn người viết" hoặc "văn AI viết" cho văn bản đã biết chắc. Có đủ 5 mẫu mỗi loại, ứng dụng chọn ngưỡng tách hai nhóm tốt nhất trên chính các mẫu đó và báo kết luận nghiêng về bên nào. Chỉ lưu điểm số, không lưu nội dung.
5. Tùy chọn: nhận xét văn phong qua KingOfAPI (MODEL_CONFIRM), chỉ mô tả dấu hiệu, không chấm điểm. Bị chặn khi tích "Tài liệu nội bộ".

Chưa kiểm chứng: môi trường phát triển không tải được mô hình nên phần chấm bằng mô hình chưa chạy thật lần nào. Đã thử: phần văn phong, giao diện, đường lỗi khi không tải được mô hình. Qwen2.5 0.5B nhỏ, khả năng tiếng Việt hạn chế; độ chính xác với văn tiếng Việt chưa biết. Chưa có API thương mại (GPTZero, Copyleaks) vì giá API phải liên hệ bán hàng.

## Đã kiểm thử

Bộ mẫu trong `packages/core/src/demo.ts`: 5 trang giả lập (văn bản tự soạn về sức khỏe trẻ em), các tài liệu thử: chép nguyên văn, trộn nhiều nguồn có sửa từ, Unicode tổ hợp, trích dẫn và tài liệu tham khảo, nguồn chỉ có trên Bing, trang chặn tải, văn bản tự viết. 32 bài kiểm thử đạt, gồm: chép nguyên văn ra trên 95% với tối đa 2 lượt tìm; văn bản tự viết ra 0%; danh sách loại trừ; dừng khi hết hạn mức; tính lại khi bỏ qua nguồn.

## Chưa kiểm chứng (cần chạy với khóa thật)

- Độ chính xác trên Google và Bing thật: cần bộ mẫu từ bài báo, luận văn thật và khóa Serper. Đây là điểm duyệt của giai đoạn 1.
- Cách Google xử lý cụm tiếng Việt đặt dấu kiểu cũ (`hoà`) trong truy vấn chính xác.
- Bóc chữ HTML trên các trang tin Việt Nam thật (đã thử trên HTML mẫu, chưa thử trang thật vì môi trường phát triển không truy cập được web).
- Mã vùng và ngôn ngữ của DataForSEO cho Bing Việt Nam.
- Thời gian băm mật khẩu trên Worker gói miễn phí (giới hạn 10 ms CPU mỗi lần gọi).

## Giới hạn

- Bài viết lại hoàn toàn khó tìm qua công cụ tìm kiếm; phần bắt đoạn viết lại bằng so nghĩa thuộc giai đoạn 3.
- Lấy mẫu có thể sót đoạn chép ngắn nằm giữa hai câu được chọn. Ví dụ trong bộ mẫu: đoạn bị sửa ở đầu cả hai câu bị sót ở chế độ Chuẩn, chỉ tìm ra ở chế độ Kỹ.
- Danh sách từ phổ thông là tự soạn, chưa phải bảng tần suất đo trên kho văn bản lớn.
- Ai đó cố nhập sai mật khẩu 5 lần sẽ khóa tạm tài khoản 15 phút, kể cả tài khoản quản trị.
