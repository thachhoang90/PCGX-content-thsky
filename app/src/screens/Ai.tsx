import { useMemo, useState, type ReactNode } from 'react';
import { calibrateThreshold, prepare, styleSignals, type CalibrationSample } from '@qdv/core';
import { extractFile } from '../lib/extract';
import { loadModel, scoreSentences, type SentenceLm } from '../lib/lm';
import type { Session } from '../lib/session';
import { Gauge, Icon, TopBar, useUi } from '../components/ui';

const CAL_KEY = 'qdv.ai.calibration.v1';
const MAX_LM_SENTENCES = 40;

interface Analysis {
  textKey: string;
  style: ReturnType<typeof styleSignals>;
  lm?: { ratios: Array<number | null>; meanRatio: number; meanLoss: number; sentences: number };
  combined: number;
}

const clamp = (x: number) => Math.max(0, Math.min(1, x));

/** Điểm mô hình 0..1 từ tỷ lệ loss/entropy trung bình. Ngưỡng phỏng đoán, chưa hiệu chỉnh. [CẦN KIỂM CHỨNG] */
const lmToScore = (ratio: number) => clamp((1.15 - ratio) / 0.5);

/** Thang đọc kết quả khi chưa hiệu chỉnh. Ngưỡng 30% và 70% là đề xuất, cần chỉnh theo mẫu thật. */
const BANDS: Array<[number, string, string, string]> = [
  [0.3, 'Nghiêng về người viết', 'ok', '#2b8a3e'],
  [0.7, 'Không rõ ràng', 'w', '#f59f00'],
  [1.01, 'Nghiêng về AI viết', 'b', '#d9480f'],
];
const band = (x: number) => BANDS.find(([max]) => x < max) ?? BANDS[2];

function loadCal(): CalibrationSample[] {
  try {
    return JSON.parse(localStorage.getItem(CAL_KEY) || '[]');
  } catch {
    return [];
  }
}

