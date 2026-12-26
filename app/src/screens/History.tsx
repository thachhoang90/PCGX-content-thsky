import { useEffect, useState } from 'react';
import { history, type HistoryItem } from '../lib/history';
import { modeName } from './Result';

export function HistoryScreen({ onOpen }: { onOpen: (id: string) => void }) {
  const [items, setItems] = useState<Omit<HistoryItem, 'report'>[] | null>(null);
  const load = () => history.list().then(setItems);
  useEffect(() => {
    load();
  }, []);

  return (
    <div className="card">
      <h2>Lịch sử quét</h2>
      <p className="muted small">Lịch sử chỉ lưu trên máy này, không gửi lên máy chủ.</p>
      {!items && <p className="muted">Đang tải…</p>}
      {items && !items.length && <p className="muted">Chưa có lần quét nào.</p>}
      {items && !!items.length && (
        <table className="table">
          <thead>
            <tr>
              <th>Ngày</th>
              <th>Tài liệu</th>
              <th>Âm tiết</th>
              <th>Chế độ</th>
              <th>Trùng</th>
              <th>Nguồn</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {items.map((it) => (
              <tr key={it.id}>
                <td>{new Date(it.createdAt).toLocaleString('vi-VN')}</td>
                <td>{it.name}</td>
                <td>{it.words.toLocaleString('vi-VN')}</td>
                <td>{modeName(it.mode)}</td>
                <td>
                  <b>{it.percent}%</b>
                </td>
                <td>{it.sources}</td>
                <td className="nowrap">
                  <button className="link" onClick={() => onOpen(it.id)}>
                    Mở
                  </button>{' '}
                  <button
                    className="link danger"
                    onClick={async () => {
                      if (confirm(`Xóa lần quét "${it.name}" khỏi máy này?`)) {
                        await history.remove(it.id);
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
      )}
    </div>
  );
}
