import { useEffect, useMemo, useRef, useState } from 'react';
import { repo } from '../lib/repo';
import { dot, embed, loadEmbedModel } from '../lib/lm';
import { DEMO_DOCUMENT, compareWithRepository, estimateQueries, mergeSources, prepare, scanWeb, type ScanMode, type ScanProgress, type ScanReport } from '@qdv/core';
import { extractFile, pdfPagesToImages, type ExtractedFile } from '../lib/extract';
import { scanBackends, type Session } from '../lib/session';

const MODE_LABEL: Record<ScanMode, string> = { fast: 'Nhanh', standard: 'Chuẩn', deep: 'Kỹ' };
const MODE_HINT: Record<ScanMode, string> = {
  fast: 'khoảng 1 truy vấn mỗi 300 âm tiết',
  standard: 'khoảng 1 truy vấn mỗi 150 âm tiết, mặc định',
  deep: 'khoảng 1 truy vấn mỗi 60 âm tiết, thêm truy vấn từ khóa',
};
const PHASE_LABEL: Record<ScanProgress['phase'], string> = {
  prepare: 'Đang chuẩn bị văn bản',
  search: 'Đang tìm trên Google',
  deepen: 'Đang tìm thêm ở đoạn chưa phủ hết',
  fallback: 'Đang tìm bổ sung',
  finish: 'Đang tổng hợp',
};

