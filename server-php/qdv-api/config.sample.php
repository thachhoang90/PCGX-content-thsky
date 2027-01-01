<?php
// Tệp mẫu. Trang setup.php tự tạo config.php thật; không cần sửa tay tệp này.
// Không đưa config.php lên GitHub: tệp đó chứa mật khẩu cơ sở dữ liệu và khóa API.
return [
    'db_dsn' => 'mysql:host=localhost;dbname=TEN_CSDL;charset=utf8mb4',
    'db_user' => 'TEN_NGUOI_DUNG_CSDL',
    'db_pass' => 'MAT_KHAU_CSDL',
    'session_secret' => 'CHUOI_NGAU_NHIEN_IT_NHAT_32_KY_TU',
    // Khóa API có thể nhập ở đây hoặc trong ứng dụng: Quản trị > Khóa API.
    'serper_key' => '',
    // Brave Search API: nguồn dự phòng khi Serper chưa có khóa, hết lượt hoặc lỗi (từ 1.0.6)
    'brave_key' => '',
    'dataforseo_login' => '',
    'dataforseo_password' => '',
    'kingofapi_key' => '',
    'kingofapi_base' => 'https://kingofapi.store/v1',
    'model_confirm' => '',
    'model_ocr' => '',
    'model_query' => '',
    'cache_days' => 30,
    'price_google' => 0.001,
    'price_bing' => 0.002,
    'price_brave' => 0.005,
    'price_llm_in' => 0.06,
    'price_llm_out' => 0.3,
    'max_batch' => 10,
    'mock_search' => false,
    // Địa chỉ được gọi máy chủ từ trình duyệt. '*' cho mọi nơi (ứng dụng vẫn phải đăng nhập).
    'cors_origin' => '*',
];
