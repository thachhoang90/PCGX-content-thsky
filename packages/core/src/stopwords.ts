/**
 * Âm tiết rất phổ biến trong tiếng Việt (hư từ, đại từ, từ chỉ số lượng, động từ thông dụng).
 * Danh sách tự soạn để chấm độ đặc trưng của câu. Chưa phải bảng tần suất đo trên kho văn bản lớn;
 * sẽ thay bằng bảng tần suất cặp âm tiết khi có bộ ngữ liệu (xem docs/THUAT_TOAN.md).
 */
import { syllableKey } from './normalize';

const RAW = `
và của là các những được trong cho với này có không một người đã sẽ đang
cũng thì mà nên vì nếu khi để từ đến tại về theo như hay hoặc nhưng còn
rất nhiều ít hơn nhất vẫn lại ra vào lên xuống đi làm bị do bởi qua sau trước
nào gì ai đâu sao thế vậy đó đây kia ấy này nọ mình ta tôi chúng họ anh chị em
ông bà nó cô chú bác cháu con cái chiếc việc sự cuộc điều nhau cùng mỗi từng
mọi tất cả toàn bộ phần số lần ngày năm tháng giờ hôm nay mai qua
thể có thể cần phải nên muốn biết thấy nói cho rằng là chỉ đều chưa đã từng
vừa mới sắp luôn thường hãy đừng chớ xin vâng dạ ạ nhé nhỉ à ừ ơi
trên dưới giữa ngoài trong bên cạnh đồng thời ngoài ra bên cạnh đó tuy nhiên
vì vậy do đó như vậy theo đó tóm lại nói chung cụ thể đặc biệt hiện nay
một hai ba bốn năm sáu bảy tám chín mười trăm nghìn ngàn triệu tỷ
khoảng gần hầu hết đa số thực ngay chính bản thân riêng chung
thì là mà lúc thời gian trường hợp vấn đề hình thức cách
`;

export const STOP_SYLLABLES: ReadonlySet<string> = new Set(
  RAW.split(/\s+/)
    .filter(Boolean)
    .map((w) => syllableKey(w)),
);

/** Cụm mở đầu câu mang tính khuôn mẫu: câu bắt đầu bằng chúng bị trừ điểm. */
const BOILERPLATE_STARTS_RAW = [
  'theo đó', 'như vậy', 'tóm lại', 'nói chung', 'ngoài ra', 'bên cạnh đó', 'tuy nhiên', 'vì vậy', 'do đó',
  'kính gửi', 'xin chào', 'trân trọng', 'cảm ơn', 'xin cảm ơn', 'thân gửi', 'kính thưa', 'chúc', 'liên hệ',
  'xem thêm', 'đọc thêm', 'nguồn', 'ảnh', 'ảnh minh họa', 'hotline', 'địa chỉ', 'tin liên quan',
];

export const BOILERPLATE_STARTS: ReadonlyArray<string[]> = BOILERPLATE_STARTS_RAW.map((p) =>
  p.split(' ').map((w) => syllableKey(w)),
);