export function ScanScreen({ session, onDone }: { session: Session; onDone: (r: ScanReport, name: string) => void }) {
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState('');
  const [notes, setNotes] = useState<string[]>([]);
  const [mode, setMode] = useState<ScanMode>('standard');
  const [google, setGoogle] = useState(true);
  const [bing, setBing] = useState(true);
  const [excludeQuotes, setExcludeQuotes] = useState(true);
  const [excludeReferences, setExcludeReferences] = useState(true);
  const [minSegment, setMinSegment] = useState(8);
  const [progress, setProgress] = useState<ScanProgress | null>(null);
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);
  const [internal, setInternal] = useState(false);
  const [paraphrase, setParaphrase] = useState(true);
  const [llmConfirm, setLlmConfirm] = useState(true);
  const [aiQueries, setAiQueries] = useState(false);
  const [localSem, setLocalSem] = useState(() => localStorage.getItem('qdv.localSem') === '1');
  const [pdfFile, setPdfFile] = useState<ExtractedFile | null>(null);
  const [ocrMsg, setOcrMsg] = useState('');
  const [repoCount, setRepoCount] = useState(0);
  const [useRepo, setUseRepo] = useState(true);
  useEffect(() => {
    repo.count().then(setRepoCount).catch(() => setRepoCount(0));
  }, []);
  const abortRef = useRef<AbortController | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const me = session.me;
  const allowed = (m: ScanMode) => session.demo || !me || me.user.allowedModes.includes(m);
  const providers = me?.providers;
  const remaining = me?.usage.remaining ?? null;

  const doc = useMemo(() => (text.trim() ? prepare(text) : null), [text]);
  const est = useMemo(() => (doc ? estimateQueries(doc, mode, bing) : null), [doc, mode, bing]);

  const loadFile = async (f: File) => {
    setError('');
    setReading(true);
    try {
      const r = await extractFile(f);
      setText(r.text);
      setFileName(r.name);
      setNotes(r.warnings);
      setPdfFile(r.kind === 'pdf' && r.emptyPageNumbers?.length ? r : null);
      setOcrMsg('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setReading(false);
    }
  };

  const llm = me?.llm;
  const canOcr = !session.demo && !!llm?.ocr && !!pdfFile && !internal;

  const runOcr = async () => {
    if (!pdfFile?.bytes || !session.api) return;
    const pages = pdfFile.emptyPageNumbers!;
    const texts = [...(pdfFile.pageTexts ?? [])];
    setReading(true);
    setError('');
    try {
      for (let k = 0; k < pages.length; k++) {
        setOcrMsg(`Đang đọc trang ${pages[k]} (${k + 1}/${pages.length})…`);
        const [img] = await pdfPagesToImages(pdfFile.bytes, [pages[k]]);
        const r = await session.api.ocr(img);
        texts[pages[k] - 1] = r.text;
      }
      setText(texts.join('\n\n'));
      setOcrMsg(`Đã đọc ${pages.length} trang ảnh thành chữ. Mô hình có thể đọc sai hoặc tự thêm chữ: hãy xem lại văn bản trước khi quét.`);
      setNotes([]);
      setPdfFile(null);
    } catch (e) {
      setError((e as Error).message);
      setOcrMsg('');
    } finally {
      setReading(false);
    }
  };

  const start = async () => {
    if (!doc) return;
    setError('');
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const scanId = crypto.randomUUID();
    const b = scanBackends(session, mode, scanId);
    setProgress({ phase: 'prepare', queriesDone: 0, queriesPlanned: 0, google: 0, bing: 0, pagesFetched: 0, sourcesFound: 0, coveredPercent: 0 });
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
    try {
      const report = await scanWeb(doc, {
        mode,
        engines: { google: google && (session.demo || !!providers?.google), bing: bing && (session.demo || !!providers?.bing) },
        search: b.search,
        fetchPage: b.fetchPage,
        excludeDomains: me?.exclusions ?? [],
        excludeQuotes,
        excludeReferences,
        minSegment,
        maxQueries: remaining ?? undefined,
        onProgress: setProgress,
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
      let final = report;
      if (useRepo && repoCount) {
        const local = compareWithRepository(doc, await repo.all(), report.sources.length + 1000, { minSegment });
        final = mergeSources(report, local);
      }
      onDone(final, fileName || firstWords(doc.text));
    } catch (e) {
      if ((e as Error).name === 'AbortError') setError('Đã dừng quét.');
      else setError((e as Error).message);
    } finally {
      setProgress(null);
      abortRef.current = null;
    }
  };

  if (progress) {
    const pct = progress.queriesPlanned ? Math.min(100, Math.round((100 * progress.queriesDone) / progress.queriesPlanned)) : 5;
    return (
      <div className="card">
        <h2>{PHASE_LABEL[progress.phase]}…</h2>
        <div className="bar">
          <div style={{ width: `${pct}%` }} />
        </div>
        <div className="grid4">
          <Stat label="Lượt Google" value={progress.google} />
          <Stat label="Lượt Bing" value={progress.bing} />
          <Stat label="Trang đã tải" value={progress.pagesFetched} />
          <Stat label="Nguồn khớp" value={progress.sourcesFound} />
        </div>
        <p className="muted">Phần văn bản đã tìm thấy nguồn: {progress.coveredPercent}%</p>
        <button className="secondary" onClick={() => abortRef.current?.abort()}>
          Dừng quét
        </button>
      </div>
    );
  }

  const stats = doc ? { syl: doc.tokens.key.length, sent: doc.sentences.length } : null;

  return (
    <div className="stack">
      <div className="card">
        <div className="row between">
          <h2>Quét đạo văn</h2>
          <div className="row">
            <button className="secondary" onClick={() => fileRef.current?.click()} disabled={reading}>
              {reading ? 'Đang đọc tệp…' : 'Tải tệp .docx, .pdf, .txt'}
            </button>
            {session.demo && (
              <button
                className="secondary"
                onClick={() => {
                  setText(DEMO_DOCUMENT);
                  setFileName('Văn bản mẫu');
                  setNotes([]);
                }}
              >
                Dán văn bản mẫu
              </button>
            )}
            {text && (
              <button
                className="link"
                onClick={() => {
                  setText('');
                  setFileName('');
                  setNotes([]);
                }}
              >
                Xóa
              </button>
            )}
          </div>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept=".docx,.pdf,.txt,text/plain,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) loadFile(f);
            e.target.value = '';
          }}
        />
        <textarea
          className="input-text"
          placeholder="Dán văn bản vào đây, hoặc kéo thả tệp .docx, .pdf, .txt"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (!e.target.value) setFileName('');
          }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files?.[0];
            if (f) loadFile(f);
          }}
        />
        <div className="muted small">
          {fileName && <b>{fileName}: </b>}
          {stats ? `${stats.syl.toLocaleString('vi-VN')} âm tiết, ${stats.sent} câu` : 'Chưa có văn bản'}
        </div>
        {doc?.legacyEncoding && (
          <div className="warn">
            Văn bản có vẻ gõ bằng bảng mã cũ ({doc.legacyEncoding.toUpperCase()}). Hãy chuyển sang Unicode (ví dụ bằng Unikey, chức năng chuyển mã) rồi quét lại.
          </div>
        )}
        {notes.map((n) => (
          <div className="warn" key={n}>
            {n}
          </div>
        ))}
        {canOcr && (
          <div className="row wrap">
            <button className="secondary" onClick={runOcr} disabled={reading}>
              Đọc {pdfFile!.emptyPageNumbers!.length} trang ảnh thành chữ qua mô hình AI
            </button>
            <span className="muted small">Ảnh trang được gửi qua KingOfAPI. Không dùng cho tài liệu nội bộ chưa công bố.</span>
          </div>
        )}
        {ocrMsg && <div className="warn">{ocrMsg}</div>}
      </div>

      <div className="card">
        <div className="row wrap">
          <b>Nguồn:</b>
          <label className="check">
            <input type="checkbox" checked={google} onChange={(e) => setGoogle(e.target.checked)} /> Google
          </label>
          <label className="check">
            <input type="checkbox" checked={bing} onChange={(e) => setBing(e.target.checked)} /> Bing (dự phòng khi Google không ra kết quả)
          </label>
          {!!repoCount && (
            <label className="check">
              <input type="checkbox" checked={useRepo} onChange={(e) => setUseRepo(e.target.checked)} /> Kho nội bộ ({repoCount} tài liệu)
            </label>
          )}
          {!session.demo && providers && !providers.bing && <span className="muted small">Máy chủ chưa cấu hình Bing</span>}
        </div>
        <div className="row wrap">
          <b>Chế độ:</b>
          {(['fast', 'standard', 'deep'] as ScanMode[]).map((m) => (
            <label key={m} className={'check' + (allowed(m) ? '' : ' disabled')} title={MODE_HINT[m]}>
              <input type="radio" name="mode" checked={mode === m} disabled={!allowed(m)} onChange={() => setMode(m)} /> {MODE_LABEL[m]}
            </label>
          ))}
          <span className="muted small">{MODE_HINT[mode]}</span>
        </div>
        <div className="row wrap">
          <b>Loại trừ:</b>
          <label className="check">
            <input type="checkbox" checked={excludeQuotes} onChange={(e) => setExcludeQuotes(e.target.checked)} /> Trích dẫn trong ngoặc kép
          </label>
          <label className="check">
            <input type="checkbox" checked={excludeReferences} onChange={(e) => setExcludeReferences(e.target.checked)} /> Mục tài liệu tham khảo
          </label>
          <label className="check">
            Bỏ qua đoạn trùng ngắn hơn
            <input type="number" min={5} max={30} value={minSegment} onChange={(e) => setMinSegment(Math.max(5, Math.min(30, Number(e.target.value) || 8)))} className="num" />
            âm tiết
          </label>
        </div>
        <div className="row wrap">
          <b>Viết lại:</b>
          <label className="check">
            <input type="checkbox" checked={paraphrase} onChange={(e) => setParaphrase(e.target.checked)} /> Bắt câu diễn đạt lại trong các trang nguồn đã tải
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={localSem}
              disabled={!paraphrase}
              onChange={(e) => (setLocalSem(e.target.checked), localStorage.setItem('qdv.localSem', e.target.checked ? '1' : '0'))}
            />{' '}
            So nghĩa câu nghi ngờ bằng mô hình trên máy (lần đầu tải khoảng 118 MB)
          </label>
          {!session.demo && llm?.confirm && (
            <label className={'check' + (internal ? ' disabled' : '')}>
              <input type="checkbox" checked={llmConfirm && !internal} disabled={internal || !paraphrase} onChange={(e) => setLlmConfirm(e.target.checked)} /> Hỏi lại mô hình AI với câu nghi ngờ
            </label>
          )}
        </div>
        {!session.demo && llm?.query && (
          <div className="row wrap">
            <label className={'check' + (internal ? ' disabled' : '')}>
              <input type="checkbox" checked={aiQueries && !internal} disabled={internal} onChange={(e) => setAiQueries(e.target.checked)} /> Nhờ mô hình AI chọn cụm tìm kiếm (thử
              nghiệm)
            </label>
            <span className="muted small">Câu đại diện mỗi khối được gửi qua KingOfAPI.</span>
          </div>
        )}
        <div className="row wrap">
          <label className="check">
            <input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} /> Tài liệu nội bộ: không gửi nội dung qua mô hình AI bên ngoài
          </label>
          <span className="muted small">Cụm tìm kiếm 8 đến 12 âm tiết vẫn được gửi tới Google, Bing.</span>
        </div>
        <div className="row between wrap">
          <div className="muted">
            {est && (
              <>
                Ước tính: {est.google.min === est.google.max ? est.google.min : `${est.google.min} đến ${est.google.max}`} lượt Google
                {bing ? `, tối đa ${est.bing.max} lượt Bing` : ''}
                {session.demo ? ' (dùng thử, không tốn tiền)' : ''}
              </>
            )}
            {!session.demo && me && (
              <div className="small">
                {session.direct
                  ? `Tháng ${me.usage.month} đã dùng ${me.usage.used} lượt trên máy này, tính vào tài khoản dịch vụ của anh`
                  : `Hạn mức tháng ${me.usage.month}: ${remaining === null ? `không giới hạn, đã dùng ${me.usage.used} lượt` : `còn ${remaining}/${me.user.monthlyQuota} lượt`}`}
              </div>
            )}
          </div>
          <button className="primary big" disabled={!doc || (!google && !bing && !(useRepo && repoCount)) || (remaining === 0 && !(useRepo && repoCount))} onClick={start}>
            Bắt đầu quét
          </button>
        </div>
        {error && <div className="error">{error}</div>}
      </div>
    </div>
  );
}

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
  return w.length < t.length ? w + '…' : w;
}
