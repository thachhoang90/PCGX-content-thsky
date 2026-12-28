import { useEffect, useState } from 'react';
import { isDesktop, type ExportKind, type ExportPrefsView } from '../lib/platform';
import { useUi } from './ui';

const KINDS: Array<[ExportKind, string]> = [
  ['pdf', 'Báo cáo PDF'],
  ['docx', 'Báo cáo Word'],
  ['html', 'Báo cáo HTML'],
  ['csv', 'Nhật ký dùng CSV'],
];

/** Cài đặt nơi lưu tệp xuất. Bản Windows chọn được thư mục; bản web do trình duyệt quyết định. */
export function SaveFolderSettings() {
  return isDesktop && window.qdv?.exportPrefs ? <DesktopFolders /> : <WebFolders />;
}

function WebFolders() {
  return (
    <div className="card narrow">
      <h3>Nơi lưu tệp xuất</h3>
      <p className="small" style={{ marginTop: 0 }}>
        Bản web không tự chọn được thư mục trên máy: trình duyệt lưu báo cáo Word, HTML và nhật ký CSV vào thư mục Tải xuống (Downloads) của trình duyệt. Báo cáo PDF đi qua hộp thoại in, anh chọn nơi lưu ngay trong hộp thoại đó.
      </p>
      <p className="muted small">
        Muốn chọn thư mục cho từng tệp: trong Chrome hoặc Edge, mở Cài đặt, mục Tải xuống, bật "Hỏi vị trí lưu từng tệp trước khi tải xuống". Bản Windows có sẵn mục chọn thư mục mặc định tại đây.
      </p>
    </div>
  );
}

function DesktopFolders() {
  const ui = useUi();
  const q = window.qdv!;
  const [v, setV] = useState<ExportPrefsView | null>(null);
  const [perKind, setPerKind] = useState(false);

  useEffect(() => {
    q.exportPrefs!().then((x) => {
      setV(x);
      setPerKind(Object.keys(x.prefs.dirs).length > 0);
    });
  }, [q]);

  if (!v) return <div className="card narrow muted">Đang đọc cài đặt nơi lưu…</div>;
  const p = v.prefs;
  const pick = async (kind: string) => setV(await q.exportPrefsPick!(kind));
  const set = async (patch: Parameters<NonNullable<typeof q.exportPrefsSet>>[0]) => {
    // Đổi ngay trên giao diện, rồi lấy lại trạng thái thật từ tiến trình chính
    const { clear: _c, ...flags } = patch;
    setV((x) => (x ? { ...x, prefs: { ...x.prefs, ...flags } } : x));
    setV(await q.exportPrefsSet!(patch));
  };
  const open = async (kind: string) => {
    const err = await q.exportOpenDir!(kind);
    if (err) ui.toast('Không mở được thư mục: ' + err, 'error');
  };
  const missing = Object.entries(v.status).filter(([, s]) => s.path && !s.exists);

  return (
    <div className="card narrow">
      <h3>Nơi lưu tệp xuất</h3>
      <p className="muted small" style={{ marginTop: 0 }}>
        Áp dụng cho báo cáo PDF, Word, HTML và nhật ký dùng CSV. Lưu trên máy này.
      </p>

      <div className="folder-row">
        <div className="folder-path">
          <b>Thư mục mặc định</b>
          <span className={'small' + (p.dir ? '' : ' muted')} title={p.dir || v.documents}>
            {p.dir || `Tài liệu (Documents): ${v.documents}`}
          </span>
        </div>
        <div className="row">
          <button className="secondary" onClick={() => pick('all')}>
            Chọn thư mục
          </button>
          <button className="ghost" onClick={() => open('all')}>
            Mở
          </button>
          {p.dir && (
            <button className="link small" onClick={() => set({ clear: 'all' })}>
              Dùng Tài liệu
            </button>
          )}
        </div>
      </div>

      <label className="check" style={{ marginTop: 12 }}>
        <input type="checkbox" checked={perKind} onChange={(e) => setPerKind(e.target.checked)} />
        Đặt thư mục riêng cho từng loại tệp
      </label>
      {perKind && (
        <div className="stack" style={{ gap: 8, marginTop: 8 }}>
          {KINDS.map(([k, label]) => {
            const own = p.dirs[k];
            return (
              <div className="folder-row sub" key={k}>
                <div className="folder-path">
                  <b>{label}</b>
                  <span className={'small' + (own ? '' : ' muted')} title={own || ''}>
                    {own || 'Như thư mục mặc định'}
                  </span>
                </div>
                <div className="row">
                  <button className="secondary" onClick={() => pick(k)}>
                    Chọn
                  </button>
                  {own && (
                    <>
                      <button className="ghost" onClick={() => open(k)}>
                        Mở
                      </button>
                      <button className="link small" onClick={() => set({ clear: k })}>
                        Bỏ
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {missing.length > 0 && (
        <div className="warn small">
          Không tìm thấy thư mục {missing.map(([, s]) => s.path).join(', ')} (ổ USB hoặc ổ mạng có thể đã ngắt). Khi xuất tệp, ứng dụng sẽ hỏi nơi lưu.
        </div>
      )}

      <div className="stack" style={{ gap: 8, marginTop: 14 }}>
        <label className="check">
          <input type="checkbox" checked={p.ask} onChange={(e) => set({ ask: e.target.checked })} />
          Hỏi nơi lưu mỗi lần xuất (hộp thoại mở sẵn ở thư mục trên)
        </label>
        <label className="check">
          <input type="checkbox" checked={p.byMonth} onChange={(e) => set({ byMonth: e.target.checked })} />
          Chia thư mục con theo tháng (ví dụ 2026-12)
        </label>
        <label className="check">
          <input type="checkbox" checked={p.openAfter} onChange={(e) => set({ openAfter: e.target.checked })} />
          Mở thư mục chứa tệp sau khi lưu
        </label>
      </div>
      <p className="muted small" style={{ marginBottom: 0 }}>
        {p.ask
          ? 'Mỗi lần xuất, hộp thoại lưu sẽ mở sẵn ở thư mục đã chọn, anh vẫn đổi được nơi lưu.'
          : 'Tệp được lưu thẳng vào thư mục đã chọn, trùng tên thì tự thêm số (2), (3).'}
      </p>
    </div>
  );
}
