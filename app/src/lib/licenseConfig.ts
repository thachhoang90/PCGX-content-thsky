// Cấu hình bản quyền đóng vào bản dựng (bật từ bản 1.0.5).
// ADMIN_PUBLIC_KEYS: khóa công khai của tài khoản quản trị (chép ở Cài đặt, mục Quản trị khóa bản quyền).
// Danh sách trống thì ứng dụng không bắt nhập khóa. Khóa công khai không phải bí mật; tuyệt đối
// không ghi khóa bí mật, file quản trị hay mật khẩu quản trị vào đây (kho mã này công khai).
// REVOKED_KEY_IDS: mã các khóa đã thu hồi; khóa có mã ở đây không dùng được từ bản dựng sau.

// Bản 1.0.5: khóa công khai của tài khoản quản trị Mr. Thach gửi ngày 31/12/2026.
export const ADMIN_PUBLIC_KEYS: readonly string[] = ['DkZk01KXkDcn8zU4HJcJ52UjDIVwY19zvRZBCSxELGc'];

export const REVOKED_KEY_IDS: readonly string[] = [];
