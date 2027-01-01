# Hướng dẫn cài đặt Content Checker PCGX

Từ bản 1.0.5 ứng dụng đổi tên từ "Quét đạo văn" thành Content Checker PCGX và bật khóa bản quyền. Tên tệp cài đặt (QuetDaoVan-Setup) và thư mục dữ liệu (%APPDATA%\Quet Dao Van) giữ nguyên để bản cũ tự cập nhật lên được và không mất lịch sử quét.

Có ba cách dùng, từ dễ đến đầy đủ:

1. Dùng thử (thẻ "Dùng thử" ở màn đăng nhập): không cần gì, không tìm trên mạng.
2. Chạy thử quét thật bằng khóa riêng (thẻ "Khóa API riêng"): chỉ cần khóa Serper (Google), không cần máy chủ. Hợp để anh tự thử trước.
3. Dựng máy chủ trên StableHost: có tài khoản quản trị, tạo tài khoản cho người khác, hạn mức, nhật ký dùng, bộ nhớ đệm dùng chung. Khóa API nằm trên máy chủ, người dùng không thấy khóa.

## Tải ứng dụng

- Bộ cài Windows: mục Releases của kho, tệp `QuetDaoVan-Setup-<phiên bản>.exe`. Bộ cài chưa ký số nên Windows SmartScreen cảnh báo lần đầu: bấm "More info" rồi "Run anyway". Từ bản 0.3.0, ứng dụng tự cập nhật khi có bản mới.
- Bản web: https://thachhoang90.github.io/PCGX-content-thsky/

## Lấy khóa dịch vụ tìm kiếm

### Serper (kết quả Google, bắt buộc)

1. Đăng ký tại serper.dev, có lượt dùng miễn phí ban đầu. [CẦN KIỂM CHỨNG số lượt và hạn dùng trên trang của họ]
2. Vào mục API Key, sao chép khóa.

### Brave Search (nguồn dự phòng khi Serper chưa có khóa hoặc hết lượt, từ bản 1.0.6)

Khi Serper chưa có khóa, hết lượt hoặc báo lỗi, ứng dụng tự chuyển sang Brave Search và ghi rõ trên báo cáo đã dùng nguồn nào. Không có Serper thì Brave là nguồn tìm chính.

1. Đăng ký tại api-dashboard.search.brave.com (Brave Search API), chọn gói Search. Theo trang giá của Brave (xem ngày 01/01/2027): 5 USD cho 1.000 lượt, mỗi tháng tặng 5 USD tín dụng, tức khoảng 1.000 lượt miễn phí mỗi tháng. Brave có thể đòi thêm thẻ thanh toán khi đăng ký. [CẦN KIỂM CHỨNG khi đăng ký: cách tính tín dụng miễn phí và điều kiện thẻ]
2. Vào mục API Keys, tạo khóa và sao chép.
3. Nhập khóa:
   - Chế độ khóa riêng: ô "Khóa Brave Search" ở màn đăng nhập (thẻ Khóa API riêng) hoặc Cài đặt > Khóa riêng.
   - Máy chủ StableHost: Quản trị > Khóa API > "Khóa Brave Search (dự phòng)".

Điều khoản của Brave chỉ cho lưu tạm kết quả tìm kiếm, nên ứng dụng không đưa kết quả Brave vào bộ nhớ đệm 30 ngày như Serper: tìm lại cùng câu sẽ tốn lượt lại. Bản web có thể không gọi thẳng được Brave (dịch vụ có thể chặn gọi từ trang web) [CẦN KIỂM CHỨNG]; khi đó dùng bản Windows hoặc máy chủ.

Không dùng cách cào trực tiếp trang kết quả Google hay Bing: trái điều khoản của họ, hay bị chặn bằng captcha, và có thể làm IP mạng cơ quan bị chặn. Google Custom Search API và Bing Search API chính thức đã ngừng nhận khách mới hoặc đã đóng, nên không dùng được làm nguồn dự phòng.

### DataForSEO (kết quả Bing, dự phòng, có thể bỏ qua lúc đầu)

1. Đăng ký tại dataforseo.com.
2. Trong trang quản lý, mục API Access, lấy API login và API password (khác mật khẩu đăng nhập trang).

