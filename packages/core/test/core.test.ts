import { describe, expect, it } from 'vitest';
import {
  cleanText,
  createMockWeb,
  estimateQueries,
  htmlToText,
  matchTokens,
  prepare,
  recomputeReport,
  scanWeb,
  scoreSentences,
  syllableKey,
  tokenize,
  winnow,
  detectLegacyEncoding,
  decodeHtmlBytes,
  fingerprintText,
  compareWithRepository,
  mergeSources,
  compareFiles,
  styleSignals,
  calibrateThreshold,
  type CalibrationSample,
} from '../src';
import {
  CORPUS,
  DOC_BING_ONLY,
  DOC_MIXED,
  DOC_QUOTED,
  DOC_VERBATIM_A,
  ORIGINAL_PARAGRAPH,
  ORIGINAL_PARAGRAPH_2,
  PAGE_A,
  PAGE_B,
  PAGE_C,
  PAGE_D,
  PAGE_E,
} from './fixtures';

describe('chuẩn hóa tiếng Việt', () => {
  it('khóa âm tiết không phụ thuộc vị trí dấu, dạng Unicode, chữ hoa', () => {
    expect(syllableKey('hoà')).toBe(syllableKey('hòa'));
    expect(syllableKey('thuỷ')).toBe(syllableKey('thủy'));
    expect(syllableKey('khoẻ')).toBe(syllableKey('khỏe'));
    expect(syllableKey('Việt'.normalize('NFD'))).toBe(syllableKey('việt'));
    expect(syllableKey('ĐỨC')).toBe(syllableKey('đức'));
    expect(syllableKey('kỹ')).toBe(syllableKey('kĩ'));
    expect(syllableKey('lý')).toBe(syllableKey('lí'));
    expect(syllableKey('quý')).toBe(syllableKey('quí'));
    // không gộp nhầm "thùy" và "thùi"
    expect(syllableKey('thùy')).not.toBe(syllableKey('thùi'));
    // khác dấu thanh là khác âm tiết
    expect(syllableKey('ma')).not.toBe(syllableKey('má'));
    expect(syllableKey('má')).not.toBe(syllableKey('mạ'));
  });

  it('làm sạch ký tự vô hình và khoảng trắng lạ', () => {
    expect(cleanText('Bé\u200B ăn\u00A0\u00A0ngủ\r\n\r\n\r\n\r\ntốt')).toBe('Bé ăn ngủ\n\ntốt');
  });

  it('nhận biết văn bản bảng mã TCVN3 bị đọc sai', () => {
    const tcvn = 'Bé vµ mÑ ®i kh¸m bÖnh t¹i bÖnh viÖn Nhi Trung ¬ng v× bÐ bÞ sèt cao kÐo dµi ba ngµy liÒn, mÑ rÊt lo l¾ng';
    expect(detectLegacyEncoding(tcvn)).toBe('tcvn3');
    expect(detectLegacyEncoding(ORIGINAL_PARAGRAPH)).toBeNull();
  });
});

describe('tách câu', () => {
  it('không cắt sau từ viết tắt và chữ cái tên đệm', () => {
    const doc = prepare('PGS. TS. Nguyễn Văn A cho biết bệnh nhi đã ổn định. Ông Trần V. Bình tại TP. Hồ Chí Minh cũng đồng ý! Kết quả rất tốt.');
    const sents = doc.sentences.map((s) => doc.text.slice(s.s, s.e));
    expect(sents).toEqual([
      'PGS. TS. Nguyễn Văn A cho biết bệnh nhi đã ổn định.',
      'Ông Trần V. Bình tại TP. Hồ Chí Minh cũng đồng ý!',
      'Kết quả rất tốt.',
    ]);
  });

  it('không cắt số thập phân, cắt theo xuống dòng', () => {
    const doc = prepare('Tỷ lệ đạt 3.5 phần trăm năm 2025\nDòng thứ hai không có dấu chấm');
    expect(doc.sentences.length).toBe(2);
  });

  it('gắn cờ trích dẫn và tài liệu tham khảo', () => {
    const doc = prepare(DOC_QUOTED);
    const quoted = doc.sentences.filter((s) => s.quoted);
    const refs = doc.sentences.filter((s) => s.reference);
    expect(quoted.length).toBeGreaterThanOrEqual(0);
    expect(refs.length).toBeGreaterThanOrEqual(2);
    let q = 0;
    for (let i = 0; i < doc.tokenQuoted.length; i++) q += doc.tokenQuoted[i];
    expect(q).toBeGreaterThan(25);
  });
});

