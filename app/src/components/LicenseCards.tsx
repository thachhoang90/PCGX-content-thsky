/**
 * Bản 1.0.2: khóa bản quyền (người dùng nhập khóa) và quản trị khóa (tạo tài khoản quản trị trên
 * máy, đăng nhập, cấp, thu hồi khóa). Làm theo AI Studio PCGX 1.2.6.
 */
import { useCallback, useEffect, useState } from 'react';
import { ADMIN_PASSWORD_MIN, LICENSE_NAME_MAX, LICENSE_STATE_TEXT, type AdminStatus, type IssuedKey, type LicenseStatus } from '@qdv/core';
import { activateLicense, copyText, licenseStatus, removeLicense } from '../lib/license';
import { isDesktop } from '../lib/platform';

type Note = { tone: 'ok' | 'error' | 'info'; text: string } | null;

function NoteLine({ note }: { note: Note }) {
  if (!note) return null;
  return (
    <div className={note.tone === 'error' ? 'error' : note.tone === 'ok' ? 'ok' : 'muted small'} role="status">
      {note.text}
    </div>
  );
}

export function useLicense(): { status: LicenseStatus | null; refresh: () => void } {
  const [status, setStatus] = useState<LicenseStatus | null>(null);
  const refresh = useCallback(() => {
    licenseStatus()
      .then(setStatus)
      .catch(() => setStatus({ required: false, state: 'chua_co', info: null }));
  }, []);
  useEffect(refresh, [refresh]);
  return { status, refresh };
}

/** Ô nhập khóa cho người dùng. */
export function ActivateForm({ onDone }: { onDone: () => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);
  return (
    <form
      className="stack"
      style={{ gap: 8 }}
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        activateLicense(text)
          .then((r) => {
            if (!r.ok) return setNote({ tone: 'error', text: r.error });
            setText('');
            setNote({ tone: 'ok', text: 'Đã kích hoạt.' });
            onDone();
          })
          .catch(() => setNote({ tone: 'error', text: 'Có lỗi, anh thử lại.' }))
          .finally(() => setBusy(false));
      }}
    >
      <label htmlFor="license-key">Khóa bản quyền</label>
      <textarea id="license-key" rows={3} style={{ fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 13 }} placeholder="QDV1-....." value={text} spellCheck={false} onChange={(e) => setText(e.target.value)} />
      <div>
        <button type="submit" className="primary" disabled={busy || !text.trim()}>
          Kích hoạt
        </button>
      </div>
      <NoteLine note={note} />
    </form>
  );
}

/** Mục Bản quyền ở Cài đặt. */
export function LicenseCard() {
  const { status, refresh } = useLicense();
  if (!status) return null;
  const { info } = status;
  return (
    <div className="card narrow" data-testid="ban-quyen">
      <h3>Bản quyền</h3>
      {!status.required && (
        <p className="muted small" style={{ marginTop: 0 }}>
          Bản này chưa bật khóa bản quyền nên ai cũng dùng được. Khóa được bật từ bản dựng có khóa công khai của tài khoản quản trị.
        </p>
      )}
      {info ? (
        <div className="stack" style={{ gap: 6 }}>
          <div className={status.state === 'hop_le' ? 'ok' : 'error'}>
            {LICENSE_STATE_TEXT[status.state]}
            {status.state === 'sai_chu_ky' && !status.required ? ' (bản này chưa có khóa công khai để kiểm)' : ''}.
          </div>
          <p className="small" style={{ margin: 0 }}>
            Cấp cho {info.ten}, ngày {info.cap}
            {info.han ? `, dùng đến hết ngày ${info.han}` : ', không hết hạn'}. Mã khóa {info.id}.
          </p>
          <div>
            <button type="button" className="secondary" onClick={() => removeLicense().then(refresh)}>
              Gỡ khóa khỏi máy này
            </button>
          </div>
        </div>
      ) : (
        status.required && <p>{LICENSE_STATE_TEXT[status.state]}.</p>
      )}
      {(!info || status.state !== 'hop_le') && <ActivateForm onDone={refresh} />}
    </div>
  );
}