### KingOfAPI (mô hình chữ, tùy chọn)

Dùng cho: xác nhận câu nghi viết lại, đọc PDF chụp thành chữ, nhận xét văn phong, chọn cụm tìm kiếm. Lấy khóa trong trang tài khoản kingofapi.store. Mã model lấy bằng nút "Lấy danh sách mã model" trong ứng dụng.

## Cách 2: chạy thử bằng khóa riêng

1. Mở ứng dụng, ở màn đăng nhập chọn thẻ "Khóa API riêng".
2. Dán khóa Serper hoặc khóa Brave Search, hoặc cả hai (và DataForSEO, KingOfAPI nếu có), bấm "Bắt đầu dùng".
3. Quét như bình thường. Mỗi câu được tìm tốn một lượt Serper của anh. Số lượt đã dùng trong tháng hiện ở mục Cài đặt.

Khác nhau giữa hai bản:

- Bản Windows: đầy đủ. Ứng dụng tự tải trang nguồn về so cả trang. Khóa được mã hóa bằng tài khoản Windows và chỉ gửi tới chính dịch vụ đó.
- Bản web: khóa nằm trong trình duyệt (không mã hóa), và trình duyệt không tải được trang nguồn nên chỉ so đoạn trích kết quả tìm kiếm, tỷ lệ trùng thấp hơn thực tế. Một số dịch vụ có thể chặn gọi thẳng từ trang web; khi đó ứng dụng báo rõ và anh dùng bản Windows hoặc cách 3. [CẦN KIỂM CHỨNG Serper, DataForSEO, KingOfAPI có cho gọi thẳng từ trình duyệt hay không]

Không nên dùng cách này trên máy dùng chung, và không đưa khóa cho người khác: ai có khóa là dùng được tiền trong tài khoản dịch vụ.

## Cách 3: dựng máy chủ trên StableHost

Máy chủ là một thư mục PHP nhỏ (`qdv-api`) chạy trên gói hosting chia sẻ có cPanel, dùng một cơ sở dữ liệu MySQL. Không cần dòng lệnh. Tên mục trong cPanel có thể khác đôi chút theo giao diện StableHost. [CẦN KIỂM CHỨNG tên mục trên cPanel của gói anh dùng]

### Bước 1. Tạo cơ sở dữ liệu MySQL

1. Đăng nhập cPanel, mở "MySQL Database Wizard".
2. Đặt tên cơ sở dữ liệu, ví dụ `qdv`. cPanel tự thêm tiền tố, thành dạng `tenhosting_qdv`. Ghi lại tên đầy đủ.
3. Tạo người dùng cơ sở dữ liệu, ví dụ `qdvuser`, đặt mật khẩu mạnh (bấm Password Generator). Ghi lại tên đầy đủ (`tenhosting_qdvuser`) và mật khẩu.
4. Ở bước gán quyền, tích "ALL PRIVILEGES", bấm Next.

### Bước 2. Tải thư mục máy chủ lên

1. Vào mục Releases của kho, tải tệp `qdv-api-<phiên bản>.zip`.
2. Trong cPanel, mở "File Manager", vào thư mục `public_html` (hoặc thư mục của tên miền phụ nếu anh muốn dùng tên miền riêng cho máy chủ).
3. Bấm Upload, chọn tệp zip. Tải xong, quay lại File Manager, bấm chuột phải vào tệp zip, chọn Extract. Được thư mục `qdv-api`. Xóa tệp zip.
4. Trong File Manager, bấm Settings (góc trên bên phải), tích "Show Hidden Files" để kiểm tra trong `qdv-api` có tệp `.htaccess`. Thiếu tệp này thì địa chỉ máy chủ sẽ phải thêm `/index.php` (xem phần Sự cố).

### Bước 3. Chọn phiên bản PHP

1. Trong cPanel, mở "Select PHP Version" (hoặc "MultiPHP Manager").
2. Chọn PHP 8.1 trở lên (tối thiểu 7.4).
3. Ở tab Extensions, bảo đảm có tích: `pdo_mysql`, `curl`, `mbstring`, `openssl`, `intl`.

