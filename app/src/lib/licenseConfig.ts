// Cấu hình bản quyền đóng vào bản dựng (bản 1.0.2).
// ADMIN_PUBLIC_KEYS: khóa công khai của tài khoản quản trị (chép ở Cài đặt, mục Quản trị khóa bản quyền).
// Danh sách trống thì ứng dụng không bắt nhập khóa. Khóa công khai không phải bí mật; tuyệt đối
// không ghi khóa bí mật, file quản trị hay mật khẩu quản trị vào đây (kho mã này công khai).
// REVOKED_KEY_IDS: mã các khóa đã thu hồi; khóa có mã ở đây không dùng được từ bản dựng sau.

export const ADMIN_PUBLIC_KEYS: readonly string[] = [];

export const REVOKED_KEY_IDS: readonly string[] = [];
