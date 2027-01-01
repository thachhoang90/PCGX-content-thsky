import { useState } from 'react';
import { isDesktop } from '../lib/platform';
import { DirectApi, emptyKeys, saveKeys, type DirectKeys } from '../lib/direct';

/** Nhập khóa Serper, DataForSEO, KingOfAPI cho chế độ chạy thử không cần máy chủ. */
export function DirectKeysForm({ initial, onReady, submitLabel }: { initial?: DirectKeys | null; onReady: (api: DirectApi, note: string) => void; submitLabel: string }) {
  const [k, setK] = useState<DirectKeys>(initial ?? emptyKeys());
  const [remember, setRemember] = useState(isDesktop);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [models, setModels] = useState<string[] | null>(null);
  const set = (f: keyof DirectKeys) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setK({ ...k, [f]: e.target.value.trim() });

  const loadModels = async () => {
    setError('');
    try {
      setModels((await new DirectApi(k).models()).models);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!k.serper && !k.brave && !(k.dfsLogin && k.dfsPassword)) {
      setError('Cần ít nhất một nguồn tìm kiếm: khóa Serper (Google), khóa Brave Search hoặc tài khoản DataForSEO (Bing).');
      return;
    }
    setBusy(true);
    try {
      const note = await saveKeys(k, remember);
      onReady(new DirectApi(k), note);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const modelField = (f: 'modelConfirm' | 'modelOcr' | 'modelQuery', label: string) => (
    <label>
      {label}
      <input list="qdv-models" value={k[f]} onChange={set(f)} placeholder="để trống nếu chưa dùng" />
    </label>
  );

  return (
    <form onSubmit={submit} className="direct-form">
      <p className="muted small">
        Ứng dụng gọi thẳng dịch vụ tìm kiếm bằng khóa của anh, không cần máy chủ, không có tài khoản người dùng hay hạn mức.
        {isDesktop
          ? ' Khóa được mã hóa bằng tài khoản Windows và chỉ gửi tới chính dịch vụ đó.'
          : ' Bản web: khóa nằm trong trình duyệt, và trình duyệt không tải được trang nguồn nên chỉ so đoạn trích kết quả tìm kiếm. Muốn so cả trang, hãy dùng bản Windows.'}
      </p>
      <label>
        Khóa Serper (Google)
        <input value={k.serper} onChange={set('serper')} autoComplete="off" spellCheck={false} />
      </label>
      <label>
        Khóa Brave Search (nguồn dự phòng khi Serper chưa có khóa hoặc hết lượt)
        <input value={k.brave} onChange={set('brave')} autoComplete="off" spellCheck={false} />
        <span className="muted small">
          Tạo khóa miễn phí ở api-dashboard.search.brave.com, gói Search: mỗi tháng có 5 USD tín dụng miễn phí, khoảng 1.000 lượt tìm.
          {!isDesktop && ' Bản web có thể không gọi thẳng được Brave (dịch vụ chặn gọi từ trang web); khi đó dùng bản Windows hoặc máy chủ.'}
        </span>
      </label>
      <label>
        DataForSEO: tên đăng nhập API (Bing, dự phòng)
        <input value={k.dfsLogin} onChange={set('dfsLogin')} autoComplete="off" spellCheck={false} />
      </label>
      <label>
        DataForSEO: mật khẩu API
        <input type="password" value={k.dfsPassword} onChange={set('dfsPassword')} autoComplete="new-password" />
      </label>
      <details>
        <summary>Mô hình chữ KingOfAPI (tùy chọn)</summary>
        <label>
          Khóa KingOfAPI
          <input value={k.koaKey} onChange={set('koaKey')} autoComplete="off" spellCheck={false} />
        </label>
        <label>
          Địa chỉ
          <input value={k.koaBase} onChange={set('koaBase')} spellCheck={false} />
        </label>
        {k.koaKey && (
          <button type="button" className="secondary" onClick={loadModels}>
            Lấy danh sách mã model
          </button>
        )}
        <datalist id="qdv-models">{models?.map((m) => <option key={m} value={m} />)}</datalist>
        {models && <p className="muted small">Có {models.length} model. Gõ vào ô dưới để chọn.</p>}
        {modelField('modelConfirm', 'Model xác nhận câu viết lại và nhận xét văn phong')}
        {modelField('modelOcr', 'Model đọc ảnh PDF chụp thành chữ')}
        {modelField('modelQuery', 'Model chọn cụm tìm kiếm (trống thì dùng model xác nhận)')}
      </details>
      <label className="check">
        <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
        {isDesktop ? 'Ghi nhớ khóa trên máy này' : 'Ghi nhớ khóa trên trình duyệt này (không nên dùng trên máy chung)'}
      </label>
      {error && <div className="error">{error}</div>}
      <button className="primary" disabled={busy}>
        {busy ? 'Đang lưu…' : submitLabel}
      </button>
    </form>
  );
}
