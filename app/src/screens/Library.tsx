import { useEffect, useState } from 'react';
import { compareFiles, fingerprintText, type PairResult } from '@qdv/core';
import { extractFile } from '../lib/extract';
import { repo, type RepoDoc } from '../lib/repo';
import { useUi } from '../components/ui';

export function LibraryScreen() {
  const [sub, setSub] = useState<'repo' | 'compare'>('repo');
  return (
    <div className="stack">
      <div className="tabs">
        <button className={sub === 'repo' ? 'active' : ''} onClick={() => setSub('repo')}>
          Kho tài liệu nội bộ
        </button>
        <button className={sub === 'compare' ? 'active' : ''} onClick={() => setSub('compare')}>
          So sánh nhiều tệp
        </button>
      </div>
      {sub === 'repo' ? <Repo /> : <Compare />}
    </div>
  );
}

async function readFiles(files: FileList | null, onErr: (m: string) => void) {
  const out: Array<{ name: string; text: string }> = [];
  for (const f of Array.from(files ?? [])) {
    try {
      const r = await extractFile(f);
      if (r.text.trim()) out.push({ name: r.name, text: r.text });
      else onErr(`${f.name}: không có chữ`);
    } catch (e) {
      onErr(`${f.name}: ${(e as Error).message}`);
    }
  }
  return out;
}

const ACCEPT = '.docx,.pdf,.txt';

function Repo() {
  const ui = useUi();
  const [docs, setDocs] = useState<RepoDoc[]>([]);
  const [group, setGroup] = useState('');
  const [busy, setBusy] = useState('');
  const [errs, setErrs] = useState<string[]>([]);
  const load = () => repo.all().then((d) => setDocs(d.sort((a, b) => b.addedAt.localeCompare(a.addedAt))));
  useEffect(() => {
    load();
  }, []);

  const add = async (files: FileList | null) => {
    const e: string[] = [];
    setBusy('Đang đọc tệp…');
    const read = await readFiles(files, (m) => e.push(m));
    for (const [i, f] of read.entries()) {
      setBusy(`Đang lập chỉ mục ${i + 1}/${read.length}…`);
      await repo.put({
        id: crypto.randomUUID(),
        name: f.name,
        text: f.text,
        group: group.trim() || undefined,
        fp: fingerprintText(f.text),
        addedAt: new Date().toISOString(),
        syllables: (f.text.match(/[\p{L}\p{M}\p{N}]+/gu) || []).length,
      });
    }
    setErrs(e);
    setBusy('');
    load();
  };

  const total = docs.reduce((a, d) => a + d.syllables, 0);
  return (
    <div className="card">
      <h2>Kho tài liệu nội bộ</h2>
      <p className="muted small">
        Nạp bài đã đăng, luận văn, tài liệu nội bộ. Mỗi lần quét có thể đối chiếu thêm với kho này, hoàn toàn trên máy, không gửi đi đâu. Kho lưu riêng trên từng máy.
      </p>
      <div className="row wrap">
        <label className="check">
          Nhóm
          <input value={group} onChange={(e) => setGroup(e.target.value)} placeholder="ví dụ: Bài đăng 2025" />
        </label>
        <label className="secondary" style={{ cursor: 'pointer' }}>
          + Thêm tệp
          <input type="file" multiple accept={ACCEPT} hidden onChange={(e) => (add(e.target.files), (e.target.value = ''))} />
        </label>
        {busy && <span className="muted">{busy}</span>}
      </div>
      {errs.map((m) => (
        <div className="warn" key={m}>
          {m}
        </div>
      ))}
      <p className="muted small">
        {docs.length} tài liệu, {total.toLocaleString('vi-VN')} âm tiết
      </p>
      <table className="table">
        <tbody>
          {docs.map((d) => (
            <tr key={d.id}>
              <td>{d.name}</td>
              <td className="muted">{d.group}</td>
              <td>{d.syllables.toLocaleString('vi-VN')} âm tiết</td>
              <td>{new Date(d.addedAt).toLocaleDateString('vi-VN')}</td>
              <td>
                <button
                  className="link danger"
                  onClick={async () => {
                    if (await ui.confirm({ title: 'Xóa khỏi kho?', body: `"${d.name}" sẽ bị xóa khỏi kho trên máy này.`, confirmLabel: 'Xóa', danger: true })) {
                      await repo.remove(d.id);
                      load();
                    }
                  }}
                >
                  Xóa
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Compare() {
  const [files, setFiles] = useState<Array<{ name: string; text: string }>>([]);
  const [pairs, setPairs] = useState<PairResult[] | null>(null);
  const [errs, setErrs] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const load = async (fl: FileList | null) => {
    const e: string[] = [];
    setBusy(true);
    const read = await readFiles(fl, (m) => e.push(m));
    const all = [...files, ...read];
    setFiles(all);
    setErrs(e);
    setPairs(all.length >= 2 ? compareFiles(all.map((f) => f.text)) : null);
    setBusy(false);
  };

  const sorted = (pairs ?? []).slice().sort((x, y) => Math.max(y.percentOfA, y.percentOfB) - Math.max(x.percentOfA, x.percentOfB));
  return (
    <div className="card">
      <h2>So sánh nhiều tệp</h2>
      <p className="muted small">Chọn từ 2 tệp trở lên (ví dụ bài nộp cùng đợt). Ứng dụng so từng cặp trên máy, không tìm trên mạng, không tốn tiền.</p>
      <div className="row">
        <label className="secondary" style={{ cursor: 'pointer' }}>
          + Chọn tệp
          <input type="file" multiple accept={ACCEPT} hidden onChange={(e) => (load(e.target.files), (e.target.value = ''))} />
        </label>
        {!!files.length && (
          <button className="link" onClick={() => (setFiles([]), setPairs(null))}>
            Làm lại
          </button>
        )}
        {busy && <span className="muted">Đang đọc…</span>}
      </div>
      {errs.map((m) => (
        <div className="warn" key={m}>
          {m}
        </div>
      ))}
      {!!files.length && <p className="muted small">Đã chọn: {files.map((f) => f.name).join(', ')}</p>}
      {pairs && (
        <table className="table">
          <thead>
            <tr>
              <th>Tệp A</th>
              <th>Tệp B</th>
              <th>Phần của A trùng B</th>
              <th>Phần của B trùng A</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((p) => (
              <tr key={`${p.a}-${p.b}`}>
                <td>{files[p.a].name}</td>
                <td>{files[p.b].name}</td>
                <td>
                  <b>{p.percentOfA}%</b>
                </td>
                <td>
                  <b>{p.percentOfB}%</b>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
