/**
 * Bộ mẫu thử tiếng Việt. Các "trang web" dưới đây là văn bản tự soạn cho kiểm thử,
 * không chép từ nguồn nào. Mỗi trang có thêm phần menu, chân trang như trang thật.
 */
import type { MockPage } from './mock';

export const PAGE_A: MockPage = {
  url: 'https://suckhoe-a.example.vn/sot-xuat-huyet-o-tre',
  title: 'Sốt xuất huyết ở trẻ em: dấu hiệu cảnh báo cha mẹ cần biết',
  text: `Trang chủ | Tin tức | Sức khỏe trẻ em
Sốt xuất huyết ở trẻ em: dấu hiệu cảnh báo cha mẹ cần biết
Sốt xuất huyết Dengue là bệnh truyền nhiễm cấp tính do virus Dengue gây ra và lây truyền chủ yếu qua muỗi vằn Aedes aegypti. Bệnh thường bùng phát mạnh vào mùa mưa, từ tháng 6 đến tháng 11 hằng năm tại các tỉnh phía Bắc.
Ở trẻ nhỏ, giai đoạn nguy hiểm nhất thường rơi vào ngày thứ ba đến ngày thứ bảy kể từ khi khởi phát sốt. Lúc này trẻ có thể hết sốt nhưng lại xuất hiện tình trạng thoát huyết tương, dẫn tới sốc nếu không được phát hiện kịp thời.
Cha mẹ cần đưa trẻ đến cơ sở y tế ngay khi thấy trẻ li bì, vật vã, nôn nhiều, đau bụng vùng gan, chân tay lạnh hoặc chảy máu chân răng, chảy máu mũi. Không tự ý dùng aspirin hay ibuprofen để hạ sốt cho trẻ vì các thuốc này làm tăng nguy cơ xuất huyết.
Biện pháp phòng bệnh hiệu quả nhất vẫn là diệt lăng quăng, bọ gậy, loại bỏ các vật dụng chứa nước đọng quanh nhà và cho trẻ ngủ màn kể cả ban ngày.
Bài viết liên quan | Liên hệ quảng cáo | Bản quyền thuộc về Báo Sức khỏe A`,
};

export const PAGE_B: MockPage = {
  url: 'https://benhvien-b.example.vn/tiem-chung/lich-tiem-vac-xin',
  title: 'Lịch tiêm vắc xin cho trẻ trong năm đầu đời',
  text: `Đặt lịch khám | Hotline 1900 0000
Lịch tiêm vắc xin cho trẻ trong năm đầu đời
Trong vòng 24 giờ đầu sau sinh, trẻ cần được tiêm mũi vắc xin viêm gan B sơ sinh để giảm nguy cơ lây truyền từ mẹ sang con. Vắc xin phòng lao BCG nên được tiêm càng sớm càng tốt, tốt nhất trong tháng đầu tiên.
Khi trẻ tròn 2 tháng tuổi, cha mẹ nên cho trẻ tiêm mũi đầu tiên của vắc xin phối hợp phòng bạch hầu, ho gà, uốn ván, bại liệt, viêm gan B và các bệnh do vi khuẩn Hib gây ra. Hai mũi tiếp theo cách nhau ít nhất một tháng.
Sau khi tiêm, trẻ có thể sốt nhẹ, quấy khóc hoặc sưng đỏ tại chỗ tiêm trong một đến hai ngày. Đây là phản ứng thường gặp và thường tự hết, cha mẹ chỉ cần chườm mát và cho trẻ bú nhiều hơn.
Bệnh viện B tiếp nhận tiêm chủng tất cả các ngày trong tuần, kể cả thứ Bảy và Chủ nhật.`,
};

