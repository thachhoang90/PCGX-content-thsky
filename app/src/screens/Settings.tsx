import { useState } from 'react';
import type { Session } from '../lib/session';
import { appVersion, isDesktop } from '../lib/platform';

export function SettingsScreen({ session, onLogout }: { session: Session; onLogout: () => void }) {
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
        <h2>Cài đặt</h2>
        <p>
          Phiên bản: {isDesktop ? 'Windows' : 'web'} {appVersion}
          {session.me && (
            <>
              <br />
              Máy chủ: {session.api?.baseUrl} (phiên bản {session.me.serverVersion})
              <br />
              Tìm kiếm: Google {session.me.providers.google ? 'sẵn sàng' : 'chưa cấu hình'}, Bing {session.me.providers.bing ? 'sẵn sàng' : 'chưa cấu hình'}
              {session.me.providers.mock ? ' (máy chủ đang ở chế độ giả lập)' : ''}
            </>
          )}
        </p>
        <p className="muted small">
          Văn bản quét được xử lý trên máy của anh. Chỉ các cụm 8 đến 12 âm tiết dùng để tìm kiếm được gửi qua máy chủ tới Google và Bing.
          {isDesktop ? ' Trang nguồn được tải thẳng về máy.' : ' Trang nguồn được máy chủ tải hộ rồi so khớp trong trình duyệt.'} Máy chủ không lưu nội dung tài liệu.
        </p>
      </div>
      {!session.demo && session.api && (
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