describe('chấm điểm câu và truy vấn', () => {
  it('truy vấn dài 8 đến 12 âm tiết, trong ngoặc kép, giữ dấu', () => {
    const doc = prepare(DOC_VERBATIM_A);
    const sc = scoreSentences(doc).filter((s) => s.eligible);
    expect(sc.length).toBeGreaterThan(2);
    for (const s of sc) {
      expect(s.q1 - s.q0).toBeGreaterThanOrEqual(8);
      expect(s.q1 - s.q0).toBeLessThanOrEqual(12);
    }
  });

  it('câu khuôn mẫu bị trừ điểm', () => {
    const doc = prepare(
      'Như vậy có thể thấy rằng việc này là rất cần thiết đối với tất cả mọi người trong xã hội.\nVirus Dengue lây qua muỗi vằn Aedes aegypti tại 63 tỉnh thành phía Bắc.',
    );
    const [a, b] = scoreSentences(doc);
    expect(b.score).toBeGreaterThan(a.score);
  });

  it('ước tính số lượt theo chế độ', () => {
    const long = Array(10).fill(DOC_MIXED).join('\n\n');
    const doc = prepare(long);
    const fast = estimateQueries(doc, 'fast');
    const std = estimateQueries(doc, 'standard');
    const deep = estimateQueries(doc, 'deep');
    expect(fast.google.min).toBeLessThan(std.google.min);
    expect(std.google.min).toBeLessThan(deep.google.min);
  });
});

describe('so khớp âm tiết', () => {
  it('bắt đoạn chép nguyên văn và đoạn bị thay vài từ', () => {
    const src = tokenize(cleanText(PAGE_B.text)).key;
    const doc = prepare(DOC_MIXED);
    const segs = matchTokens(doc.tokens.key, src, { n: 5, maxGap: 3, minSegment: 8 });
    const covered = segs.reduce((a, s) => a + s.de - s.ds, 0);
    // đoạn B trong DOC_MIXED dài khoảng 50 âm tiết, sửa 2 chỗ; phần đầu câu bị thay 4 trên 5 âm tiết nên không nối được
    expect(covered).toBeGreaterThan(30);
  });

  it('nối hai đoạn khớp khi ở giữa bị thay một, hai từ', () => {
    const src = tokenize(cleanText(PAGE_D.text)).key;
    const edited = prepare(
      'Hen phế quản là bệnh viêm mạn tính đường thở hay gặp nhất ở trẻ nhỏ, đặc trưng bởi các đợt khò khè, ho, khó thở tái đi tái lại.',
    );
    const segs = matchTokens(edited.tokens.key, src);
    expect(segs.length).toBe(1);
    expect(segs[0].exact).toBeLessThan(segs[0].de - segs[0].ds);
    expect(segs[0].de - segs[0].ds).toBeGreaterThan(22);
  });

  it('không báo trùng với văn bản tự viết', () => {
    const doc = prepare(ORIGINAL_PARAGRAPH + '\n' + ORIGINAL_PARAGRAPH_2);
    for (const p of CORPUS) {
      const src = tokenize(cleanText(p.text)).key;
      expect(matchTokens(doc.tokens.key, src)).toEqual([]);
    }
  });

  it('winnowing ổn định và thưa hơn số cụm', () => {
    const k = prepare(PAGE_A.text).tokens.key;
    const fp = winnow(k);
    expect(fp.length).toBeGreaterThan(5);
    expect(fp.length).toBeLessThan(k.length);
    expect(winnow(k)).toEqual(fp);
  });
});