export function AiScreen({ session }: { session: Session }) {
  const ui = useUi();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [review, setReview] = useState('');
  const [internal, setInternal] = useState(false);
  const [cal, setCal] = useState<CalibrationSample[]>(loadCal);
  const calib = useMemo(() => calibrateThreshold(cal), [cal]);
  const canReview = !session.demo && !!session.me?.llm?.confirm && !!session.api;

  const doc = useMemo(() => (text.trim() ? prepare(text) : null), [text]);

  const runStyle = () => {
    if (!doc) return null;
    const style = styleSignals(doc);
    const a: Analysis = { textKey: doc.text, style, combined: style.styleScore };
    setAnalysis(a);
    setReview('');
    return a;
  };

  const runModel = async () => {
    if (!doc) return;
    setError('');
    const a = runStyle()!;
    try {
      setBusy('Đang tải mô hình ngôn ngữ (lần đầu khoảng 500 MB, các lần sau dùng bản đã lưu)…');
      await loadModel((l, t) => setBusy(`Đang tải mô hình: ${Math.round(l / 1e6)}/${Math.round(t / 1e6)} MB`));
      const elig = doc.sentences.filter((s) => s.t1 - s.t0 >= 8);
      const step = Math.max(1, Math.ceil(elig.length / MAX_LM_SENTENCES));
      const picked = elig.filter((_, i) => i % step === 0).slice(0, MAX_LM_SENTENCES);
      const res: SentenceLm[] = await scoreSentences(
        picked.map((s) => doc.text.slice(s.s, s.e)),
        (d, t) => setBusy(`Đang chấm câu ${d}/${t}…`),
      );
      const ratios = res.map((r) => (r.entropy > 0 ? r.loss / r.entropy : null));
      const valid = ratios.filter((x): x is number => x !== null);
      const meanRatio = valid.reduce((s, x) => s + x, 0) / (valid.length || 1);
      const meanLoss = res.reduce((s, r) => s + r.loss, 0) / (res.length || 1);
      const byStart = new Map(picked.map((s, i) => [s.s, ratios[i]]));
      const perRatios = a.style.perSentence.map((s) => byStart.get(s.start) ?? null);
      const combined = Math.round(100 * (0.6 * lmToScore(meanRatio) + 0.4 * a.style.styleScore)) / 100;
      setAnalysis({ ...a, lm: { ratios: perRatios, meanRatio: Math.round(meanRatio * 100) / 100, meanLoss: Math.round(meanLoss * 100) / 100, sentences: picked.length }, combined });
    } catch (e) {
      setError(
        'Không chạy được mô hình trên máy: ' +
          (e as Error).message +
          '. Máy cần kết nối mạng ở lần đầu để tải mô hình từ Hugging Face, và đủ bộ nhớ (khoảng 2 GB RAM trống).',
      );
    } finally {
      setBusy('');
    }
  };

  const runReview = async () => {
    if (!doc || !session.api) return;
    setBusy('Đang hỏi mô hình AI qua máy chủ…');
    setError('');
    try {
      setReview((await session.api.styleReview(doc.text)).review);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  const label = (l: 'human' | 'ai') => {
    if (!analysis) return;
    const next = [...cal, { label: l, score: analysis.combined }];
    setCal(next);
    localStorage.setItem(CAL_KEY, JSON.stringify(next));
    ui.toast(`Đã thêm mẫu ${l === 'human' ? 'người viết' : 'AI viết'}`);
  };

  const highlight = analysis && analysis.textKey === doc?.text;

  // Mức tô từng câu: 2 = rất dễ đoán (30% thấp nhất theo mô hình) hoặc từ 2 cụm khuôn mẫu; 1 = hơi giống (30 đến 50%) hoặc 1 cụm
  const levels = useMemo(() => {
    if (!analysis) return [];
    const r = analysis.lm?.ratios ?? [];
    const sorted = r.filter((x): x is number => x !== null).sort((a, b) => a - b);
    const cut = (q: number) => (sorted.length ? sorted[Math.max(0, Math.ceil(sorted.length * q) - 1)] : -1);
    const c30 = cut(0.3);
    const c50 = cut(0.5);
    return analysis.style.perSentence.map((s, i) => {
      const x = r[i];
      if ((x !== null && x !== undefined && x <= c30) || s.phraseHits >= 2) return 2;
      if ((x !== null && x !== undefined && x <= c50) || s.phraseHits === 1) return 1;
      return 0;
    });
  }, [analysis]);

  const rendered: ReactNode[] = [];
  if (analysis && highlight && doc) {
    let pos = 0;
    analysis.style.perSentence.forEach((s, i) => {
      if (s.start > pos) rendered.push(<span key={'g' + i}>{doc.text.slice(pos, s.start)}</span>);
      const t = doc.text.slice(s.start, s.end);
      const lv = levels[i];
      rendered.push(
        lv ? (
          <span key={i} className={'ai-s l' + lv} title={s.phraseHits ? `${s.phraseHits} cụm khuôn mẫu` : 'Câu dễ đoán theo mô hình'}>
            {t}
          </span>
        ) : (
          <span key={i}>{t}</span>
        ),
      );
      pos = s.end;
    });
    if (pos < doc.text.length) rendered.push(<span key="end">{doc.text.slice(pos)}</span>);
  }

  const verdict = (score: number): [string, string] => {
    if (calib) {
      const ai = calib.higherIsAi ? score >= calib.threshold : score < calib.threshold;
      return [ai ? 'Nghiêng về AI viết' : 'Nghiêng về người viết', ai ? 'b' : 'ok'];
    }
    const b = band(score);
    return [b[1], b[2]];
  };

  const st = analysis?.style;
  const words = (v: number, lo: number, hi: number, a: string, b: string, c: string) => (v < lo ? a : v < hi ? b : c);

  return (
    <>
      <TopBar title="Phát hiện văn do AI viết" sub="Chấm trên máy, không gửi văn bản đi">
        {analysis?.lm && (
          <span className="chip" style={{ cursor: 'default' }}>
            <Icon name="cpu" size={15} /> Mô hình trên máy đã chấm {analysis.lm.sentences} câu
          </span>
        )}
      </TopBar>
      <div className="content stack">
        <div className="card">
          <div className="row between" style={{ flexWrap: 'wrap', marginBottom: 10 }}>
            <h3 style={{ margin: 0 }}>Văn bản cần phân tích</h3>
            <label className="secondary" style={{ cursor: 'pointer' }}>
              <Icon name="upload" size={16} /> Tải tệp .docx, .pdf, .txt
              <input
                type="file"
                accept=".docx,.pdf,.txt"
                hidden
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (!f) return;
                  try {
                    setText((await extractFile(f)).text);
                    setAnalysis(null);
                  } catch (err) {
                    setError((err as Error).message);
                  }
                }}
              />
            </label>
          </div>
          <textarea className="input-text" style={{ minHeight: 180 }} placeholder="Dán văn bản cần phân tích" value={text} onChange={(e) => (setText(e.target.value), setAnalysis(null))} />
          <div className="muted small">{doc ? `${doc.tokens.key.length.toLocaleString('vi-VN')} âm tiết, ${doc.sentences.length} câu` : 'Chưa có văn bản'}</div>
          <div className="row wrap" style={{ marginTop: 10 }}>
            <button className="primary" disabled={!doc || !!busy} onClick={runModel}>
              <Icon name="cpu" size={16} /> Chấm bằng mô hình trên máy
            </button>
            <button className="secondary" disabled={!doc || !!busy} onClick={runStyle}>
              Chỉ phân tích văn phong (nhanh)
            </button>
            {canReview && (
              <button className="secondary" disabled={!doc || !!busy || internal} onClick={runReview}>
                Nhận xét văn phong qua KingOfAPI
              </button>
            )}
            {canReview && (
              <label className="check">
                <input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} /> Tài liệu nội bộ
              </label>
            )}
          </div>
          {busy && <p className="muted">{busy}</p>}
          {error && <div className="error">{error}</div>}
        </div>

        {analysis && highlight && st && (
          <div className="ai-grid">
            <div className="stack">
              <div className="card" style={{ textAlign: 'center' }}>
                <div style={{ display: 'grid', placeItems: 'center', marginBottom: 10 }}>
                  <Gauge value={Math.round(analysis.combined * 100)} parts={[[analysis.combined * 100, band(analysis.combined)[3]]]} label="giống văn AI" />
                </div>
                <span className={'tag ' + verdict(analysis.combined)[1]} style={{ fontSize: 13 }}>
                  {verdict(analysis.combined)[0]}
                </span>
                <p className="muted small" style={{ margin: '10px 0 0' }}>
                  {analysis.lm ? 'Mô hình trên máy 60%, văn phong 40%.' : 'Chỉ dựa trên văn phong.'}{' '}
                  {calib
                    ? `Theo ${cal.length} mẫu hiệu chỉnh của anh (đúng ${Math.round(calib.accuracy * 100)}% trên chính các mẫu đó).`
                    : 'Chưa hiệu chỉnh: điểm chỉ để tham khảo.'}{' '}
                  Mức tin cậy {st.reliability === 'very-low' ? 'rất thấp' : 'thấp'}.
                </p>
              </div>
              <div className="card">
                <h3>Thang đọc kết quả</h3>
                <div className="scale">
                  <span>
                    <i style={{ background: '#2b8a3e' }} /> Dưới 30%: nghiêng về người viết
                  </span>
                  <span>
                    <i style={{ background: '#f59f00' }} /> 30 đến 70%: không rõ ràng
                  </span>
                  <span>
                    <i style={{ background: '#d9480f' }} /> Trên 70%: nghiêng về AI viết
                  </span>
                </div>
                <p className="muted small" style={{ margin: '10px 0 0' }}>
                  Ngưỡng này là đề xuất ban đầu. Khi anh hiệu chỉnh bằng mẫu, ứng dụng dùng ngưỡng học từ mẫu.
                </p>
              </div>
              <div className="card">
                <h3>Hiệu chỉnh bằng mẫu của anh</h3>
                <p className="muted small" style={{ marginTop: 0 }}>
                  Biết chắc văn bản này do ai viết thì gắn nhãn để ứng dụng học ngưỡng hợp với loại văn của anh. Cần ít nhất 5 mẫu mỗi loại. Chỉ lưu điểm số trên máy này. Hiện có{' '}
                  {cal.filter((c) => c.label === 'human').length} mẫu người viết, {cal.filter((c) => c.label === 'ai').length} mẫu AI viết.
                </p>
                <div className="row wrap">
                  <button className="secondary" onClick={() => label('human')}>
                    Văn người viết
                  </button>
                  <button className="secondary" onClick={() => label('ai')}>
                    Văn AI viết
                  </button>
                </div>
                {!!cal.length && (
                  <button
                    className="link danger small"
                    onClick={async () => {
                      if (await ui.confirm({ title: 'Xóa mẫu hiệu chỉnh?', body: `Xóa ${cal.length} mẫu đã gắn nhãn trên máy này.`, confirmLabel: 'Xóa', danger: true })) {
                        setCal([]);
                        localStorage.removeItem(CAL_KEY);
                      }
                    }}
                  >
                    Xóa mẫu hiệu chỉnh
                  </button>
                )}
              </div>
            </div>
            <div className="card">
              <div className="row between" style={{ flexWrap: 'wrap' }}>
                <h3 style={{ margin: 0 }}>Từng câu, giữ nguyên đoạn</h3>
                <div className="legend">
                  <span>
                    <i style={{ background: '#d9480f55' }} /> Rất giống văn AI
                  </span>
                  <span>
                    <i style={{ background: '#f59f0055' }} /> Hơi giống
                  </span>
                  <span>
                    <i style={{ background: '#eef0ec' }} /> Bình thường
                  </span>
                </div>
              </div>
              <div className="doc-text">{rendered}</div>
              <hr />
              <div className="kpis">
                <div className="kpi" title={`Hệ số dao động ${st.burstiness}`}>
                  <span>Độ dài câu</span>
                  <b style={{ fontSize: 16 }}>{words(st.burstiness, 0.35, 0.6, 'Đều nhau', 'Trung bình', 'Dao động mạnh')}</b>
                </div>
                <div className="kpi">
                  <span>Cụm khuôn mẫu</span>
                  <b style={{ fontSize: 16 }}>{st.phraseDensity} / 100 âm tiết</b>
                </div>
                <div className="kpi" title={`Tỷ lệ ${st.lexicalDiversity}`}>
                  <span>Từ vựng</span>
                  <b style={{ fontSize: 16 }}>{words(st.lexicalDiversity, 0.6, 0.75, 'Ít đa dạng', 'Trung bình', 'Đa dạng')}</b>
                </div>
                {analysis.lm && (
                  <div className="kpi" title={`loss/entropy ${analysis.lm.meanRatio}`}>
                    <span>Độ dễ đoán</span>
                    <b style={{ fontSize: 16 }}>{words(analysis.lm.meanRatio, 0.9, 1.1, 'Rất dễ đoán', 'Trung bình', 'Khó đoán')}</b>
                  </div>
                )}
              </div>
              <p className="muted small">
                Câu đều nhau, nhiều cụm như "bên cạnh đó", "đóng vai trò quan trọng", từ vựng ít đa dạng và câu dễ đoán là các dấu hiệu thường gặp ở văn AI. Văn hành chính, y khoa nhiều thuật ngữ
                cũng có các dấu hiệu này.
              </p>
              {st.notes.map((n) => (
                <div className="warn" key={n}>
                  {n}
                </div>
              ))}
              {review && (
                <>
                  <h3 style={{ marginTop: 14 }}>Nhận xét văn phong (mô hình AI qua KingOfAPI)</h3>
                  <p className="muted small">Chỉ là nhận xét tham khảo, không ảnh hưởng điểm.</p>
                  <div className="doc-text">{review}</div>
                </>
              )}
            </div>
          </div>
        )}

        <div className="card muted small">
          Không công cụ nào phát hiện văn AI chắc chắn. Văn ngắn, văn hành chính, y khoa nhiều thuật ngữ và văn đã được người sửa lại dễ bị chấm sai. Không dùng điểm này làm bằng chứng kết luận.
          Chấm bằng mô hình chạy hoàn toàn trên máy; lần đầu cần tải mô hình Qwen2.5 0.5B (khoảng 500 MB) từ Hugging Face.
        </div>
      </div>
    </>
  );
}
