<?php
/**
 * Máy chủ nhỏ của ứng dụng Quét đạo văn, bản PHP + MySQL cho hosting chia sẻ (StableHost, cPanel).
 * Việc của máy chủ: đăng nhập, kiểm hạn mức, giữ khóa API, chuyển truy vấn tìm kiếm, bộ nhớ đệm,
 * ghi nhật ký dùng. Không nhận, không lưu toàn văn tài liệu.
 * Cùng giao tiếp (đường dẫn, JSON) với bản Cloudflare Workers trong thư mục worker/.
 */

declare(strict_types=1);

require __DIR__ . '/lib/core.php';
require __DIR__ . '/lib/schema.php';
require __DIR__ . '/lib/providers.php';
require __DIR__ . '/lib/llm.php';
require __DIR__ . '/lib/fetch.php';

ini_set('display_errors', '0');
@set_time_limit(120);

function route_path(): string
{
    // Hỗ trợ cả /qdv-api/auth/login (có mod_rewrite) và /qdv-api/index.php/auth/login (không có)
    $uri = rawurldecode(parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/');
    $script = $_SERVER['SCRIPT_NAME'] ?? '/index.php';
    $dir = rtrim(str_replace('\\', '/', dirname($script)), '/');
    if (strpos($uri, $script) === 0) $uri = substr($uri, strlen($script));
    elseif ($dir !== '' && strpos($uri, $dir . '/') === 0) $uri = substr($uri, strlen($dir));
    elseif ($dir !== '' && $uri === $dir) $uri = '/';
    elseif (!empty($_SERVER['PATH_INFO'])) $uri = $_SERVER['PATH_INFO'];
    $uri = '/' . ltrim($uri, '/');
    return rtrim($uri, '/') ?: '/';
}

function public_user(array $u): array
{
    return [
        'id' => (int) $u['id'],
        'username' => $u['username'],
        'displayName' => $u['display_name'],
        'role' => $u['role'],
        'monthlyQuota' => $u['monthly_quota'] === null ? null : (int) $u['monthly_quota'],
        'allowedModes' => array_values(array_filter(explode(',', $u['allowed_modes']))),
        'status' => $u['status'],
        'createdAt' => (int) $u['created_at'],
        'lastLoginAt' => $u['last_login_at'] === null ? null : (int) $u['last_login_at'],
    ];
}

function used_this_month(int $uid): int
{
    $r = q1("SELECT COALESCE(SUM(billed),0) AS n FROM usage_log WHERE user_id = ? AND month = ? AND kind = 'search'", [$uid, month_str()]);
    return (int) ($r['n'] ?? 0);
}

function bearer_token(): string
{
    $h = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    if ($h === '' && function_exists('apache_request_headers')) {
        foreach (apache_request_headers() as $k => $v) if (strtolower($k) === 'authorization') $h = $v;
    }
    if (stripos($h, 'Bearer ') === 0) return trim(substr($h, 7));
    // Một số hosting bỏ tiêu đề Authorization; ứng dụng gửi thêm X-QDV-Token
    return trim($_SERVER['HTTP_X_QDV_TOKEN'] ?? '');
}

function auth_user(): array
{
    $t = bearer_token();
    if ($t === '') throw new HttpError(401, 'unauthorized', 'Chưa đăng nhập');
    $c = verify_session($t);
    if (!$c) throw new HttpError(401, 'unauthorized', 'Phiên đăng nhập đã hết hạn, hãy đăng nhập lại');
    $u = q1('SELECT * FROM users WHERE id = ?', [$c['uid']]);
    if (!$u || (int) $u['token_version'] !== (int) ($c['ver'] ?? -1)) throw new HttpError(401, 'unauthorized', 'Phiên đăng nhập không còn hiệu lực');
    if ($u['status'] !== 'active') throw new HttpError(403, 'locked', 'Tài khoản đã bị khóa, hãy liên hệ quản trị viên');
    return $u;
}

function valid_username($s): bool
{
    return is_string($s) && preg_match('/^[a-zA-Z0-9._-]{3,32}$/', $s) === 1;
}

function valid_password($s): bool
{
    return is_string($s) && mb_strlen($s) >= 8 && mb_strlen($s) <= 128;
}

function norm_modes($m): string
{
    $arr = is_array($m) ? $m : (is_string($m) ? explode(',', $m) : []);
    $ok = array_values(array_unique(array_filter(array_map('strval', $arr), function ($x) { return in_array($x, MODES, true); })));
    if (!$ok) throw new HttpError(400, 'bad_modes', 'Cần cho phép ít nhất một chế độ quét');
    return implode(',', $ok);
}

function norm_quota($q): ?int
{
    if ($q === null || $q === '') return null;
    if (!is_numeric($q) || (int) $q != $q || (int) $q < 0 || (int) $q > 10000000) throw new HttpError(400, 'bad_quota', 'Hạn mức không hợp lệ');
    return (int) $q;
}

// ------------------------------------------------------------------ đăng nhập

function login_route(): void
{
    $b = req_body();
    $username = $b['username'] ?? null;
    $password = $b['password'] ?? null;
    if (!is_string($username) || !is_string($password)) throw new HttpError(400, 'bad_request', 'Thiếu tên đăng nhập hoặc mật khẩu');
    $u = q1('SELECT * FROM users WHERE username = ?', [trim($username)]);
    $generic = new HttpError(401, 'bad_credentials', 'Tên đăng nhập hoặc mật khẩu không đúng');
    if (!$u) {
        hash_password($password, 'AAAAAAAAAAAAAAAAAAAAAA'); // giữ thời gian phản hồi như nhau
        throw $generic;
    }
    $now = now_ms();
    if ($u['locked_until'] !== null && (int) $u['locked_until'] > $now) {
        $mins = (int) ceil(((int) $u['locked_until'] - $now) / 60000);
        throw new HttpError(429, 'temp_locked', 'Nhập sai quá ' . MAX_FAILED . " lần. Thử lại sau $mins phút.");
    }
    $h = hash_password($password, $u['pass_salt'], (int) $u['pass_iter']);
    if (!hash_equals($u['pass_hash'], $h['hash'])) {
        $fails = (int) $u['failed_attempts'] + 1;
        $lock = $fails >= MAX_FAILED ? $now + LOCK_MINUTES * 60000 : null;
        q('UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?', [$lock ? 0 : $fails, $lock, $u['id']]);
        throw $generic;
    }
    if ($u['status'] !== 'active') throw new HttpError(403, 'locked', 'Tài khoản đã bị khóa, hãy liên hệ quản trị viên');
    q('UPDATE users SET failed_attempts = 0, locked_until = NULL, last_login_at = ? WHERE id = ?', [$now, $u['id']]);
    $token = sign_session(['uid' => (int) $u['id'], 'ver' => (int) $u['token_version'], 'exp' => time() + SESSION_DAYS * 86400]);
    json_out(['token' => $token, 'user' => public_user($u), 'expiresInDays' => SESSION_DAYS]);
}

function exclusions(): array
{
    $r = q1("SELECT svalue FROM settings WHERE skey = 'exclusions'");
    $a = $r ? json_decode($r['svalue'], true) : [];
    return is_array($a) ? $a : [];
}

function me_route(array $u): void
{
    $used = used_this_month((int) $u['id']);
    json_out([
        'user' => public_user($u),
        'usage' => ['month' => month_str(), 'used' => $used, 'remaining' => $u['monthly_quota'] === null ? null : max(0, (int) $u['monthly_quota'] - $used)],
        'exclusions' => exclusions(),
        'providers' => provider_status(),
        'llm' => llm_status(),
        'serverVersion' => QDV_VERSION,
    ]);
}

function change_password_route(array $u): void
{
    $b = req_body();
    $old = $b['oldPassword'] ?? null;
    $new = $b['newPassword'] ?? null;
    if (!is_string($old) || !valid_password($new)) throw new HttpError(400, 'bad_password', 'Mật khẩu mới cần từ 8 ký tự');
    $h = hash_password($old, $u['pass_salt'], (int) $u['pass_iter']);
    if (!hash_equals($u['pass_hash'], $h['hash'])) throw new HttpError(400, 'bad_credentials', 'Mật khẩu hiện tại không đúng');
    $n = hash_password($new);
    q('UPDATE users SET pass_hash = ?, pass_salt = ?, pass_iter = ?, token_version = token_version + 1, updated_at = ? WHERE id = ?',
        [$n['hash'], $n['salt'], $n['iter'], now_ms(), $u['id']]);
    json_out(['ok' => true]);
}

// ------------------------------------------------------------------ tìm kiếm

function cache_key(string $engine, string $q): string
{
    $t = mb_strtolower(nfc($q), 'UTF-8');
    $t = trim(preg_replace('/\s+/u', ' ', $t));
    return hash('sha256', "$engine|$t");
}

function search_route(array $u): void
{
    $b = req_body();
    $engine = in_array($b['engine'] ?? '', ['google', 'bing', 'brave'], true) ? $b['engine'] : null;
    if (!$engine) throw new HttpError(400, 'bad_engine', 'Công cụ tìm kiếm không hợp lệ');
    $c = cfg();
    $maxBatch = (int) ($c['max_batch'] ?? 10);
    $queries = $b['queries'] ?? null;
    if (!is_array($queries) || !$queries || count($queries) > $maxBatch) throw new HttpError(400, 'bad_queries', "Mỗi lần gửi từ 1 đến $maxBatch truy vấn");
    $queries = array_values(array_map(function ($x) { return mb_cut((string) $x, 300); }, $queries));
    $mode = in_array($b['mode'] ?? '', MODES, true) ? $b['mode'] : 'standard';
    if (!in_array($mode, explode(',', $u['allowed_modes']), true)) throw new HttpError(403, 'mode_not_allowed', 'Tài khoản không được dùng chế độ quét này');

    $ttl = (int) ($c['cache_days'] ?? 30) * 86400000;
    $now = now_ms();
    // Điều khoản Brave chỉ cho lưu tạm kết quả, nên kết quả Brave không vào bộ nhớ đệm
    $useCache = $engine !== 'brave';
    $keys = array_map(function ($x) use ($engine) { return cache_key($engine, $x); }, $queries);
    $cached = [];
    $ph = implode(',', array_fill(0, count($keys), '?'));
    if ($useCache) {
        foreach (q("SELECT ckey, results, created_at FROM search_cache WHERE ckey IN ($ph)", $keys)->fetchAll() as $r) {
            if ($now - (int) $r['created_at'] < $ttl) $cached[$r['ckey']] = json_decode($r['results'], true) ?: [];
        }
    }
    $miss = [];
    foreach ($keys as $i => $k) if (!array_key_exists($k, $cached)) $miss[] = $i;

    if ($u['monthly_quota'] !== null && $miss) {
        $used = used_this_month((int) $u['id']);
        if ($used + count($miss) > (int) $u['monthly_quota']) {
            throw new HttpError(429, 'quota_exceeded', "Đã hết hạn mức tháng này ($used/{$u['monthly_quota']} lượt). Liên hệ quản trị viên để tăng hạn mức.");
        }
    }

    $results = [];
    foreach ($keys as $i => $k) $results[$i] = $cached[$k] ?? [];
    $failed = 0;
    $lastErr = null;
    $okIdx = [];
    if ($miss) {
        $res = provider_search_many($engine, array_map(function ($i) use ($queries) { return $queries[$i]; }, $miss));
        foreach ($miss as $j => $i) {
            if ($res[$j]['ok']) {
                $results[$i] = $res[$j]['hits'];
                $okIdx[] = $i;
            } else {
                $failed++;
                $lastErr = $res[$j];
            }
        }
    }
    if ($miss && $failed === count($miss) && $lastErr) throw new HttpError($lastErr['status'], 'provider_error', $lastErr['message']);

    $billed = count($miss) - $failed;
    $pdo = db();
    $pdo->beginTransaction();
    foreach ($useCache ? $okIdx : [] as $i) {
        q('REPLACE INTO search_cache (ckey, engine, results, created_at) VALUES (?, ?, ?, ?)',
            [$keys[$i], $engine, json_encode($results[$i], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), $now]);
    }
    $price = (float) ($engine === 'google' ? ($c['price_google'] ?? 0.001) : ($engine === 'brave' ? ($c['price_brave'] ?? 0.005) : ($c['price_bing'] ?? 0.002)));
    q('INSERT INTO usage_log (user_id, ts, month, kind, engine, scan_id, billed, cached, cost_usd) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [
        $u['id'], $now, month_str(), 'search', $engine,
        is_string($b['scanId'] ?? null) ? mb_cut($b['scanId'], 64) : null,
        $billed, count($queries) - count($miss), $billed * $price,
    ]);
    $pdo->commit();
    if (mt_rand(1, 50) === 1) q('DELETE FROM search_cache WHERE created_at < ?', [$now - $ttl]);
    json_out(['results' => array_values($results), 'billed' => $billed, 'cached' => count($queries) - count($miss), 'failed' => $failed]);
}

