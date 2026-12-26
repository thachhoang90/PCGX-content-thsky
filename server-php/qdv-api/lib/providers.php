<?php
/** Dịch vụ tìm kiếm: Google qua Serper, Bing qua DataForSEO, và bộ giả lập. */

function provider_status(): array
{
    $c = cfg();
    $mock = !empty($c['mock_search']);
    return [
        'mock' => $mock,
        'google' => $mock || !empty($c['serper_key']),
        'bing' => $mock || (!empty($c['dataforseo_login']) && !empty($c['dataforseo_password'])),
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
