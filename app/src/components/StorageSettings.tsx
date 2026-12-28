import { useCallback, useEffect, useState } from 'react';
import { isDesktop, type MainStorageInfo } from '../lib/platform';
import {
  browserEstimate,
  clearHistoryOlderThan,
  clearModels,
  clearSearchCache,
  fmtBytes,
  historyUsage,
  modelUsage,
  repoUsage,
  searchCacheInfo,
  type HistoryUsage,
  type ModelUsage,
} from '../lib/storage';
import { useUi } from './ui';

type ItemId = 'browser-cache' | 'temp' | 'updates' | 'crash' | 'search' | 'model-ai' | 'model-embed' | 'model-other';

interface Row {
  id: ItemId;
  name: string;
  note: string;
  bytes: number;
  /** Mục an toàn: chọn sẵn, xóa không mất gì cần tải lại */
  safe: boolean;
  disabled?: string;
  /** Cảnh báo hiện trong hộp xác nhận */
  warn?: string;
}

interface Data {
  main: MainStorageInfo | null;
  models: ModelUsage;
  search: { bytes: number; entries: number };
  hist: HistoryUsage;
  repo: { count: number; bytes: number };
  estimate: { usage: number; quota: number } | null;
}

const DAYS: Array<[number, string]> = [
  [30, 'cũ hơn 30 ngày'],
  [90, 'cũ hơn 90 ngày'],
  [180, 'cũ hơn 6 tháng'],
  [365, 'cũ hơn 1 năm'],
  [0, 'tất cả'],
];

async function measure(): Promise<Data> {
  const [main, models, hist, rp, estimate] = await Promise.all([
    isDesktop && window.qdv?.storageInfo ? window.qdv.storageInfo().catch(() => null) : Promise.resolve(null),
    modelUsage(),
    historyUsage(),
    repoUsage(),
    browserEstimate(),
  ]);
  return { main, models, search: searchCacheInfo(), hist, repo: rp, estimate };
}

function rowsOf(d: Data): Row[] {
  const rows: Row[] = [];
  if (d.main) {
    rows.push({
      id: 'browser-cache',
      name: 'Bộ nhớ đệm trình duyệt bên trong ứng dụng',
      note: 'Bộ nhớ đệm trang, mã và đồ họa. Ứng dụng tự tạo lại khi cần. Phần đồ họa được xóa ở lần mở ứng dụng sau.',
      bytes: d.main['browser-cache'].bytes,
      safe: true,
    });
    rows.push({ id: 'temp', name: 'Tệp tạm', note: 'Tệp trung gian khi xuất PDF còn sót lại.', bytes: d.main.temp.bytes, safe: true });
    const up = d.main.updates;
    rows.push({
      id: 'updates',
      name: 'Bộ cài bản cập nhật đã tải',
      note: 'Bộ cài các bản đã cập nhật xong. Không ảnh hưởng tới bản đang dùng.',
      bytes: up.bytes,
      safe: true,
      disabled: up.busy ? (up.state === 'ready' ? 'Đang chờ cài bản mới khi đóng ứng dụng' : 'Đang tải bản mới') : undefined,
    });
    rows.push({ id: 'crash', name: 'Báo cáo sự cố', note: 'Tệp ghi lại khi ứng dụng bị tắt đột ngột.', bytes: d.main.crash.bytes, safe: true });
  }
  if (d.search.entries > 0) {
    rows.push({
      id: 'search',
      name: 'Bộ nhớ đệm kết quả tìm kiếm',
      note: `${d.search.entries} truy vấn đã tìm bằng khóa riêng, dùng lại để đỡ tốn lượt.`,
      bytes: d.search.bytes,
      safe: false,
      warn: 'Quét lại cùng nội dung sẽ tốn lượt tìm kiếm Google và Bing.',
    });
  }
  rows.push({
    id: 'model-ai',
    name: 'Mô hình phát hiện AI (Qwen2.5)',
    note: d.models.ai ? 'Tải về khi dùng mục Phát hiện AI.' : 'Chưa tải.',
    bytes: d.models.ai,
    safe: false,
    warn: 'Lần sau dùng mục Phát hiện AI, ứng dụng phải tải lại mô hình khoảng 520 MB.',
  });
  rows.push({
    id: 'model-embed',
    name: 'Mô hình so nghĩa câu (MiniLM)',
    note: d.models.embed ? 'Tải về khi bật so nghĩa lúc quét.' : 'Chưa tải.',
    bytes: d.models.embed,
    safe: false,
    warn: 'Lần sau bật so nghĩa câu, ứng dụng phải tải lại mô hình khoảng 118 MB.',
  });
  if (d.models.other > 0) {
    rows.push({ id: 'model-other', name: 'Tệp mô hình khác', note: 'Tệp mô hình của bản cũ, không còn dùng.', bytes: d.models.other, safe: true });
  }
  return rows;
}

