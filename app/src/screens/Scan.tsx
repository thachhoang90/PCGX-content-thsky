import { useEffect, useMemo, useRef, useState } from 'react';
import { repo } from '../lib/repo';
import { dot, embed, loadEmbedModel } from '../lib/lm';
import { DEMO_DOCUMENT, compareWithRepository, estimateQueries, mergeSources, prepare, scanWeb, type ScanMode, type ScanProgress, type ScanReport, type SegmentUnit } from '@qdv/core';
import { extractFile, pdfPagesToImages, type ExtractedFile } from '../lib/extract';
import { scanBackends, type Session } from '../lib/session';
import { history, type HistoryItem } from '../lib/history';
import { Icon, TopBar, useUi } from '../components/ui';

const MODE_LABEL: Record<ScanMode, string> = { fast: 'Nhanh', standard: 'Chuẩn', deep: 'Kỹ' };
const MODE_DESC: Record<ScanMode, string> = {
  fast: 'Câu cách quãng, hợp bài ngắn',
  standard: 'Cân bằng độ phủ và chi phí',
  deep: 'Thêm từ khóa, hợp luận văn',
};
const PHASES: Array<[ScanProgress['phase'] | 'read', string]> = [
  ['read', 'Đọc tệp'],
  ['prepare', 'Tách câu, bỏ trích dẫn'],
  ['search', 'Tìm trên mạng, so trang nguồn'],
  ['deepen', 'Tìm thêm đoạn chưa phủ'],
  ['fallback', 'Bing bổ sung'],
  ['finish', 'Lập báo cáo'],
];
const MAX_FILES = 20;
const ACCEPT = '.docx,.pdf,.txt,text/plain,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

interface Job {
  id: string;
  name: string;
  kind: 'docx' | 'pdf' | 'txt' | 'text';
  text: string;
  warnings: string[];
  pdf?: ExtractedFile | null;
}

