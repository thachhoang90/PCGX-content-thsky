<?php
/** Tải trang nguồn hộ bản web (trình duyệt bị chặn CORS). Chặn địa chỉ nội bộ, giới hạn dung lượng. */

const MAX_PAGE_BYTES = 6291456; // 6 MB

function ip_blocked(string $ip): bool
{
    // Chỉ cho địa chỉ công cộng: chặn riêng tư, loopback, link-local, dành riêng
    return filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false
        || preg_match('/^(0\.|22[4-9]\.|23\d\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|169\.254\.|::ffff:)/', $ip);
}

function host_blocked_name(string $h): bool
{
    $h = strtolower(trim($h, '[]'));
    return $h === 'localhost' || preg_match('/\.(localhost|local|internal|lan|home)$/', $h) === 1;
}

/** Phân giải tên miền, trả về một IP công cộng đã kiểm tra hoặc null. */
function resolve_public(string $host): ?string
{
    if (filter_var($host, FILTER_VALIDATE_IP)) return ip_blocked($host) ? null : $host;
    $ips = gethostbynamel($host) ?: [];
    if (!$ips) return null;
    foreach ($ips as $ip) if (ip_blocked($ip)) return null; // một bản ghi nội bộ là đủ để từ chối
    return $ips[0];
}

function fetch_page_route(): void
{
    $b = req_body();
    $url = (string) ($b['url'] ?? '');
    for ($hop = 0; $hop < 6; $hop++) {
        $p = parse_url($url);
        $scheme = strtolower($p['scheme'] ?? '');
        $host = $p['host'] ?? '';
        $port = $p['port'] ?? null;
        if (!in_array($scheme, ['http', 'https'], true) || $host === '' || isset($p['user']) || host_blocked_name($host)
            || ($port !== null && !in_array((int) $port, [80, 443], true))) {
            throw new HttpError(400, 'bad_url', 'Không tải địa chỉ này');
        }
        $ip = resolve_public($host);
        if ($ip === null) throw new HttpError(400, 'bad_url', 'Không tải địa chỉ này');
        $realPort = $port ?? ($scheme === 'https' ? 443 : 80);

        $buf = '';
        $tooLarge = false;
        $headers = [];
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RESOLVE => ["$host:$realPort:$ip"], // ghim IP đã kiểm tra, tránh đổi DNS giữa chừng
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_PROTOCOLS => CURLPROTO_HTTPS | CURLPROTO_HTTP,
            CURLOPT_TIMEOUT => 25,
            CURLOPT_CONNECTTIMEOUT => 10,
            CURLOPT_ENCODING => '',
            CURLOPT_HTTPHEADER => [
                'User-Agent: Mozilla/5.0 (compatible; QuetDaoVan/0.4; +plagiarism-check)',
                'Accept: text/html,application/xhtml+xml,application/pdf;q=0.9,*/*;q=0.5',
                'Accept-Language: vi,en;q=0.5',
            ],
            CURLOPT_HEADERFUNCTION => function ($ch, $line) use (&$headers) {
                $pos = strpos($line, ':');
                if ($pos !== false) $headers[strtolower(trim(substr($line, 0, $pos)))] = trim(substr($line, $pos + 1));
                return strlen($line);
            },
            CURLOPT_WRITEFUNCTION => function ($ch, $chunk) use (&$buf, &$tooLarge) {
                if (strlen($buf) + strlen($chunk) > MAX_PAGE_BYTES) {
                    $tooLarge = true;
                    return 0; // dừng tải
                }
                $buf .= $chunk;
                return strlen($chunk);
            },
        ]);
        curl_exec($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        curl_close($ch);

        if ($tooLarge) {
            json_out(['error' => 'too_large'], 413);
            return;
        }
        if ($status >= 300 && $status < 400 && !empty($headers['location'])) {
            $url = resolve_relative($url, $headers['location']);
            continue;
        }
        if ($status < 200 || $status >= 300) {
            json_out(['error' => 'fetch_failed', 'status' => $status], 502);
            return;
        }
        http_response_code(200);
        header('Content-Type: ' . ($headers['content-type'] ?? 'application/octet-stream'));
        header('X-Final-Url: ' . $url);
        header('Cache-Control: no-store');
        echo $buf;
        return;
    }
    json_out(['error' => 'too_many_redirects'], 502);
}

function resolve_relative(string $base, string $rel): string
{
    if (preg_match('#^[a-z][a-z0-9+.-]*://#i', $rel)) return $rel;
    $b = parse_url($base);
    $origin = $b['scheme'] . '://' . $b['host'] . (isset($b['port']) ? ':' . $b['port'] : '');
    if (strpos($rel, '//') === 0) return $b['scheme'] . ':' . $rel;
    if (strpos($rel, '/') === 0) return $origin . $rel;
    $dir = isset($b['path']) ? preg_replace('#/[^/]*$#', '/', $b['path']) : '/';
    return $origin . $dir . $rel;
}
