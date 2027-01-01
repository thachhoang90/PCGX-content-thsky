import { useEffect, useState } from 'react';
import { Icon, MonthPicker, thisMonth } from '../components/ui';
import { saveBytes } from '../lib/platform';
import type { Api, KeyName, KeysInfo, MeResponse, PublicUser } from '../lib/api';

type Sub = 'users' | 'usage' | 'keys' | 'exclusions';
const MODES = [
  ['fast', 'Nhanh'],
  ['standard', 'Chuẩn'],
  ['deep', 'Kỹ'],
] as const;

export function AdminScreen({ api, me }: { api: Api; me: MeResponse }) {
  const [sub, setSub] = useState<Sub>('users');
  return (
    <div className="stack">
      <div className="tabs">
        {(
          [
            ['users', 'Tài khoản'],
            ['usage', 'Nhật ký dùng'],
            ['keys', 'Khóa API'],
            ['exclusions', 'Loại trừ'],
          ] as Array<[Sub, string]>
        ).map(([id, label]) => (
          <button key={id} className={sub === id ? 'active' : ''} onClick={() => setSub(id)}>
            {label}
          </button>
        ))}
      </div>
      {sub === 'users' && <Users api={api} me={me} />}
      {sub === 'usage' && <Usage api={api} />}
      {sub === 'keys' && <Keys me={me} api={api} />}
      {sub === 'exclusions' && <Exclusions api={api} />}
    </div>
  );
}

interface Draft {
  id?: number;
  username: string;
  displayName: string;
  password: string;
  role: 'admin' | 'user';
  quota: string;
  modes: string[];
}

const emptyDraft = (): Draft => ({ username: '', displayName: '', password: '', role: 'user', quota: '500', modes: ['fast', 'standard'] });