### Bước 4. Bật HTTPS

Bản web chạy trên https nên máy chủ cũng phải có https. Trong cPanel, mở "SSL/TLS Status", chọn tên miền, bấm "Run AutoSSL" nếu chưa có chứng chỉ. Chứng chỉ miễn phí, tự gia hạn. [CẦN KIỂM CHỨNG gói StableHost của anh có AutoSSL]

### Bước 5. Chạy trang cài đặt

1. Mở trình duyệt tới `https://<tên miền của anh>/qdv-api/setup.php`.
2. Trang kiểm tra máy chủ. Dòng nào báo "chưa có" thì làm theo hướng dẫn ngay dòng đó (thường là bật thư viện ở Bước 3).
3. Điền: tên cơ sở dữ liệu, tên người dùng, mật khẩu ở Bước 1; tên đăng nhập và mật khẩu quản trị của anh (từ 10 ký tự); khóa Serper, DataForSEO, KingOfAPI nếu đã có (có thể nhập sau).
4. Bấm "Cài đặt". Trang báo đã cài xong, hiện địa chỉ máy chủ dạng `https://<tên miền>/qdv-api`, và tự xóa trang cài đặt. Nếu trang báo chưa tự xóa được, vào File Manager xóa tệp `setup.php`.
5. Kiểm tra: mở `https://<tên miền>/qdv-api/health`, thấy dòng có `"ok":true` là máy chủ chạy.

Trang cài đặt chỉ nhận cơ sở dữ liệu trên chính máy chủ (localhost), nên người lạ mở được trang cũng không cài được nếu không biết tên và mật khẩu cơ sở dữ liệu. Dù vậy, nên chạy trang cài đặt ngay sau khi tải thư mục lên.

### Bước 6. Đăng nhập và nhập khóa

1. Mở ứng dụng, ở màn đăng nhập bấm "Đổi máy chủ", nhập địa chỉ ở Bước 5, đăng nhập bằng tài khoản quản trị.
2. Vào Quản trị > Khóa API để nhập hoặc đổi khóa, chọn mã model KingOfAPI. Khóa lưu trên máy chủ, ứng dụng không bao giờ hiện lại khóa.

### Bước 7. Điền sẵn địa chỉ máy chủ cho bộ cài và bản web

Trong kho GitHub: Settings > Secrets and variables > Actions > tab Variables > New repository variable: tên `QDV_API_URL`, giá trị là địa chỉ máy chủ ở Bước 5. Lần phát hành sau, bộ cài và bản web sẽ điền sẵn địa chỉ này ở màn đăng nhập. Bỏ qua bước này thì người dùng tự nhập địa chỉ lần đầu.

### Tạo tài khoản cho người khác

Đăng nhập bằng tài khoản quản trị, vào Quản trị > Tài khoản > Tạo tài khoản. Đặt hạn mức lượt tìm mỗi tháng và chế độ được phép. Gửi cho người đó tên đăng nhập, mật khẩu, địa chỉ máy chủ và đường tải bộ cài (hoặc địa chỉ bản web).

### Sự cố thường gặp

- Ứng dụng báo "Không kết nối được máy chủ": kiểm tra địa chỉ có `https://` và đúng `/qdv-api`, mở thử `/health` trên trình duyệt.
- `/health` báo 404 hoặc trang lỗi, còn `https://<tên miền>/qdv-api/index.php/health` chạy: hosting không đọc tệp `.htaccess`. Dùng địa chỉ máy chủ `https://<tên miền>/qdv-api/index.php` trong ứng dụng.
- Đăng nhập được nhưng mọi việc khác báo "Chưa đăng nhập": hosting bỏ tiêu đề đăng nhập. Ứng dụng từ 0.4.0 đã gửi thêm tiêu đề dự phòng; nếu vẫn lỗi, báo tôi kèm phiên bản PHP.
- Quét báo lỗi 403 hoặc 406 dù khóa đúng: tường lửa ModSecurity của hosting chặn. Gửi yêu cầu hỗ trợ StableHost tắt ModSecurity cho thư mục `qdv-api`. [CẦN KIỂM CHỨNG]
- Quên mật khẩu quản trị, hoặc tài khoản quản trị bị khóa: trong File Manager, đổi tên `qdv-api/config.php` thành `config.cu.php`, tải lên lại tệp `setup.php` từ tệp zip, chạy trang cài đặt với đúng cơ sở dữ liệu cũ và tên đăng nhập quản trị cũ, mật khẩu mới. Trang đặt lại mật khẩu cho tài khoản đó, giữ nguyên dữ liệu và các tài khoản khác. Khóa API đã nhập trong ứng dụng vẫn còn; khóa chỉ nằm trong `config.cu.php` thì nhập lại ở Quản trị > Khóa API. Xong thì xóa `config.cu.php`.

