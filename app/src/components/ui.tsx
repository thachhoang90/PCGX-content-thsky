/** Thành phần giao diện dùng chung: biểu tượng, logo, thông báo nhỏ, hộp xác nhận. */
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';

const P: Record<string, string> = {
  scan: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  report: '<path d="M6 3.5h8l4 4v13H6z"/><path d="M14 3.5v4h4M9 12h6M9 15.5h6M9 8.5h2"/>',
  cpu: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2.5v3M15 2.5v3M9 18.5v3M15 18.5v3M2.5 9h3M2.5 15h3M18.5 9h3M18.5 15h3"/>',
  books: '<path d="M5 4h4v16H5zM10 4h4v16h-4z"/><path d="m15.5 5 3.8-1 2.2 15.6-3.8 1z"/>',
  shield: '<path d="M12 3 4.5 6v5.5c0 4.6 3.2 8 7.5 9.5 4.3-1.5 7.5-4.9 7.5-9.5V6z"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.5 3.5 5.5 3.5 8.5s-1 6-3.5 8.5c-2.5-2.5-3.5-5.5-3.5-8.5s1-6 3.5-8.5z"/>',
  upload: '<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5"/><path d="M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15"/>',
  download: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5"/><path d="M4 18.5h16"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  alert: '<path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4.5M12 17v.3"/>',
  logout: '<path d="M14 4h4.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H14M10 16l-4-4 4-4M6 12h10"/>',
  left: '<path d="M15 5l-7 7 7 7"/>',
  right: '<path d="M9 5l7 7-7 7"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  columns: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M12 4.5v15"/>',
  eyeoff: '<path d="M3 3l18 18M10.6 6.1A9.6 9.6 0 0 1 12 6c6 0 9.5 6 9.5 6a16 16 0 0 1-3 3.6M6.6 6.6C3.9 8.4 2.5 12 2.5 12S6 18 12 18a9 9 0 0 0 4-1"/>',
  file: '<path d="M6 3.5h8l4 4v13H6z"/><path d="M14 3.5v4h4"/>',
  text: '<path d="M5 6h14M5 10h14M5 14h10M5 18h7"/>',
  dots: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>',
  key: '<circle cx="8" cy="14" r="4"/><path d="m11 11 8.5-8.5M16 6l2.5 2.5M14 8l2 2"/>',
  play: '<path d="M7 4.5v15l12-7.5z"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="1.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.5-4.5L4 8M4 13a8 8 0 0 0 14.5 4.5L20 16"/><path d="M4 3.5V8h4.5M20 20.5V16h-4.5"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
};

export function Icon({ name, size = 19, className = '' }: { name: keyof typeof P | string; size?: number; className?: string }) {
  return (
    <svg
      className={'icon ' + className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: P[name] ?? '' }}
    />
  );
}

/** Logo: tài liệu với kính lúp, nền xanh mòng két. */
export function Logo({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
      <defs>
        <linearGradient id="qdvg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#14a6bb" />
          <stop offset="1" stopColor="#0e7490" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="10" fill="url(#qdvg)" />
      <rect x="9" y="8" width="16" height="21" rx="2.5" fill="#fff" opacity=".95" />
      <rect x="12" y="12.5" width="10" height="2" rx="1" fill="#0e7490" />
      <rect x="12" y="16.5" width="7" height="2" rx="1" fill="#e8590c" />
      <rect x="12" y="20.5" width="9" height="2" rx="1" fill="#0e7490" opacity=".5" />
      <circle cx="25" cy="24" r="6.2" fill="#0c3443" stroke="#fff" strokeWidth="2.4" />
      <path d="m29.5 28.5 4 4" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

type ToastKind = 'ok' | 'error' | 'info';
interface ConfirmOpts {
  title: string;
  body?: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
}
interface UiApi {
  toast: (text: string, kind?: ToastKind) => void;
  confirm: (o: ConfirmOpts) => Promise<boolean>;
}

const UiCtx = createContext<UiApi>({ toast: () => undefined, confirm: async () => false });
export const useUi = () => useContext(UiCtx);

export function UiProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Array<{ id: number; text: string; kind: ToastKind }>>([]);
  const [dialog, setDialog] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null);
  const seq = useRef(0);

  const toast = useCallback((text: string, kind: ToastKind = 'ok') => {
    const id = ++seq.current;
    setToasts((t) => [...t, { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3800);
  }, []);
  const confirm = useCallback((o: ConfirmOpts) => new Promise<boolean>((resolve) => setDialog({ ...o, resolve })), []);
  const close = (v: boolean) => {
    dialog?.resolve(v);
    setDialog(null);
  };

  return (
    <UiCtx.Provider value={{ toast, confirm }}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={'toast ' + t.kind}>
            <Icon name={t.kind === 'error' ? 'alert' : 'check'} size={17} />
            {t.text}
          </div>
        ))}
      </div>
      {dialog && (
        <div className="modal-bg" onClick={() => close(false)} onKeyDown={(e) => e.key === 'Escape' && close(false)}>
          <div className="modal" role="dialog" aria-modal="true" aria-label={dialog.title} onClick={(e) => e.stopPropagation()}>
            <h3>{dialog.title}</h3>
            {dialog.body && <div className="muted">{dialog.body}</div>}
            <div className="row end">
              <button className="secondary" onClick={() => close(false)}>
                Hủy
              </button>
              <button className={dialog.danger ? 'danger-btn' : 'primary'} autoFocus onClick={() => close(true)}>
                {dialog.confirmLabel ?? 'Đồng ý'}
              </button>
            </div>
          </div>
        </div>
      )}
    </UiCtx.Provider>
  );
}

/** Thanh tiêu đề của mỗi màn. */
export function TopBar({ title, sub, children }: { title: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="topbar">
      <div className="tb-title">
        <h1>{title}</h1>
        {sub && <div className="crumb">{sub}</div>}
      </div>
      {children && <div className="tb-actions">{children}</div>}
    </div>
  );
}

/** Vòng tỷ lệ chia màu. parts: [phần trăm, màu]. */
export function Gauge({ value, parts, label, size = 128 }: { value: number; parts: Array<[number, string]>; label: string; size?: number }) {
  let acc = 0;
  const stops = parts
    .filter(([p]) => p > 0)
    .map(([p, c]) => {
      const a = acc;
      acc += p;
      return `${c} ${a}% ${acc}%`;
    });
  const bg = `conic-gradient(${[...stops, `var(--track) ${acc}% 100%`].join(',')})`;
  return (
    <div className="gauge" style={{ width: size, height: size, background: bg }} role="img" aria-label={`${value}% ${label}`}>
      <div style={{ width: size * 0.78, height: size * 0.78 }}>
        <b style={{ fontSize: size * 0.23 }}>{fmtPct(value)}%</b>
        <small>{label}</small>
      </div>
    </div>
  );
}

export const fmtPct = (x: number) => (Math.round(x * 10) / 10).toLocaleString('vi-VN');

/** Ô chọn tháng tiếng Việt (thay ô month của trình duyệt hiện tiếng Anh). */
export function MonthPicker({ value, onChange, months = 12 }: { value: string; onChange: (v: string) => void; months?: number }) {
  const now = new Date();
  const opts: string[] = [];
  for (let i = 0; i < months; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    opts.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  if (!opts.includes(value)) opts.push(value);
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Chọn tháng">
      {opts.map((m) => (
        <option key={m} value={m}>
          Tháng {Number(m.slice(5))}/{m.slice(0, 4)}
        </option>
      ))}
    </select>
  );
}

export const thisMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