// ------------------------------------------------------------------ mô hình chữ

function log_llm(array $u, array $r, $scanId = null): void
{
    q('INSERT INTO usage_log (user_id, ts, month, kind, engine, scan_id, billed, cached, tokens, cost_usd) VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, ?)', [
        $u['id'], now_ms(), month_str(), 'llm', 'model', is_string($scanId) ? mb_cut($scanId, 64) : null,
        $r['tokensIn'] + $r['tokensOut'], $r['cost'],
    ]);
}

function llm_confirm_route(array $u): void
{
    $b = req_body();
    $pairs = $b['pairs'] ?? null;
    if (!is_array($pairs) || !$pairs || count($pairs) > 10) throw new HttpError(400, 'bad_pairs', 'Mỗi lần gửi từ 1 đến 10 cặp câu');
    $pairs = array_values(array_map(function ($p) { return ['a' => (string) ($p['a'] ?? ''), 'b' => (string) ($p['b'] ?? '')]; }, $pairs));
    $r = llm_confirm_pairs($pairs);
    log_llm($u, $r, $b['scanId'] ?? null);
    json_out(['same' => $r['same']]);
}

function llm_ocr_route(array $u): void
{
    $b = req_body();
    $img = $b['image'] ?? null;
    if (!is_string($img) || !preg_match('#^data:image/(jpeg|png|webp);base64,#', $img) || strlen($img) > 6000000) {
        throw new HttpError(400, 'bad_image', 'Ảnh không hợp lệ hoặc quá lớn');
    }
    $r = llm_ocr($img);
    log_llm($u, $r);
    json_out(['text' => $r['text']]);
}