### Sao lưu

Dữ liệu trên máy chủ chỉ gồm tài khoản, nhật ký dùng và bộ nhớ đệm tìm kiếm. Sao lưu bằng cPanel > Backup > tải bản sao cơ sở dữ liệu MySQL, và tải về tệp `qdv-api/config.php` (chứa mật khẩu và khóa, cất ở nơi an toàn).

## Quét theo phân đoạn (từ bản 1.0.6)

Ở màn Quét mới, bật "Quét theo phân đoạn" rồi chọn:

- Theo câu: tìm từng câu từ 8 âm tiết trở lên. Khó sót đoạn chép ngắn nằm lẫn trong bài, nhưng tốn lượt nhiều nhất (tối đa một lượt mỗi câu).
- Theo đoạn: mỗi đoạn văn tìm câu đặc trưng nhất, đoạn dài tìm 2 đến 3 câu. Ít lượt hơn.

Câu nào đã được một trang nguồn phủ thì bỏ qua, nên bài chép nguyên một bài báo chỉ tốn vài lượt đầu. Báo cáo có mục "Các cụm đã tìm trên mạng" liệt kê từng cụm, công cụ đã dùng và số kết quả; danh sách nguồn có link bài trùng để mở ra so.

Lưu ý: chế độ Dùng thử chỉ so với 5 trang mẫu trong ứng dụng, không tìm trên mạng. Bài thật quét ở chế độ Dùng thử luôn ra 0%.

## Mạng cơ quan dùng proxy (bản Windows, từ bản 1.0.6)

Cài đặt > Mạng và proxy (hoặc dòng "Mạng cơ quan bắt đi qua proxy?" ở màn đăng nhập):

1. Bật "Dùng proxy cho ứng dụng".
2. Nhập proxy, mỗi dòng một proxy, dạng `máy:cổng`, ví dụ `10.0.0.1:3128`. Có thể thêm `http://`, `https://`, `socks5://` ở đầu, và `tên:mật khẩu@` nếu proxy cần đăng nhập.
3. Bấm "Kiểm tra kết nối" để thử từng proxy, rồi "Lưu".

Có nhiều proxy thì ứng dụng dùng proxy đầu tiên, chỉ chuyển sang proxy sau khi proxy trước không kết nối được. Ô "Khi mọi proxy đều không kết nối được thì đi thẳng ra mạng" để tắt nếu mạng cơ quan bắt buộc qua proxy. Mật khẩu proxy được mã hóa bằng tài khoản Windows. Tắt công tắc thì ứng dụng dùng cài đặt mạng của Windows như trước.

Proxy chỉ để đi qua mạng cơ quan. Ứng dụng không xoay vòng proxy để né captcha của Google, Bing: ứng dụng tìm qua API chính thức (Serper, Brave, DataForSEO) nên không gặp captcha. Bản web dùng proxy của trình duyệt và máy tính.

## Chi phí theo dõi ở đâu

- Có máy chủ: Quản trị > Nhật ký dùng, số lượt Google, Bing theo từng người và ước tính tiền theo đơn giá trong `config.php` (`price_google`, `price_bing`).
- Dùng khóa riêng: mục Cài đặt, số lượt trên máy đó trong tháng.
- Số dư thật xem trên trang quản lý của Serper, DataForSEO, KingOfAPI.

## Máy chủ Cloudflare (cách cũ, vẫn dùng được)

