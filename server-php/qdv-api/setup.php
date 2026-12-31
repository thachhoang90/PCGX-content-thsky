<?php
/**
 * Trang cài đặt một lần cho máy chủ Quét đạo văn trên hosting chia sẻ.
 * Chạy được khi chưa có config.php. Cài xong, trang tự khóa (và tự xóa nếu hosting cho phép).
 * Chỉ nhận cơ sở dữ liệu MySQL trên chính máy chủ (localhost), nên người lạ mở trang này
 * cũng không cài được nếu không biết tên và mật khẩu cơ sở dữ liệu của anh.
 */

declare(strict_types=1);

require __DIR__ . '/lib/core.php';
require __DIR__ . '/lib/schema.php';

ini_set('display_errors', '0');
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-store');
header('X-Frame-Options: DENY');

function h($s): string
{
    return htmlspecialchars((string) $s, ENT_QUOTES, 'UTF-8');
}

$configPath = qdv_config_path();
$done = is_file($configPath);
$errors = [];
$okMsg = null;

$checks = [
    ['PHP 7.4 trở lên', version_compare(PHP_VERSION, '7.4.0', '>='), 'Đang chạy PHP ' . PHP_VERSION . '. Đổi phiên bản trong cPanel > Select PHP Version.'],
    ['Thư viện pdo_mysql', extension_loaded('pdo_mysql'), 'Bật pdo_mysql trong cPanel > Select PHP Version > Extensions.'],
    ['Thư viện curl', extension_loaded('curl'), 'Bật curl trong cPanel > Select PHP Version > Extensions.'],
    ['Thư viện mbstring', extension_loaded('mbstring'), 'Bật mbstring trong cPanel > Select PHP Version > Extensions.'],
    ['Thư viện openssl', extension_loaded('openssl'), 'Bật openssl trong cPanel > Select PHP Version > Extensions.'],
    ['Thư viện intl (nên có, để so mật khẩu tiếng Việt có dấu)', class_exists('Normalizer'), 'Bật intl trong cPanel > Select PHP Version > Extensions. Thiếu vẫn chạy được nếu mật khẩu không có dấu.'],
    ['Ghi được tệp vào thư mục này', is_writable(__DIR__), 'Đặt quyền thư mục qdv-api là 755 trong File Manager.'],
];
$blocking = array_filter($checks, function ($c) { return !$c[1] && strpos($c[0], 'nên có') === false; });