export const PAGE_C: MockPage = {
  url: 'https://diendan-c.example.com/thread/dinh-duong-cho-tre-bieng-an',
  title: 'Dinh dưỡng cho trẻ biếng ăn',
  text: `Diễn đàn mẹ và bé > Dinh dưỡng
Biếng ăn là tình trạng trẻ ăn ít hơn nhu cầu trong thời gian kéo dài, thường gặp nhất ở lứa tuổi từ một đến năm tuổi. Nguyên nhân có thể do bệnh lý tiêu hóa, thiếu vi chất như kẽm, sắt hoặc do thói quen ăn uống chưa hợp lý.
Thay vì ép trẻ ăn, cha mẹ nên chia nhỏ bữa ăn, trình bày món ăn bắt mắt và để trẻ tự xúc khi đã đủ khả năng. Mỗi bữa ăn chỉ nên kéo dài khoảng ba mươi phút, quá thời gian này nên dọn đi và không cho trẻ ăn vặt trước bữa chính.
Nếu trẻ sụt cân, chậm tăng chiều cao hoặc có kèm theo nôn trớ, tiêu chảy kéo dài thì cần đưa trẻ đi khám chuyên khoa dinh dưỡng.`,
  blockFetch: true,
};

export const PAGE_D: MockPage = {
  url: 'https://tapchi-d.example.vn/bai-bao/hen-phe-quan',
  title: 'Hen phế quản ở trẻ em: chẩn đoán và kiểm soát',
  text: `Hen phế quản là bệnh viêm mạn tính đường thở thường gặp nhất ở trẻ em, đặc trưng bởi các đợt khò khè, ho, khó thở tái đi tái lại, thường nặng hơn về đêm và gần sáng. Các yếu tố khởi phát bao gồm nhiễm virus đường hô hấp, khói thuốc lá, bụi nhà, lông thú nuôi và thay đổi thời tiết đột ngột.
Mục tiêu điều trị là kiểm soát tốt triệu chứng, giảm tối đa số đợt cấp phải nhập viện và giúp trẻ sinh hoạt, học tập bình thường. Thuốc dự phòng dạng hít cần dùng đều đặn hằng ngày theo đúng chỉ định của bác sĩ, kể cả khi trẻ không có triệu chứng.`,
};

export const PAGE_E: MockPage = {
  url: 'https://blog-e.example.net/cham-soc-tre-so-sinh-mua-dong',
  title: 'Chăm sóc trẻ sơ sinh mùa đông',
  text: `Trẻ sơ sinh chưa tự điều hòa thân nhiệt tốt nên rất dễ bị hạ thân nhiệt khi nhiệt độ môi trường xuống thấp. Phòng ngủ của trẻ nên giữ ở mức hai mươi sáu đến hai mươi tám độ, tránh để gió lùa trực tiếp vào giường.
Khi tắm cho trẻ vào mùa đông, cha mẹ cần chuẩn bị sẵn nước ấm, khăn và quần áo, tắm nhanh trong phòng kín gió và lau khô người trẻ ngay sau khi tắm. Không nên ủ trẻ quá nhiều lớp chăn vì có thể khiến trẻ ra mồ hôi, nhiễm lạnh ngược hoặc tăng nguy cơ đột tử.`,
  engines: ['bing'],
};

export const CORPUS: MockPage[] = [PAGE_A, PAGE_B, PAGE_C, PAGE_D, PAGE_E];

/** Văn bản tự viết, không có trên "mạng" giả lập. */
export const ORIGINAL_PARAGRAPH = `Năm nay, phòng truyền thông của đơn vị thử nghiệm mô hình phát sóng trực tiếp tư vấn sức khỏe mỗi tối thứ Năm, mời các bác sĩ trẻ trả lời câu hỏi của phụ huynh gửi về qua mạng xã hội. Sau ba tháng, số lượt xem trung bình mỗi buổi tăng gần gấp đôi so với các video quay sẵn trước đây, đặc biệt ở nhóm phụ huynh có con dưới sáu tuổi.`;

export const ORIGINAL_PARAGRAPH_2 = `Nhóm biên tập rút ra kinh nghiệm rằng tiêu đề ngắn, nêu rõ lợi ích cho người xem và hình đại diện có khuôn mặt bác sĩ giúp buổi phát sóng giữ chân khán giả lâu hơn. Các câu hỏi được sắp xếp từ dễ đến khó, xen kẽ phần trình chiếu hình ảnh minh họa để người xem không bị mệt.`;