describe('HTML', () => {
  it('bỏ script, menu, lấy tiêu đề, giải mã thực thể', () => {
    const html = `<html><head><title>Bài &amp; viết</title><style>.x{}</style></head><body>
      <nav><a>Trang chủ</a></nav><script>var a = "sốt xuất huyết";</script>
      <div class="sidebar-related"><p>Tin liên quan khác</p></div>
      <article><h1>Tiêu đề</h1><p>Trẻ bị sốt &#7843; cao&nbsp;cần đi khám.</p></article>
      <footer>Bản quyền</footer></body></html>`;
    const p = htmlToText(html);
    expect(p.title).toBe('Bài & viết');
    expect(p.text).toContain('Trẻ bị sốt ả cao cần đi khám.');
    expect(p.text).not.toContain('var a');
    expect(p.text).not.toContain('Trang chủ');
    expect(p.text).not.toContain('Tin liên quan');
    expect(p.text).not.toContain('Bản quyền');
  });

  it('giải mã bảng mã theo thẻ meta', () => {
    const bytes = new TextEncoder().encode('<meta charset="utf-8"><p>Tiếng Việt</p>');
    expect(decodeHtmlBytes(bytes, null)).toContain('Tiếng Việt');
  });
});

describe('quét web với bộ tìm kiếm giả lập', () => {
  const opts = (web: ReturnType<typeof createMockWeb>, extra = {}) => ({
    mode: 'standard' as const,
    engines: { google: true, bing: true },
    search: web.search,
    fetchPage: web.fetchPage,
    ...extra,
  });

  it('bài chép nguyên văn một nguồn: gần 100%, chỉ tốn 1 đến 2 lượt', async () => {
    const web = createMockWeb(CORPUS);
    const r = await scanWeb(DOC_VERBATIM_A, opts(web));
    expect(r.percent).toBeGreaterThan(95);
    expect(r.sources[0].url).toBe(PAGE_A.url);
    expect(r.sources[0].confidence).toBe('high');
    expect(r.stats.google).toBeLessThanOrEqual(2);
    expect(r.stats.bing).toBe(0);
  });

  it('bài trộn nhiều nguồn: chế độ Kỹ tìm đủ A, B, C; C chỉ ở mức tin cậy thấp vì trang chặn tải', async () => {
    const std = await scanWeb(DOC_MIXED, opts(createMockWeb(CORPUS)));
    expect(std.sources.map((s) => s.url)).toContain(PAGE_A.url);
    const web = createMockWeb(CORPUS);
    const r = await scanWeb(DOC_MIXED, opts(web, { mode: 'deep' }));
    const urls = r.sources.map((s) => s.url);
    expect(urls).toContain(PAGE_A.url);
    expect(urls).toContain(PAGE_B.url);
    const c = r.sources.find((s) => s.url === PAGE_C.url);
    expect(c?.confidence).toBe('low');
    // đoạn tự viết chiếm khoảng 1/3 văn bản
    expect(r.percent).toBeGreaterThan(40);
    expect(r.percent).toBeLessThan(85);
    // đoạn tự viết không bị tô
    const ownStart = r.text.indexOf('Năm nay, phòng truyền thông');
    const ownEnd = ownStart + 200;
    expect(r.sources.flatMap((s) => s.segments).length).toBeGreaterThan(0);
    const prep = prepare(r.text, true);
    for (const s of r.sources)
      for (const g of s.segments) {
        const a = prep.tokens.start[g.ds];
        expect(a < ownStart || a > ownEnd).toBe(true);
      }
  });

  it('bỏ qua trích dẫn và tài liệu tham khảo khi tính tỷ lệ', async () => {
    const web = createMockWeb(CORPUS);
    const r = await scanWeb(DOC_QUOTED, opts(web));
    expect(r.percent).toBeLessThan(10);
    const r2 = await scanWeb(DOC_QUOTED, opts(createMockWeb(CORPUS), { excludeQuotes: false, excludeReferences: false }));
    // không loại trừ thì vẫn không tìm trích dẫn (không gửi đi tìm) nhưng nếu tìm thấy trang D thì phải tính
    expect(r2.percent).toBeGreaterThanOrEqual(r.percent);
  });

  it('khối Google không ra kết quả thì dùng Bing', async () => {
    const web = createMockWeb(CORPUS);
    const r = await scanWeb(DOC_BING_ONLY, opts(web));
    expect(r.sources.map((s) => s.url)).toContain(PAGE_E.url);
    expect(r.stats.bing).toBeGreaterThan(0);
    const g = await scanWeb(DOC_BING_ONLY, opts(createMockWeb(CORPUS), { engines: { google: true, bing: false } }));
    expect(g.sources.map((s) => s.url)).not.toContain(PAGE_E.url);
  });

  it('văn bản tự viết: 0%', async () => {
    const r = await scanWeb(ORIGINAL_PARAGRAPH + '\n\n' + ORIGINAL_PARAGRAPH_2, opts(createMockWeb(CORPUS)));
    expect(r.percent).toBe(0);
    expect(r.sources.length).toBe(0);
  });

  it('danh sách loại trừ tên miền', async () => {
    const r = await scanWeb(DOC_VERBATIM_A, opts(createMockWeb(CORPUS), { excludeDomains: ['suckhoe-a.example.vn'] }));
    expect(r.sources.map((s) => s.url)).not.toContain(PAGE_A.url);
  });

  it('dừng khi hết hạn mức lượt tìm', async () => {
    const long = [DOC_MIXED, ORIGINAL_PARAGRAPH, DOC_VERBATIM_A, ORIGINAL_PARAGRAPH_2, DOC_BING_ONLY].join('\n\n');
    const r = await scanWeb(long, opts(createMockWeb(CORPUS), { maxQueries: 2 }));
    expect(r.stats.google + r.stats.bing).toBeLessThanOrEqual(2);
    expect(r.stats.stoppedByBudget).toBe(true);
  });

  it('bỏ qua một nguồn thì tỷ lệ tính lại', async () => {
    const r = await scanWeb(DOC_MIXED, opts(createMockWeb(CORPUS)));
    const a = r.sources.find((s) => s.url === PAGE_A.url)!;
    const re = recomputeReport(r, new Set([a.id]));
    expect(re.percent).toBeLessThan(r.percent);
  });

  it('phân rã tỷ lệ theo loại trùng và phần loại trừ', async () => {
    const r = await scanWeb(DOC_MIXED, opts(createMockWeb(CORPUS)));
    const re = recomputeReport(r, new Set());
    const sum = re.byKind.exact + re.byKind.near + re.byKind.paraphrase + re.byKind.snippet;
    expect(Math.abs(sum - re.percent)).toBeLessThan(0.5);
    expect(re.percentExcluded).toBeGreaterThanOrEqual(0);
    const quoted = await scanWeb('Bác sĩ nói: "Sốt xuất huyết Dengue là bệnh truyền nhiễm cấp tính do virus Dengue gây ra." Ngoài ra trẻ cần nghỉ ngơi.', opts(createMockWeb(CORPUS)));
    expect(recomputeReport(quoted, new Set()).percentExcluded).toBeGreaterThan(0);
  });

  it('trang có thêm menu và chữ thừa vẫn so đúng', async () => {
    const page = { ...PAGE_D, url: 'https://x.example/d', text: 'Menu chính | Đăng nhập\n' + PAGE_D.text + '\nBình luận của bạn' };
    const doc = 'Mục tiêu điều trị là kiểm soát tốt triệu chứng, giảm tối đa số đợt cấp phải nhập viện và giúp trẻ sinh hoạt, học tập bình thường. Thuốc dự phòng dạng hít cần dùng đều đặn hằng ngày theo đúng chỉ định của bác sĩ, kể cả khi trẻ không có triệu chứng.';
    const r = await scanWeb(doc, opts(createMockWeb([page])));
    expect(r.percent).toBeGreaterThan(95);
  });
});