/** Xem dung lượng ứng dụng chiếm trên máy và dọn tệp rác, bộ nhớ tạm. */
export function StorageSettings() {
  const ui = useUi();
  const [d, setD] = useState<Data | null>(null);
  const [sel, setSel] = useState<Set<ItemId>>(new Set());
  const [busy, setBusy] = useState(false);
  const [days, setDays] = useState(90);
  const [autoClean, setAutoClean] = useState<boolean | null>(null);

  const reload = useCallback(async (resetSel: boolean) => {
    const x = await measure();
    setD(x);
    if (resetSel) setSel(new Set(rowsOf(x).filter((r) => r.safe && r.bytes > 0 && !r.disabled).map((r) => r.id)));
    return x;
  }, []);

  useEffect(() => {
    reload(true);
    if (isDesktop && window.qdv?.exportPrefs) window.qdv.exportPrefs().then((v) => setAutoClean(v.prefs.autoClean));
  }, [reload]);

  if (!d) return <div className="card narrow muted">Đang đo dung lượng ứng dụng trên máy…</div>;

  const rows = rowsOf(d);
  const chosen = rows.filter((r) => sel.has(r.id) && !r.disabled && r.bytes > 0);
  const chosenBytes = chosen.reduce((s, r) => s + r.bytes, 0);
  const listed = rows.reduce((s, r) => s + r.bytes, 0) + d.hist.bytes + d.repo.bytes;

  const toggle = (id: ItemId, on: boolean) =>
    setSel((s) => {
      const n = new Set(s);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });

  const clean = async () => {
    if (!chosen.length) return;
    const warns = chosen.filter((r) => r.warn);
    const ok = await ui.confirm({
      title: `Dọn ${chosen.length} mục, khoảng ${fmtBytes(chosenBytes)}?`,
      body: (
        <>
          <ul style={{ margin: '6px 0', paddingLeft: 18 }}>
            {chosen.map((r) => (
              <li key={r.id}>
                {r.name}: {fmtBytes(r.bytes)}
              </li>
            ))}
          </ul>
          {warns.map((r) => (
            <div key={r.id} className="warn small">
              {r.warn}
            </div>
          ))}
          <p className="small">Không đụng tới tài liệu, báo cáo đã xuất, lịch sử quét, kho nội bộ, khóa API và cài đặt.</p>
        </>
      ),
      confirmLabel: 'Dọn',
      danger: warns.length > 0,
    });
    if (!ok) return;
    setBusy(true);
    try {
      const ids = chosen.map((r) => r.id);
      const groups = (['ai', 'embed', 'other'] as const).filter((g) => ids.includes(`model-${g}` as ItemId));
      if (groups.length) await clearModels([...groups]);
      if (ids.includes('search')) clearSearchCache();
      const mainIds = ids.filter((i) => ['browser-cache', 'temp', 'updates', 'crash'].includes(i));
      let skipped: string[] = [];
      if (mainIds.length && window.qdv?.storageClean) skipped = (await window.qdv.storageClean(mainIds)).skipped;
      const after = await reload(true);
      const left = rowsOf(after)
        .filter((r) => ids.includes(r.id))
        .reduce((s, r) => s + r.bytes, 0);
      ui.toast(`Đã dọn, giải phóng khoảng ${fmtBytes(Math.max(0, chosenBytes - left))}${skipped.length ? '. Bộ cài cập nhật đang dùng nên chưa xóa' : ''}`);
    } catch (e) {
      ui.toast('Dọn chưa xong: ' + (e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const cleanHistory = async () => {
    const label = DAYS.find(([n]) => n === days)?.[1] ?? '';
    const ok = await ui.confirm({
      title: days ? `Xóa các lần quét ${label}?` : 'Xóa toàn bộ lịch sử quét?',
      body: 'Báo cáo đã quét trên máy này sẽ mất và không khôi phục được. Tệp PDF, Word đã xuất ra thư mục vẫn giữ nguyên.',
      confirmLabel: 'Xóa',
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      const n = await clearHistoryOlderThan(days);
      await reload(false);
      ui.toast(n ? `Đã xóa ${n} lần quét` : 'Không có lần quét nào trong khoảng này');
    } catch (e) {
      ui.toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card narrow">
      <div className="row between">
        <h3 style={{ margin: 0 }}>Dọn dung lượng</h3>
        <button className="link small" disabled={busy} onClick={() => reload(true)}>
          Đo lại
        </button>
      </div>
      <p className="muted small">
        Ứng dụng đang chiếm khoảng {fmtBytes(listed)} trên máy này
        {!isDesktop && d.estimate ? ` (trình duyệt ghi nhận ${fmtBytes(d.estimate.usage)} cho trang này)` : ''}. Chọn mục cần dọn:
      </p>

      <div className="storage-list">
        {rows.map((r) => (
          <label key={r.id} className={'storage-row' + (r.disabled || !r.bytes ? ' disabled' : '')}>
            <input type="checkbox" checked={sel.has(r.id) && !r.disabled && r.bytes > 0} disabled={!!r.disabled || !r.bytes || busy} onChange={(e) => toggle(r.id, e.target.checked)} />
            <span className="storage-name">
              <b>{r.name}</b>
              <span className="muted small">{r.disabled || r.note}</span>
              {r.warn && r.bytes > 0 && <span className="small storage-warn">{r.warn}</span>}
            </span>
            <span className="storage-size">{fmtBytes(r.bytes)}</span>
          </label>
        ))}
      </div>
      <button className="primary" style={{ marginTop: 12 }} disabled={busy || !chosen.length} onClick={clean}>
        {busy ? 'Đang dọn…' : chosen.length ? `Dọn mục đã chọn (${fmtBytes(chosenBytes)})` : 'Chưa chọn mục nào'}
      </button>

      <hr style={{ margin: '18px 0 12px' }} />
      <h4 style={{ margin: '0 0 4px' }}>Lịch sử quét</h4>
      <p className="muted small" style={{ marginTop: 0 }}>
        {d.hist.count
          ? `${d.hist.count} lần quét, khoảng ${fmtBytes(d.hist.bytes)}${d.hist.oldest ? `, cũ nhất ngày ${new Date(d.hist.oldest).toLocaleDateString('vi-VN')}` : ''}.`
          : 'Chưa có lần quét nào.'}{' '}
        Đây là dữ liệu của anh, nên không nằm trong mục dọn ở trên.
      </p>
      {d.hist.count > 0 && (
        <div className="row wrap">
          <select value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Chọn khoảng thời gian">
            {DAYS.map(([n, l]) => (
              <option key={n} value={n}>
                Xóa các lần quét {l}
              </option>
            ))}
          </select>
          <button className="danger-btn" disabled={busy} onClick={cleanHistory}>
            Xóa
          </button>
        </div>
      )}
      <p className="muted small">
        Kho tài liệu nội bộ: {d.repo.count} tài liệu, khoảng {fmtBytes(d.repo.bytes)}. Xóa từng tài liệu trong mục Kho tài liệu nội bộ.
      </p>

      {autoClean !== null && (
        <label className="check" style={{ marginTop: 6 }}>
          <input
            type="checkbox"
            checked={autoClean}
            onChange={async (e) => {
              setAutoClean(e.target.checked);
              const v = await window.qdv!.exportPrefsSet!({ autoClean: e.target.checked });
              setAutoClean(v.prefs.autoClean);
            }}
          />
          Tự dọn tệp tạm và bộ cài cập nhật đã dùng mỗi khi mở ứng dụng
        </label>
      )}
      {!isDesktop && (
        <p className="muted small" style={{ marginBottom: 0 }}>
          Bản web lưu mọi thứ trong bộ nhớ của trình duyệt cho trang này. Xóa dữ liệu duyệt web của trình duyệt cũng sẽ xóa lịch sử quét và mô hình đã tải.
        </p>
      )}
    </div>
  );
}
