<?php
/**
 * Phần dùng chung của máy chủ PHP: cấu hình, cơ sở dữ liệu, trả JSON, mật mã.
 * Viết cho PHP 7.4 trở lên, không cần thư viện ngoài (chỉ PDO, curl, openssl, mbstring).
 */

const QDV_VERSION = '1.0.6';
const PBKDF2_ITER = 100000;
const SESSION_DAYS = 7;
const MAX_FAILED = 5;
const LOCK_MINUTES = 15;
const MODES = ['fast', 'standard', 'deep'];

/** Khóa có thể đổi trong ứng dụng (Quản trị > Khóa API), lưu trong bảng settings. */
const EDITABLE_KEYS = [
    'serper_key', 'brave_key', 'dataforseo_login', 'dataforseo_password', 'kingofapi_key', 'kingofapi_base',
    'model_confirm', 'model_ocr', 'model_query',
];

class HttpError extends Exception
{
    public $status;
    public $codeName;

    public function __construct(int $status, string $code, string $message)
    {
        parent::__construct($message);
        $this->status = $status;
        $this->codeName = $code;
    }
}

function qdv_config_path(): string
{
    return dirname(__DIR__) . '/config.php';
}

function qdv_base_config(): array
{
    static $cfg = null;
    if ($cfg !== null) return $cfg;
    $path = getenv('QDV_CONFIG') ?: qdv_config_path();
    if (!is_file($path)) throw new HttpError(500, 'not_configured', 'Máy chủ chưa cài đặt. Mở trang setup.php để cài.');
    $cfg = require $path;
    if (!is_array($cfg)) throw new HttpError(500, 'not_configured', 'Tệp config.php không hợp lệ');
    return $cfg;
}

function db(): PDO
{
    static $pdo = null;
    if ($pdo !== null) return $pdo;
    $c = qdv_base_config();
    $pdo = new PDO($c['db_dsn'], $c['db_user'] ?? null, $c['db_pass'] ?? null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);
    if (db_is_sqlite($pdo)) $pdo->exec('PRAGMA busy_timeout = 5000');
    return $pdo;
}

function db_is_sqlite(PDO $p): bool
{
    return $p->getAttribute(PDO::ATTR_DRIVER_NAME) === 'sqlite';
}

function q(string $sql, array $params = []): PDOStatement
{
    $st = db()->prepare($sql);
    $st->execute(array_values($params));
    return $st;
}

function q1(string $sql, array $params = []): ?array
{
    $r = q($sql, $params)->fetch();
    return $r === false ? null : $r;
}

/** Cấu hình hiệu lực: config.php, rồi các khóa quản trị viên nhập trong ứng dụng đè lên. */
function cfg(bool $refresh = false): array
{
    static $merged = null;
    if ($merged !== null && !$refresh) return $merged;
    $merged = qdv_base_config();
    try {
        $row = q1("SELECT svalue FROM settings WHERE skey = 'keys'");
        if ($row) {
            $keys = json_decode($row['svalue'], true);
            if (is_array($keys)) {
                foreach (EDITABLE_KEYS as $k) {
                    if (isset($keys[$k]) && $keys[$k] !== '') $merged[$k] = $keys[$k];
                }
            }
        }
    } catch (Throwable $e) {
        // bảng chưa có: dùng config.php
    }
    return $merged;
}

function now_ms(): int
{
    return (int) floor(microtime(true) * 1000);
}

function month_str(?int $ms = null): string
{
    return gmdate('Y-m', (int) floor(($ms ?? now_ms()) / 1000));
}

function cors_headers(): void
{
    $origin = cfg_safe('cors_origin', '*');
    header('Access-Control-Allow-Origin: ' . $origin);
    if ($origin !== '*') header('Vary: Origin');
    header('Access-Control-Allow-Methods: GET, POST, PATCH, PUT, OPTIONS');
    header('Access-Control-Allow-Headers: Authorization, Content-Type, X-QDV-Token');
    header('Access-Control-Expose-Headers: X-Final-Url');
    header('Access-Control-Max-Age: 86400');
}

function cfg_safe(string $k, $default)
{
    try {
        $c = qdv_base_config();
        return $c[$k] ?? $default;
    } catch (Throwable $e) {
        return $default;
    }
}