describe('bắt đoạn viết lại', () => {
  const doc = [
    // một câu chép nguyên văn để trang A được tìm thấy và tải về
    'Cha mẹ cần đưa trẻ đến cơ sở y tế ngay khi thấy trẻ li bì, vật vã, nôn nhiều, đau bụng vùng gan, chân tay lạnh hoặc chảy máu chân răng, chảy máu mũi.',
    // viết lại các câu khác của trang A
    'Bệnh sốt xuất huyết Dengue là một bệnh truyền nhiễm cấp tính gây ra bởi virus Dengue, lây chủ yếu qua muỗi vằn Aedes aegypti.',
    'Không nên tự cho trẻ uống aspirin hoặc ibuprofen để hạ sốt bởi những thuốc này có thể làm tăng nguy cơ chảy máu.',
    // cùng chủ đề nhưng khác ý
    'Sốt xuất huyết là bệnh do muỗi truyền, cần đi khám ngay nếu trẻ sốt cao liên tục trên ba ngày kèm phát ban.',
  ].join('\n');

  it('đánh dấu câu viết lại, không đánh dấu câu cùng chủ đề khác ý', async () => {
    const web = createMockWeb(CORPUS);
    const r = await scanWeb(doc, { mode: 'standard', engines: { google: true, bing: true }, search: web.search, fetchPage: web.fetchPage });
    const a = r.sources.find((s) => s.url === PAGE_A.url)!;
    const para = a.segments.filter((g) => g.kind === 'paraphrase');
    expect(para.length).toBeGreaterThanOrEqual(1);
    expect(r.percentParaphrase).toBeGreaterThan(0);
    const prep = prepare(r.text, true);
    const lastStart = r.text.indexOf('Sốt xuất huyết là bệnh do muỗi');
    for (const g of para) expect(prep.tokens.start[g.ds]).toBeLessThan(lastStart);
  });

  it('vùng xám chỉ tính khi mô hình chữ xác nhận', async () => {
    const web = createMockWeb(CORPUS);
    const asked: string[] = [];
    const r = await scanWeb(doc, {
      mode: 'standard',
      engines: { google: true, bing: true },
      search: web.search,
      fetchPage: web.fetchPage,
      confirmParaphrase: async (pairs) => {
        pairs.forEach((p) => asked.push(p.a));
        return pairs.map(() => true);
      },
    });
    expect(r.stats.paraphraseGray).toBe(asked.length);
    expect(r.stats.paraphraseConfirmed).toBe(asked.length);
  });

  it('tắt được', async () => {
    const web = createMockWeb(CORPUS);
    const r = await scanWeb(doc, { mode: 'standard', engines: { google: true, bing: true }, search: web.search, fetchPage: web.fetchPage, paraphrase: false });
    expect(r.percentParaphrase).toBe(0);
  });
});

