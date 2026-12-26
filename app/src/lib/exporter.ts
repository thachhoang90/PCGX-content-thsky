/** Xuất báo cáo: HTML (mở bằng trình duyệt rồi in ra PDF) và Word (.docx). */
import { strToU8, zipSync } from 'fflate';
import { hostOf, recomputeReport } from '@qdv/core';
import type { HistoryItem } from './history';
import { saveBytes } from './platform';
import { COLORS } from './colors';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function prepareData(item: HistoryItem) {
  const report = item.report;
  const ignored = new Set(item.ignored);
  const re = recomputeReport(report, ignored);
  const color = new Map<number, string>();
  report.sources.forEach((s, i) => color.set(s.id, COLORS[i % COLORS.length]));
  const pieces: Array<{ text: string; color?: string; kind?: string }> = [];
  let pos = 0;
  for (const sp of re.spans) {
    if (sp.start > pos) pieces.push({ text: report.text.slice(pos, sp.start) });
    pieces.push({ text: report.text.slice(sp.start, sp.end), color: color.get(sp.source), kind: sp.kind });
    pos = sp.end;
  }
  if (pos < report.text.length) pieces.push({ text: report.text.slice(pos) });
  const sources = report.sources
    .filter((s) => !ignored.has(s.id))
    .map((s) => ({ ...s, color: color.get(s.id)!, pct: re.perSource.get(s.id) ?? 0 }))
    .sort((a, b) => b.pct - a.pct);
  return { report, re, pieces, sources };
}

function safeName(name: string) {
  return (name || 'bao-cao').replace(/[\\/:*?"<>|\n\r]+/g, ' ').slice(0, 60).trim() || 'bao-cao';
}

export async function exportReport(item: HistoryItem, fmt: 'html' | 'docx') {
  const d = prepareData(item);
  const date = new Date(d.report.createdAt).toLocaleString('vi-VN');
  const base = `BaoCaoDaoVan_${safeName(item.name)}`;
  if (fmt === 'html') {
    const body = d.pieces
      .map((p) =>
        p.color
          ? `<mark style="background:${p.color}33;${p.kind === 'near' ? `border-bottom:2px solid ${p.color};` : ''}${p.kind === 'snippet' ? `outline:1px dotted ${p.color};` : ''}">${esc(p.text)}</mark>`
          : esc(p.text),
      )
      .join('')
      .replace(/\n/g, '<br>');
    const rows = d.sources
      .map(
        (s) =>
          `<tr><td><span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${s.color}"></span></td><td>${esc(s.title || hostOf(s.url))}<br><small>${esc(s.url)}</small></td><td>${s.pct}%</td><td>${s.confidence === 'low' ? 'Thấp' : 'Cao'}</td></tr>`,
      )
      .join('');
    const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${esc(base)}</title>
<style>body{font-family:"Segoe UI",Arial,sans-serif;max-width:900px;margin:24px auto;color:#222;line-height:1.6}h1{font-size:22px}
table{border-collapse:collapse;width:100%;margin:12px 0}td,th{border-bottom:1px solid #ddd;padding:6px;text-align:left;vertical-align:top}
.pct{font-size:40px;font-weight:700}.doc{white-space:normal;border:1px solid #ddd;padding:16px;border-radius:6px}small{color:#666}
@media print{body{margin:0}}</style></head><body>
<h1>Báo cáo kiểm tra trùng lặp</h1>
<p>Tài liệu: <b>${esc(item.name)}</b><br>Thời gian quét: ${esc(date)}<br>Chế độ: ${esc(d.report.mode)} · ${d.report.stats.google} lượt Google, ${d.report.stats.bing} lượt Bing · đã tìm ${d.report.stats.sentencesQueried}/${d.report.stats.eligibleSentences} câu đủ điều kiện</p>
<div class="pct">${d.re.percent}%</div><p>Tỷ lệ phần văn bản trùng với nội dung tìm thấy trên mạng${d.report.options.excludeQuotes ? ', không tính trích dẫn trong ngoặc kép' : ''}${d.report.options.excludeReferences ? ', không tính mục tài liệu tham khảo' : ''}.</p>
<h2>Nguồn khớp</h2><table><tr><th></th><th>Nguồn</th><th>Tỷ lệ</th><th>Tin cậy</th></tr>${rows || '<tr><td colspan=4>Không có</td></tr>'}</table>
<h2>Văn bản đã quét</h2><div class="doc">${body}</div>
<p><small>Kết quả dựa trên các câu được chọn để tìm trên Google và Bing; đoạn chép từ tài liệu không công khai trên mạng sẽ không được phát hiện.</small></p>
</body></html>`;
    return saveBytes(base + '.html', strToU8(html), 'text/html');
  }

  // Word
  const x = (s: string) => esc(s).replace(/\t/g, '</w:t><w:tab/><w:t xml:space="preserve">');
  const run = (t: string, opts: { bold?: boolean; size?: number; fill?: string; underline?: boolean } = {}) =>
    `<w:r><w:rPr>${opts.bold ? '<w:b/>' : ''}${opts.size ? `<w:sz w:val="${opts.size}"/>` : ''}${opts.underline ? '<w:u w:val="single"/>' : ''}${opts.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${opts.fill}"/>` : ''}</w:rPr><w:t xml:space="preserve">${x(t)}</w:t></w:r>`;
  const para = (runs: string) => `<w:p>${runs}</w:p>`;
  const tint = (hex: string) => {
    // pha màu nhạt cho nền chữ
    const n = parseInt(hex.slice(1), 16);
    const mix = (c: number) => Math.round(c + (255 - c) * 0.7);
    return [mix(n >> 16), mix((n >> 8) & 255), mix(n & 255)].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
  };
  const paras: string[] = [];
  paras.push(para(run('Báo cáo kiểm tra trùng lặp', { bold: true, size: 32 })));
  paras.push(para(run(`Tài liệu: ${item.name}`)));
  paras.push(para(run(`Thời gian quét: ${date}. Chế độ ${d.report.mode}, ${d.report.stats.google} lượt Google, ${d.report.stats.bing} lượt Bing.`)));
  paras.push(para(run(`Tỷ lệ trùng: ${d.re.percent}%`, { bold: true, size: 28 })));
  paras.push(para(run('Nguồn khớp', { bold: true, size: 26 })));
  for (const s of d.sources) paras.push(para(run('■ ', { fill: tint(s.color) }) + run(`${s.pct}%  ${s.title || hostOf(s.url)} (${s.url})${s.confidence === 'low' ? ', tin cậy thấp' : ''}`)));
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
