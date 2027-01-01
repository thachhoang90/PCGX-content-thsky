<?php
/** Dịch vụ tìm kiếm: Google qua Serper, Bing qua DataForSEO, Brave Search (dự phòng), và bộ giả lập. */

function provider_status(): array
{
    $c = cfg();
    $mock = !empty($c['mock_search']);
    return [
        'mock' => $mock,
        'google' => $mock || !empty($c['serper_key']),
        'bing' => $mock || (!empty($c['dataforseo_login']) && !empty($c['dataforseo_password'])),
        'brave' => $mock || !empty($c['brave_key']),
    ];
}

/**
 * Tìm nhiều truy vấn cùng lúc. Trả về mảng cùng thứ tự: mỗi phần tử là
 * ['ok'=>true,'hits'=>[...]] hoặc ['ok'=>false,'status'=>int,'message'=>string].
 */
function provider_search_many(string $engine, array $queries): array
{
    $c = cfg();
    if (!empty($c['mock_search'])) {
        return array_map(function ($q) {
            $phrase = str_replace('"', '', $q);
            if (preg_match('/khong-co-ket-qua|không có kết quả/iu', $phrase)) return ['ok' => true, 'hits' => []];
            return ['ok' => true, 'hits' => [[
                'url' => 'https://vi.wikipedia.org/wiki/S%E1%BB%91t_xu%E1%BA%A5t_huy%E1%BA%BFt_Dengue',
                'title' => 'Sốt xuất huyết Dengue (kết quả giả lập)',
                'snippet' => "... $phrase ...",
            ]]];
        }, $queries);
    }
    if ($engine === 'brave') {
        if (empty($c['brave_key'])) return array_fill(0, count($queries), ['ok' => false, 'status' => 503, 'message' => 'Chưa cấu hình khóa Brave Search']);
        return brave_search_many($c['brave_key'], $queries);
    }
    if ($engine === 'google') {
        if (empty($c['serper_key'])) return array_fill(0, count($queries), ['ok' => false, 'status' => 503, 'message' => 'Chưa cấu hình khóa Serper']);
        $reqs = array_map(function ($q) use ($c) {
            return [
                'url' => 'https://google.serper.dev/search',
                'method' => 'POST',
                'headers' => ['X-API-KEY: ' . $c['serper_key'], 'Content-Type: application/json'],
                'body' => json_encode(['q' => $q, 'gl' => 'vn', 'hl' => 'vi', 'num' => 10], JSON_UNESCAPED_UNICODE),
            ];
        }, $queries);
        return array_map('parse_serper', http_many($reqs));
    }
    if (empty($c['dataforseo_login']) || empty($c['dataforseo_password'])) {
        return array_fill(0, count($queries), ['ok' => false, 'status' => 503, 'message' => 'Chưa cấu hình tài khoản DataForSEO']);
    }
    $auth = base64_encode($c['dataforseo_login'] . ':' . $c['dataforseo_password']);
    $reqs = array_map(function ($q) use ($auth) {
        return [
            'url' => 'https://api.dataforseo.com/v3/serp/bing/organic/live/regular',
            'method' => 'POST',
            'headers' => ['Authorization: Basic ' . $auth, 'Content-Type: application/json'],
            // [CẦN KIỂM CHỨNG] mã vùng 2704 (Việt Nam) cho Bing
            'body' => json_encode([['keyword' => $q, 'location_code' => 2704, 'language_code' => 'vi', 'depth' => 10]], JSON_UNESCAPED_UNICODE),
            'timeout' => 40,
        ];
    }, $queries);
    return array_map('parse_dataforseo', http_many($reqs));
}

function provider_fail(array $r, string $name): array
{
    if ($r['error'] !== null || $r['status'] === 0) return ['ok' => false, 'status' => 502, 'message' => "Không gọi được $name"];
    $auth = $r['status'] === 401 || $r['status'] === 403;
    return ['ok' => false, 'status' => $auth ? 503 : 502, 'message' => "$name trả lỗi {$r['status']}" . ($auth ? ' (kiểm tra khóa)' : '')];
}