function IssuedRow({ k, onChanged }: { k: IssuedKey; onChanged: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <li style={{ borderTop: '1px solid var(--line)', padding: '12px 0' }} data-key-id={k.id}>
      <div className="row between wrap" style={{ margin: 0 }}>
        <b>
          {k.ten}
          {k.thu_hoi && <span className="tag b" style={{ marginLeft: 8 }}>đã thu hồi</span>}
        </b>
        <span className="muted small">
          Mã {k.id}, cấp {k.cap}
          {k.han ? `, hết hạn ${k.han}` : ', không hết hạn'}
        </span>
      </div>
      {k.ghi_chu && <div className="muted small">{k.ghi_chu}</div>}
      <code style={{ display: 'block', wordBreak: 'break-all', background: '#f4f6f9', borderRadius: 8, padding: '8px 10px', fontSize: 12, marginTop: 6 }}>{k.khoa}</code>
      <div className="row" style={{ marginTop: 8 }}>
        <button type="button" className="secondary" onClick={() => copyText(k.khoa).then(setCopied)}>
          {copied ? 'Đã chép' : 'Chép khóa'}
        </button>
        <button type="button" className="secondary" onClick={() => window.qdv!.admin!.revoke(k.id, !k.thu_hoi).then(onChanged)}>
          {k.thu_hoi ? 'Bỏ thu hồi' : 'Thu hồi'}
        </button>
      </div>
    </li>
  );
}