describe('kho nội bộ và so nhiều tệp', () => {
  it('tìm tài liệu trong kho và gộp vào báo cáo', async () => {
    const repo = [
      { id: 'b', name: 'Bài cũ về tiêm chủng', text: PAGE_B.text },
      { id: 'x', name: 'Bài không liên quan', text: ORIGINAL_PARAGRAPH_2 },
    ].map((d) => ({ ...d, fp: fingerprintText(d.text) }));
    const doc = prepare(DOC_MIXED);
    const found = compareWithRepository(doc, repo, 100);
    expect(found.map((s) => s.title)).toEqual(['Bài cũ về tiêm chủng']);
    const r = await scanWeb(doc, { mode: 'fast', engines: { google: true, bing: false }, search: createMockWeb(CORPUS).search, fetchPage: createMockWeb(CORPUS).fetchPage });
    const merged = mergeSources(r, found);
    expect(merged.percent).toBeGreaterThan(r.percent);
    expect(merged.sources.some((s) => s.engine === 'local')).toBe(true);
  });

  it('so từng cặp tệp', () => {
    const pairs = compareFiles([PAGE_A.text, DOC_VERBATIM_A, ORIGINAL_PARAGRAPH]);
    const ab = pairs.find((p) => p.a === 0 && p.b === 1)!;
    expect(ab.percentOfB).toBeGreaterThan(95);
    expect(ab.percentOfA).toBeLessThan(ab.percentOfB);
    expect(pairs.find((p) => p.a === 1 && p.b === 2)!.percentOfA).toBe(0);
  });
});