export function ScanScreen({
  session,
  onDone,
  onOpen,
}: {
  session: Session;
  onDone: (r: ScanReport, name: string, open?: boolean) => Promise<HistoryItem>;
  onOpen: (id: string) => void;
}) {
  const ui = useUi();
  const [input, setInput] = useState<'files' | 'paste'>('files');
  const [text, setText] = useState('');
  const [pasteName, setPasteName] = useState('');
  const [jobs, setJobs] = useState<Job[]>([]);
  const [mode, setMode] = useState<ScanMode>('standard');
  const [google, setGoogle] = useState(true);
  const [bing, setBing] = useState(true);
  const [brave, setBrave] = useState(true);
  // Quét theo phân đoạn (1.0.6): tìm từng câu hoặc từng đoạn văn. Nhớ lựa chọn trên máy.
  const [segmentOn, setSegmentOn] = useState(() => localStorage.getItem('qdv.segment.on') === '1');
  const [segmentUnit, setSegmentUnit] = useState<SegmentUnit>(() => (localStorage.getItem('qdv.segment.unit') === 'paragraph' ? 'paragraph' : 'sentence'));
  const segment: SegmentUnit | null = segmentOn ? segmentUnit : null;
  const [excludeQuotes, setExcludeQuotes] = useState(true);
  const [excludeReferences, setExcludeReferences] = useState(true);
  const [minSegment, setMinSegment] = useState(8);
  const [progress, setProgress] = useState<ScanProgress | null>(null);
  const [running, setRunning] = useState<{ index: number; total: number; name: string } | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);
  const [over, setOver] = useState(false);
  const [internal, setInternal] = useState(false);
  const [paraphrase, setParaphrase] = useState(true);
  const [llmConfirm, setLlmConfirm] = useState(true);
  const [aiQueries, setAiQueries] = useState(false);
  const [localSem, setLocalSem] = useState(() => localStorage.getItem('qdv.localSem') === '1');
  const [advanced, setAdvanced] = useState(false);
  const [ocrMsg, setOcrMsg] = useState('');
  const [repoCount, setRepoCount] = useState(0);
  const [useRepo, setUseRepo] = useState(true);
  const [recent, setRecent] = useState<Array<Omit<HistoryItem, 'report'>>>([]);
  useEffect(() => {
    repo.count().then(setRepoCount).catch(() => setRepoCount(0));
    history
      .list()
      .then((l) => setRecent(l.slice(0, 5)))
      .catch(() => setRecent([]));
  }, []);
  const abortRef = useRef<AbortController | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const lastProg = useRef<ScanProgress | null>(null);

  const me = session.me;
  const allowed = (m: ScanMode) => session.demo || !me || me.user.allowedModes.includes(m);
  const providers = me?.providers;
  const remaining = me?.usage.remaining ?? null;
  const llm = me?.llm;
  // Công cụ dùng được thật sự: đã bật và đã có khóa (dùng thử thì giả lập cả ba)
  const eff = {
    google: google && (session.demo || !!providers?.google),
    bing: bing && (session.demo || !!providers?.bing),
    brave: brave && (session.demo || !!providers?.brave),
  };

  // Danh sách tài liệu sẽ quét theo thẻ đang chọn
  const queue: Job[] = useMemo(
    () => (input === 'files' ? jobs : text.trim() ? [{ id: 'paste', name: pasteName || firstWords(text), kind: 'text', text, warnings: [] }] : []),
    [input, jobs, text, pasteName],
  );
  const docs = useMemo(() => queue.map((j) => prepare(j.text)), [queue]);
  const estimate = useMemo(() => {
    const r = { fast: 0, standard: 0, deep: 0, gMin: 0, gMax: 0, bMax: 0 };
    for (const d of docs) {
      for (const m of ['fast', 'standard', 'deep'] as ScanMode[]) r[m] += estimateQueries(d, m, bing, segment).google.max;
      const e = estimateQueries(d, mode, bing, segment);
      r.gMin += e.google.min;
      r.gMax += e.google.max;
      r.bMax += bing ? e.bing.max : 0;
    }
    return r;
  }, [docs, mode, bing, segment]);

  const addFiles = async (files: FileList | File[] | null) => {
    const list = Array.from(files ?? []);
    if (!list.length) return;
    setError('');
    setReading(true);
    const added: Job[] = [];
    for (const f of list.slice(0, Math.max(0, MAX_FILES - jobs.length))) {
      try {
        const r = await extractFile(f);
        const ext = (f.name.split('.').pop() || '').toLowerCase();
        added.push({
          id: crypto.randomUUID(),
          name: r.name,
          kind: ext === 'pdf' ? 'pdf' : ext === 'docx' ? 'docx' : 'txt',
          text: r.text,
          warnings: r.warnings,
          pdf: r.kind === 'pdf' && r.emptyPageNumbers?.length ? r : null,
        });
      } catch (e) {
        ui.toast(`${f.name}: ${(e as Error).message}`, 'error');
      }
    }
    if (list.length > MAX_FILES - jobs.length) ui.toast(`Mỗi lần quét tối đa ${MAX_FILES} tệp.`, 'error');
    setJobs((j) => [...j, ...added]);
    setReading(false);
  };

  const canOcr = (j: Job) => !session.demo && !!llm?.ocr && !!j.pdf && !internal;
  const runOcr = async (j: Job) => {
    if (!j.pdf?.bytes || !session.api) return;
    const pages = j.pdf.emptyPageNumbers!;
    const texts = [...(j.pdf.pageTexts ?? [])];
    setReading(true);
    setError('');
    try {
      for (let k = 0; k < pages.length; k++) {
        setOcrMsg(`${j.name}: đang đọc trang ${pages[k]} (${k + 1}/${pages.length})…`);
        const [img] = await pdfPagesToImages(j.pdf.bytes, [pages[k]]);
        const r = await session.api.ocr(img);
        texts[pages[k] - 1] = r.text;
      }
      setJobs((all) => all.map((x) => (x.id === j.id ? { ...x, text: texts.join('\n\n'), pdf: null, warnings: [] } : x)));
      setOcrMsg(`Đã đọc ${pages.length} trang ảnh của ${j.name} thành chữ. Mô hình có thể đọc sai: hãy xem lại trước khi quét.`);
    } catch (e) {
      setError((e as Error).message);
      setOcrMsg('');
    } finally {
      setReading(false);
    }
  };

  const addLog = (s: string) => setLog((l) => [`${new Date().toLocaleTimeString('vi-VN')}  ${s}`, ...l].slice(0, 60));

  const onProgress = (p: ScanProgress) => {
    const prev = lastProg.current;
    if (!prev || prev.phase !== p.phase) addLog(PHASES.find((x) => x[0] === p.phase)?.[1] ?? p.phase);
    if (prev && p.sourcesFound > prev.sourcesFound) addLog(`Tìm thấy thêm nguồn khớp, tổng ${p.sourcesFound}`);
    if (p.brave > 0 && !(prev && prev.brave > 0)) addLog(p.google ? 'Google không dùng được, đã chuyển sang Brave Search' : 'Đang tìm trên Brave Search');
    if (prev && p.pagesFetched > prev.pagesFetched && p.pagesFetched % 3 === 0) addLog(`Đã tải ${p.pagesFetched} trang nguồn để so`);
    lastProg.current = p;
    setProgress(p);
  };

  const scanOne = async (job: Job, doc: ReturnType<typeof prepare>, ctrl: AbortController) => {
    const scanId = crypto.randomUUID();
    const b = scanBackends(session, mode, scanId);
    const useLlm = !!(llmConfirm && !internal && llm?.confirm && session.api);
    // Câu nghi viết lại (vùng xám): so nghĩa bằng mô hình trên máy trước, phần còn lưỡng lự mới hỏi mô hình AI qua máy chủ.
    // Ngưỡng 0,80 và 0,65 là phỏng đoán ban đầu [CẦN KIỂM CHỨNG].
    const confirmPairs = async (pairs: Array<{ a: string; b: string }>, signal?: AbortSignal) => {
      let res = pairs.map(() => false);
      let ask = pairs.map((_, i) => i);
      if (localSem) {
        await loadEmbedModel(() => undefined);
        const v = await embed(pairs.flatMap((p) => [p.a, p.b]));
        const sims = pairs.map((_, i) => dot(v[2 * i], v[2 * i + 1]));
        res = sims.map((x) => x >= 0.8);
        ask = sims.flatMap((x, i) => (x >= 0.65 && x < 0.8 ? [i] : []));
      }
      if (useLlm && ask.length) {
        const r = await session.api!.confirmParaphrase(ask.map((i) => pairs[i]), scanId, signal);
        ask.forEach((i, j) => (res[i] = !!r.same[j]));
      }
      return res;
    };
    const report = await scanWeb(doc, {
      mode,
      engines: eff,
      segment,
      search: b.search,
      fetchPage: b.fetchPage,
      excludeDomains: me?.exclusions ?? [],
      excludeQuotes,
      excludeReferences,
      minSegment,
      maxQueries: remaining ?? undefined,
      onProgress,
      signal: ctrl.signal,
      paraphrase,
      confirmParaphrase: paraphrase && (localSem || useLlm) ? confirmPairs : undefined,
      refineQueries:
        aiQueries && !internal && llm?.query && session.api
          ? async (sents, signal) => {
              const out: Array<string | null> = [];
              for (let i = 0; i < sents.length; i += 30) out.push(...(await session.api!.pickQueries(sents.slice(i, i + 30), scanId, signal)).picks);
              return out;
            }
          : undefined,
    });
    if (useRepo && repoCount) {
      const local = compareWithRepository(doc, await repo.all(), report.sources.length + 1000, { minSegment });
      return mergeSources(report, local);
    }
    return report;
  };

  const start = async () => {
    if (!queue.length) return;
    setError('');
    setLog([]);
    lastProg.current = null;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const saved: HistoryItem[] = [];
    try {
      for (let i = 0; i < queue.length; i++) {
        const job = queue[i];
        setRunning({ index: i, total: queue.length, name: job.name });
        setProgress({ phase: 'prepare', queriesDone: 0, queriesPlanned: 0, google: 0, bing: 0, brave: 0, pagesFetched: 0, sourcesFound: 0, coveredPercent: 0 });
        lastProg.current = null;
        addLog(`Bắt đầu ${job.name}`);
        const report = await scanOne(job, docs[i], ctrl);
        addLog(`Xong ${job.name}: trùng ${report.percent}%`);
        saved.push(await onDone(report, job.name, queue.length === 1));
      }
      if (queue.length > 1) {
        ui.toast(`Đã quét xong ${queue.length} tệp`);
        onOpen(saved[0].id);
      }
    } catch (e) {
      if ((e as Error).name === 'AbortError') setError(saved.length ? `Đã dừng. ${saved.length} tệp quét xong đã lưu trong Báo cáo đã quét.` : 'Đã dừng quét.');
      else setError((e as Error).message);
    } finally {
      setProgress(null);
      setRunning(null);
      abortRef.current = null;
    }
  };

  if (progress && running) {
    const pct = progress.queriesPlanned ? Math.min(100, Math.round((100 * progress.queriesDone) / progress.queriesPlanned)) : 5;
    const phaseIdx = PHASES.findIndex((x) => x[0] === progress.phase);
    return (
      <>
        <TopBar title="Đang quét" sub={running.total > 1 ? `Tệp ${running.index + 1} trên ${running.total}` : undefined}>
          <button className="secondary" onClick={() => abortRef.current?.abort()}>
            <Icon name="stop" size={16} /> Dừng quét
          </button>
        </TopBar>
        <div className="content stack">
          <div className="card">
            <div className="row">
              <Icon name="file" size={26} />
              <div style={{ flex: 1 }}>
                <b>{running.name}</b>
                <div className="muted small">{PHASES[phaseIdx]?.[1]}</div>
              </div>
              <b style={{ fontSize: 22 }}>{pct}%</b>
            </div>
            <div className="bar">
              <div style={{ width: `${pct}%` }} />
            </div>
            <div className="steps">
              {PHASES.map(([id, label], i) => (
                <div key={id} className={'step' + (i < phaseIdx ? ' done' : i === phaseIdx ? ' now' : '')}>
                  <span className="c">{i < phaseIdx ? <Icon name="check" size={13} /> : i + 1}</span>
                  {label}
                </div>
              ))}
            </div>
            <div className="grid4" style={{ marginTop: 16 }}>
              {progress.brave > 0 && !progress.google ? <Stat label="Lượt Brave" value={progress.brave} /> : <Stat label="Lượt Google" value={progress.google} />}
              {progress.brave > 0 && progress.google > 0 ? <Stat label="Lượt Brave" value={progress.brave} /> : <Stat label="Lượt Bing" value={progress.bing} />}
              <Stat label="Trang đã tải" value={progress.pagesFetched} />
              <Stat label="Nguồn khớp" value={progress.sourcesFound} />
            </div>
            <p className="muted small" style={{ margin: 0 }}>
              Phần văn bản đã tìm thấy nguồn: {progress.coveredPercent}%
            </p>
          </div>
          <div className="card">
            <h3>Nhật ký</h3>
            <div className="log">
              {log.map((l, i) => (
                <span key={i}>{l}</span>
              ))}
            </div>
          </div>
        </div>
      </>
    );
  }

  const totalSyl = docs.reduce((a, d) => a + d.tokens.key.length, 0);
  const legacy = docs.find((d) => d.legacyEncoding)?.legacyEncoding;
  const noWeb = !eff.google && !eff.bing && !eff.brave;
  const noEngine = noWeb && !(useRepo && repoCount);
  const outOfQuota = remaining === 0 && !(useRepo && repoCount);

  const chip = (on: boolean, set: (v: boolean) => void, label: string, disabled = false, title?: string) => (
    <button type="button" className={'chip' + (on && !disabled ? ' on' : '')} aria-pressed={on && !disabled} disabled={disabled} title={title} onClick={() => set(!on)}>
      {on && !disabled && <Icon name="check" size={14} />}
      {label}
    </button>
  );

  return (
    <>
      <TopBar title="Quét mới">
        {!session.demo && providers && (
          <span className="chip" style={{ cursor: 'default' }}>
            <Icon name="globe" size={15} />
            {readyText(providers)}
          </span>
        )}
        {session.demo && <span className="tag w">Dùng thử: so với trang mẫu, không tốn tiền</span>}
      </TopBar>
      <div className="content">
        <div className="two-col">
          <div className="stack">
            <div className="row between" style={{ flexWrap: 'wrap' }}>
              <div className="tabs" role="tablist">
                <button role="tab" aria-selected={input === 'files'} className={input === 'files' ? 'active' : ''} onClick={() => setInput('files')}>
                  Tải tệp
                </button>
                <button role="tab" aria-selected={input === 'paste'} className={input === 'paste' ? 'active' : ''} onClick={() => setInput('paste')}>
                  Dán văn bản
                </button>
              </div>
              {session.demo && (
                <button
                  className="secondary"
                  onClick={() => {
                    setInput('paste');
                    setText(DEMO_DOCUMENT);
                    setPasteName('Văn bản mẫu');
                  }}
                >
                  Dán văn bản mẫu
                </button>
              )}
            </div>
            <input
              ref={fileRef}
              type="file"
              multiple
              accept={ACCEPT}
              hidden
              onChange={(e) => {
                addFiles(e.target.files);
                e.target.value = '';
              }}
            />
            {input === 'files' ? (
              <>
                <button
                  type="button"
                  className={'drop' + (over ? ' over' : '')}
                  onClick={() => fileRef.current?.click()}
                  onDragOver={(e) => (e.preventDefault(), setOver(true))}
                  onDragLeave={() => setOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setOver(false);
                    addFiles(e.dataTransfer.files);
                  }}
                  disabled={reading}
                >
                  <Icon name="upload" size={34} />
                  <b style={{ fontSize: 16 }}>{reading ? 'Đang đọc tệp…' : 'Kéo thả tệp vào đây hoặc bấm để chọn'}</b>
                  <span className="muted small">Word .docx, PDF, .txt. Tối đa {MAX_FILES} tệp mỗi lần, quét lần lượt.</span>
                </button>
                {!!jobs.length && (
                  <div className="files">
                    {jobs.map((j, i) => {
                      const d = docs[i];
                      return (
                        <div className="file" key={j.id}>
                          <span className={'ficon ' + j.kind}>{j.kind.toUpperCase()}</span>
                          <div className="grow">
                            <b className="small" style={{ overflowWrap: 'anywhere' }}>
                              {j.name}
                            </b>
                            <div className="muted small">
                              {d ? `${d.tokens.key.length.toLocaleString('vi-VN')} âm tiết, ${d.sentences.length} câu` : ''}
                              {j.warnings.map((w) => ` · ${w}`).join('')}
                            </div>
                            {canOcr(j) && (
                              <button className="link small" onClick={() => runOcr(j)} disabled={reading}>
                                Đọc {j.pdf!.emptyPageNumbers!.length} trang ảnh thành chữ qua mô hình AI (gửi ảnh qua KingOfAPI)
                              </button>
                            )}
                          </div>
                          {j.pdf ? <span className="tag w">Có trang ảnh</span> : d?.tokens.key.length ? <span className="tag ok">Sẵn sàng</span> : <span className="tag b">Không có chữ</span>}
                          <button className="icon-btn" aria-label={`Bỏ ${j.name}`} onClick={() => setJobs((all) => all.filter((x) => x.id !== j.id))}>
                            <Icon name="x" size={17} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
                {ocrMsg && <div className="warn">{ocrMsg}</div>}
              </>
            ) : (
              <div className="card" style={{ padding: 14 }}>
                <textarea
                  className="input-text"
                  placeholder="Dán văn bản vào đây"
                  value={text}
                  onChange={(e) => {
                    setText(e.target.value);
                    if (!e.target.value) setPasteName('');
                  }}
                />
                <div className="row between">
                  <span className="muted small">{docs[0] ? `${docs[0].tokens.key.length.toLocaleString('vi-VN')} âm tiết, ${docs[0].sentences.length} câu` : 'Chưa có văn bản'}</span>
                  {text && (
                    <button className="link small" onClick={() => (setText(''), setPasteName(''))}>
                      Xóa
                    </button>
                  )}
                </div>
              </div>
            )}
            {legacy && (
              <div className="warn">Văn bản có vẻ gõ bằng bảng mã cũ ({legacy.toUpperCase()}). Hãy chuyển sang Unicode (ví dụ bằng Unikey, chức năng chuyển mã) rồi quét lại.</div>
            )}

            <div className="presets" role="radiogroup" aria-label="Chế độ quét">
              {(['fast', 'standard', 'deep'] as ScanMode[]).map((m) => (
                <button key={m} role="radio" aria-checked={mode === m} className={'preset' + (mode === m ? ' on' : '')} disabled={!allowed(m)} onClick={() => setMode(m)}>
                  <b>{MODE_LABEL[m]}</b>
                  <span className="muted small d">{allowed(m) ? MODE_DESC[m] : 'Tài khoản chưa được dùng chế độ này'}</span>
                  <span className="c">{queue.length ? `~${estimate[m]} lượt` : '\u00a0'}</span>
                </button>
              ))}
            </div>

            <div className="card" style={{ padding: '14px 16px' }}>
              <div className="row between">
                <h3 style={{ margin: 0 }}>Tùy chọn</h3>
                <button className="link small" onClick={() => setAdvanced(!advanced)} aria-expanded={advanced}>
                  {advanced ? 'Thu gọn tùy chọn nâng cao' : 'Mở tùy chọn nâng cao'}
                </button>
              </div>
              <div className="chips" style={{ marginTop: 10 }}>
                {chip(google, setGoogle, 'Google', !session.demo && !!providers && !providers.google)}
                {chip(brave, setBrave, 'Brave dự phòng', !session.demo && !!providers && !providers.brave, 'Tự chuyển sang Brave Search khi Google (Serper) chưa có khóa, hết lượt hoặc lỗi')}
                {chip(bing, setBing, 'Bing dự phòng', !session.demo && !!providers && !providers.bing, 'Tìm Bing ở đoạn Google không ra kết quả')}
                {chip(
                  segmentOn,
                  (v) => (setSegmentOn(v), localStorage.setItem('qdv.segment.on', v ? '1' : '0')),
                  'Quét theo phân đoạn',
                  false,
                  'Tìm từng câu hoặc từng đoạn trên công cụ tìm kiếm thay vì lấy mẫu. Tốn nhiều lượt hơn nhưng khó sót đoạn chép ngắn.',
                )}
                {!!repoCount && chip(useRepo, setUseRepo, `Kho nội bộ (${repoCount} tài liệu)`)}
                {chip(excludeQuotes, setExcludeQuotes, 'Bỏ trích dẫn trong ngoặc kép')}
                {chip(excludeReferences, setExcludeReferences, 'Bỏ tài liệu tham khảo')}
                {chip(paraphrase, setParaphrase, 'Bắt câu viết lại')}
                {chip(internal, setInternal, 'Tài liệu nội bộ', false, 'Không gửi nội dung qua mô hình AI bên ngoài')}
              </div>
              {segmentOn && (
                <div className="segment-box">
                  <div className="tabs" role="radiogroup" aria-label="Tách nội dung theo">
                    {(['sentence', 'paragraph'] as SegmentUnit[]).map((u) => (
                      <button
                        key={u}
                        role="radio"
                        aria-checked={segmentUnit === u}
                        className={segmentUnit === u ? 'active' : ''}
                        onClick={() => (setSegmentUnit(u), localStorage.setItem('qdv.segment.unit', u))}
                      >
                        {u === 'sentence' ? 'Theo câu' : 'Theo đoạn'}
                      </button>
                    ))}
                  </div>
                  <p className="muted small" style={{ margin: 0 }}>
                    {segmentUnit === 'sentence'
                      ? 'Tìm từng câu từ 8 âm tiết trở lên (cụm 8 đến 12 âm tiết đặc trưng nhất, đặt trong ngoặc kép). Câu đã thấy nguồn thì bỏ qua để đỡ tốn lượt.'
                      : 'Mỗi đoạn văn tìm câu đặc trưng nhất, đoạn dài tìm 2 đến 3 câu. Ít lượt hơn tìm theo câu.'}{' '}
                    Báo cáo ghi link các bài có nội dung trùng để mở ra so.
                  </p>
                </div>
              )}
              {advanced && (
                <div className="stack" style={{ marginTop: 14, gap: 10 }}>
                  <label className="check">
                    Bỏ qua đoạn trùng ngắn hơn
                    <input type="number" min={5} max={30} value={minSegment} onChange={(e) => setMinSegment(Math.max(5, Math.min(30, Number(e.target.value) || 8)))} className="num" />
                    âm tiết
                  </label>
                  <label className={'check' + (!paraphrase ? ' disabled' : '')}>
                    <input
                      type="checkbox"
                      checked={localSem}
                      disabled={!paraphrase}
                      onChange={(e) => (setLocalSem(e.target.checked), localStorage.setItem('qdv.localSem', e.target.checked ? '1' : '0'))}
                    />
                    So nghĩa câu nghi viết lại bằng mô hình trên máy (lần đầu tải khoảng 118 MB)
                  </label>
                  {!session.demo && llm?.confirm && (
                    <label className={'check' + (internal || !paraphrase ? ' disabled' : '')}>
                      <input type="checkbox" checked={llmConfirm && !internal} disabled={internal || !paraphrase} onChange={(e) => setLlmConfirm(e.target.checked)} />
                      Hỏi lại mô hình AI với câu còn lưỡng lự
                    </label>
                  )}
                  {!session.demo && llm?.query && (
                    <label className={'check' + (internal ? ' disabled' : '')}>
                      <input type="checkbox" checked={aiQueries && !internal} disabled={internal} onChange={(e) => setAiQueries(e.target.checked)} />
                      Nhờ mô hình AI chọn cụm tìm kiếm (thử nghiệm, gửi câu đại diện qua KingOfAPI)
                    </label>
                  )}
                  <p className="muted small" style={{ margin: 0 }}>
                    Tài liệu nội bộ: không gửi nội dung qua mô hình AI bên ngoài. Cụm tìm kiếm 8 đến 12 âm tiết vẫn được gửi tới Google, Bing.
                  </p>
                </div>
              )}
            </div>

            <div className="row between" style={{ flexWrap: 'wrap', gap: 12 }}>
              <div className="muted small">
                {queue.length ? (
                  <>
                    {queue.length > 1 ? `${queue.length} tệp, ` : ''}
                    {totalSyl.toLocaleString('vi-VN')} âm tiết. Ước tính {estimate.gMin === estimate.gMax ? estimate.gMax : `${estimate.gMin} đến ${estimate.gMax}`} lượt{' '}
                    {eff.google ? 'Google' : eff.brave ? 'Brave' : 'tìm'}
                    {bing ? `, tối đa ${estimate.bMax} lượt Bing` : ''}
                    {session.demo ? ' (dùng thử, không tốn tiền)' : ''}.
                  </>
                ) : (
                  'Chưa có tài liệu để quét'
                )}
                {!session.demo && me && (
                  <div>
                    {session.direct
                      ? `Tháng ${me.usage.month} đã dùng ${me.usage.used} lượt trên máy này`
                      : remaining === null
                        ? `Hạn mức tháng: không giới hạn, đã dùng ${me.usage.used} lượt`
                        : `Hạn mức tháng còn ${remaining}/${me.user.monthlyQuota} lượt`}
                  </div>
                )}
              </div>
              <button className="primary big" disabled={!queue.length || noEngine || outOfQuota || reading} onClick={start}>
                <Icon name="scan" />
                {queue.length > 1 ? `Quét ${queue.length} tệp` : 'Bắt đầu quét'}
              </button>
            </div>
            {session.demo && (
              <div className="warn">
                Đang ở chế độ dùng thử: ứng dụng chỉ so với 5 trang mẫu có sẵn, không tìm trên Google, Bing hay Brave. Bài đã đăng trên mạng sẽ ra 0%. Muốn quét thật,
                hãy đăng xuất rồi chọn thẻ Khóa API riêng và nhập khóa Serper hoặc khóa Brave Search.
              </div>
            )}
            {!session.demo && providers && noWeb && (
              <div className="warn">
                Chưa có nguồn tìm kiếm nào dùng được, nên ứng dụng không tìm được trên mạng. Nhập khóa Serper (Google) hoặc khóa Brave Search ở Cài đặt, hoặc nhờ quản trị viên
                cấu hình máy chủ.
              </div>
            )}
            {error && <div className="error">{error}</div>}
          </div>

          <div className="stack hide-sm">
            <div className="card">
              <h3>Gần đây</h3>
              {!recent.length && <p className="muted small">Chưa có lần quét nào.</p>}
              {recent.map((r) => (
                <button key={r.id} className="recent" onClick={() => onOpen(r.id)}>
                  <span className="badge-pct" style={{ background: pctColor(r.percent) }}>
                    {Math.round(r.percent)}
                  </span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <b className="small" style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {r.name}
                    </b>
                    <span className="muted small">{new Date(r.createdAt).toLocaleDateString('vi-VN')}</span>
                  </span>
                </button>
              ))}
            </div>
            <div className="card tint">
              <h3>Mẹo</h3>
              <p className="muted small" style={{ margin: 0 }}>
                Bài đã đăng trên website của đơn vị sẽ tự trùng gần 100%. Quản trị viên có thể thêm tên miền của đơn vị vào mục Loại trừ để bỏ qua.
              </p>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

function readyText(p: { google: boolean; bing: boolean; brave?: boolean }) {
  const on = [p.google && 'Google', p.brave && 'Brave', p.bing && 'Bing'].filter(Boolean) as string[];
  if (!on.length) return 'Chưa có nguồn tìm kiếm';
  return `${on.join(', ')} sẵn sàng`;
}

export const pctColor = (p: number) => (p >= 30 ? '#c92a2a' : p >= 10 ? '#e8590c' : '#2b8a3e');

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="stat">
      <b>{value}</b>
      <span>{label}</span>
    </div>
  );
}

function firstWords(t: string) {
  const w = t.replace(/\s+/g, ' ').trim().split(' ').slice(0, 8).join(' ');
  return w.length < t.trim().length ? w + '…' : w;
}