/** Quản trị khóa: tài khoản quản trị nằm trên máy của anh, đăng nhập bằng mật khẩu, cấp và thu hồi khóa. */
export function AdminKeyCard() {
  const admin = isDesktop ? window.qdv!.admin : undefined;
  const [st, setSt] = useState<AdminStatus | null>(null);
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [ten, setTen] = useState('');
  const [han, setHan] = useState('');
  const [ghiChu, setGhiChu] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);
  const [copied, setCopied] = useState(false);
  const [changing, setChanging] = useState(false);

  const refresh = useCallback(() => {
    admin
      ?.status()
      .then(setSt)
      .catch(() => undefined);
  }, [admin]);
  useEffect(refresh, [refresh]);

  if (!admin) {
    return (
      <div className="card narrow">
        <h3>Quản trị khóa bản quyền</h3>
        <p className="muted small" style={{ margin: 0 }}>
          Tạo tài khoản quản trị và cấp khóa chỉ làm ở bản Windows.
        </p>
      </div>
    );
  }

  const run = (work: () => Promise<Note>) => {
    setBusy(true);
    work()
      .then(setNote)
      .catch(() => setNote({ tone: 'error', text: 'Có lỗi, anh thử lại.' }))
      .finally(() => {
        setBusy(false);
        refresh();
      });
  };

  if (!st) return null;

  if (!st.exists) {
    return (
      <div className="card narrow" data-testid="quan-tri-khoa">
        <h3>Quản trị khóa bản quyền</h3>
        <p className="muted small" style={{ marginTop: 0 }}>
          Chỉ người cấp khóa mới cần mục này. Tạo tài khoản quản trị trên máy của anh: ứng dụng tạo một cặp khóa, khóa bí mật được khóa bằng mật khẩu anh đặt và chỉ nằm trên máy
          này. Quên mật khẩu thì không lấy lại được, nên anh lưu mật khẩu ở chỗ an toàn và sao lưu file quản trị sau khi tạo.
        </p>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (pw !== pw2) return setNote({ tone: 'error', text: 'Hai lần nhập mật khẩu chưa khớp.' });
            run(async () => {
              const r = await admin.create(pw);
              if (!r.ok) return { tone: 'error', text: r.error };
              setPw('');
              setPw2('');
              return { tone: 'ok', text: 'Đã tạo tài khoản quản trị và đăng nhập. Anh bấm Sao lưu file quản trị để cất một bản ra ổ khác.' };
            });
          }}
        >
          <label>
            Mật khẩu quản trị (ít nhất {ADMIN_PASSWORD_MIN} ký tự)
            <input id="admin-pw" type="password" value={pw} autoComplete="new-password" onChange={(e) => setPw(e.target.value)} />
          </label>
          <label>
            Nhập lại mật khẩu
            <input id="admin-pw2" type="password" value={pw2} autoComplete="new-password" onChange={(e) => setPw2(e.target.value)} />
          </label>
          <div className="row wrap">
            <button type="submit" className="primary" disabled={busy || pw.length < ADMIN_PASSWORD_MIN}>
              Tạo tài khoản quản trị
            </button>
            <button
              type="button"
              className="secondary"
              disabled={busy || !pw}
              onClick={() =>
                run(async () => {
                  const r = await admin.importBackup(pw);
                  if (!r.ok) return { tone: 'error', text: r.error };
                  if (r.canceled) return null;
                  setPw('');
                  setPw2('');
                  return { tone: 'ok', text: 'Đã nhận file quản trị và đăng nhập.' };
                })
              }
            >
              Nhận file quản trị đã sao lưu
            </button>
          </div>
        </form>
        <p className="muted small">
          Nhận file sao lưu: nhập mật khẩu của file đó vào ô đầu rồi bấm Nhận file. Nhận được cả file quản trị của AI Studio PCGX để dùng chung một tài khoản quản trị cho hai
          ứng dụng (khóa của hai ứng dụng vẫn khác nhau).
        </p>
        <NoteLine note={note} />
      </div>
    );
  }

  if (!st.loggedIn) {
    return (
      <div className="card narrow" data-testid="quan-tri-khoa">
        <h3>Quản trị khóa bản quyền</h3>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              const r = await admin.login(pw);
              if (!r.ok) return { tone: 'error', text: r.error };
              setPw('');
              return null;
            });
          }}
        >
          <label>
            Mật khẩu quản trị
            <input id="admin-login-pw" type="password" value={pw} autoComplete="current-password" onChange={(e) => setPw(e.target.value)} />
          </label>
          <div>
            <button type="submit" className="primary" disabled={busy || !pw}>
              Đăng nhập quản trị
            </button>
          </div>
        </form>
        <NoteLine note={note} />
      </div>
    );
  }

  const active = st.issued.filter((k) => !k.thu_hoi).length;
  return (
    <div className="card" data-testid="quan-tri-khoa" style={{ maxWidth: 760 }}>
      <div className="row between wrap" style={{ margin: 0 }}>
        <h3 style={{ margin: 0 }}>Quản trị khóa bản quyền</h3>
        <div className="row wrap" style={{ margin: 0 }}>
          <button
            type="button"
            className="secondary"
            onClick={() =>
              run(async () => {
                const r = await admin.exportBackup();
                if (!r.ok) return { tone: 'error', text: r.error };
                return r.canceled ? null : { tone: 'ok', text: 'Đã lưu file sao lưu. File vẫn cần mật khẩu mới dùng được.' };
              })
            }
          >
            Sao lưu file quản trị
          </button>
          <button type="button" className="secondary" onClick={() => setChanging((v) => !v)}>
            Đổi mật khẩu
          </button>
          <button type="button" className="secondary" onClick={() => run(async () => (await admin.logout(), null))}>
            Đăng xuất quản trị
          </button>
        </div>
      </div>

      {changing && (
        <form
          className="card inset stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (pw2 !== confirmValue(e)) return setNote({ tone: 'error', text: 'Hai lần nhập mật khẩu mới chưa khớp.' });
            run(async () => {
              const r = await admin.changePassword(pw, pw2);
              if (!r.ok) return { tone: 'error', text: r.error };
              setPw('');
              setPw2('');
              setChanging(false);
              return { tone: 'ok', text: 'Đã đổi mật khẩu quản trị. Khóa đã cấp vẫn dùng được. File sao lưu cũ vẫn mở bằng mật khẩu cũ, anh sao lưu lại.' };
            });
          }}
        >
          <label>
            Mật khẩu hiện tại
            <input type="password" value={pw} autoComplete="current-password" onChange={(e) => setPw(e.target.value)} />
          </label>
          <label>
            Mật khẩu mới (ít nhất {ADMIN_PASSWORD_MIN} ký tự)
            <input type="password" value={pw2} autoComplete="new-password" onChange={(e) => setPw2(e.target.value)} />
          </label>
          <label>
            Nhập lại mật khẩu mới
            <input name="confirm" type="password" autoComplete="new-password" />
          </label>
          <div>
            <button type="submit" className="primary" disabled={busy || !pw || pw2.length < ADMIN_PASSWORD_MIN}>
              Lưu mật khẩu mới
            </button>
          </div>
        </form>
      )}

      <div className="card tint" style={{ marginTop: 14 }}>
        <b>Khóa công khai của tài khoản này</b>
        <code style={{ display: 'block', wordBreak: 'break-all', fontSize: 12.5, margin: '6px 0' }} data-testid="khoa-cong-khai">
          {st.publicKey}
        </code>
        <p className="small" style={{ margin: '0 0 8px' }}>
          {st.embedded
            ? 'Bản ứng dụng này đã có khóa công khai này, khóa anh cấp dùng được ngay.'
            : 'Bản ứng dụng này chưa có khóa công khai này. Khóa anh cấp chỉ dùng được ở bản dựng có khóa công khai. Khóa công khai không phải bí mật, chép gửi người dựng ứng dụng được.'}
        </p>
        <button type="button" className="secondary" onClick={() => copyText(st.publicKey).then(setCopied)}>
          {copied ? 'Đã chép' : 'Chép khóa công khai'}
        </button>
      </div>

      <h3 style={{ marginTop: 18 }}>Cấp khóa mới</h3>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            const r = await admin.issue({ ten, han, ghi_chu: ghiChu });
            if (!r.ok) return { tone: 'error', text: r.error };
            setTen('');
            setHan('');
            setGhiChu('');
            return { tone: 'ok', text: `Đã cấp khóa cho ${r.key.ten}. Bấm Chép khóa ở danh sách bên dưới để gửi họ.` };
          });
        }}
      >
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12 }}>
          <label>
            Tên người dùng
            <input id="issue-name" value={ten} maxLength={LICENSE_NAME_MAX} placeholder="Ví dụ: Nguyễn Văn A" onChange={(e) => setTen(e.target.value)} />
          </label>
          <label>
            Hết hạn (để trống là không hết hạn)
            <input id="issue-exp" type="date" value={han} onChange={(e) => setHan(e.target.value)} />
          </label>
          <label>
            Ghi chú (chỉ anh thấy)
            <input id="issue-note" value={ghiChu} maxLength={200} onChange={(e) => setGhiChu(e.target.value)} />
          </label>
        </div>
        <div>
          <button type="submit" className="primary" disabled={busy || !ten.trim()}>
            Tạo khóa
          </button>
        </div>
      </form>
      <div style={{ marginTop: 8 }}>
        <NoteLine note={note} />
      </div>

      <h3 style={{ marginTop: 18 }}>
        Khóa đã cấp ({st.issued.length}, còn dùng {active})
      </h3>
      <p className="muted small" style={{ marginTop: 0 }}>
        Thu hồi ở đây là ghi lại trên máy anh. Khóa bị thu hồi chỉ ngừng chạy từ bản ứng dụng dựng sau đó, vì ứng dụng không gọi máy chủ để kiểm khóa.
      </p>
      {st.issued.some((k) => k.thu_hoi) && (
        <button
          type="button"
          className="secondary"
          onClick={() => {
            const ids = st.issued.filter((k) => k.thu_hoi).map((k) => k.id);
            copyText(ids.join(', '));
            setNote({ tone: 'info', text: `Đã chép ${ids.length} mã khóa đã thu hồi để đưa vào bản dựng sau.` });
          }}
        >
          Chép mã các khóa đã thu hồi
        </button>
      )}
      {st.issued.length > 0 ? (
        <ul style={{ listStyle: 'none', padding: 0, margin: '8px 0 0' }}>
          {st.issued.map((k) => (
            <IssuedRow key={k.id} k={k} onChanged={refresh} />
          ))}
        </ul>
      ) : (
        <p className="muted small">Chưa cấp khóa nào.</p>
      )}
    </div>
  );
}

function confirmValue(e: React.FormEvent): string {
  const el = (e.currentTarget as HTMLFormElement).elements.namedItem('confirm') as HTMLInputElement | null;
  return el?.value ?? '';
}
