/** Xuất báo cáo: PDF (có logo, tên đơn vị, mã báo cáo), HTML và Word (.docx). */
import { strToU8, zipSync } from 'fflate';
import { hostOf, recomputeReport, type MatchKind } from '@qdv/core';
import type { HistoryItem } from './history';
import { printHtmlToPdf, saveBytes } from './platform';
import { COLORS } from './colors';
import { loadBrand } from './reportSettings';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const pct = (x: number) => (Math.round(x * 10) / 10).toLocaleString('vi-VN');
const MODE: Record<string, string> = { fast: 'Nhanh', standard: 'Chuẩn', deep: 'Kỹ' };
const KIND: Array<[MatchKind, string, string]> = [
  ['exact', 'Trùng nguyên văn', '#c92a2a'],
  ['near', 'Trùng, có sửa vài từ', '#f76707'],
  ['paraphrase', 'Diễn đạt lại cùng ý', '#fab005'],
  ['snippet', 'Chỉ khớp đoạn trích tìm kiếm', '#868e96'],
];

const APP_LOGO =
  '<svg width="44" height="44" viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg"><rect width="40" height="40" rx="10" fill="#0e7490"/><rect x="9" y="8" width="16" height="21" rx="2.5" fill="#fff"/><rect x="12" y="12.5" width="10" height="2" rx="1" fill="#0e7490"/><rect x="12" y="16.5" width="7" height="2" rx="1" fill="#e8590c"/><circle cx="25" cy="24" r="6.2" fill="#0c3443" stroke="#fff" stroke-width="2.4"/><path d="m29.5 28.5 4 4" stroke="#fff" stroke-width="3" stroke-linecap="round"/></svg>';

/** Mã báo cáo ngắn, cố định theo nội dung và thời gian quét. */
export function reportCode(item: HistoryItem) {
  let h = 0x811c9dc5;
  const s = item.report.createdAt + '|' + item.report.text;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return 'QDV-' + h.toString(36).toUpperCase().padStart(7, '0');
}

function prepareData(item: HistoryItem) {
  const report = item.report;
  const ignored = new Set(item.ignored);
  const re = recomputeReport(report, ignored);
  const color = new Map<number, string>();
  const num = new Map<number, number>();
  report.sources.forEach((s, i) => (color.set(s.id, COLORS[i % COLORS.length]), num.set(s.id, i + 1)));
  const pieces: Array<{ text: string; color?: string; kind?: string; badge?: number }> = [];
  let pos = 0;
  let prevSrc = -1;
  for (const sp of re.spans) {
    if (sp.start > pos) pieces.push({ text: report.text.slice(pos, sp.start) });
    pieces.push({ text: report.text.slice(sp.start, sp.end), color: color.get(sp.source), kind: sp.kind, badge: sp.source !== prevSrc ? num.get(sp.source) : undefined });
    prevSrc = sp.source;
    pos = sp.end;
  }
  if (pos < report.text.length) pieces.push({ text: report.text.slice(pos) });
  const sources = report.sources
    .filter((s) => !ignored.has(s.id))
    .map((s) => ({ ...s, color: color.get(s.id)!, num: num.get(s.id)!, pct: re.perSource.get(s.id) ?? 0, syl: s.segments.reduce((a, g) => a + g.de - g.ds, 0) }))
    .sort((a, b) => b.pct - a.pct);
  return { report, re, pieces, sources };
}