function Users({ api, me }: { api: Api; me: MeResponse }) {
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const load = () => api.listUsers().then((r) => setUsers(r.users)).catch((e) => setErr(e.message));
  useEffect(() => {
    load();
  }, []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    setErr('');
    setMsg('');
    const quota = draft.quota.trim() === '' ? null : Number(draft.quota);
    try {
      if (draft.id) {
        const patch: Record<string, unknown> = { displayName: draft.displayName, role: draft.role, monthlyQuota: quota, allowedModes: draft.modes };
        if (draft.password) patch.password = draft.password;
        await api.updateUser(draft.id, patch);
        setMsg(`Đã cập nhật tài khoản ${draft.username}.${draft.password ? ' Mật khẩu mới có hiệu lực ngay, phiên cũ bị đăng xuất.' : ''}`);
      } else {
        await api.createUser({ username: draft.username.trim(), password: draft.password, displayName: draft.displayName, role: draft.role, monthlyQuota: quota, allowedModes: draft.modes });
        setMsg(`Đã tạo tài khoản ${draft.username}. Hãy gửi tên đăng nhập, mật khẩu và địa chỉ máy chủ cho người dùng.`);
      }
      setDraft(null);
      load();
    } catch (e2) {
      setErr((e2 as Error).message);
    }
  };

  const setStatus = async (u: PublicUser, status: 'active' | 'locked') => {
    setErr('');
    try {
      await api.updateUser(u.id, { status });
      load();
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  return (
    <div className="card">
      <div className="row between">
        <h2>Tài khoản</h2>
        <button className="primary" onClick={() => setDraft(emptyDraft())}>
          + Tạo tài khoản
        </button>
      </div>
      {err && <div className="error">{err}</div>}
      {msg && <div className="ok">{msg}</div>}
      {users.some((u) => u.monthlyQuota && (u.usedThisMonth ?? 0) / u.monthlyQuota >= 0.8) && (
        <div className="banner w" style={{ margin: '8px 0' }}>
          <Icon name="alert" size={17} />
          {users
            .filter((u) => u.monthlyQuota && (u.usedThisMonth ?? 0) / u.monthlyQuota >= 0.8)
            .map((u) => `${u.username} đã dùng ${Math.round((100 * (u.usedThisMonth ?? 0)) / u.monthlyQuota!)}%`)
            .join(', ')}{' '}
          hạn mức tháng.
        </div>
      )}
      <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Tên</th>
            <th>Vai trò</th>
            <th>Hạn mức/tháng</th>
            <th>Đã dùng</th>
            <th>Chế độ</th>
            <th>Trạng thái</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id}>
              <td>
                <b>{u.username}</b>
                <div className="muted small">{u.displayName}</div>
              </td>
              <td>{u.role === 'admin' ? 'Quản trị' : 'Người dùng'}</td>
              <td>{u.monthlyQuota === null ? 'không giới hạn' : u.monthlyQuota.toLocaleString('vi-VN')}</td>
              <td style={{ minWidth: 120 }}>
                {(u.usedThisMonth ?? 0).toLocaleString('vi-VN')}
                {u.monthlyQuota !== null && u.monthlyQuota > 0 && (
                  <div className="pb" style={{ marginTop: 6 }} title={`${Math.round((100 * (u.usedThisMonth ?? 0)) / u.monthlyQuota)}% hạn mức`}>
                    <i className={(u.usedThisMonth ?? 0) / u.monthlyQuota >= 0.8 ? 'hot' : ''} style={{ width: `${Math.min(100, (100 * (u.usedThisMonth ?? 0)) / u.monthlyQuota)}%` }} />
                  </div>
                )}
              </td>
              <td>{u.allowedModes.map((m) => MODES.find((x) => x[0] === m)?.[1]).join(', ')}</td>
              <td>{u.status === 'active' ? 'Hoạt động' : 'Đã khóa'}</td>
              <td className="nowrap">
                <button
                  className="link"
                  onClick={() =>
                    setDraft({
                      id: u.id,
                      username: u.username,
                      displayName: u.displayName,
                      password: '',
                      role: u.role,
                      quota: u.monthlyQuota === null ? '' : String(u.monthlyQuota),
                      modes: u.allowedModes,
                    })
                  }
                >
                  Sửa
                </button>{' '}
                {u.id !== me.user.id &&
                  (u.status === 'active' ? (
                    <button className="link danger" onClick={() => setStatus(u, 'locked')}>
                      Khóa
                    </button>
                  ) : (
                    <button className="link" onClick={() => setStatus(u, 'active')}>
                      Mở
                    </button>
                  ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>

      {draft && (
        <form className="card inset narrow" onSubmit={save}>
          <h3>{draft.id ? `Sửa tài khoản ${draft.username}` : 'Tạo tài khoản'}</h3>
          {!draft.id && (
            <label>
              Tên đăng nhập (chữ không dấu, số, dấu chấm, gạch dưới)
              <input value={draft.username} onChange={(e) => setDraft({ ...draft, username: e.target.value })} required pattern="[a-zA-Z0-9._\-]{3,32}" />
            </label>
          )}
          <label>
            Họ tên hiển thị
            <input value={draft.displayName} onChange={(e) => setDraft({ ...draft, displayName: e.target.value })} />
          </label>
          <label>
            {draft.id ? 'Mật khẩu mới (để trống nếu không đổi)' : 'Mật khẩu (ít nhất 8 ký tự)'}
            <input
              type="text"
              value={draft.password}
              onChange={(e) => setDraft({ ...draft, password: e.target.value })}
              required={!draft.id}
              minLength={8}
              autoComplete="new-password"
            />
          </label>
          <label>
            Vai trò
            <select value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value as Draft['role'] })} disabled={draft.id === me.user.id}>
              <option value="user">Người dùng</option>
              <option value="admin">Quản trị</option>
            </select>
          </label>
          <label>
            Hạn mức lượt tìm mỗi tháng (để trống là không giới hạn)
            <input type="number" min={0} value={draft.quota} onChange={(e) => setDraft({ ...draft, quota: e.target.value })} />
          </label>
          <div className="row wrap">
            Chế độ được phép:
            {MODES.map(([m, label]) => (
              <label key={m} className="check">
                <input
                  type="checkbox"
                  checked={draft.modes.includes(m)}
                  onChange={(e) => setDraft({ ...draft, modes: e.target.checked ? [...draft.modes, m] : draft.modes.filter((x) => x !== m) })}
                />{' '}
                {label}
              </label>
            ))}
          </div>
          <div className="row">
            <button className="primary">{draft.id ? 'Lưu' : 'Tạo tài khoản'}</button>
            <button type="button" className="secondary" onClick={() => setDraft(null)}>
              Hủy
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

function Usage({ api }: { api: Api }) {
  const [month, setMonth] = useState(thisMonth());
  const [data, setData] = useState<Awaited<ReturnType<Api['usage']>> | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    setErr('');
    api.usage(month).then(setData).catch((e) => setErr(e.message));
  }, [month]);
  const total = (engine: string) => (data?.summary ?? []).filter((r) => r.engine === engine).reduce((a, r) => a + (r.billed || 0), 0);
  const cost = (data?.summary ?? []).reduce((a, r) => a + (r.cost || 0), 0);

  const exportCsv = () => {
    if (!data) return;
    const lines = [['thoi_gian', 'nguoi_dung', 'loai', 'cong_cu', 'ma_lan_quet', 'luot_tinh_tien', 'luot_tu_bo_nho_dem', 'chi_phi_usd'].join(',')];
    for (const r of data.recent)
      lines.push([new Date(r.ts).toISOString(), r.username, r.kind, r.engine, r.scan_id ?? '', r.billed, r.cached, r.cost_usd.toFixed(4)].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','));
    // Lưu qua lớp nền tảng để bản Windows dùng thư mục lưu mặc định trong Cài đặt
    saveBytes(`NhatKyDung_${month}.csv`, new TextEncoder().encode('\uFEFF' + lines.join('\r\n')), 'text/csv;charset=utf-8').catch(() => undefined);
  };

  return (
    <div className="card">
      <div className="row between wrap">
        <h2>Nhật ký dùng</h2>
        <div className="row">
          <MonthPicker value={month} onChange={setMonth} />
          <button className="secondary" onClick={exportCsv} disabled={!data}>
            Xuất CSV (mở bằng Excel)
          </button>
        </div>
      </div>
      {err && <div className="error">{err}</div>}
      {data && (
        <>
          <p>
            Tháng {data.month}: Google {total('google').toLocaleString('vi-VN')} lượt, Brave {total('brave').toLocaleString('vi-VN')} lượt, Bing {total('bing').toLocaleString('vi-VN')} lượt, ước tính {cost.toFixed(2)} USD.
          </p>
          <table className="table">
            <thead>
              <tr>
                <th>Người dùng</th>
                <th>Công cụ</th>
                <th>Số lần quét</th>
                <th>Lượt tính tiền</th>
                <th>Lượt từ bộ nhớ đệm</th>
                <th>Chi phí (USD)</th>
              </tr>
            </thead>
            <tbody>
              {data.summary.map((r, i) => (
                <tr key={i}>
                  <td>{r.username}</td>
                  <td>{r.engine === 'bing' ? 'Bing' : r.engine === 'brave' ? 'Brave' : r.engine === 'model' ? 'Mô hình chữ' : 'Google'}</td>
                  <td>{r.scans}</td>
                  <td>{r.billed}</td>
                  <td>{r.cached}</td>
                  <td>{(r.cost || 0).toFixed(3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}

function Keys({ me, api }: { me: MeResponse; api: Api }) {
  const [info, setInfo] = useState<KeysInfo | null>(null);
  const [form, setForm] = useState<Partial<Record<KeyName, string>>>({});
  const [models, setModels] = useState<string[] | null>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => {
    api
      .keysInfo()
      .then((r) => {
        setInfo(r);
        if (r.models) setForm({ ...r.models });
      })
      .catch((e) => setErr(e.message));
  }, []);
  // Máy chủ PHP trả thêm tên model và cho nhập khóa ngay trong ứng dụng; máy chủ Cloudflare thì không
  const editable = !!info?.models;
  const p = info?.providers ?? me.providers;
  const llm = info?.llm ?? me.llm;
  const set = (k: KeyName) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });
  const save = async () => {
    setErr('');
    setMsg('');
    try {
      const body: Partial<Record<KeyName, string>> = {};
      const secrets: KeyName[] = ['serper_key', 'brave_key', 'dataforseo_login', 'dataforseo_password', 'kingofapi_key'];
      for (const [k, v] of Object.entries(form)) {
        if (v === undefined) continue;
        // ô khóa bí mật để trống nghĩa là giữ khóa cũ
        if (secrets.includes(k as KeyName) && !v.trim()) continue;
        body[k as KeyName] = v.trim();
      }
      const r = await api.putKeys(body);
      setInfo(r);
      setForm({ ...(r.models ?? {}) });
      setMsg('Đã lưu. Áp dụng cho mọi tài khoản ngay từ lần quét sau.');
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const secret = (k: KeyName, label: string, ok: boolean) => (
    <label>
      {label} <span className="muted small">({ok ? 'đã có, để trống nếu không đổi' : 'chưa có'})</span>
      <input type="password" autoComplete="new-password" value={form[k] ?? ''} onChange={set(k)} placeholder={ok ? '••••••••' : ''} />
    </label>
  );
  const plain = (k: KeyName, label: string) => (
    <label>
      {label}
      <input list="admin-models" value={form[k] ?? ''} onChange={set(k)} spellCheck={false} />
    </label>
  );
  return (
    <div className="card narrow">
      <h2>Khóa API</h2>
      <ul>
        <li>Google qua Serper: {p.google ? 'đã cấu hình' : 'chưa cấu hình'}</li>
        <li>Brave Search (dự phòng khi Serper lỗi hoặc hết lượt): {p.brave ? 'đã cấu hình' : 'chưa cấu hình'}</li>
        <li>Bing qua DataForSEO: {p.bing ? 'đã cấu hình' : 'chưa cấu hình'}</li>
        <li>Mô hình chữ KingOfAPI: {llm?.configured ? 'đã có khóa' : 'chưa có khóa'}; xác nhận câu viết lại {llm?.confirm ? 'bật' : 'tắt'}; đọc ảnh PDF {llm?.ocr ? 'bật' : 'tắt'}</li>
        {p.mock && <li>Máy chủ đang ở chế độ giả lập: kết quả tìm kiếm là giả, không tốn tiền.</li>}
      </ul>
      {info && !editable && (
        <p className="muted small">Máy chủ này (Cloudflare) giữ khóa trong phần bí mật, nhập bằng lệnh npx wrangler secret put. Không đổi được trong ứng dụng.</p>
      )}
      {editable && (
        <>
          <p className="muted small">Khóa được lưu trên máy chủ, ứng dụng không bao giờ hiện lại khóa. Ô khóa để trống nghĩa là giữ khóa cũ.</p>
          {secret('serper_key', 'Khóa Serper (Google)', p.google)}
          {secret('brave_key', 'Khóa Brave Search (dự phòng)', !!p.brave)}
          {secret('dataforseo_login', 'DataForSEO: tên đăng nhập API', p.bing)}
          {secret('dataforseo_password', 'DataForSEO: mật khẩu API', p.bing)}
          {secret('kingofapi_key', 'Khóa KingOfAPI', !!llm?.configured)}
          {plain('kingofapi_base', 'Địa chỉ KingOfAPI')}
          {plain('model_confirm', 'Model xác nhận câu viết lại và nhận xét văn phong')}
          {plain('model_ocr', 'Model đọc ảnh PDF chụp')}
          {plain('model_query', 'Model chọn cụm tìm kiếm (trống thì dùng model xác nhận)')}
          <datalist id="admin-models">{models?.map((m) => <option key={m} value={m} />)}</datalist>
          <button className="primary" onClick={save}>
            Lưu khóa
          </button>
        </>
      )}
      {llm?.configured && (
        <button className="secondary" onClick={() => api.models().then((r) => setModels(r.models)).catch((e) => setErr(e.message))}>
          Lấy danh sách mã model
        </button>
      )}
      {err && <div className="error">{err}</div>}
      {msg && <div className="ok">{msg}</div>}
      {models && <p className="muted small">Có {models.length} model{editable ? ', gõ vào ô model để chọn' : ''}: {models.slice(0, 40).join(', ')}{models.length > 40 ? '…' : ''}</p>}
    </div>
  );
}

function Exclusions({ api }: { api: Api }) {
  const [text, setText] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => {
    api.getExclusions().then((r) => setText(r.exclusions.join('\n')));
  }, []);
  const save = async () => {
    setMsg('');
    setErr('');
    try {
      const r = await api.putExclusions(text.split(/\s+/).filter(Boolean));
      setText(r.exclusions.join('\n'));
      setMsg(`Đã lưu ${r.exclusions.length} tên miền. Áp dụng cho mọi tài khoản từ lần quét sau.`);
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <div className="card narrow">
      <h2>Tên miền loại trừ</h2>
      <p className="muted small">Trang thuộc các tên miền này không được tính là nguồn trùng (ví dụ trang của chính đơn vị). Mỗi dòng một tên miền, ví dụ benhviennhitrunguong.org.vn</p>
      <textarea rows={10} value={text} onChange={(e) => setText(e.target.value)} />
      {err && <div className="error">{err}</div>}
      {msg && <div className="ok">{msg}</div>}
      <button className="primary" onClick={save}>
        Lưu
      </button>
    </div>
  );
}
