import { useMemo, useState } from 'react';
import { hostOf, recomputeReport, type MatchKind, type SourceResult } from '@qdv/core';
import type { HistoryItem } from '../lib/history';
import { openExternal } from '../lib/platform';
import { exportReport } from '../lib/exporter';

import { COLORS } from '../lib/colors';
const KIND_LABEL: Record<MatchKind, string> = {
  exact: 'trùng nguyên văn',
  near: 'trùng, có sửa vài từ',
  snippet: 'khớp đoạn trích kết quả tìm kiếm',
  paraphrase: 'diễn đạt lại cùng ý',
};

export function ResultScreen({ item, onChange }: { item: HistoryItem; onChange: (it: HistoryItem) => void }) {
  const report = item.report;
  const ignored = useMemo(() => new Set(item.ignored), [item.ignored]);
  const re = useMemo(() => recomputeReport(report, ignored), [report, ignored]);
  const [selected, setSelected] = useState<{ source: number; ds: number; kind: MatchKind } | null>(null);
  const [exporting, setExporting] = useState('');

  const colorOf = useMemo(() => {
    const m = new Map<number, string>();
    report.sources.forEach((s, i) => m.set(s.id, COLORS[i % COLORS.length]));
    return m;
  }, [report]);
  const byId = useMemo(() => new Map(report.sources.map((s) => [s.id, s])), [report]);

  const toggle = (id: number) => {
    const next = new Set(ignored);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange({ ...item, ignored: [...next], percent: recomputeReport(report, next).percent });
  };

  // Ghép văn bản với các đoạn tô màu
  const pieces = useMemo(() => {
    const out: Array<{ text: string; span?: (typeof re.spans)[number] }> = [];
    let pos = 0;
    for (const sp of re.spans) {
      if (sp.start > pos) out.push({ text: report.text.slice(pos, sp.start) });
      out.push({ text: report.text.slice(sp.start, sp.end), span: sp });
      pos = sp.end;
    }
    if (pos < report.text.length) out.push({ text: report.text.slice(pos) });
    return out;
  }, [re, report.text]);

  const selectedSeg = useMemo(() => {
    if (!selected) return null;
    const src = byId.get(selected.source);
    const seg = src?.segments.find((g) => g.ds <= selected.ds && selected.ds < g.de && g.kind === selected.kind) ?? src?.segments.find((g) => g.ds <= selected.ds && selected.ds < g.de);
    if (!src || !seg) return null;
    const docText = report.text.slice(re.doc.tokens.start[seg.ds], re.doc.tokens.end[seg.de - 1]);
    return { src, seg, docText };
  }, [selected, byId, re, report.text]);

  const tokenAt = (charPos: number) => {
    const st = re.doc.tokens.start;
    let lo = 0;
    let hi = st.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (st[mid] <= charPos) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };

  const doExport = async (fmt: 'html' | 'docx') => {
    setExporting(fmt);
    try {
      await exportReport(item, fmt);
    } finally {
      setExporting('');
    }
  };

  const s = report.stats;
  return (
    <div className="stack">
      <div className="card row between wrap">
        <div className="row wrap">
          <div className={'big-pct ' + (re.percent >= 30 ? 'bad' : re.percent >= 10 ? 'mid' : 'good')}>{re.percent}%</div>
          <div>
            <b>Tỷ lệ trùng với nội dung trên mạng</b>
            <div className="muted small">
              {report.sources.length - ignored.size} nguồn · trùng nguyên văn hoặc sửa vài từ {re.percentExact}%
              {re.percentParaphrase ? ` · diễn đạt lại ${re.percentParaphrase}%` : ''}
            </div>
            <div className="muted small">
              {item.name} · {new Date(report.createdAt).toLocaleString('vi-VN')} · chế độ {modeName(report.mode)} · {s.google} lượt Google, {s.bing} lượt Bing,
              tải {s.pagesFetched} trang{s.pagesFailed ? `, ${s.pagesFailed} trang không tải được` : ''}
              {s.paraphraseGray ? `, ${s.paraphraseGray} câu nghi viết lại (${s.paraphraseConfirmed ?? 0} được mô hình AI xác nhận)` : ''} · đã tìm {s.sentencesQueried}/{s.eligibleSentences} câu đủ điều kiện
            </div>
          </div>
        </div>
        <div className="row">
          <button className="secondary" onClick={() => doExport('html')} disabled={!!exporting}>
            {exporting === 'html' ? 'Đang xuất…' : 'Xuất báo cáo (HTML, in ra PDF)'}
          </button>
          <button className="secondary" onClick={() => doExport('docx')} disabled={!!exporting}>
            {exporting === 'docx' ? 'Đang xuất…' : 'Xuất Word'}
          </button>
        </div>
      </div>
      {report.warnings.map((w) => (
        <div className="warn" key={w}>
          {w}
        </div>
      ))}
      {s.stoppedByBudget && <div className="warn">Quét dừng sớm vì hết hạn mức lượt tìm. Kết quả chỉ tính trên phần đã tìm.</div>}

      <div className="result-grid">
        <div className="card doc-view">
          <div className="legend muted small">
            <span className="mk exact">màu đặc</span> trùng nguyên văn · <span className="mk near">gạch chân</span> có sửa vài từ ·{' '}
            <span className="mk snippet">viền chấm</span> chỉ khớp đoạn trích (trang không tải được) · <span className="mk paraphrase">gạch sóng</span> diễn đạt lại cùng ý · bấm vào đoạn tô màu để so hai cột
          </div>
          <div className="doc-text">
            {pieces.map((p, i) =>
              p.span ? (
                <mark
                  key={i}
                  className={'mk ' + p.span.kind}
                  style={{ ['--c' as string]: colorOf.get(p.span.source) }}
                  title={`${byId.get(p.span.source)?.title}: ${KIND_LABEL[p.span.kind]}`}
                  onClick={() => setSelected({ source: p.span!.source, ds: tokenAt(p.span!.start), kind: p.span!.kind })}
                >
                  {p.text}
                </mark>
              ) : (
                <span key={i}>{p.text}</span>
              ),
            )}
          </div>
        </div>
        <div className="card sources">
          <h3>Nguồn khớp</h3>
          {!report.sources.length && <p className="muted">Không tìm thấy nguồn trùng nào trong các câu đã tìm.</p>}
          {report.sources.map((src) => (
            <SourceRow
              key={src.id}
              src={src}
              color={colorOf.get(src.id)!}
              pct={ignored.has(src.id) ? 0 : (re.perSource.get(src.id) ?? 0)}
              ignored={ignored.has(src.id)}
              onToggle={() => toggle(src.id)}
            />
          ))}
        </div>
      </div>

      {selectedSeg && (
        <div className="card compare">
          <div className="row between">
            <h3>So sánh hai cột</h3>
            <button className="link" onClick={() => setSelected(null)}>
              Đóng
            </button>
          </div>
          <div className="muted small">
            {KIND_LABEL[selectedSeg.seg.kind]} · {selectedSeg.seg.de - selectedSeg.seg.ds} âm tiết
            {selectedSeg.seg.similarity !== undefined ? ` · độ giống ${Math.round(selectedSeg.seg.similarity * 100)}%` : ''}
          </div>
          <div className="cols">
            <div>
              <b>Văn bản đã quét</b>
              <p>{selectedSeg.docText}</p>
            </div>
            <div>
              <b>
                Nguồn:{' '}
                <a href="#" onClick={(e) => (e.preventDefault(), openExternal(selectedSeg.src.url))}>
                  {selectedSeg.src.title || hostOf(selectedSeg.src.url)}
                </a>
              </b>
              <p>{selectedSeg.seg.srcText}</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SourceRow({ src, color, pct, ignored, onToggle }: { src: SourceResult; color: string; pct: number; ignored: boolean; onToggle: () => void }) {
  return (
    <div className={'source' + (ignored ? ' ignored' : '')}>
      <span className="dot" style={{ background: color }} />
      <div className="grow">
        <a href="#" onClick={(e) => (e.preventDefault(), openExternal(src.url))} title={src.url}>
          {src.title || hostOf(src.url)}
        </a>
        <div className="muted small">
          {src.engine === 'local' ? 'Kho tài liệu nội bộ' : `${hostOf(src.url)} · ${src.engine === 'bing' ? 'Bing' : 'Google'}`}
          {src.confidence === 'low' ? ' · tin cậy thấp: không tải được trang, chỉ so đoạn trích' : ''}
        </div>
      </div>
      <b className="pct">{pct}%</b>
      <button className="link small" onClick={onToggle}>
        {ignored ? 'Tính lại' : 'Bỏ qua'}
      </button>
    </div>
  );
}

export function modeName(m: string) {
  return m === 'fast' ? 'Nhanh' : m === 'deep' ? 'Kỹ' : 'Chuẩn';
}