function safeName(name: string) {
  return (name || 'bao-cao').replace(/[\\/:*?"<>|\n\r]+/g, ' ').slice(0, 60).trim() || 'bao-cao';
}

export function reportHtml(item: HistoryItem, opts: { user?: string } = {}) {
  const d = prepareData(item);
  const brand = loadBrand();
  const code = reportCode(item);
  const date = new Date(d.report.createdAt).toLocaleString('vi-VN');
  const s = d.report.stats;
  const body = d.pieces
    .map((p) => {
      if (!p.color) return esc(p.text);
      const style =
        p.kind === 'near'
          ? `background:${p.color}22;border-bottom:2px solid ${p.color}`
          : p.kind === 'snippet'
            ? `outline:1px dotted ${p.color}`
            : p.kind === 'paraphrase'
              ? `text-decoration:underline wavy ${p.color};text-underline-offset:4px`
              : `background:${p.color}38`;
      const badge = p.badge ? `<span class="sn" style="background:${p.color}">${p.badge}</span>` : '';
      return `<mark style="${style}">${badge}${esc(p.text)}</mark>`;
    })
    .join('')
    .replace(/\n/g, '<br>');
  const rows = d.sources
    .map(
      (x) =>
        `<tr><td><span class="sn" style="background:${x.color}">${x.num}</span></td><td><b>${esc(x.title || hostOf(x.url))}</b><br><small>${x.engine === 'local' ? 'Kho tài liệu nội bộ' : esc(x.url)}</small></td><td>${x.syl}</td><td>${x.confidence === 'low' ? 'Chỉ đoạn trích' : 'Đã so cả trang'}</td><td class="r"><b>${pct(x.pct)}%</b></td></tr>`,
    )
    .join('');
  const kinds = KIND.filter(([k]) => d.re.byKind[k] > 0 || k !== 'snippet')
    .map(([k, label, c]) => `<tr><td><span class="dot" style="background:${c}"></span>${label}</td><td class="r">${pct(d.re.byKind[k])}%</td></tr>`)
    .join('');
  const level = d.re.percent >= 30 ? '#c92a2a' : d.re.percent >= 10 ? '#e8590c' : '#2b8a3e';
  const logo = brand.logo ? `<img src="${esc(brand.logo)}" alt="" style="max-height:52px;max-width:180px">` : APP_LOGO;
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>Báo cáo ${esc(code)}</title>
<style>
@page{size:A4;margin:14mm 14mm 16mm}
body{font-family:"Be Vietnam Pro","Segoe UI",Arial,sans-serif;color:#15232b;line-height:1.55;font-size:13px;max-width:860px;margin:20px auto;padding:0 16px}
header{display:flex;align-items:center;gap:14px;border-bottom:3px solid #0e7490;padding-bottom:12px}
header .org{font-weight:700;font-size:15px}header .sub{color:#5c6a72;font-size:12px}
h1{font-size:22px;margin:16px 0 4px}h2{font-size:15px;margin:22px 0 8px;color:#0c3443}
.meta{display:grid;grid-template-columns:150px 1fr;gap:3px 12px;font-size:12.5px;color:#334}
.meta b{color:#5c6a72;font-weight:500}
.sum{display:flex;gap:24px;align-items:center;border:1px solid #e2e5e0;border-radius:10px;padding:14px 18px;margin-top:14px;break-inside:avoid}
.big{font-size:46px;font-weight:700;line-height:1}
table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #e2e5e0;padding:6px 6px;text-align:left;vertical-align:top}th{font-weight:500;color:#5c6a72;font-size:12px}
.r{text-align:right;white-space:nowrap}.dot{display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:7px}
.sn{display:inline-block;min-width:16px;height:16px;line-height:16px;border-radius:8px;color:#fff;font-size:10px;font-weight:700;text-align:center;padding:0 3px;margin-right:3px;vertical-align:1px}
.doc{border:1px solid #e2e5e0;padding:14px 16px;border-radius:8px;line-height:1.8}
mark{background:transparent;color:inherit;border-radius:2px;-webkit-print-color-adjust:exact;print-color-adjust:exact}
small{color:#5c6a72}footer{margin-top:18px;color:#5c6a72;font-size:11.5px;border-top:1px solid #e2e5e0;padding-top:8px}
*{-webkit-print-color-adjust:exact;print-color-adjust:exact}
@media print{body{margin:0;max-width:none}}
</style></head><body>
<header>${logo}<div><div class="org">${esc(brand.org || 'Content Checker PCGX')}</div><div class="sub">Báo cáo kiểm tra trùng lặp nội dung</div></div></header>
<h1>${esc(item.name)}</h1>
<div class="meta"><b>Mã báo cáo</b><span>${esc(code)}</span><b>Thời gian quét</b><span>${esc(date)}</span>${opts.user ? `<b>Người quét</b><span>${esc(opts.user)}</span>` : ''}<b>Chế độ</b><span>${esc(MODE[d.report.mode] ?? d.report.mode)}, ${s.google} lượt Google, ${s.bing} lượt Bing, đã so ${s.pagesFetched} trang</span><b>Độ dài</b><span>${d.re.doc.tokens.key.length.toLocaleString('vi-VN')} âm tiết, đã tìm ${s.sentencesQueried}/${s.eligibleSentences} câu đủ điều kiện</span></div>
<div class="sum"><div><div class="big" style="color:${level}">${pct(d.re.percent)}%</div><small>trùng với nội dung tìm thấy</small></div><table style="flex:1"><tbody>${kinds}<tr><td><span class="dot" style="background:#ced4da"></span>Đã loại trừ (trích dẫn, tài liệu tham khảo)</td><td class="r">${pct(d.re.percentExcluded)}%</td></tr></tbody></table></div>
<h2>Nguồn khớp (${d.sources.length})</h2><table><thead><tr><th></th><th>Nguồn</th><th>Âm tiết</th><th>Mức so</th><th class="r">Tỷ lệ</th></tr></thead><tbody>${rows || '<tr><td colspan=5>Không có nguồn khớp.</td></tr>'}</tbody></table>
<h2>Văn bản đã quét</h2><div class="doc">${body}</div>
<footer>Kết quả dựa trên các câu được chọn để tìm trên Google và Bing${d.report.sources.some((x) => x.engine === 'local') ? ' và kho tài liệu nội bộ' : ''}; đoạn chép từ tài liệu không công khai trên mạng sẽ không được phát hiện. Tỷ lệ là số liệu tham khảo, cần người đọc xem lại từng đoạn trước khi kết luận. Mã ${esc(code)}.</footer>
</body></html>`;
}

export async function exportReport(item: HistoryItem, fmt: 'pdf' | 'html' | 'docx', opts: { user?: string } = {}) {
  const base = `BaoCaoDaoVan_${safeName(item.name)}`;
  if (fmt === 'pdf') return printHtmlToPdf(reportHtml(item, opts), base + '.pdf');
  if (fmt === 'html') return saveBytes(base + '.html', strToU8(reportHtml(item, opts)), 'text/html');

  // Word
  const d = prepareData(item);
  const brand = loadBrand();
  const date = new Date(d.report.createdAt).toLocaleString('vi-VN');
  const x = (s: string) => esc(s).replace(/\t/g, '</w:t><w:tab/><w:t xml:space="preserve">');
  const run = (t: string, o: { bold?: boolean; size?: number; fill?: string; underline?: boolean; color?: string } = {}) =>
    `<w:r><w:rPr>${o.bold ? '<w:b/>' : ''}${o.color ? `<w:color w:val="${o.color}"/>` : ''}${o.size ? `<w:sz w:val="${o.size}"/>` : ''}${o.underline ? '<w:u w:val="single"/>' : ''}${o.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${o.fill}"/>` : ''}</w:rPr><w:t xml:space="preserve">${x(t)}</w:t></w:r>`;
  const para = (runs: string) => `<w:p>${runs}</w:p>`;
  const tint = (hex: string) => {
    const n = parseInt(hex.slice(1), 16);
    const mix = (c: number) => Math.round(c + (255 - c) * 0.7);
    return [mix(n >> 16), mix((n >> 8) & 255), mix(n & 255)].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
  };
  const paras: string[] = [];
  if (brand.org) paras.push(para(run(brand.org, { bold: true, color: '0E7490' })));
  paras.push(para(run('Báo cáo kiểm tra trùng lặp', { bold: true, size: 32 })));
  paras.push(para(run(`Tài liệu: ${item.name}`)));
  paras.push(para(run(`Mã báo cáo: ${reportCode(item)}. Thời gian quét: ${date}.${opts.user ? ` Người quét: ${opts.user}.` : ''}`)));
  paras.push(para(run(`Chế độ ${MODE[d.report.mode] ?? d.report.mode}, ${d.report.stats.google} lượt Google, ${d.report.stats.bing} lượt Bing.`)));
  paras.push(para(run(`Tỷ lệ trùng: ${pct(d.re.percent)}%`, { bold: true, size: 28 })));
  for (const [k, label] of KIND) if (k !== 'snippet' || d.re.byKind[k] > 0) paras.push(para(run(`${label}: ${pct(d.re.byKind[k])}%`)));
  paras.push(para(run(`Đã loại trừ (trích dẫn, tài liệu tham khảo): ${pct(d.re.percentExcluded)}%`)));
  paras.push(para(run('Nguồn khớp', { bold: true, size: 26 })));
  for (const s of d.sources)
    paras.push(para(run(` ${s.num} `, { fill: tint(s.color), bold: true }) + run(`  ${pct(s.pct)}%  ${s.title || hostOf(s.url)} (${s.engine === 'local' ? 'kho nội bộ' : s.url})${s.confidence === 'low' ? ', chỉ so đoạn trích' : ''}`)));
  if (!d.sources.length) paras.push(para(run('Không có nguồn khớp.')));
  paras.push(para(run('Văn bản đã quét', { bold: true, size: 26 })));
  let cur = '';
  for (const p of d.pieces) {
    const lines = p.text.split('\n');
    lines.forEach((ln, i) => {
      if (i > 0) {
        paras.push(para(cur));
        cur = '';
      }
      if (i === 0 && p.badge && p.color) cur += run(`[${p.badge}] `, { bold: true, color: p.color.slice(1).toUpperCase() });
      if (ln) cur += run(ln, p.color ? { fill: tint(p.color), underline: p.kind === 'near' } : {});
    });
  }
  if (cur) paras.push(para(cur));
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paras.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const files = {
    '[Content_Types].xml': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    ),
    '_rels/.rels': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    ),
    'word/document.xml': strToU8(document),
  };
  return saveBytes(base + '.docx', zipSync(files), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
}
