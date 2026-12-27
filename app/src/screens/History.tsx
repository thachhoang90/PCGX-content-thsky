import { useEffect, useMemo, useState } from 'react';
import { history, type HistoryItem } from '../lib/history';
import { modeName } from './Result';
import { pctColor } from './Scan';
import { Icon, useUi } from '../components/ui';

export function HistoryScreen({ onOpen }: { onOpen: (id: string) => void }) {
  const ui = useUi();
  const [items, setItems] = useState<Omit<HistoryItem, 'report'>[] | null>(null);
  const [q, setQ] = useState('');
  const load = () => history.list().then(setItems);
  useEffect(() => {
    load();
  }, []);
  const shown = useMemo(() => {
    const k = q.trim().toLocaleLowerCase('vi');
    return (items ?? []).filter((it) => !k || it.name.toLocaleLowerCase('vi').includes(k));
  }, [items, q]);

  return (
    <div className="card">
      <div className="row between" style={{ flexWrap: 'wrap', marginBottom: 8 }}>
        <span className="muted small">{items ? `${items.length} lần quét` : ''}</span>
        <input id="history-search" type="search" placeholder="Tìm theo tên tài liệu" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 260, maxWidth: '100%' }} />
      </div>
      {!items && <p className="muted">Đang tải…</p>}
      {items && !items.length && <p className="muted">Chưa có lần quét nào. Vào Quét mới để bắt đầu.</p>}
      {items && !!items.length && !shown.length && <p className="muted">Không có tài liệu khớp "{q}".</p>}
      {!!shown.length && (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Trùng</th>
                <th>Tài liệu</th>
                <th className="hide-sm">Ngày</th>
                <th className="hide-sm">Âm tiết</th>
                <th className="hide-sm">Chế độ</th>
                <th className="hide-sm">Nguồn</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((it) => (
                <tr key={it.id}>
                  <td>
                    <span className="badge-pct" style={{ background: pctColor(it.percent) }}>
                      {Math.round(it.percent)}%
                    </span>
                  </td>
                  <td>
                    <button className="link" style={{ textAlign: 'left', color: 'var(--text)', fontWeight: 600 }} onClick={() => onOpen(it.id)}>
                      {it.name}
                    </button>
                  </td>
                  <td className="hide-sm nowrap">{new Date(it.createdAt).toLocaleString('vi-VN')}</td>
                  <td className="hide-sm">{it.words.toLocaleString('vi-VN')}</td>
                  <td className="hide-sm">{modeName(it.mode)}</td>
                  <td className="hide-sm">{it.sources}</td>
                  <td className="nowrap">
                    <button className="link" onClick={() => onOpen(it.id)}>
                      Mở
                    </button>
                    <button
                      className="icon-btn"
                      aria-label={`Xóa ${it.name}`}
                      onClick={async () => {
                        if (await ui.confirm({ title: 'Xóa lần quét này?', body: `"${it.name}" sẽ bị xóa khỏi máy này.`, confirmLabel: 'Xóa', danger: true })) {
                          await history.remove(it.id);
                          load();
                          ui.toast('Đã xóa');
                        }
                      }}
                    >
                      <Icon name="trash" size={16} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