function llm_queries_route(array $u): void
{
    $b = req_body();
    $s = $b['sentences'] ?? null;
    if (!is_array($s) || !$s || count($s) > 30) throw new HttpError(400, 'bad_sentences', 'Mỗi lần gửi từ 1 đến 30 câu');
    $r = llm_pick_queries(array_values(array_map('strval', $s)));
    log_llm($u, $r, $b['scanId'] ?? null);
    json_out(['picks' => $r['picks']]);
}

function llm_style_route(array $u): void
{
    $b = req_body();
    $t = $b['text'] ?? null;
    if (!is_string($t) || mb_strlen(trim($t)) < 50) throw new HttpError(400, 'bad_text', 'Văn bản quá ngắn');
    $r = llm_style($t);
    log_llm($u, $r);
    json_out(['review' => $r['text']]);
}

// ------------------------------------------------------------------ quản trị

function admin_list_users(): void
{
    $used = [];
    foreach (q("SELECT user_id, SUM(billed) AS used FROM usage_log WHERE month = ? AND kind = 'search' GROUP BY user_id", [month_str()])->fetchAll() as $r) {
        $used[(int) $r['user_id']] = (int) $r['used'];
    }
    $out = [];
    foreach (q('SELECT * FROM users ORDER BY role, username')->fetchAll() as $u) {
        $out[] = public_user($u) + ['usedThisMonth' => $used[(int) $u['id']] ?? 0];
    }
    json_out(['users' => $out]);
}

