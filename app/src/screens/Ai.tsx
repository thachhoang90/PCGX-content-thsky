import { useMemo, useState } from 'react';
import { calibrateThreshold, prepare, styleSignals, type CalibrationSample } from '@qdv/core';
import { extractFile } from '../lib/extract';
import { loadModel, scoreSentences, type SentenceLm } from '../lib/lm';
import type { Session } from '../lib/session';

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

function loadCal(): CalibrationSample[] {
  try {
    return JSON.parse(localStorage.getItem(CAL_KEY) || '[]');
  } catch {
    return [];
  }
}

export function AiScreen({ session }: { session: Session }) {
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
      // Gán tỷ lệ về đúng câu trong danh sách tín hiệu văn phong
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
  };

  const verdict = (score: number) => {
    if (calib) {
      const ai = calib.higherIsAi ? score >= calib.threshold : score < calib.threshold;
      return `${ai ? 'Nghiêng về AI viết' : 'Nghiêng về người viết'} theo ${cal.length} mẫu hiệu chỉnh của anh (đúng ${Math.round(calib.accuracy * 100)}% trên chính các mẫu đó)`;
    }
    return 'Chưa hiệu chỉnh: điểm chỉ để tham khảo';
  };

  const highlight = analysis && analysis.textKey === doc?.text;
  const ratiosSorted = analysis?.lm ? analysis.lm.ratios.filter((x): x is number => x !== null).sort((x, y) => x - y) : [];
  const lowCut = ratiosSorted.length ? ratiosSorted[Math.max(0, Math.ceil(ratiosSorted.length * 0.3) - 1)] : -1;

  return (
    <div className="stack">
      <div className="card">
        <div className="row between">
          <h2>Phát hiện nội dung do AI tạo</h2>
          <label className="secondary" style={{ cursor: 'pointer' }}>
            Tải tệp .docx, .pdf, .txt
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
        <textarea className="input-text" placeholder="Dán văn bản cần phân tích" value={text} onChange={(e) => (setText(e.target.value), setAnalysis(null))} />
        <div className="muted small">{doc ? `${doc.tokens.key.length.toLocaleString('vi-VN')} âm tiết, ${doc.sentences.length} câu` : 'Chưa có văn bản'}</div>
        <div className="row wrap">
          <button className="secondary" disabled={!doc || !!busy} onClick={runStyle}>
            Phân tích văn phong (nhanh)
          </button>
          <button className="primary" disabled={!doc || !!busy} onClick={runModel}>
            Chấm bằng mô hình trên máy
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

      {analysis && highlight && (
        <div className="card">
          <div className="row wrap">
            <div className="big-pct mid">{Math.round(analysis.combined * 100)}%</div>
            <div>
              <b>Điểm giống văn AI</b> {analysis.lm ? '(mô hình trên máy 60%, văn phong 40%)' : '(chỉ văn phong)'}
              <div className="small">{verdict(analysis.combined)}</div>
              <div className="muted small">Mức tin cậy: {analysis.style.reliability === 'very-low' ? 'rất thấp' : 'thấp'}. Không dùng điểm này làm bằng chứng.</div>
            </div>
          </div>
          {analysis.style.notes.map((n) => (
            <div className="warn" key={n}>
              {n}
            </div>
          ))}
          <table className="table small">
            <tbody>
              <tr>
                <td>Độ dao động độ dài câu</td>
                <td>{analysis.style.burstiness}</td>
                <td className="muted">càng thấp, câu càng đều nhau</td>
              </tr>
              <tr>
                <td>Cụm từ khuôn mẫu / 100 âm tiết</td>
                <td>{analysis.style.phraseDensity}</td>
                <td className="muted">ngoài ra, bên cạnh đó, đóng vai trò quan trọng, góp phần…</td>
              </tr>
              <tr>
                <td>Độ đa dạng từ vựng</td>
                <td>{analysis.style.lexicalDiversity}</td>
                <td className="muted">tỷ lệ âm tiết khác nhau trên cửa sổ 100 âm tiết</td>
              </tr>
              {analysis.lm && (
                <tr>
                  <td>Độ dễ đoán (loss/entropy)</td>
                  <td>{analysis.lm.meanRatio}</td>
                  <td className="muted">càng thấp, văn càng đi đúng hướng mô hình đoán; chấm {analysis.lm.sentences} câu</td>
                </tr>
              )}
            </tbody>
          </table>
          <h3>Câu đáng chú ý</h3>
          <p className="muted small">Tô đậm: câu dễ đoán nhất theo mô hình (30% thấp nhất) hoặc có từ 2 cụm khuôn mẫu.</p>
          <div className="doc-text">
            {analysis.style.perSentence.map((s, i) => {
              const r = analysis.lm?.ratios[i];
              const flagged = (r !== null && r !== undefined && r <= lowCut) || s.phraseHits >= 2;
              const t = doc!.text.slice(s.start, s.end);
              return flagged ? (
                <mark key={i} className="mk exact" style={{ ['--c' as string]: '#9b59b6' }}>
                  {t}{' '}
                </mark>
              ) : (
                <span key={i}>{t} </span>
              );
            })}
          </div>
          {review && (
            <>
              <h3>Nhận xét văn phong (mô hình AI qua KingOfAPI)</h3>
              <p className="muted small">Chỉ là nhận xét tham khảo, không ảnh hưởng điểm.</p>
              <div className="doc-text">{review}</div>
            </>
          )}
          <hr />
          <h3>Hiệu chỉnh bằng mẫu của anh</h3>
          <p className="muted small">
            Nếu anh biết chắc văn bản này do ai viết, gắn nhãn để ứng dụng học ngưỡng phù hợp với loại văn của anh. Cần ít nhất 5 mẫu mỗi loại. Mẫu chỉ lưu điểm số trên máy
            này, không lưu nội dung. Hiện có {cal.filter((c) => c.label === 'human').length} mẫu người viết, {cal.filter((c) => c.label === 'ai').length} mẫu AI viết.
          </p>
          <div className="row">
            <button className="secondary" onClick={() => label('human')}>
              Đây là văn người viết
            </button>
            <button className="secondary" onClick={() => label('ai')}>
              Đây là văn AI viết
            </button>
            {!!cal.length && (
              <button className="link danger" onClick={() => (setCal([]), localStorage.removeItem(CAL_KEY))}>
                Xóa mẫu hiệu chỉnh
              </button>
            )}
          </div>
        </div>
      )}

      <div className="card muted small">
        Không công cụ nào phát hiện văn AI chắc chắn. Văn ngắn, văn hành chính, y khoa nhiều thuật ngữ và văn đã được người sửa lại dễ bị chấm sai. Chấm bằng mô hình chạy hoàn toàn trên máy,
        không gửi văn bản đi; lần đầu cần tải mô hình Qwen2.5 0.5B (khoảng 500 MB) từ Hugging Face.
      </div>
    </div>
  );
}