function parse_serper(array $r): array
{
    if ($r['status'] < 200 || $r['status'] >= 300) return provider_fail($r, 'Serper');
    $d = json_decode($r['body'], true);
    $hits = [];
    foreach (($d['organic'] ?? []) as $o) {
        if (empty($o['link'])) continue;
        $hits[] = ['url' => $o['link'], 'title' => $o['title'] ?? '', 'snippet' => $o['snippet'] ?? ''];
    }
    return ['ok' => true, 'hits' => $hits];
}

function parse_dataforseo(array $r): array
{
    if ($r['status'] < 200 || $r['status'] >= 300) return provider_fail($r, 'DataForSEO');
    $d = json_decode($r['body'], true);
    $task = $d['tasks'][0] ?? null;
    if (!$task || (($task['status_code'] ?? 0) >= 40000)) {
        return ['ok' => false, 'status' => 502, 'message' => 'DataForSEO: ' . ($task['status_message'] ?? 'không có kết quả')];
    }
    $hits = [];
    foreach (($task['result'][0]['items'] ?? []) as $i) {
        if (($i['type'] ?? '') !== 'organic' || empty($i['url'])) continue;
        $hits[] = ['url' => $i['url'], 'title' => $i['title'] ?? '', 'snippet' => $i['description'] ?? ''];
    }
    return ['ok' => true, 'hits' => $hits];
}

/** Địa chỉ tìm kiếm của Brave: tiếng Việt, mọi quốc gia (danh sách quốc gia của Brave chưa thấy VN). */
function brave_url(string $q, bool $lang): string
{
    $p = ['q' => $q, 'count' => 10, 'country' => 'ALL', 'safesearch' => 'off', 'spellcheck' => 0];
    if ($lang) $p['search_lang'] = 'vi';
    return 'https://api.search.brave.com/res/v1/web/search?' . http_build_query($p, '', '&', PHP_QUERY_RFC3986);
}

/**
 * Brave Search API: GET /res/v1/web/search, khóa ở tiêu đề X-Subscription-Token.
 * Gửi 2 truy vấn một lúc để không vượt giới hạn tốc độ; 422 (không nhận search_lang) thì gửi lại không có tham số này;
 * 429 thì chờ rồi thử lại một lần.
 */
function brave_search_many(string $key, array $queries): array
{
    $out = [];
    foreach (array_chunk($queries, 2, true) as $chunk) {
        $mk = function ($q, $lang) use ($key) {
            return [
                'url' => brave_url($q, $lang),
                'method' => 'GET',
                'headers' => ['Accept: application/json', 'X-Subscription-Token: ' . $key],
            ];
        };
        $res = http_many(array_map(function ($q) use ($mk) { return $mk($q, true); }, $chunk));
        foreach ($res as $i => $r) {
            if ($r['status'] === 422) $r = http_one($mk($chunk[$i], false));
            if ($r['status'] === 429) {
                usleep(1200000);
                $r = http_one($mk($chunk[$i], true));
            }
            $out[$i] = parse_brave($r);
        }
    }
    ksort($out);
    return array_values($out);
}

function brave_text(string $s): string
{
    return html_entity_decode(strip_tags($s), ENT_QUOTES | ENT_HTML5, 'UTF-8');
}

function parse_brave(array $r): array
{
    if ($r['status'] < 200 || $r['status'] >= 300) {
        $d = json_decode($r['body'] ?? '', true);
        $code = $d['error']['code'] ?? '';
        $extra = $code === 'QUOTA_LIMITED' ? ' (hết lượt hoặc hết tín dụng tháng này)' : ($code === 'SUBSCRIPTION_TOKEN_INVALID' ? ' (khóa không đúng)' : '');
        if ($extra === '') return provider_fail($r, 'Brave Search');
        return ['ok' => false, 'status' => 503, 'message' => "Brave Search trả lỗi {$r['status']}$extra"];
    }
    $d = json_decode($r['body'], true);
    $hits = [];
    foreach (($d['web']['results'] ?? []) as $o) {
        if (empty($o['url']) || !preg_match('#^https?://#i', $o['url'])) continue;
        $sn = [(string) ($o['description'] ?? '')];
        foreach (array_slice($o['extra_snippets'] ?? [], 0, 3) as $x) $sn[] = (string) $x;
        $hits[] = ['url' => $o['url'], 'title' => brave_text((string) ($o['title'] ?? '')), 'snippet' => brave_text(implode(' … ', array_filter($sn)))];
        if (count($hits) >= 10) break;
    }
    return ['ok' => true, 'hits' => $hits];
}