function create_user(string $username, string $password, string $display, string $role, ?int $quota, string $modes): array
{
    if (q1('SELECT id FROM users WHERE username = ?', [$username])) throw new HttpError(409, 'exists', 'Tên đăng nhập đã có');
    $h = hash_password($password);
    $t = now_ms();
    q('INSERT INTO users (username, display_name, role, pass_hash, pass_salt, pass_iter, monthly_quota, allowed_modes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [$username, mb_cut($display, 80), $role, $h['hash'], $h['salt'], $h['iter'], $quota, $modes, $t, $t]);
    return q1('SELECT * FROM users WHERE username = ?', [$username]);
}

function admin_create_user(): void
{
    $b = req_body();
    if (!valid_username($b['username'] ?? null)) throw new HttpError(400, 'bad_username', 'Tên đăng nhập gồm 3 đến 32 ký tự: chữ không dấu, số, dấu chấm, gạch dưới, gạch ngang');
    if (!valid_password($b['password'] ?? null)) throw new HttpError(400, 'bad_password', 'Mật khẩu cần từ 8 đến 128 ký tự');
    $u = create_user($b['username'], $b['password'], (string) ($b['displayName'] ?? ''), ($b['role'] ?? '') === 'admin' ? 'admin' : 'user',
        norm_quota($b['monthlyQuota'] ?? null), norm_modes($b['allowedModes'] ?? MODES));
    json_out(['user' => public_user($u)], 201);
}

function admin_update_user(int $id, array $actor): void
{
    $u = q1('SELECT * FROM users WHERE id = ?', [$id]);
    if (!$u) throw new HttpError(404, 'not_found', 'Không tìm thấy tài khoản');
    $b = req_body();
    $sets = [];
    $vals = [];
    $bump = false;
    if (array_key_exists('displayName', $b)) {
        $sets[] = 'display_name = ?';
        $vals[] = mb_cut((string) $b['displayName'], 80);
    }
    if (array_key_exists('role', $b)) {
        if (!in_array($b['role'], ['admin', 'user'], true)) throw new HttpError(400, 'bad_role', 'Vai trò không hợp lệ');
        if ((int) $u['id'] === (int) $actor['id'] && $b['role'] !== 'admin') throw new HttpError(400, 'self_demote', 'Không tự bỏ quyền quản trị của chính mình');
        $sets[] = 'role = ?';
        $vals[] = $b['role'];
    }
    if (array_key_exists('monthlyQuota', $b)) {
        $sets[] = 'monthly_quota = ?';
        $vals[] = norm_quota($b['monthlyQuota']);
    }
    if (array_key_exists('allowedModes', $b)) {
        $sets[] = 'allowed_modes = ?';
        $vals[] = norm_modes($b['allowedModes']);
    }
    if (array_key_exists('status', $b)) {
        if (!in_array($b['status'], ['active', 'locked'], true)) throw new HttpError(400, 'bad_status', 'Trạng thái không hợp lệ');
        if ((int) $u['id'] === (int) $actor['id'] && $b['status'] === 'locked') throw new HttpError(400, 'self_lock', 'Không tự khóa tài khoản của chính mình');
        array_push($sets, 'status = ?', 'failed_attempts = 0', 'locked_until = NULL');
        $vals[] = $b['status'];
        if ($b['status'] === 'locked') $bump = true;
    }
    if (array_key_exists('password', $b)) {
        if (!valid_password($b['password'])) throw new HttpError(400, 'bad_password', 'Mật khẩu cần từ 8 đến 128 ký tự');
        $h = hash_password($b['password']);
        array_push($sets, 'pass_hash = ?', 'pass_salt = ?', 'pass_iter = ?');
        array_push($vals, $h['hash'], $h['salt'], $h['iter']);
        $bump = true;
    }
    if (!$sets) throw new HttpError(400, 'nothing', 'Không có gì để cập nhật');
    if ($bump) $sets[] = 'token_version = token_version + 1';
    $sets[] = 'updated_at = ?';
    $vals[] = now_ms();
    $vals[] = $id;
    q('UPDATE users SET ' . implode(', ', $sets) . ' WHERE id = ?', $vals);
    json_out(['user' => public_user(q1('SELECT * FROM users WHERE id = ?', [$id]))]);
}

function admin_usage(): void
{
    $m = $_GET['month'] ?? month_str();
    if (!is_string($m) || !preg_match('/^\d{4}-\d{2}$/', $m)) throw new HttpError(400, 'bad_month', 'Tháng không hợp lệ');
    $where = 'u.month = ?';
    $binds = [$m];
    if (isset($_GET['user']) && ctype_digit((string) $_GET['user'])) {
        $where .= ' AND u.user_id = ?';
        $binds[] = (int) $_GET['user'];
    }
    $summary = q("SELECT u.user_id, us.username, u.engine, SUM(u.billed) AS billed, SUM(u.cached) AS cached, SUM(u.cost_usd) AS cost, COUNT(DISTINCT u.scan_id) AS scans
        FROM usage_log u LEFT JOIN users us ON us.id = u.user_id WHERE $where GROUP BY u.user_id, us.username, u.engine ORDER BY us.username", $binds)->fetchAll();
    $recent = q("SELECT u.ts, us.username, u.kind, u.engine, u.scan_id, u.billed, u.cached, u.cost_usd FROM usage_log u LEFT JOIN users us ON us.id = u.user_id
        WHERE $where ORDER BY u.ts DESC LIMIT 500", $binds)->fetchAll();
    $num = function ($rows, $fields) {
        return array_map(function ($r) use ($fields) {
            foreach ($fields as $f) if (isset($r[$f])) $r[$f] = $r[$f] + 0;
            return $r;
        }, $rows);
    };
    json_out([
        'month' => $m,
        'summary' => $num($summary, ['user_id', 'billed', 'cached', 'cost', 'scans']),
        'recent' => $num($recent, ['ts', 'billed', 'cached', 'cost_usd']),
    ]);
}

function admin_put_exclusions(): void
{
    $b = req_body();
    if (!is_array($b['exclusions'] ?? null)) throw new HttpError(400, 'bad_request', 'Danh sách không hợp lệ');
    $clean = [];
    foreach ($b['exclusions'] as $d) {
        $d = strtolower(trim((string) $d));
        if (preg_match('/^[a-z0-9.-]+\.[a-z]{2,}$/', $d)) $clean[$d] = true;
    }
    $clean = array_slice(array_keys($clean), 0, 500);
    q("REPLACE INTO settings (skey, svalue) VALUES ('exclusions', ?)", [json_encode($clean)]);
    json_out(['exclusions' => $clean]);
}

/** Quản trị viên nhập khóa API trong ứng dụng. Không bao giờ trả khóa ra, chỉ trả trạng thái. */
function admin_put_keys(): void
{
    $b = req_body();
    $row = q1("SELECT svalue FROM settings WHERE skey = 'keys'");
    $keys = $row ? (json_decode($row['svalue'], true) ?: []) : [];
    foreach (EDITABLE_KEYS as $k) {
        if (!array_key_exists($k, $b)) continue;
        $v = trim((string) $b[$k]);
        if (strlen($v) > 300) throw new HttpError(400, 'bad_key', 'Giá trị quá dài');
        if ($k === 'kingofapi_base' && $v !== '' && !preg_match('#^https://#', $v)) throw new HttpError(400, 'bad_key', 'Địa chỉ KingOfAPI phải bắt đầu bằng https://');
        if ($v === '') unset($keys[$k]); else $keys[$k] = $v;
    }
    q("REPLACE INTO settings (skey, svalue) VALUES ('keys', ?)", [json_encode($keys)]);
    cfg(true);
    admin_keys_status();
}

function admin_keys_status(): void
{
    $c = cfg();
    $models = [];
    foreach (['model_confirm', 'model_ocr', 'model_query', 'kingofapi_base'] as $k) $models[$k] = (string) ($c[$k] ?? '');
    json_out(['providers' => provider_status(), 'llm' => llm_status(), 'models' => $models]);
}

// ------------------------------------------------------------------ định tuyến

cors_headers();
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
    http_response_code(204);
    exit;
}
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$path = route_path();
try {
    $c = qdv_base_config();
    if (strlen((string) ($c['session_secret'] ?? '')) < 32) throw new HttpError(500, 'not_configured', 'Máy chủ chưa đặt session_secret (ít nhất 32 ký tự)');
    if ($path === '/' || $path === '/health') {
        db();
        json_out(['ok' => true, 'app' => 'quet-dao-van', 'server' => 'php', 'version' => QDV_VERSION, 'providers' => provider_status(), 'pbkdf2' => PBKDF2_ITER]);
        exit;
    }
    if ($path === '/auth/login' && $method === 'POST') { login_route(); exit; }

    $u = auth_user();
    if ($path === '/me' && $method === 'GET') { me_route($u); exit; }
    if ($path === '/auth/password' && $method === 'POST') { change_password_route($u); exit; }
    if ($path === '/search' && $method === 'POST') { search_route($u); exit; }
    if ($path === '/fetch' && $method === 'POST') { fetch_page_route(); exit; }
    if ($path === '/llm/confirm' && $method === 'POST') { llm_confirm_route($u); exit; }
    if ($path === '/llm/ocr' && $method === 'POST') { llm_ocr_route($u); exit; }
    if ($path === '/llm/queries' && $method === 'POST') { llm_queries_route($u); exit; }
    if ($path === '/llm/style' && $method === 'POST') { llm_style_route($u); exit; }

    if (strpos($path, '/admin/') === 0) {
        if ($u['role'] !== 'admin') throw new HttpError(403, 'forbidden', 'Chỉ quản trị viên mới làm được việc này');
        if ($path === '/admin/users' && $method === 'GET') { admin_list_users(); exit; }
        if ($path === '/admin/users' && $method === 'POST') { admin_create_user(); exit; }
        if (preg_match('#^/admin/users/(\d+)$#', $path, $m) && $method === 'PATCH') { admin_update_user((int) $m[1], $u); exit; }
        if ($path === '/admin/usage' && $method === 'GET') { admin_usage(); exit; }
        if ($path === '/admin/exclusions' && $method === 'GET') { json_out(['exclusions' => exclusions()]); exit; }
        if ($path === '/admin/exclusions' && $method === 'PUT') { admin_put_exclusions(); exit; }
        if ($path === '/admin/keys' && $method === 'GET') { admin_keys_status(); exit; }
        if ($path === '/admin/keys' && $method === 'PUT') { admin_put_keys(); exit; }
        if ($path === '/admin/models' && $method === 'GET') { json_out(['models' => llm_list_models()]); exit; }
    }
    throw new HttpError(404, 'not_found', 'Không có đường dẫn này');
} catch (HttpError $e) {
    if (db_in_tx()) db()->rollBack();
    json_out(['error' => $e->codeName, 'message' => $e->getMessage()], $e->status);
} catch (Throwable $e) {
    if (db_in_tx()) db()->rollBack();
    error_log('qdv: ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
    json_out(['error' => 'server_error', 'message' => 'Lỗi máy chủ'], 500);
}

function db_in_tx(): bool
{
    try {
        return db()->inTransaction();
    } catch (Throwable $e) {
        return false;
    }
}