if (!$done && ($_SERVER['REQUEST_METHOD'] ?? '') === 'POST' && !$blocking) {
    $f = function ($k) { return trim((string) ($_POST[$k] ?? '')); };
    $dbHost = $f('db_host') ?: 'localhost';
    $dbName = $f('db_name');
    $dbUser = $f('db_user');
    $dbPass = (string) ($_POST['db_pass'] ?? '');
    $admin = $f('admin_user');
    $pass1 = (string) ($_POST['admin_pass'] ?? '');
    $pass2 = (string) ($_POST['admin_pass2'] ?? '');
    if (!in_array($dbHost, ['localhost', '127.0.0.1'], true)) $errors[] = 'Máy chủ cơ sở dữ liệu phải là localhost (hosting StableHost dùng localhost).';
    if (!preg_match('/^[A-Za-z0-9_]{1,64}$/', $dbName)) $errors[] = 'Tên cơ sở dữ liệu chỉ gồm chữ không dấu, số, gạch dưới (ví dụ tenhosting_qdv).';
    if ($dbUser === '') $errors[] = 'Thiếu tên người dùng cơ sở dữ liệu.';
    if (!preg_match('/^[a-zA-Z0-9._-]{3,32}$/', $admin)) $errors[] = 'Tên đăng nhập quản trị gồm 3 đến 32 ký tự: chữ không dấu, số, dấu chấm, gạch dưới, gạch ngang.';
    if (mb_strlen($pass1) < 10) $errors[] = 'Mật khẩu quản trị cần từ 10 ký tự.';
    if ($pass1 !== $pass2) $errors[] = 'Hai lần nhập mật khẩu quản trị không khớp.';

    if (!$errors) {
        $dsn = "mysql:host=$dbHost;dbname=$dbName;charset=utf8mb4";
        try {
            $pdo = new PDO($dsn, $dbUser, $dbPass, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
        } catch (Throwable $e) {
            $errors[] = 'Không kết nối được cơ sở dữ liệu. Kiểm tra lại tên cơ sở dữ liệu, tên người dùng, mật khẩu, và người dùng đã được gán vào cơ sở dữ liệu với quyền ALL PRIVILEGES chưa.';
        }
    }
    if (!$errors) {
        $cfg = [
            'db_dsn' => $dsn,
            'db_user' => $dbUser,
            'db_pass' => $dbPass,
            'session_secret' => random_secret(48),
            'serper_key' => $f('serper_key'),
            'dataforseo_login' => $f('dataforseo_login'),
            'dataforseo_password' => trim((string) ($_POST['dataforseo_password'] ?? '')),
            'kingofapi_key' => $f('kingofapi_key'),
            'kingofapi_base' => 'https://kingofapi.store/v1',
            'model_confirm' => '',
            'model_ocr' => '',
            'model_query' => '',
            'cache_days' => 30,
            'price_google' => 0.001,
            'price_bing' => 0.002,
            'price_llm_in' => 0.06,
            'price_llm_out' => 0.3,
            'max_batch' => 10,
            'mock_search' => false,
            'cors_origin' => '*',
        ];
        try {
            create_schema($pdo);
            $hasUser = (int) $pdo->query('SELECT COUNT(*) FROM users')->fetchColumn() > 0;
            $hp = hash_password($pass1);
            $t = now_ms();
            $st = $pdo->prepare('SELECT id FROM users WHERE username = ?');
            $st->execute([$admin]);
            $existing = $st->fetchColumn();
            if ($existing) {
                // Biết mật khẩu cơ sở dữ liệu là đủ chứng minh chủ máy chủ: đặt lại mật khẩu, mở khóa, giữ quyền quản trị
                $pdo->prepare("UPDATE users SET pass_hash = ?, pass_salt = ?, pass_iter = ?, role = 'admin', status = 'active', failed_attempts = 0, locked_until = NULL, token_version = token_version + 1, updated_at = ? WHERE id = ?")
                    ->execute([$hp['hash'], $hp['salt'], $hp['iter'], $t, $existing]);
            } else {
                $pdo->prepare("INSERT INTO users (username, display_name, role, pass_hash, pass_salt, pass_iter, monthly_quota, allowed_modes, created_at, updated_at) VALUES (?, ?, 'admin', ?, ?, ?, NULL, 'fast,standard,deep', ?, ?)")
                    ->execute([$admin, mb_substr($f('admin_name') ?: $admin, 0, 80, 'UTF-8'), $hp['hash'], $hp['salt'], $hp['iter'], $t, $t]);
            }
            $php = "<?php\n// Tạo bởi setup.php lúc " . gmdate('Y-m-d H:i') . " UTC. Chứa mật khẩu và khóa: không chia sẻ, không đưa lên GitHub.\nreturn " . var_export($cfg, true) . ";\n";
            if (file_put_contents($configPath, $php, LOCK_EX) === false) throw new RuntimeException('write');
            @chmod($configPath, 0600);
            $done = true;
            $selfDeleted = @unlink(__FILE__);
            $okMsg = !$hasUser
                ? 'Đã cài xong và tạo tài khoản quản trị ' . $admin . '.'
                : ($existing
                    ? 'Đã nối lại cơ sở dữ liệu có sẵn và đặt lại mật khẩu cho tài khoản ' . $admin . '. Các tài khoản khác giữ nguyên.'
                    : 'Đã nối lại cơ sở dữ liệu có sẵn và tạo thêm tài khoản quản trị ' . $admin . '. Các tài khoản khác giữ nguyên.');
            $okMsg .= $selfDeleted ? ' Trang cài đặt đã tự xóa.' : ' Hãy xóa tệp setup.php trong File Manager.';
        } catch (Throwable $e) {
            $errors[] = 'Cài đặt không xong: ' . ($e instanceof RuntimeException ? 'không ghi được tệp config.php vào thư mục.' : 'cơ sở dữ liệu báo lỗi khi tạo bảng.');
        }
    }
}

$scheme = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'http';
$apiUrl = $scheme . '://' . ($_SERVER['HTTP_HOST'] ?? 'ten-mien') . rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/qdv-api/setup.php')), '/');
?><!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Cài máy chủ Content Checker PCGX</title>
<style>
body{font-family:system-ui,Segoe UI,Arial,sans-serif;max-width:720px;margin:32px auto;padding:0 16px;color:#1a2332;line-height:1.5}
h1{font-size:22px}h2{font-size:17px;margin-top:28px}label{display:block;margin:10px 0 4px;font-weight:600}
input{width:100%;padding:8px;border:1px solid #c5cdd8;border-radius:6px;box-sizing:border-box;font-size:15px}
small{color:#5b6676}button{margin-top:20px;padding:10px 18px;background:#1f6feb;color:#fff;border:0;border-radius:6px;font-size:15px;cursor:pointer}
.err{background:#fdecec;border:1px solid #f3b4b4;padding:10px 14px;border-radius:6px}.ok{background:#e9f7ef;border:1px solid #a7dcbc;padding:10px 14px;border-radius:6px}
li.bad{color:#b42318}li.good{color:#16794b}code{background:#f1f3f6;padding:2px 5px;border-radius:4px}
</style></head><body>
<h1>Cài máy chủ Content Checker PCGX <?= h(QDV_VERSION) ?></h1>
<?php if ($done): ?>
  <?php if ($okMsg): ?><p class="ok"><?= h($okMsg) ?></p><?php else: ?><p class="ok">Máy chủ đã được cài trước đó. Trang này không dùng lại được. Nếu muốn cài lại, xóa tệp config.php trong File Manager rồi tải lại trang.</p><?php endif; ?>
  <p>Địa chỉ máy chủ để nhập vào ứng dụng (ô Địa chỉ máy chủ ở màn hình đăng nhập):</p>
  <p><code><?= h($apiUrl) ?></code></p>
  <p>Kiểm tra nhanh: mở <code><?= h($apiUrl) ?>/health</code>, thấy dòng có <code>"ok":true</code> là máy chủ chạy.</p>
<?php else: ?>
  <p>Trang này chạy một lần để tạo bảng dữ liệu, tài khoản quản trị và tệp cấu hình. Chuẩn bị trước một cơ sở dữ liệu MySQL trong cPanel (xem hướng dẫn).</p>
  <h2>Kiểm tra máy chủ</h2>
  <ul><?php foreach ($checks as $c): ?><li class="<?= $c[1] ? 'good' : 'bad' ?>"><?= h($c[0]) ?>: <?= $c[1] ? 'có' : 'chưa có. ' . h($c[2]) ?></li><?php endforeach; ?></ul>
  <?php if ($errors): ?><div class="err"><?php foreach ($errors as $e): ?><div><?= h($e) ?></div><?php endforeach; ?></div><?php endif; ?>
  <?php if (!$blocking): ?>
  <form method="post" autocomplete="off">
    <h2>1. Cơ sở dữ liệu MySQL</h2>
    <label>Máy chủ cơ sở dữ liệu</label><input name="db_host" value="localhost">
    <label>Tên cơ sở dữ liệu</label><input name="db_name" required placeholder="ví dụ tenhosting_qdv" value="<?= h($_POST['db_name'] ?? '') ?>">
    <label>Tên người dùng cơ sở dữ liệu</label><input name="db_user" required value="<?= h($_POST['db_user'] ?? '') ?>">
    <label>Mật khẩu người dùng cơ sở dữ liệu</label><input name="db_pass" type="password">
    <h2>2. Tài khoản quản trị của anh</h2>
    <label>Tên đăng nhập</label><input name="admin_user" required value="<?= h($_POST['admin_user'] ?? '') ?>"><small>Chữ không dấu, số, dấu chấm, gạch dưới.</small>
    <label>Tên hiển thị</label><input name="admin_name" value="<?= h($_POST['admin_name'] ?? '') ?>">
    <label>Mật khẩu (từ 10 ký tự)</label><input name="admin_pass" type="password" required>
    <label>Nhập lại mật khẩu</label><input name="admin_pass2" type="password" required>
    <h2>3. Khóa API (có thể để trống, nhập sau trong ứng dụng: Quản trị &gt; Khóa API)</h2>
    <label>Khóa Serper (Google)</label><input name="serper_key">
    <label>DataForSEO: tên đăng nhập API (Bing)</label><input name="dataforseo_login">
    <label>DataForSEO: mật khẩu API</label><input name="dataforseo_password" type="password">
    <label>Khóa KingOfAPI (mô hình chữ, tùy chọn)</label><input name="kingofapi_key">
    <button type="submit">Cài đặt</button>
  </form>
  <?php endif; ?>
<?php endif; ?>
</body></html>