Thư mục `worker` là bản máy chủ cho Cloudflare Workers + D1, cùng cách gọi với bản PHP. Chỉ cần khi anh muốn chạy trên Cloudflare thay vì StableHost; cần Node.js và dòng lệnh `wrangler`. Các lệnh: `npx wrangler d1 create qdv`, `npm -w worker run db:init:remote`, `npx wrangler secret put SESSION_SECRET` (và các khóa), `npx wrangler deploy`, `npm run create-admin`.

## Nơi lưu tệp xuất và dọn dung lượng (từ bản 1.0.1)

Cả hai nằm trong mục Cài đặt.

Nơi lưu tệp xuất (bản Windows): chọn một thư mục mặc định cho báo cáo PDF, Word, HTML và nhật ký CSV, hoặc chọn thư mục riêng cho từng loại. Có ba tùy chọn: hỏi nơi lưu mỗi lần (hộp thoại mở sẵn ở thư mục đã chọn), chia thư mục con theo tháng (ví dụ 2026-12), mở thư mục chứa tệp sau khi lưu. Khi tắt "hỏi nơi lưu", tệp được lưu thẳng, trùng tên thì tự thêm số (2), (3). Nếu thư mục đã chọn không còn (rút USB, ngắt ổ mạng), ứng dụng hỏi nơi lưu. Cài đặt lưu ở tệp export-settings.json trong thư mục dữ liệu của ứng dụng (%APPDATA%).

Bản web không chọn được thư mục: trình duyệt lưu vào thư mục Tải xuống, PDF đi qua hộp thoại in. Muốn chọn nơi lưu từng tệp, bật "Hỏi vị trí lưu từng tệp trước khi tải xuống" trong cài đặt Chrome hoặc Edge.

Dọn dung lượng: ứng dụng đo và liệt kê từng loại dữ liệu nó tạo ra trên máy, người dùng chọn loại cần xóa và xác nhận trước khi xóa.

| Mục | Có ở | Mặc định | Xóa thì sao |
| --- | --- | --- | --- |
| Bộ nhớ đệm trình duyệt bên trong ứng dụng | Windows | chọn sẵn | Tự tạo lại; phần đồ họa xóa ở lần mở sau |
| Tệp tạm khi xuất PDF | Windows | chọn sẵn | Không ảnh hưởng |
| Bộ cài bản cập nhật đã tải | Windows | chọn sẵn | Không ảnh hưởng; khóa lại khi đang tải hoặc chờ cài bản mới |
| Báo cáo sự cố | Windows | chọn sẵn | Không ảnh hưởng |
| Bộ nhớ đệm kết quả tìm kiếm (chế độ khóa riêng) | cả hai | không | Quét lại cùng nội dung tốn lượt tìm kiếm |
| Mô hình phát hiện AI, khoảng 520 MB | cả hai | không | Lần sau phải tải lại |
| Mô hình so nghĩa câu, khoảng 118 MB | cả hai | không | Lần sau phải tải lại |

Lịch sử quét xóa riêng theo mốc (cũ hơn 30, 90, 180, 365 ngày hoặc tất cả). Kho tài liệu nội bộ chỉ hiện dung lượng, xóa từng tài liệu trong mục Kho. Không mục nào đụng tới tệp đã xuất, khóa API hay cài đặt.

Bản Windows tự dọn tệp tạm và bộ cài cập nhật đã dùng mỗi khi mở ứng dụng (tắt được trong mục Dọn dung lượng).

## Khóa bản quyền và quản trị khóa (từ bản 1.0.2, bật từ bản 1.0.5)

Làm theo cách của AI Studio PCGX 1.2.6. Mục đích là hạn chế chép bộ cài cho người không được phép, không phải chặn tuyệt đối.