/** Trích nguyên văn 2 đoạn của trang A. */
export const DOC_VERBATIM_A = `Sốt xuất huyết Dengue là bệnh truyền nhiễm cấp tính do virus Dengue gây ra và lây truyền chủ yếu qua muỗi vằn Aedes aegypti. Bệnh thường bùng phát mạnh vào mùa mưa, từ tháng 6 đến tháng 11 hằng năm tại các tỉnh phía Bắc.
Ở trẻ nhỏ, giai đoạn nguy hiểm nhất thường rơi vào ngày thứ ba đến ngày thứ bảy kể từ khi khởi phát sốt. Lúc này trẻ có thể hết sốt nhưng lại xuất hiện tình trạng thoát huyết tương, dẫn tới sốc nếu không được phát hiện kịp thời.`;

/** Trộn: đoạn A, đoạn B sửa vài từ, đoạn tự viết, đoạn C (trang chặn tải) viết bằng dấu kiểu cũ và dạng tổ hợp. */
export const DOC_MIXED = [
  `Cha mẹ cần đưa trẻ đến cơ sở y tế ngay khi thấy trẻ li bì, vật vã, nôn nhiều, đau bụng vùng gan, chân tay lạnh hoặc chảy máu chân răng, chảy máu mũi.`,
  // B, thay "cha mẹ nên cho trẻ" -> "phụ huynh nên đưa bé", "ít nhất" -> "tối thiểu"
  `Khi trẻ tròn 2 tháng tuổi, phụ huynh nên đưa bé tiêm mũi đầu tiên của vắc xin phối hợp phòng bạch hầu, ho gà, uốn ván, bại liệt, viêm gan B và các bệnh do vi khuẩn Hib gây ra. Hai mũi tiếp theo cách nhau tối thiểu một tháng.`,
  ORIGINAL_PARAGRAPH,
  // C viết dấu kiểu cũ (hoà, thuỷ...) và Unicode tổ hợp (NFD)
  `Thay vì ép trẻ ăn, cha mẹ nên chia nhỏ bữa ăn, trình bày món ăn bắt mắt và để trẻ tự xúc khi đã đủ khả năng. Mỗi bữa ăn chỉ nên kéo dài khoảng ba mươi phút, quá thời gian này nên dọn đi và không cho trẻ ăn vặt trước bữa chính.`.normalize('NFD'),
].join('\n\n');

/** Có trích dẫn trong ngoặc kép từ trang D và mục tài liệu tham khảo. */
export const DOC_QUOTED = `${ORIGINAL_PARAGRAPH_2}
Theo tạp chí D, “Hen phế quản là bệnh viêm mạn tính đường thở thường gặp nhất ở trẻ em, đặc trưng bởi các đợt khò khè, ho, khó thở tái đi tái lại, thường nặng hơn về đêm và gần sáng.”
Tài liệu tham khảo
1. Tạp chí D (2025). Mục tiêu điều trị là kiểm soát tốt triệu chứng, giảm tối đa số đợt cấp phải nhập viện và giúp trẻ sinh hoạt, học tập bình thường.`;

/** Đoạn trang E (chỉ có trên Bing) cộng đoạn tự viết. */
export const DOC_BING_ONLY = `${ORIGINAL_PARAGRAPH}
Khi tắm cho trẻ vào mùa đông, cha mẹ cần chuẩn bị sẵn nước ấm, khăn và quần áo, tắm nhanh trong phòng kín gió và lau khô người trẻ ngay sau khi tắm. Không nên ủ trẻ quá nhiều lớp chăn vì có thể khiến trẻ ra mồ hôi, nhiễm lạnh ngược hoặc tăng nguy cơ đột tử.`;

/** Văn bản mẫu cho chế độ dùng thử trong ứng dụng. */
export const DEMO_DOCUMENT = [
  DOC_VERBATIM_A,
  DOC_MIXED,
  DOC_BING_ONLY,
  // câu viết lại từ trang A, để thử phần bắt đoạn diễn đạt lại
  'Không nên tự cho trẻ uống aspirin hoặc ibuprofen để hạ sốt bởi những thuốc này có thể làm tăng nguy cơ chảy máu.',
].join('\n\n');
