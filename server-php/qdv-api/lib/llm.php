<?php
/**
 * Mô hình chữ qua KingOfAPI (chuẩn OpenAI) cho việc phụ. Máy chủ tự dựng câu lệnh, ứng dụng chỉ gửi dữ liệu,
 * nên tài khoản người dùng không dùng được máy chủ như cổng gọi mô hình tùy ý.
 */

function llm_base(): string
{
    $b = cfg()['kingofapi_base'] ?? '';
    return rtrim($b !== '' ? $b : 'https://kingofapi.store/v1', '/');
}

function llm_status(): array
{
    $c = cfg();
    $k = !empty($c['kingofapi_key']);
    return [
        'configured' => $k,
        'confirm' => $k && !empty($c['model_confirm']),
        'ocr' => $k && !empty($c['model_ocr']),
        'query' => $k && (!empty($c['model_query']) || !empty($c['model_confirm'])),
    ];
}

function llm_chat(?string $model, array $messages, int $maxTokens): array
{
    $c = cfg();
    if (empty($c['kingofapi_key']) || !$model) throw new HttpError(503, 'llm_error', 'Máy chủ chưa cấu hình mô hình chữ');
    $r = http_one([
        'url' => llm_base() . '/chat/completions',
        'method' => 'POST',
        'headers' => ['Authorization: Bearer ' . $c['kingofapi_key'], 'Content-Type: application/json'],
        'body' => json_encode(['model' => $model, 'messages' => $messages, 'max_tokens' => $maxTokens, 'temperature' => 0], JSON_UNESCAPED_UNICODE),
        'timeout' => 90,
    ]);
    if ($r['status'] < 200 || $r['status'] >= 300) {
        $auth = $r['status'] === 401 || $r['status'] === 403;
        throw new HttpError($auth ? 503 : 502, 'llm_error', 'Mô hình chữ trả lỗi ' . $r['status']);
    }
    $d = json_decode($r['body'], true);
    $content = $d['choices'][0]['message']['content'] ?? '';
    if (is_array($content)) {
        $content = implode('', array_map(function ($p) { return $p['text'] ?? ''; }, $content));
    }
    $in = (int) ($d['usage']['prompt_tokens'] ?? 0);
    $out = (int) ($d['usage']['completion_tokens'] ?? 0);
    $cost = ($in * (float) ($c['price_llm_in'] ?? 0.06) + $out * (float) ($c['price_llm_out'] ?? 0.3)) / 1e6;
    return ['text' => (string) $content, 'tokensIn' => $in, 'tokensOut' => $out, 'cost' => $cost];
}

function llm_json_array(string $text): array
{
    if (!preg_match('/\[[\s\S]*\]/u', $text, $m)) return [];
    $a = json_decode($m[0], true);
    return is_array($a) ? array_values($a) : [];
}

function mb_cut(string $s, int $n): string
{
    return mb_substr($s, 0, $n, 'UTF-8');
}

function llm_confirm_pairs(array $pairs): array
{
    $lines = [];
    foreach ($pairs as $i => $p) $lines[] = ($i + 1) . ".\nA: " . mb_cut($p['a'], 600) . "\nB: " . mb_cut($p['b'], 600);
    $r = llm_chat(cfg()['model_confirm'] ?? '', [
        ['role' => 'system', 'content' => 'Bạn là công cụ kiểm tra đạo văn tiếng Việt. Với mỗi cặp câu, trả lời câu A có phải là câu B được diễn đạt lại (cùng nội dung, cùng thông tin) hay không. Hai câu chỉ cùng chủ đề nhưng nêu thông tin khác nhau thì trả lời không. Chỉ trả về một mảng JSON các giá trị true hoặc false, đúng thứ tự, không giải thích.'],
        ['role' => 'user', 'content' => implode("\n\n", $lines)],
    ], 20 + count($pairs) * 8);
    $arr = llm_json_array($r['text']);
    $r['same'] = array_map(function ($i) use ($arr) { return isset($arr[$i]) && ($arr[$i] === true || $arr[$i] === 'true'); }, array_keys($pairs));
    return $r;
}

function llm_ocr(string $dataUrl): array
{
    return llm_chat(cfg()['model_ocr'] ?? '', [
        ['role' => 'system', 'content' => 'Chép lại chính xác toàn bộ chữ trong ảnh trang tài liệu tiếng Việt, giữ đúng dấu, giữ xuống dòng giữa các đoạn. Không thêm, không sửa, không tóm tắt, không bình luận. Chữ không đọc được thì bỏ qua. Chỉ trả về phần chữ.'],
        ['role' => 'user', 'content' => [['type' => 'image_url', 'image_url' => ['url' => $dataUrl]], ['type' => 'text', 'text' => 'Chép lại chữ trong ảnh.']]],
    ], 4000);
}

function llm_style(string $text): array
{
    return llm_chat(cfg()['model_confirm'] ?? '', [
        ['role' => 'system', 'content' => 'Bạn là biên tập viên tiếng Việt. Đọc đoạn văn và liệt kê ngắn gọn (tối đa 6 gạch đầu dòng) các dấu hiệu văn phong thường gặp ở văn do AI sinh ra nếu có (cấu trúc lặp, từ nối khuôn mẫu, câu đều nhau, khái quát chung chung, thiếu chi tiết cụ thể), và các dấu hiệu của văn người viết nếu có. Không kết luận văn bản do AI viết hay không, không đưa ra tỷ lệ phần trăm. Trả lời bằng tiếng Việt.'],
        ['role' => 'user', 'content' => mb_cut($text, 6000)],
    ], 500);
}

function llm_pick_queries(array $sentences): array
{
    $lines = [];
    foreach ($sentences as $i => $t) $lines[] = ($i + 1) . '. ' . mb_cut($t, 500);
    $c = cfg();
    $model = !empty($c['model_query']) ? $c['model_query'] : ($c['model_confirm'] ?? '');
    $r = llm_chat($model, [
        ['role' => 'system', 'content' => 'Bạn giúp tìm nguồn gốc văn bản tiếng Việt trên Google. Với mỗi câu, chép NGUYÊN VĂN một cụm 8 đến 12 chữ liên tiếp trong câu, đặc trưng nhất (ít gặp ở trang khác: có thuật ngữ, số liệu, tên riêng, cách diễn đạt riêng), tránh cụm khuôn mẫu phổ biến. Không sửa chữ, không thêm dấu câu. Chỉ trả về một mảng JSON các chuỗi, đúng thứ tự câu.'],
        ['role' => 'user', 'content' => implode("\n", $lines)],
    ], 60 + count($sentences) * 40);
    $arr = llm_json_array($r['text']);
    $r['picks'] = array_map(function ($i) use ($arr) { return isset($arr[$i]) && is_string($arr[$i]) ? $arr[$i] : null; }, array_keys($sentences));
    return $r;
}

function llm_list_models(): array
{
    $c = cfg();
    if (empty($c['kingofapi_key'])) throw new HttpError(503, 'llm_error', 'Chưa cấu hình khóa KingOfAPI');
    $r = http_one(['url' => llm_base() . '/models', 'headers' => ['Authorization: Bearer ' . $c['kingofapi_key']]]);
    if ($r['status'] < 200 || $r['status'] >= 300) throw new HttpError(502, 'llm_error', 'KingOfAPI trả lỗi ' . $r['status']);
    $d = json_decode($r['body'], true);
    $ids = [];
    foreach (($d['data'] ?? []) as $m) if (!empty($m['id'])) $ids[] = $m['id'];
    return $ids;
}