function json_out($data, int $status = 200): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
}

function req_body(): array
{
    static $b = null;
    if ($b !== null) return $b;
    $raw = file_get_contents('php://input');
    $d = json_decode($raw === false ? '' : $raw, true);
    if (!is_array($d)) throw new HttpError(400, 'bad_json', 'Dữ liệu gửi lên không hợp lệ');
    $b = $d;
    return $b;
}

// ------------------------------------------------------------------ mật mã

function b64url(string $bin): string
{
    return rtrim(strtr(base64_encode($bin), '+/', '-_'), '=');
}

function from_b64url(string $s): string
{
    $pad = strtr($s, '-_', '+/');
    $pad .= str_repeat('=', (4 - strlen($pad) % 4) % 4);
    $r = base64_decode($pad, true);
    return $r === false ? '' : $r;
}

function nfc(string $s): string
{
    if (class_exists('Normalizer')) {
        $n = Normalizer::normalize($s, Normalizer::FORM_C);
        if ($n !== false) return $n;
    }
    return $s;
}

/** PBKDF2-SHA256, 32 byte, cùng định dạng với bản Cloudflare để chuyển dữ liệu được. */
function hash_password(string $password, ?string $saltB64 = null, int $iter = PBKDF2_ITER): array
{
    $salt = $saltB64 !== null ? from_b64url($saltB64) : random_bytes(16);
    $bits = hash_pbkdf2('sha256', nfc($password), $salt, $iter, 32, true);
    return ['hash' => b64url($bits), 'salt' => b64url($salt), 'iter' => $iter];
}

function sign_session(array $claims): string
{
    $body = b64url(json_encode($claims));
    $sig = hash_hmac('sha256', $body, cfg()['session_secret'], true);
    return $body . '.' . b64url($sig);
}

function verify_session(string $token): ?array
{
    $parts = explode('.', $token);
    if (count($parts) !== 2) return null;
    [$body, $sig] = $parts;
    $expect = b64url(hash_hmac('sha256', $body, cfg()['session_secret'], true));
    if (!hash_equals($expect, $sig)) return null;
    $c = json_decode(from_b64url($body), true);
    if (!is_array($c) || !is_int($c['uid'] ?? null) || !is_int($c['exp'] ?? null) || $c['exp'] < time()) return null;
    return $c;
}

function random_secret(int $bytes = 32): string
{
    return b64url(random_bytes($bytes));
}

// ------------------------------------------------------------------ gọi HTTP ra ngoài

/**
 * Gọi nhiều yêu cầu cùng lúc bằng curl_multi.
 * Mỗi phần tử: ['url'=>, 'method'=>, 'headers'=>[...], 'body'=>string|null, 'timeout'=>int]
 * Trả về: ['status'=>int, 'body'=>string, 'error'=>string|null]
 */
function http_many(array $reqs): array
{
    $mh = curl_multi_init();
    $handles = [];
    foreach ($reqs as $i => $r) {
        $ch = curl_init($r['url']);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CUSTOMREQUEST => $r['method'] ?? 'GET',
            CURLOPT_HTTPHEADER => $r['headers'] ?? [],
            CURLOPT_TIMEOUT => $r['timeout'] ?? 25,
            CURLOPT_CONNECTTIMEOUT => 10,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_PROTOCOLS => CURLPROTO_HTTPS | CURLPROTO_HTTP,
        ]);
        if (isset($r['body']) && $r['body'] !== null) curl_setopt($ch, CURLOPT_POSTFIELDS, $r['body']);
        curl_multi_add_handle($mh, $ch);
        $handles[$i] = $ch;
    }
    do {
        $st = curl_multi_exec($mh, $running);
        if ($running) curl_multi_select($mh, 1.0);
    } while ($running && $st === CURLM_OK);
    $out = [];
    foreach ($handles as $i => $ch) {
        $err = curl_error($ch);
        $out[$i] = [
            'status' => (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE),
            'body' => (string) curl_multi_getcontent($ch),
            'error' => $err !== '' ? $err : null,
        ];
        curl_multi_remove_handle($mh, $ch);
        curl_close($ch);
    }
    curl_multi_close($mh);
    return $out;
}

function http_one(array $req): array
{
    return http_many([$req])[0];
}
