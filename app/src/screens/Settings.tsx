import { useState } from 'react';
import { storeSession, type Session } from '../lib/session';
import { appVersion, isDesktop } from '../lib/platform';
import { DirectApi, directUsage, forgetKeys } from '../lib/direct';
import { DirectKeysForm } from '../components/DirectKeysForm';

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
        <h2>Cài đặt</h2>
        <p>
          Phiên bản: {isDesktop ? 'Windows' : 'web'} {appVersion}
          {session.me && (
            <>
              <br />
              {session.direct ? 'Không dùng máy chủ: gọi thẳng dịch vụ bằng khóa riêng' : `Máy chủ: ${session.api?.baseUrl} (phiên bản ${session.me.serverVersion})`}
              <br />
              Tìm kiếm: Google {session.me.providers.google ? 'sẵn sàng' : 'chưa cấu hình'}, Bing {session.me.providers.bing ? 'sẵn sàng' : 'chưa cấu hình'}
              {session.me.providers.mock ? ' (máy chủ đang ở chế độ giả lập)' : ''}
            </>
          )}
        </p>
        <p className="muted small">
          Văn bản quét được xử lý trên máy của anh. Chỉ các cụm 8 đến 12 âm tiết dùng để tìm kiếm được gửi {session.direct ? 'thẳng' : 'qua máy chủ'} tới Google và Bing.
          {isDesktop
            ? ' Trang nguồn được tải thẳng về máy.'
            : session.direct
              ? ' Bản web không có máy chủ nên không tải trang nguồn, chỉ so đoạn trích.'
              : ' Trang nguồn được máy chủ tải hộ rồi so khớp trong trình duyệt.'}
          {session.direct ? '' : ' Máy chủ không lưu nội dung tài liệu.'}
        </p>
      </div>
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
        Tháng {u.month} trên máy này: {u.google} lượt Google, {u.bing} lượt Bing, {u.llm} lần gọi mô hình chữ (không tính lượt lấy từ bộ nhớ đệm). Số dư thật xem trên trang của từng dịch vụ.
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
