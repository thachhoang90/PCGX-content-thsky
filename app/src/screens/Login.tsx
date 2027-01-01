import { useState } from 'react';
import { Api } from '../lib/api';
import { defaultServer, demoSession, saveServer, storeSession, type Session } from '../lib/session';
import { DirectKeysForm } from '../components/DirectKeysForm';
import { ProxySettings } from '../components/ProxySettings';
import { Icon, Logo } from '../components/ui';
import { AdminKeyCard } from '../components/LicenseCards';
import { appVersion, isDesktop } from '../lib/platform';

type Mode = 'account' | 'direct' | 'demo';

export function Login({ onLogin }: { onLogin: (s: Session) => void }) {
  const [server, setServer] = useState(defaultServer());
  const [showServer, setShowServer] = useState(!defaultServer());
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [mode, setMode] = useState<Mode>('account');
  const [keyAdmin, setKeyAdmin] = useState(false);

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

  return (
    <div className="login-page">
      <section className="login-hero">
        <div className="brand">
          <Logo size={40} />
          <div>
            <b>Content Checker PCGX</b>
            <small>Phiên bản {appVersion}, by thsky</small>
          </div>
        </div>
        <h1>Kiểm tra trùng lặp tiếng Việt trên Google, Bing và kho nội bộ</h1>
        <p>Dán văn bản hoặc tải Word, PDF. Ứng dụng tìm câu đã có trên mạng, chỉ rõ nguồn và đoạn trùng, kèm phát hiện văn do AI viết.</p>
        <ul>
          <li>
            <Icon name="check" /> Báo cáo tô màu theo từng nguồn, xuất PDF và Word
          </li>
          <li>
            <Icon name="check" /> Tự loại trừ trích dẫn và tài liệu tham khảo
          </li>
          <li>
            <Icon name="check" /> Văn bản không lưu trên máy chủ
          </li>
        </ul>
        <svg className="login-art" viewBox="0 0 420 300" aria-hidden="true">
          <rect x="60" y="40" width="220" height="250" rx="14" fill="#124556" stroke="#1f6276" />
          <g fill="#2a6f83">
            <rect x="88" y="78" width="160" height="10" rx="5" />
            <rect x="88" y="102" width="130" height="10" rx="5" />
            <rect x="88" y="150" width="150" height="10" rx="5" />
            <rect x="88" y="174" width="120" height="10" rx="5" />
            <rect x="88" y="222" width="160" height="10" rx="5" />
          </g>
          <rect x="88" y="126" width="140" height="10" rx="5" fill="#e8590c" />
          <rect x="88" y="198" width="100" height="10" rx="5" fill="#3cc4d6" />
          <circle cx="290" cy="170" r="62" fill="#0c3443" stroke="#3cc4d6" strokeWidth="12" />
          <circle cx="290" cy="170" r="44" fill="#3cc4d633" />
          <rect x="330" y="212" width="22" height="78" rx="11" transform="rotate(-45 341 251)" fill="#3cc4d6" />
        </svg>
      </section>
      <section className="login-form">
        <div className="login">
          <div>
            <h2>{mode === 'account' ? 'Đăng nhập' : mode === 'direct' ? 'Chạy thử bằng khóa riêng' : 'Dùng thử'}</h2>
            <div className="muted">
              {mode === 'account'
                ? 'Dùng tài khoản do quản trị viên cấp.'
                : mode === 'direct'
                  ? 'Chưa có máy chủ: nhập khóa Serper hoặc DataForSEO của anh để quét thật trên Google, Bing.'
                  : 'Không tìm trên mạng: chỉ so với vài trang mẫu có sẵn trong ứng dụng, không tốn tiền.'}
            </div>
          </div>
          <div className="tabs" role="tablist">
            {(
              [
                ['account', 'Tài khoản'],
                ['direct', 'Khóa API riêng'],
                ['demo', 'Dùng thử'],
              ] as Array<[Mode, string]>
            ).map(([m, l]) => (
              <button key={m} role="tab" aria-selected={mode === m} className={mode === m ? 'active' : ''} onClick={() => setMode(m)}>
                {l}
              </button>
            ))}
          </div>

          {mode === 'account' && (
            <form className="stack" onSubmit={submit}>
              <label>
                Tên đăng nhập
                <input id="login-user" autoFocus value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required />
              </label>
              <label>
                Mật khẩu
                <input id="login-pass" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
              </label>
              {showServer ? (
                <label>
                  Địa chỉ máy chủ
                  <input id="login-server" value={server} onChange={(e) => setServer(e.target.value)} placeholder="https://ten-mien-cua-anh/qdv-api" />
                </label>
              ) : (
                <button type="button" className="link small" style={{ alignSelf: 'flex-start' }} onClick={() => setShowServer(true)}>
                  Máy chủ: {server.replace(/^https?:\/\//, '')} (đổi)
                </button>
              )}
              {error && <div className="error">{error}</div>}
              <button className="primary big" disabled={busy}>
                {busy ? 'Đang đăng nhập…' : 'Đăng nhập'}
              </button>
              <p className="muted small" style={{ textAlign: 'center', margin: 0 }}>
                Chưa có tài khoản hoặc quên mật khẩu? Liên hệ quản trị viên.
              </p>
            </form>
          )}

          {mode === 'direct' && (
            <DirectKeysForm
              submitLabel="Bắt đầu dùng"
              onReady={async (api) => {
                storeSession(api);
                onLogin({ demo: false, direct: true, api, me: await api.me() });
              }}
            />
          )}

          {mode === 'demo' && (
            <div className="stack">
              <div className="card tint small">
                Có sẵn một văn bản mẫu về sốt xuất huyết ở trẻ để thử toàn bộ quy trình: quét, xem báo cáo, so hai cột, xuất PDF, Word. Dùng thử chỉ so với 5 trang mẫu trong
                ứng dụng, không tìm trên mạng, nên bài thật sẽ ra 0%. Muốn quét thật, chọn thẻ Khóa API riêng.
              </div>
              <button className="primary big" onClick={() => onLogin(demoSession())}>
                Vào dùng thử
              </button>
            </div>
          )}

          {isDesktop && (
            <details className="small">
              <summary style={{ cursor: 'pointer' }}>Mạng cơ quan bắt đi qua proxy?</summary>
              <div style={{ marginTop: 8 }}>
                <ProxySettings compact />
              </div>
            </details>
          )}
          {isDesktop && (
            <button type="button" className="link small" style={{ alignSelf: 'center' }} onClick={() => setKeyAdmin(true)}>
              Quản trị khóa bản quyền
            </button>
          )}
        </div>
      </section>
      {keyAdmin && (
        <div className="modal-bg" onClick={(e) => e.target === e.currentTarget && setKeyAdmin(false)}>
          <div style={{ width: 780, maxWidth: '100%', maxHeight: '90vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className="row end">
              <button type="button" className="secondary" onClick={() => setKeyAdmin(false)}>
                Đóng
              </button>
            </div>
            <AdminKeyCard />
          </div>
        </div>
      )}
    </div>
  );
}
