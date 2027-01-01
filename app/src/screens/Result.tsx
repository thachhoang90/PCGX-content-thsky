import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { hostOf, recomputeReport, searchSummary, type MatchKind, type SourceResult } from '@qdv/core';
import type { HistoryItem } from '../lib/history';
import type { Session } from '../lib/session';
import { openExternal } from '../lib/platform';
import { exportReport } from '../lib/exporter';
import { COLORS } from '../lib/colors';
import { Gauge, Icon, TopBar, fmtPct, useUi } from '../components/ui';

export const KIND_LABEL: Record<MatchKind, string> = {
  exact: 'trùng nguyên văn',
  near: 'trùng, có sửa vài từ',
  snippet: 'khớp đoạn trích kết quả tìm kiếm',
  paraphrase: 'diễn đạt lại cùng ý',
};
const KIND_SHORT: Record<MatchKind, string> = { exact: 'Nguyên văn', near: 'Sửa vài từ', paraphrase: 'Diễn đạt lại', snippet: 'Đoạn trích' };
const KIND_COLOR: Record<MatchKind, string> = { exact: '#c92a2a', near: '#f76707', paraphrase: '#fab005', snippet: '#868e96' };

type Filter = 'all' | MatchKind;

export function ResultScreen({
  item,
  session,
  onChange,
  onRescan,
}: {
  item: HistoryItem;
  session: Session;
  onChange: (it: HistoryItem) => void;
  onRescan: () => void;
}) {
  const ui = useUi();
  const report = item.report;
  const ignored = useMemo(() => new Set(item.ignored), [item.ignored]);
  const re = useMemo(() => recomputeReport(report, ignored), [report, ignored]);
  const [selected, setSelected] = useState<{ source: number; seg: number } | null>(null);
  const [exporting, setExporting] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [cur, setCur] = useState(-1);
  const markRefs = useRef<Array<HTMLElement | null>>([]);

  const colorOf = useMemo(() => {
    const m = new Map<number, string>();
    report.sources.forEach((s, i) => m.set(s.id, COLORS[i % COLORS.length]));
    return m;
  }, [report]);
  const numOf = useMemo(() => new Map(report.sources.map((s, i) => [s.id, i + 1])), [report]);
  const byId = useMemo(() => new Map(report.sources.map((s) => [s.id, s])), [report]);
  const sorted = useMemo(
    () => [...report.sources].sort((a, b) => Number(ignored.has(a.id)) - Number(ignored.has(b.id)) || (re.perSource.get(b.id) ?? 0) - (re.perSource.get(a.id) ?? 0)),
    [report, re, ignored],
  );

  const toggle = (id: number) => {
    const next = new Set(ignored);
    const was = next.has(id);
    if (was) next.delete(id);
    else next.add(id);
    onChange({ ...item, ignored: [...next], percent: recomputeReport(report, next).percent });
    ui.toast(was ? 'Đã tính lại nguồn này' : 'Đã bỏ qua nguồn này, tỷ lệ được tính lại');
  };

  // Ghép văn bản với các đoạn tô màu
  const pieces = useMemo(() => {
    const out: Array<{ text: string; span?: (typeof re.spans)[number]; idx?: number; badge?: boolean }> = [];
    let pos = 0;
    let prevSrc = -1;
    let prevEnd = -1;
    re.spans.forEach((sp, idx) => {
      if (sp.start > pos) out.push({ text: report.text.slice(pos, sp.start) });
      const gap = report.text.slice(prevEnd, sp.start);
      const badge = sp.source !== prevSrc || prevEnd < 0 || /\S/.test(gap.replace(/[\s.,;:!?…"“”'()-]/g, ''));
      out.push({ text: report.text.slice(sp.start, sp.end), span: sp, idx, badge });
      pos = sp.end;
      prevSrc = sp.source;
      prevEnd = sp.end;
    });
    if (pos < report.text.length) out.push({ text: report.text.slice(pos) });
    return out;
  }, [re, report.text]);

  const visible = useMemo(() => re.spans.map((s, i) => [s, i] as const).filter(([s]) => filter === 'all' || s.kind === filter), [re, filter]);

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

  const openSpan = (sp: (typeof re.spans)[number]) => {
    const src = byId.get(sp.source);
    if (!src) return;
    const t = tokenAt(sp.start);
    let k = src.segments.findIndex((g) => g.ds <= t && t < g.de && g.kind === sp.kind);
    if (k < 0) k = src.segments.findIndex((g) => g.ds <= t && t < g.de);
    setSelected({ source: sp.source, seg: Math.max(0, k) });
  };

  const jump = (dir: 1 | -1) => {
    if (!visible.length) return;
    const pos = visible.findIndex(([, i]) => i === cur);
    const next = pos < 0 ? (dir > 0 ? 0 : visible.length - 1) : (pos + dir + visible.length) % visible.length;
    const idx = visible[next][1];
    setCur(idx);
    markRefs.current[idx]?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };

  useEffect(() => setCur(-1), [filter, item.id]);

  const doExport = async (fmt: 'pdf' | 'html' | 'docx') => {
    setExporting(fmt);
    try {
      const r = await exportReport(item, fmt, { user: session.me?.user.displayName || session.me?.user.username });
      if (r) ui.toast(fmt === 'pdf' && r === 'print' ? 'Đã mở hộp thoại in: chọn Lưu dưới dạng PDF' : 'Đã xuất báo cáo');
    } catch (e) {
      ui.toast((e as Error).message, 'error');
    } finally {
      setExporting('');
    }
  };

  const s = report.stats;
  const kinds = (['exact', 'near', 'paraphrase', 'snippet'] as MatchKind[]).filter((k) => re.byKind[k] > 0);
  const gaugeParts: Array<[number, string]> = report.sources.filter((x) => !ignored.has(x.id)).map((x) => [re.perSource.get(x.id) ?? 0, colorOf.get(x.id)!]);
  const activeSources = report.sources.length - [...ignored].filter((id) => byId.has(id)).length;

  return (
    <>
      <TopBar
        title={item.name}
        sub={`Quét lúc ${new Date(report.createdAt).toLocaleString('vi-VN')}, chế độ ${modeName(report.mode)}, ${re.doc.tokens.key.length.toLocaleString('vi-VN')} âm tiết`}
      >
        <button className="secondary" onClick={onRescan}>
          <Icon name="refresh" size={16} /> Quét bản khác
        </button>
        <button className="secondary" onClick={() => doExport('docx')} disabled={!!exporting}>
          {exporting === 'docx' ? 'Đang xuất…' : 'Word'}
        </button>
        <button className="primary" onClick={() => doExport('pdf')} disabled={!!exporting}>
          <Icon name="download" size={16} />
          {exporting === 'pdf' ? 'Đang xuất…' : 'Xuất PDF'}
        </button>
      </TopBar>
      <div className="content stack">
        <div className="card summary">
          <Gauge value={re.percent} parts={gaugeParts} label="trùng lặp" />
          <div className="grow">
            <div className="kpis">
              {(['exact', 'near', 'paraphrase'] as MatchKind[]).map((k) => (
                <div className="kpi" key={k}>
                  <span>{KIND_SHORT[k]}</span>
                  <b>{fmtPct(re.byKind[k])}%</b>
                </div>
              ))}
              {re.byKind.snippet > 0 && (
                <div className="kpi">
                  <span>Chỉ khớp đoạn trích</span>
                  <b>{fmtPct(re.byKind.snippet)}%</b>
                </div>
              )}
              <div className="kpi">
                <span>Đã loại trừ</span>
                <b className="muted">{fmtPct(re.percentExcluded)}%</b>
              </div>
              <div className="kpi">
                <span>Nguồn</span>
                <b>{activeSources}</b>
              </div>
            </div>
            <div className="stackbar" aria-hidden="true">
              {kinds.map((k) => (
                <i key={k} style={{ width: `${re.byKind[k]}%`, background: KIND_COLOR[k] }} />
              ))}
            </div>
            <div className="muted small">
              {searchSummary(s)}, đã so {s.pagesFetched} trang
              {s.pagesFailed ? `, ${s.pagesFailed} trang không tải được nên so bằng đoạn trích` : ''}. Đã tìm {s.sentencesQueried}/{s.eligibleSentences} câu đủ điều kiện
              {s.paraphraseGray ? `, ${s.paraphraseGray} câu nghi viết lại (${s.paraphraseConfirmed ?? 0} được mô hình xác nhận)` : ''}. Đã loại trừ là phần trích dẫn và tài liệu tham khảo, không tính vào tỷ lệ.
            </div>
          </div>
        </div>
        {report.warnings.map((w) => (
          <div className="warn" key={w}>
            {w}
          </div>
        ))}
        {s.stoppedByBudget && <div className="warn">Quét dừng sớm vì hết hạn mức lượt tìm. Kết quả chỉ tính trên phần đã tìm.</div>}
        {!!report.queries?.length && (
          <details className="card" style={{ padding: '10px 16px' }}>
            <summary className="small" style={{ cursor: 'pointer' }}>
              <b>Các cụm đã tìm trên mạng ({report.queries.length})</b>
              <span className="muted"> · {report.queries.filter((q) => q.hits > 0).length} cụm có kết quả</span>
            </summary>
            <ol className="small" style={{ margin: '8px 0 0', paddingLeft: 22, maxHeight: 320, overflow: 'auto' }}>
              {report.queries.slice(0, 400).map((q, i) => (
                <li key={i} style={{ marginBottom: 3 }}>
                  {q.text} <span className="muted">· {q.engine === 'bing' ? 'Bing' : q.engine === 'brave' ? 'Brave' : 'Google'}, {q.hits ? `${q.hits} kết quả` : 'không có kết quả'}</span>
                </li>
              ))}
            </ol>
          </details>
        )}

        <div className="result-grid">
          <div className="card">
            <div className="row between" style={{ flexWrap: 'wrap', gap: 8 }}>
              <div className="chips">
                <button className={'chip' + (filter === 'all' ? ' on' : '')} onClick={() => setFilter('all')}>
                  Tất cả
                </button>
                {kinds.map((k) => (
                  <button key={k} className={'chip' + (filter === k ? ' on' : '')} onClick={() => setFilter(k)}>
                    {KIND_SHORT[k]}
                  </button>
                ))}
              </div>
              <div className="row small">
                <span className="muted">
                  {cur < 0 || !visible.some(([, i]) => i === cur) ? `${visible.length} đoạn trùng` : `Đoạn ${visible.findIndex(([, i]) => i === cur) + 1} / ${visible.length}`}
                </span>
                <button className="secondary" style={{ minHeight: 32, padding: '4px 8px' }} onClick={() => jump(-1)} disabled={!visible.length} aria-label="Đoạn trước">
                  <Icon name="left" size={16} />
                </button>
                <button className="secondary" style={{ minHeight: 32, padding: '4px 8px' }} onClick={() => jump(1)} disabled={!visible.length} aria-label="Đoạn sau">
                  <Icon name="right" size={16} />
                </button>
              </div>
            </div>
            <div className="legend hide-sm" style={{ marginTop: 10 }}>
              <span>
                <i style={{ background: '#88888840' }} /> Nền màu: nguyên văn
              </span>
              <span>
                <i style={{ borderBottom: '2px solid #888', borderRadius: 0 }} /> Gạch chân: sửa vài từ
              </span>
              <span>
                <i style={{ borderBottom: '2px dotted #888', borderRadius: 0 }} /> Gạch sóng: diễn đạt lại
              </span>
              <span>
                <i style={{ outline: '1px dotted #888' }} /> Viền chấm: chỉ khớp đoạn trích
              </span>
              <span>Bấm vào đoạn tô màu để so với nguồn</span>
            </div>
            <div className="doc-text">
              {pieces.map((p, i) =>
                p.span ? (
                  <Fragment key={i}>
                    {p.text.split(/(\n+)/).map((t, k) =>
                      k % 2 ? (
                        t
                      ) : t ? (
                        <mark
                          key={k}
                          ref={
                            k === 0
                              ? (el) => {
                                  markRefs.current[p.idx!] = el;
                                }
                              : undefined
                          }
                          className={'mk ' + p.span!.kind + (filter !== 'all' && p.span!.kind !== filter ? ' dim' : '') + (cur === p.idx ? ' cur' : '')}
                          style={{ ['--c' as string]: colorOf.get(p.span!.source) }}
                          title={`Nguồn ${numOf.get(p.span!.source)}: ${byId.get(p.span!.source)?.title || ''} (${KIND_LABEL[p.span!.kind]})`}
                          onClick={() => (filter === 'all' || p.span!.kind === filter) && (setCur(p.idx!), openSpan(p.span!))}
                        >
                          {k === 0 && p.badge && (filter === 'all' || p.span!.kind === filter) && (
                            <span className="sn" style={{ background: colorOf.get(p.span!.source) }}>
                              {numOf.get(p.span!.source)}
                            </span>
                          )}
                          {t}
                        </mark>
                      ) : null,
                    )}
                  </Fragment>
                ) : (
                  <span key={i}>{p.text}</span>
                ),
              )}
            </div>
          </div>
          <div className="card sources">
            <h3>Nguồn khớp</h3>
            {!report.sources.length && <p className="muted">Không tìm thấy nguồn trùng nào trong các câu đã tìm.</p>}
            {sorted.map((src) => (
              <SourceRow
                key={src.id}
                src={src}
                num={numOf.get(src.id)!}
                color={colorOf.get(src.id)!}
                pct={ignored.has(src.id) ? 0 : (re.perSource.get(src.id) ?? 0)}
                ignored={ignored.has(src.id)}
                onToggle={() => toggle(src.id)}
                onCompare={() => src.segments.length && setSelected({ source: src.id, seg: 0 })}
              />
            ))}
          </div>
        </div>
      </div>

      {selected && byId.get(selected.source) && (
        <CompareDrawer
          src={byId.get(selected.source)!}
          num={numOf.get(selected.source)!}
          color={colorOf.get(selected.source)!}
          segIndex={selected.seg}
          docSlice={(ds, de) => report.text.slice(re.doc.tokens.start[ds], re.doc.tokens.end[de - 1])}
          ignored={ignored.has(selected.source)}
          onSeg={(k) => setSelected({ ...selected, seg: k })}
          onToggle={() => toggle(selected.source)}
          onClose={() => setSelected(null)}
        />
      )}
    </>
  );
}

function sourceSyllables(src: SourceResult) {
  return src.segments.reduce((a, g) => a + (g.de - g.ds), 0);
}

function SourceRow({
  src,
  num,
  color,
  pct,
  ignored,
  onToggle,
  onCompare,
}: {
  src: SourceResult;
  num: number;
  color: string;
  pct: number;
  ignored: boolean;
  onToggle: () => void;
  onCompare: () => void;
}) {
  const local = src.engine === 'local';
  return (
    <div className={'source' + (ignored ? ' ignored' : '')}>
      <span className="fav" style={{ background: ignored ? '#adb5bd' : color }}>
        {num}
      </span>
      <div className="grow">
        <button className="t" onClick={onCompare} title="So với văn bản">
          {src.title || hostOf(src.url)}
        </button>
        <div className="muted small">
          {local ? 'Kho nội bộ' : hostOf(src.url)} · {sourceSyllables(src)} âm tiết{ignored ? ' · đã bỏ qua' : ''}
        </div>
        <div className="row" style={{ gap: 6, marginTop: 5, flexWrap: 'wrap' }}>
          {local ? <span className="tag c">Kho nội bộ</span> : <span className="tag">{src.engine === 'bing' ? 'Bing' : src.engine === 'brave' ? 'Brave' : 'Google'}</span>}
          {src.confidence === 'low' && <span className="tag w">Chỉ so đoạn trích</span>}
        </div>
        <div className="acts">
          {!local && (
            <button className="link" onClick={() => openExternal(src.url)}>
              Mở trang
            </button>
          )}
          <button className="link" onClick={onCompare}>
            So với văn bản
          </button>
          <button className={'link' + (ignored ? '' : ' danger')} onClick={onToggle}>
            {ignored ? 'Tính lại' : 'Bỏ qua nguồn'}
          </button>
        </div>
      </div>
      <b className="pct" style={{ color: ignored ? undefined : color }}>
        {fmtPct(pct)}%
      </b>
    </div>
  );
}

function CompareDrawer({
  src,
  num,
  color,
  segIndex,
  docSlice,
  ignored,
  onSeg,
  onToggle,
  onClose,
}: {
  src: SourceResult;
  num: number;
  color: string;
  segIndex: number;
  docSlice: (ds: number, de: number) => string;
  ignored: boolean;
  onSeg: (k: number) => void;
  onToggle: () => void;
  onClose: () => void;
}) {
  const seg = src.segments[Math.min(segIndex, src.segments.length - 1)];
  const docText = seg ? docSlice(seg.ds, seg.de) : '';
  const [a, b] = useMemo(() => wordDiff(docText, seg?.srcText ?? ''), [docText, seg]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [onClose]);
  if (!seg) return null;
  return (
    <>
      <div className="drawer-bg" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-label="So với nguồn">
        <div className="row between">
          <div>
            <h3 style={{ margin: 0 }}>So với nguồn {num}</h3>
            <div className="muted small">
              {KIND_LABEL[seg.kind]}, {seg.de - seg.ds} âm tiết
              {seg.similarity !== undefined ? `, độ giống nghĩa ${Math.round(seg.similarity * 100)}%` : ''}
            </div>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Đóng">
            <Icon name="x" />
          </button>
        </div>
        <div className="row">
          <span className="fav" style={{ background: color }}>
            {num}
          </span>
          <div style={{ flex: 1 }}>
            <div className="small" style={{ fontWeight: 600 }}>
              {src.title || hostOf(src.url)}
            </div>
            {src.engine !== 'local' && (
              <button className="link small" onClick={() => openExternal(src.url)}>
                {hostOf(src.url)}, mở trang gốc <Icon name="external" size={13} />
              </button>
            )}
          </div>
        </div>
        <div className="muted small">Văn bản đã quét (tô vàng: chữ khác với nguồn)</div>
        <p className="cmp">{a}</p>
        <div className="muted small">{src.confidence === 'low' ? 'Đoạn trích kết quả tìm kiếm' : 'Trang nguồn'}</div>
        <p className="cmp">{b}</p>
        <div className="row between" style={{ marginTop: 'auto', flexWrap: 'wrap' }}>
          <span className="muted small">
            Đoạn {Math.min(segIndex, src.segments.length - 1) + 1} / {src.segments.length}
          </span>
          <div className="row">
            <button className="secondary" disabled={segIndex <= 0} onClick={() => onSeg(segIndex - 1)}>
              Đoạn trước
            </button>
            <button className="secondary" disabled={segIndex >= src.segments.length - 1} onClick={() => onSeg(segIndex + 1)}>
              Đoạn sau
            </button>
          </div>
        </div>
        <button className="secondary" onClick={onToggle}>
          <Icon name="eyeoff" size={16} /> {ignored ? 'Tính lại nguồn này' : 'Bỏ qua nguồn này'}
        </button>
      </aside>
    </>
  );
}

/** So từng từ hai đoạn, tô các từ không có trong đoạn kia (chuỗi con chung dài nhất). */
export function wordDiff(a: string, b: string): [ReactNode[], ReactNode[]] {
  const ta = a.split(/(\s+)/);
  const tb = b.split(/(\s+)/);
  const wa = ta.filter((_, i) => i % 2 === 0);
  const wb = tb.filter((_, i) => i % 2 === 0);
  const norm = (w: string) => w.toLocaleLowerCase('vi').replace(/[^\p{L}\p{N}]/gu, '');
  const na = wa.map(norm);
  const nb = wb.map(norm);
  const n = na.length;
  const m = nb.length;
  if (n * m > 400_000) return [[a], [b]];
  const L = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = na[i] === nb[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const keepA = new Array<boolean>(n).fill(false);
  const keepB = new Array<boolean>(m).fill(false);
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (na[i] === nb[j]) {
      keepA[i++] = true;
      keepB[j++] = true;
    } else if (L[i + 1][j] >= L[i][j + 1]) i++;
    else j++;
  }
  const render = (tokens: string[], keep: boolean[]) =>
    tokens.map((t, k) => (k % 2 === 1 || keep[k / 2] || !norm(t) ? <span key={k}>{t}</span> : <ins key={k}>{t}</ins>));
  return [render(ta, keepA), render(tb, keepB)];
}

export function modeName(m: string) {
  return m === 'fast' ? 'Nhanh' : m === 'deep' ? 'Kỹ' : 'Chuẩn';
}
