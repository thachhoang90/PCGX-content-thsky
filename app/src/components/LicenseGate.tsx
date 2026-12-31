/** Bản 1.0.2: màn nhập khóa khi bản dựng bắt nhập khóa mà máy chưa có khóa hợp lệ. */
import { useState, type ReactNode } from 'react';
import { LICENSE_STATE_TEXT } from '@qdv/core';
import { appVersion, isDesktop } from '../lib/platform';
import { ActivateForm, AdminKeyCard, useLicense } from './LicenseCards';
import { Logo } from './ui';

export function LicenseGate({ children }: { children: ReactNode }) {
  const { status, refresh } = useLicense();
  const [admin, setAdmin] = useState(false);
  if (!status) return <div className="center muted">Đang mở…</div>;
  if (!status.required || status.state === 'hop_le') return <>{children}</>;
  return (
    <div className="center" style={{ alignItems: 'start', overflowY: 'auto' }}>
      <section className="stack" style={{ width: 620, maxWidth: '100%', padding: '48px 0' }} data-testid="man-kich-hoat">
        <div className="row">
          <Logo size={40} />
          <div>
            <h2 style={{ margin: 0 }}>Content Checker PCGX</h2>
            <div className="muted small">Phiên bản {appVersion}, by thsky</div>
          </div>
        </div>
        <p style={{ margin: 0 }}>Anh nhập khóa bản quyền do quản trị cấp để dùng ứng dụng. Khóa không gắn với máy, dùng được trên máy khác.</p>
        {status.state !== 'chua_co' && <div className="error">{LICENSE_STATE_TEXT[status.state]}.</div>}
        <div className="card">
          <ActivateForm onDone={refresh} />
        </div>
        {isDesktop && (
          <>
            <button type="button" className="link" style={{ alignSelf: 'flex-start' }} onClick={() => setAdmin((v) => !v)}>
              {admin ? 'Ẩn mục quản trị' : 'Tôi là quản trị, cần cấp khóa'}
            </button>
            {admin && <AdminKeyCard />}
          </>
        )}
      </section>
    </div>
  );
}