- Khóa dạng `QDV1-XXXXX-...`, không gắn với máy, không cần máy chủ. Mỗi khóa ghi tên người dùng, ngày cấp, hạn dùng (có thể không hết hạn) và mã khóa, được ký bằng chữ ký số Ed25519.
- Tài khoản quản trị khóa nằm trên máy của anh (bản Windows): ứng dụng tạo một cặp khóa; khóa bí mật được mã hóa bằng mật khẩu quản trị (scrypt, AES-256-GCM) trong tệp `quan-tri.json` ở thư mục dữ liệu của ứng dụng (%APPDATA%), không bao giờ vào kho mã. Sai mật khẩu 5 lần liền thì chờ 1 phút.
- Bản phát cho người dùng chỉ mang khóa công khai (ghi trong `app/src/lib/licenseConfig.ts`) để kiểm chữ ký. Danh sách trống thì ứng dụng không bắt nhập khóa.
- Khóa của AI Studio PCGX (AIS1) không dùng được ở ứng dụng này và ngược lại, kể cả khi hai ứng dụng dùng chung một tài khoản quản trị.
- Khi đã bật, màn nhập khóa hiện trước màn đăng nhập ở cả bản Windows và bản web, áp dụng cho mọi cách dùng (Tài khoản, Khóa API riêng, Dùng thử). Bản web kiểm khóa ngay trong trình duyệt, không có mục quản trị.
- Thu hồi: bấm Thu hồi trong danh sách khóa đã cấp, rồi gửi mã các khóa đã thu hồi để ghi vào `REVOKED_KEY_IDS`; khóa đó ngừng chạy từ bản dựng sau (ứng dụng không gọi máy chủ để kiểm).
- Giới hạn: kho mã công khai, nên người rành lập trình có thể tự dựng một bản bỏ phần kiểm khóa. Khóa chặn được việc chép bộ cài cho nhau, không chặn được người tự dựng ứng dụng từ mã nguồn.
- Tài khoản trên máy chủ PHP (mục Quản trị máy chủ) là việc khác: dùng khi anh dựng máy chủ để chia hạn mức và giữ khóa API trên máy chủ.

Các bước bật khóa:

1. Trong bản Windows, ở màn đăng nhập bấm "Quản trị khóa bản quyền" (hoặc vào Cài đặt). Đặt mật khẩu quản trị (ít nhất 8 ký tự, ghi lại ở chỗ an toàn) và bấm Tạo tài khoản quản trị. Muốn dùng chung tài khoản quản trị với AI Studio PCGX thì nhập mật khẩu quản trị của AI Studio rồi bấm "Nhận file quản trị đã sao lưu" và chọn file quản trị của AI Studio (file sao lưu, hoặc `quan-tri.json` trong thư mục dữ liệu của AI Studio).
2. Bấm Sao lưu file quản trị, cất file ra ổ khác. Mất file và mật khẩu thì không cấp thêm được khóa cho bản đang chạy.
3. Bấm Chép khóa công khai và gửi chuỗi đó để dựng bản có bật khóa. Không gửi mật khẩu hay file quản trị.
4. Trước khi cài bản có bật khóa, tự cấp cho mình một khóa (Cấp khóa mới) và chép ra chỗ an toàn. Quên bước này cũng không sao: màn nhập khóa có nút "Tôi là quản trị, cần cấp khóa".
5. Cấp khóa cho người khác: ghi tên, chọn hạn nếu cần, bấm Tạo khóa, bấm Chép khóa để gửi họ.

## Thử phần phát hiện AI

1. Mở mục Phát hiện AI, dán một văn bản dài trên 300 âm tiết, bấm "Phân tích văn phong (nhanh)". Phần này chạy ngay, không cần mạng.
2. Bấm "Chấm bằng mô hình trên máy". Lần đầu ứng dụng tải khoảng 500 MB từ Hugging Face; máy cần mạng và khoảng 2 GB RAM trống. Mỗi câu mất khoảng 1 đến vài giây tùy máy [CẦN KIỂM CHỨNG].
3. Chuẩn bị ít nhất 5 bài chắc chắn do người viết (ví dụ bài đã đăng trước năm 2022) và 5 bài do AI viết (nhờ ChatGPT, Claude, Gemini viết cùng chủ đề). Chấm từng bài rồi bấm "Đây là văn người viết" hoặc "Đây là văn AI viết".
4. Báo lại cho tôi: điểm của từng bài, máy chạy có chậm hay lỗi gì, và sau hiệu chỉnh ứng dụng tách đúng được bao nhiêu phần trăm.