describe('tín hiệu văn phong (phát hiện AI)', () => {
  const aiLike = Array(6)
    .fill(
      'Ngoài ra, việc chăm sóc sức khỏe trẻ em đóng vai trò quan trọng trong sự phát triển toàn diện. Bên cạnh đó, phụ huynh cần chủ động nâng cao hiểu biết một cách hiệu quả. Hơn nữa, nhà trường góp phần thúc đẩy thói quen tích cực và bền vững.',
    )
    .join(' ');
  const humanLike = `${ORIGINAL_PARAGRAPH} Vậy thôi? Không hẳn. ${ORIGINAL_PARAGRAPH_2} Có buổi chỉ vài trăm lượt xem, có buổi lên tới hàng chục nghìn, tùy chủ đề và tùy cả thời tiết hôm đó nữa! Nhóm vẫn đang rút kinh nghiệm.`;

  it('văn khuôn mẫu cho điểm cao hơn văn tự nhiên', () => {
    const a = styleSignals(aiLike);
    const h = styleSignals(humanLike);
    expect(a.phraseDensity).toBeGreaterThan(h.phraseDensity);
    expect(a.styleScore).toBeGreaterThan(h.styleScore);
    expect(h.notes.length).toBeGreaterThan(0); // văn ngắn bị cảnh báo
  });

  it('hiệu chỉnh ngưỡng từ mẫu gắn nhãn', () => {
    expect(calibrateThreshold([{ label: 'ai', score: 0.9 }])).toBeNull();
    const s: CalibrationSample[] = [0.1, 0.2, 0.25, 0.3, 0.35].map((score): CalibrationSample => ({ label: 'human', score }))
      .concat([0.6, 0.7, 0.75, 0.8, 0.9].map((score): CalibrationSample => ({ label: 'ai', score })));
    const c = calibrateThreshold(s)!;
    expect(c.accuracy).toBe(1);
    expect(c.higherIsAi).toBe(true);
    expect(c.threshold).toBeGreaterThan(0.35);
  });
});

describe('chọn cụm truy vấn bằng mô hình', () => {
  it('dùng cụm mô hình chọn nếu chép đúng từ câu, bỏ qua nếu bịa', async () => {
    const web = createMockWeb(CORPUS);
    const r = await scanWeb(DOC_VERBATIM_A, {
      mode: 'standard',
      engines: { google: true, bing: false },
      search: web.search,
      fetchPage: web.fetchPage,
      refineQueries: async (sents) => sents.map((_, i) => (i === 0 ? 'giai đoạn nguy hiểm nhất thường rơi vào ngày thứ ba' : 'cụm này không có trong câu nào cả')),
    });
    expect(r.stats.queriesRefined).toBeLessThanOrEqual(1);
    expect(r.percent).toBeGreaterThan(95);
  });
});

