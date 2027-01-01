import { useEffect, useState } from 'react';
import { isDesktop, type ProxyTestResult, type ProxyView } from '../lib/platform';
import { useUi } from './ui';

/**
 * Proxy cho mạng cơ quan (bản 1.0.6, chỉ bản Windows).
 * Danh sách nhiều proxy là danh sách dự phòng: dùng proxy đầu, proxy đầu không kết nối được mới sang proxy sau.
 */
export function ProxySettings({ compact = false }: { compact?: boolean }) {
  const ui = useUi();
  const [view, setView] = useState<ProxyView | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [text, setText] = useState('');
  const [fallbackDirect, setFallbackDirect] = useState(false);
  const [bypass, setBypass] = useState('<local>');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [results, setResults] = useState<ProxyTestResult[] | null>(null);

  const load = (v: ProxyView | null) => {
    if (!v) return;
    setView(v);
    setEnabled(v.config.enabled);
    setText(v.config.list.join('\n'));
    setFallbackDirect(v.config.fallbackDirect);
    setBypass(v.config.bypass || '<local>');
  };
  useEffect(() => {
    if (isDesktop && window.qdv?.proxy) window.qdv.proxy.get().then(load).catch(() => undefined);
  }, []);

  if (!isDesktop || !window.qdv?.proxy) {
    if (compact) return null;
    return (
      <div className="card narrow">
        <h3>Mạng và proxy</h3>
        <p className="muted small" style={{ margin: 0 }}>
          Bản web dùng proxy của trình duyệt và máy tính. Muốn nhập proxy riêng cho ứng dụng, hãy dùng bản Windows.
        </p>
      </div>
    );
  }

  const lines = () =>
    text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await window.qdv!.proxy!.set({ enabled, list: lines(), fallbackDirect, bypass });
      if (!r) throw new Error('Không lưu được cài đặt proxy');
      if (r.error) setError(r.error);
      else {
        load(r);
        ui.toast(enabled ? 'Đã bật proxy' : 'Đã tắt proxy, ứng dụng dùng cài đặt mạng của Windows');
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setBusy(true);
    setError('');
    setResults(null);
    try {
      const l = lines();
      if (!l.length) throw new Error('Chưa nhập proxy nào để kiểm tra.');
      setResults(await window.qdv!.proxy!.test(l));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={compact ? 'stack' : 'card narrow'} style={compact ? { gap: 10 } : undefined}>
      {!compact && <h3>Mạng và proxy</h3>}
      <p className="muted small" style={{ margin: 0 }}>
        Dùng khi mạng cơ quan bắt mọi kết nối ra ngoài đi qua proxy. Tắt thì ứng dụng dùng cài đặt mạng của Windows như trước. Có nhiều proxy thì ứng dụng dùng
        proxy đầu tiên, chỉ chuyển sang proxy sau khi proxy trước không kết nối được. Proxy không dùng để vượt kiểm tra chống máy tự động của Google hay Bing; ứng
        dụng tìm kiếm qua API chính thức nên không gặp kiểm tra này.
      </p>
      <label className="check">
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        Dùng proxy cho ứng dụng
      </label>
      <label className={!enabled ? 'disabled' : ''}>
        Danh sách proxy, mỗi dòng một proxy
        <textarea
          className="proxy-list"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={'10.0.0.1:3128\nhttp://ten:matkhau@proxy.coquan.vn:8080\nsocks5://10.0.0.2:1080'}
          spellCheck={false}
          autoComplete="off"
        />
        <span className="muted small">Dạng máy:cổng. Có thể thêm http://, https://, socks5:// ở đầu và tên:mật khẩu@ nếu proxy cần đăng nhập. Mật khẩu đã lưu hiện thành ••••.</span>
      </label>
      <label className={'check' + (!enabled ? ' disabled' : '')}>
        <input type="checkbox" checked={fallbackDirect} onChange={(e) => setFallbackDirect(e.target.checked)} />
        Khi mọi proxy đều không kết nối được thì đi thẳng ra mạng
      </label>
      <label className={!enabled ? 'disabled' : ''}>
        Không đi qua proxy với (cách nhau bằng dấu phẩy)
        <input value={bypass} onChange={(e) => setBypass(e.target.value)} spellCheck={false} placeholder="<local>, *.coquan.vn" />
      </label>
      {view && !view.encrypted && <div className="warn">Máy này không hỗ trợ mã hóa, mật khẩu proxy được lưu dạng thường trong thư mục dữ liệu của ứng dụng.</div>}
      {error && <div className="error">{error}</div>}
      {results && (
        <div className="stack" style={{ gap: 4 }}>
          {results.map((r, i) => (
            <div className="proxy-result" key={i}>
              <span className={r.ok ? 'ok' : 'bad'}>{r.ok ? 'Được' : 'Lỗi'}</span>
              <code>{r.proxy}</code>
              <span className="muted">{r.ok ? `${r.ms} ms` : r.error || `mã ${r.status}`}</span>
            </div>
          ))}
        </div>
      )}
      <div className="row wrap">
        <button className="primary" disabled={busy} onClick={save}>
          Lưu
        </button>
        <button className="secondary" disabled={busy || !text.trim()} onClick={test}>
          {busy ? 'Đang kiểm tra…' : 'Kiểm tra kết nối'}
        </button>
      </div>
    </div>
  );
}
