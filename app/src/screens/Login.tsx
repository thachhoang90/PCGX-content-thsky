import { useState } from 'react';
import { Api } from '../lib/api';
import { defaultServer, demoSession, saveServer, storeSession, type Session } from '../lib/session';
import { DirectKeysForm } from '../components/DirectKeysForm';

export function Login({ onLogin }: { onLogin: (s: Session) => void }) {
  const [server, setServer] = useState(defaultServer());
  const [showServer, setShowServer] = useState(!defaultServer());
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [direct, setDirect] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!server) {
      setError('Hãy nhập địa chỉ máy chủ do quản trị viên cung cấp.');
      setShowServer(true);
      return;
    }
    setBusy(true);
    try {
      const api = new Api(server);
      const r = await api.login(username.trim(), password);
      api.token = r.token;
      saveServer(server);
      storeSession(api);
      onLogin({ demo: false, api, me: await api.me() });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (direct) {
    return (
      <div className="center">
        <div className="card login">
          <h1>Chạy thử bằng khóa riêng</h1>
          <DirectKeysForm
            submitLabel="Bắt đầu dùng"
            onReady={async (api) => {
              storeSession(api);
              onLogin({ demo: false, direct: true, api, me: await api.me() });
            }}
          />
          <button type="button" className="link small" onClick={() => setDirect(false)}>
            Quay lại đăng nhập
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="center">
      <form className="card login" onSubmit={submit}>
        <h1>Quét đạo văn</h1>
        <p className="muted">Kiểm tra văn bản tiếng Việt đã có trên mạng hay chưa.</p>
        <label>
          Tên đăng nhập
          <input autoFocus value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required />
        </label>
        <label>
          Mật khẩu
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </label>
        {showServer ? (
          <label>
            Địa chỉ máy chủ
            <input value={server} onChange={(e) => setServer(e.target.value)} placeholder="https://ten-mien-cua-anh/qdv-api" />
          </label>
        ) : (
          <button type="button" className="link small" onClick={() => setShowServer(true)}>
            Đổi máy chủ ({server})
          </button>
        )}
        {error && <div className="error">{error}</div>}
        <button className="primary" disabled={busy}>
          {busy ? 'Đang đăng nhập…' : 'Đăng nhập'}
        </button>
        <p className="muted small">Chưa có tài khoản? Liên hệ quản trị viên.</p>
        <hr />
        <button type="button" className="secondary" onClick={() => onLogin(demoSession())}>
          Dùng thử với dữ liệu mẫu
        </button>
        <p className="muted small">Dùng thử không tìm trên mạng: chỉ so với vài trang mẫu có sẵn trong ứng dụng.</p>
        <button type="button" className="secondary" onClick={() => setDirect(true)}>
          Chạy thử quét thật bằng khóa riêng
        </button>
        <p className="muted small">Chưa có máy chủ: nhập khóa Serper hoặc DataForSEO của anh để quét thật trên Google, Bing.</p>
      </form>
    </div>
  );
}
