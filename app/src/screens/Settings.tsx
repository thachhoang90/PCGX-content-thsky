import { useState } from 'react';
import { storeSession, type Session } from '../lib/session';
import { appVersion, isDesktop } from '../lib/platform';
import { DirectApi, directUsage, forgetKeys } from '../lib/direct';
import { DirectKeysForm } from '../components/DirectKeysForm';
import { loadBrand, saveBrand } from '../lib/reportSettings';
import { useUi } from '../components/ui';
import { SaveFolderSettings } from '../components/SaveFolderSettings';
import { StorageSettings } from '../components/StorageSettings';
import { ProxySettings } from '../components/ProxySettings';
import { AdminKeyCard, LicenseCard } from '../components/LicenseCards';

export function SettingsScreen({ session, onLogout, onSession }: { session: Session; onLogout: () => void; onSession: (s: Session) => void }) {
  const [oldPw, setOldPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [newPw2, setNewPw2] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const change = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg('');
    setErr('');
    if (newPw !== newPw2) return setErr('Hai lần nhập mật khẩu mới không khớp.');
    try {
      await session.api!.changePassword(oldPw, newPw);
      setMsg('Đã đổi mật khẩu. Hãy đăng nhập lại.');
      setTimeout(onLogout, 1500);
    } catch (e2) {
      setErr((e2 as Error).message);
    }
  };

  return (
    <div className="stack">
      <div className="card">
        <h2>Thông tin ứng dụng</h2>
        <p>
          Phiên bản: {isDesktop ? 'Windows' : 'web'} {appVersion}
          {session.me && (
            <>
              <br />
              {session.direct ? 'Không dùng máy chủ: gọi thẳng dịch vụ bằng khóa riêng' : `Máy chủ: ${session.api?.baseUrl} (phiên bản ${session.me.serverVersion})`}
              <br />
              Tìm kiếm: Google {session.me.providers.google ? 'sẵn sàng' : 'chưa cấu hình'}, Brave Search (dự phòng) {session.me.providers.brave ? 'sẵn sàng' : 'chưa cấu hình'}, Bing{' '}
              {session.me.providers.bing ? 'sẵn sàng' : 'chưa cấu hình'}
              {session.me.providers.mock ? ' (máy chủ đang ở chế độ giả lập)' : ''}
            </>
          )}
        </p>
        <p className="muted small">
          Văn bản quét được xử lý trên máy của anh. Chỉ các cụm 8 đến 12 âm tiết dùng để tìm kiếm được gửi {session.direct ? 'thẳng' : 'qua máy chủ'} tới dịch vụ tìm kiếm (Google qua Serper, Brave Search, Bing qua DataForSEO).
          {isDesktop
            ? ' Trang nguồn được tải thẳng về máy.'
            : session.direct
              ? ' Bản web không có máy chủ nên không tải trang nguồn, chỉ so đoạn trích.'
              : ' Trang nguồn được máy chủ tải hộ rồi so khớp trong trình duyệt.'}
          {session.direct ? '' : ' Máy chủ không lưu nội dung tài liệu.'}
        </p>
      </div>
      <LicenseCard />
      {isDesktop && <AdminKeyCard />}
      <BrandSettings />
      <SaveFolderSettings />
      <StorageSettings />
      <ProxySettings />
      {session.direct && session.api instanceof DirectApi && <DirectSettings api={session.api} onSession={onSession} onLogout={onLogout} />}
      {!session.demo && !session.direct && session.api && (
        <form className="card narrow" onSubmit={change}>
          <h3>Đổi mật khẩu</h3>
          <label>
            Mật khẩu hiện tại
            <input type="password" value={oldPw} onChange={(e) => setOldPw(e.target.value)} required autoComplete="current-password" />
          </label>
          <label>
            Mật khẩu mới (ít nhất 8 ký tự)
            <input type="password" value={newPw} onChange={(e) => setNewPw(e.target.value)} required minLength={8} autoComplete="new-password" />
          </label>
          <label>
            Nhập lại mật khẩu mới
            <input type="password" value={newPw2} onChange={(e) => setNewPw2(e.target.value)} required minLength={8} autoComplete="new-password" />
          </label>
          {err && <div className="error">{err}</div>}
          {msg && <div className="ok">{msg}</div>}
          <button className="primary">Đổi mật khẩu</button>
        </form>
      )}
    </div>
  );
}

function DirectSettings({ api, onSession, onLogout }: { api: DirectApi; onSession: (s: Session) => void; onLogout: () => void }) {
  const u = directUsage();
  const [note, setNote] = useState('');
  return (
    <div className="card narrow">
      <h3>Khóa riêng</h3>
      <p className="small">
        Tháng {u.month} trên máy này: {u.google} lượt Google, {u.brave} lượt Brave, {u.bing} lượt Bing, {u.llm} lần gọi mô hình chữ (không tính lượt lấy từ bộ nhớ đệm). Số dư thật xem trên trang của từng dịch vụ.
      </p>
      <DirectKeysForm
        initial={api.keys}
        submitLabel="Lưu khóa"
        onReady={async (next, n) => {
          storeSession(next);
          onSession({ demo: false, direct: true, api: next, me: await next.me() });
          setNote(n);
        }}
      />
      {note && <div className="ok">{note}</div>}
      <button
        className="link small"
        onClick={async () => {
          await forgetKeys();
          onLogout();
        }}
      >
        Xóa khóa đã lưu và thoát
      </button>
    </div>
  );
}

function BrandSettings() {
  const ui = useUi();
  const [b, setB] = useState(loadBrand);
  const pickLogo = (f: File | undefined) => {
    if (!f) return;
    if (!/^image\/(png|jpeg|svg\+xml|webp)$/.test(f.type)) return ui.toast('Chỉ nhận ảnh PNG, JPEG, SVG hoặc WebP', 'error');
    if (f.size > 300_000) return ui.toast('Ảnh logo nên nhỏ hơn 300 KB', 'error');
    const r = new FileReader();
    r.onload = () => setB((x) => ({ ...x, logo: String(r.result) }));
    r.readAsDataURL(f);
  };
  return (
    <div className="card narrow">
      <h3>Thông tin in trên báo cáo PDF</h3>
      <p className="muted small" style={{ marginTop: 0 }}>
        Lưu trên máy này. Báo cáo PDF và Word in tên đơn vị; báo cáo PDF in thêm logo. Để trống thì dùng logo của ứng dụng.
      </p>
      <label>
        Tên đơn vị
        <input id="brand-org" value={b.org} maxLength={120} onChange={(e) => setB({ ...b, org: e.target.value })} placeholder="ví dụ: Phòng Truyền thông" />
      </label>
      <div className="row wrap" style={{ marginTop: 10 }}>
        {b.logo ? <img src={b.logo} alt="Logo đơn vị" style={{ maxHeight: 48, maxWidth: 160, border: '1px solid var(--line)', borderRadius: 6, padding: 4 }} /> : <span className="muted small">Chưa có logo</span>}
        <label className="secondary" style={{ cursor: 'pointer' }}>
          Chọn ảnh logo
          <input type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" hidden onChange={(e) => (pickLogo(e.target.files?.[0]), (e.target.value = ''))} />
        </label>
        {b.logo && (
          <button className="link danger small" onClick={() => setB({ ...b, logo: '' })}>
            Bỏ logo
          </button>
        )}
      </div>
      <button className="primary" style={{ marginTop: 12 }} onClick={() => (saveBrand(b), ui.toast('Đã lưu thông tin báo cáo'))}>
        Lưu
      </button>
    </div>
  );
}