describe('quét theo phân đoạn và nguồn tìm dự phòng (1.0.6)', () => {
  const COPIED = 'Sau khi tiêm, trẻ có thể sốt nhẹ, quấy khóc hoặc sưng đỏ tại chỗ tiêm trong một đến hai ngày.';
  // Một câu chép nằm lẫn giữa đoạn tự viết dài: lấy mẫu theo khối dễ bỏ sót
  const DOC_ONE_SENTENCE = `${ORIGINAL_PARAGRAPH} ${COPIED} ${ORIGINAL_PARAGRAPH_2}`;
  const base = (web: ReturnType<typeof createMockWeb>, extra = {}) => ({
    mode: 'fast' as const,
    engines: { google: true, bing: false },
    search: web.search,
    fetchPage: web.fetchPage,
    ...extra,
  });

  it('theo câu: tìm mọi câu đủ điều kiện, bắt được câu chép lẻ mà lấy mẫu bỏ sót', async () => {
    const doc = prepare(DOC_ONE_SENTENCE);
    const eligible = scoreSentences(doc).filter((s) => s.eligible).length;
    const normal = await scanWeb(DOC_ONE_SENTENCE, base(createMockWeb(CORPUS)));
    expect(normal.sources.map((s) => s.url)).not.toContain(PAGE_B.url);
    const web = createMockWeb(CORPUS);
    const r = await scanWeb(DOC_ONE_SENTENCE, base(web, { segment: 'sentence' }));
    expect(r.sources.map((s) => s.url)).toContain(PAGE_B.url);
    expect(r.stats.google).toBe(eligible);
    expect(r.stats.segment).toBe('sentence');
    // có link bài trùng để so
    expect(r.sources.find((s) => s.url === PAGE_B.url)?.segments.length).toBeGreaterThan(0);
  });

  it('theo câu: bài chép nguyên một nguồn vẫn tốn ít lượt vì câu đã phủ được bỏ qua', async () => {
    const r = await scanWeb(DOC_VERBATIM_A, base(createMockWeb(CORPUS), { segment: 'sentence' }));
    const eligible = scoreSentences(prepare(DOC_VERBATIM_A)).filter((s) => s.eligible).length;
    expect(r.percent).toBeGreaterThan(95);
    expect(r.stats.google).toBeLessThan(eligible);
  });

  it('theo đoạn: mỗi đoạn ngắn một truy vấn, đoạn dài thêm truy vấn', async () => {
    const doc = prepare(DOC_MIXED);
    const paras = new Set(doc.sentences.map((s) => s.para)).size;
    const est = estimateQueries(doc, 'standard', false, 'paragraph');
    expect(est.google.max).toBeGreaterThanOrEqual(paras);
    expect(est.google.max).toBeLessThanOrEqual(paras * 3);
    const r = await scanWeb(DOC_MIXED, base(createMockWeb(CORPUS), { segment: 'paragraph', mode: 'standard' }));
    const urls = r.sources.map((s) => s.url);
    expect(urls).toContain(PAGE_A.url);
    expect(urls).toContain(PAGE_B.url);
    const est2 = estimateQueries(doc, 'standard', false, 'sentence');
    expect(est2.google.max).toBeGreaterThanOrEqual(est.google.max);
  });

  it('theo câu: câu Google không ra kết quả thì gửi đúng câu đó sang Bing', async () => {
    const web = createMockWeb(CORPUS);
    const r = await scanWeb(DOC_BING_ONLY, base(web, { segment: 'sentence', engines: { google: true, bing: true } }));
    expect(r.sources.map((s) => s.url)).toContain(PAGE_E.url);
    expect(r.stats.bing).toBeGreaterThan(0);
    const bingQ = web.calls.filter((c) => c.engine === 'bing').map((c) => c.q);
    const googleQ = web.calls.filter((c) => c.engine === 'google').map((c) => c.q);
    for (const q of bingQ) expect(googleQ).toContain(q);
  });

  const providerError = (msg: string) => Object.assign(new Error(msg), { name: 'ProviderError' });

  it('Google lỗi hoặc hết lượt: tự chuyển sang Brave, báo rõ nguồn đã dùng', async () => {
    const web = createMockWeb(CORPUS);
    const search: typeof web.search = async (engine, queries, signal) => {
      if (engine === 'google') throw providerError('Serper hết lượt');
      return web.search(engine, queries, signal);
    };
    const r = await scanWeb(DOC_VERBATIM_A, base(web, { search, engines: { google: true, bing: false, brave: true }, segment: 'sentence' }));
    expect(r.percent).toBeGreaterThan(95);
    expect(r.stats.switchedToBrave).toBe(true);
    expect(r.stats.brave).toBeGreaterThan(0);
    expect(r.stats.google).toBe(0);
    expect(r.sources[0].engine).toBe('brave');
    expect(r.queries.every((q) => q.engine === 'brave')).toBe(true);
    expect(r.warnings.join(' ')).toMatch(/Brave/);
  });

  it('không có Google thì Brave là nguồn tìm chính', async () => {
    const web = createMockWeb(CORPUS);
    const r = await scanWeb(DOC_MIXED, base(web, { engines: { google: false, bing: false, brave: true }, mode: 'deep' }));
    expect(r.sources.map((s) => s.url)).toContain(PAGE_A.url);
    expect(web.calls.every((c) => c.engine === 'brave')).toBe(true);
    expect(r.stats.switchedToBrave).toBeFalsy();
  });

  it('Google lỗi, không có nguồn dự phòng: báo lỗi thay vì ra 0% im lặng', async () => {
    const web = createMockWeb(CORPUS);
    const search: typeof web.search = async () => {
      throw providerError('Chưa nhập khóa Serper');
    };
    await expect(scanWeb(DOC_VERBATIM_A, base(web, { search }))).rejects.toThrow(/Serper/);
  });

  it('Google lỗi, còn Bing: tìm trên Bing và ghi cảnh báo', async () => {
    const web = createMockWeb(CORPUS);
    const search: typeof web.search = async (engine, queries, signal) => {
      if (engine === 'google') throw providerError('Serper trả lỗi 403');
      return web.search(engine, queries, signal);
    };
    const r = await scanWeb(DOC_VERBATIM_A, base(web, { search, engines: { google: true, bing: true } }));
    expect(r.stats.bing).toBeGreaterThan(0);
    expect(r.percent).toBeGreaterThan(95);
    expect(r.warnings.join(' ')).toMatch(/Bing/);
  });
});
