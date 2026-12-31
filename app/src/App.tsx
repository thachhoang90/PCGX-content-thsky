import { useEffect, useState, type ReactNode } from 'react';
import type { ScanReport } from '@qdv/core';
import { Login } from './screens/Login';
import { ScanScreen } from './screens/Scan';
import { ResultScreen } from './screens/Result';
import { HistoryScreen } from './screens/History';
import { SettingsScreen } from './screens/Settings';
import { AdminScreen } from './screens/Admin';
import { AiScreen } from './screens/Ai';
import { LibraryScreen } from './screens/Library';
import { clearSession, restoreSession, type Session } from './lib/session';
import { appVersion, isDesktop } from './lib/platform';
import { history, type HistoryItem } from './lib/history';
import { Icon, Logo, TopBar } from './components/ui';
import { LicenseGate } from './components/LicenseGate';

export type Tab = 'scan' | 'result' | 'ai' | 'library' | 'history' | 'admin' | 'settings';

const TITLES: Partial<Record<Tab, [string, string]>> = {
  library: ['Kho tài liệu nội bộ', 'Đối chiếu thêm với tài liệu của đơn vị, hoàn toàn trên máy'],
  history: ['Báo cáo đã quét', 'Lưu trên máy này, không gửi lên máy chủ'],
  admin: ['Quản trị máy chủ', 'Tài khoản trên máy chủ, hạn mức, nhật ký dùng, khóa API'],
  settings: ['Cài đặt', ''],
};

export function App() {
  return (
    <LicenseGate>
      <MainApp />
    </LicenseGate>
  );
}

function MainApp() {
  const [session, setSession] = useState<Session | null>(null);
  const [booting, setBooting] = useState(true);
  const [tab, setTab] = useState<Tab>('scan');
  const [current, setCurrent] = useState<HistoryItem | null>(null);
  const [more, setMore] = useState(false);

  useEffect(() => {
    restoreSession().then((s) => {
      setSession(s);
      setBooting(false);
    });
  }, []);

  const refreshMe = async () => {
    if (session?.api) {
      const me = await session.api.me();
      setSession((s) => (s ? { ...s, me } : s));
    }
  };

  if (booting) return <div className="center muted">Đang mở…</div>;
  if (!session) return <Login onLogin={setSession} />;

  const isAdmin = session.me?.user.role === 'admin';
  const logout = () => {
    clearSession();
    setSession(null);
    setCurrent(null);
    setTab('scan');
  };
  const go = (t: Tab) => {
    setTab(t);
    setMore(false);
  };

  const onScanned = async (report: ScanReport, name: string, open = true) => {
    const item: HistoryItem = {
      id: crypto.randomUUID(),
      name,
      createdAt: report.createdAt,
      percent: report.percent,
      mode: report.mode,
      sources: report.sources.length,
      words: (report.text.match(/[\p{L}\p{M}\p{N}]+/gu) || []).length,
      report,
      ignored: [],
    };
    await history.save(item);
    if (open) {
      setCurrent(item);
      setTab('result');
    }
    refreshMe().catch(() => undefined);
    return item;
  };

  const openItem = async (id: string) => {
    const it = await history.get(id);
    if (it) {
      setCurrent(it);
      go('result');
    }
  };

  const nav: Array<['sec', string] | [Tab, string, string, boolean]> = [
    ['sec', 'Công việc'],
    ['scan', 'scan', 'Quét mới', true],
    ['history', 'report', 'Báo cáo đã quét', true],
    ['ai', 'cpu', 'Phát hiện AI', true],
    ['library', 'books', 'Kho nội bộ', true],
    ['sec', 'Hệ thống'],
    ['admin', 'shield', 'Quản trị máy chủ', isAdmin],
    ['settings', 'gear', 'Cài đặt', true],
  ];
  const activeTab = tab === 'result' ? 'history' : tab;

  const me = session.me;
  const quota = me?.user.monthlyQuota ?? null;
  const used = me?.usage.used ?? 0;
  const who = session.demo ? 'Chế độ dùng thử' : session.direct ? 'Dùng khóa riêng' : me?.user.displayName || me?.user.username || '';
  const role = session.demo ? 'Dữ liệu mẫu, không tốn tiền' : session.direct ? 'Không qua máy chủ' : isAdmin ? 'Quản trị' : 'Người dùng';
  const initials = (who.match(/\p{L}+/gu) || ['?']).slice(-2).map((w) => w[0].toUpperCase()).join('');

  let page: ReactNode;
  if (tab === 'scan') page = <ScanScreen session={session} onDone={onScanned} onOpen={openItem} />;
  else if (tab === 'result' && current)
    page = (
      <ResultScreen
        item={current}
        session={session}
        onChange={async (it) => {
          setCurrent(it);
          await history.save(it);
        }}
        onRescan={() => go('scan')}
      />
    );
  else if (tab === 'ai') page = <AiScreen session={session} />;
  else {
    const [title, sub] = TITLES[tab] ?? ['', ''];
    page = (
      <>
        <TopBar title={title} sub={sub || undefined} />
        <div className="content">
          {tab === 'library' && <LibraryScreen />}
          {tab === 'history' && <HistoryScreen onOpen={openItem} />}
          {tab === 'admin' && isAdmin && session.api && <AdminScreen api={session.api} me={session.me!} />}
          {tab === 'settings' && <SettingsScreen session={session} onLogout={logout} onSession={setSession} />}
        </div>
      </>
    );
  }

  return (
    <div className="layout">
      <aside className="side">
        <div className="brand">
          <Logo />
          <div>
            <b>Content Checker PCGX</b>
            <small>
              {isDesktop ? 'Bản Windows' : 'Bản web'} {appVersion}
            </small>
          </div>
        </div>
        <nav>
          {nav.map((n, i) =>
            n[0] === 'sec' ? (
              <div className="sec" key={i}>
                {n[1]}
              </div>
            ) : n[3] ? (
              <button key={n[0]} className={activeTab === n[0] ? 'active' : ''} onClick={() => go(n[0] as Tab)}>
                <Icon name={n[1]} />
                {n[2]}
              </button>
            ) : null,
          )}
        </nav>
        {me && !session.demo && (
          <div className="quota">
            <div>Hạn mức tháng {Number(me.usage.month.slice(5))}</div>
            <div className="meter">
              <i className={quota && used / quota >= 0.8 ? 'hot' : ''} style={{ width: quota ? `${Math.min(100, (100 * used) / quota)}%` : '100%' }} />
            </div>
            <div>
              <b>{used.toLocaleString('vi-VN')}</b> {quota ? `/ ${quota.toLocaleString('vi-VN')} lượt đã dùng` : 'lượt, không giới hạn'}
            </div>
          </div>
        )}
        <div className="who" style={session.demo || !me ? { marginTop: 'auto' } : undefined}>
          <span className="avatar">{initials}</span>
          <div className="grow">
            {who}
            <small>{role}</small>
          </div>
          <button className="icon-btn" onClick={logout} title={session.demo || session.direct ? 'Thoát' : 'Đăng xuất'} aria-label="Đăng xuất">
            <Icon name="logout" />
          </button>
        </div>
      </aside>
      <main className="main">{page}</main>
      <nav className="mobile-nav">
        {(
          [
            ['scan', 'scan', 'Quét'],
            ['history', 'report', 'Báo cáo'],
            ['ai', 'cpu', 'AI'],
            ['library', 'books', 'Kho'],
          ] as Array<[Tab, string, string]>
        ).map(([t, ic, label]) => (
          <button key={t} className={activeTab === t ? 'active' : ''} onClick={() => go(t)}>
            <Icon name={ic} size={21} />
            {label}
          </button>
        ))}
        <button className={activeTab === 'admin' || activeTab === 'settings' ? 'active' : ''} onClick={() => setMore(!more)}>
          <Icon name="dots" size={21} />
          Thêm
        </button>
      </nav>
      {more && (
        <div className="more-menu">
          {isAdmin && (
            <button onClick={() => go('admin')}>
              <Icon name="shield" /> Quản trị máy chủ
            </button>
          )}
          <button onClick={() => go('settings')}>
            <Icon name="gear" /> Cài đặt
          </button>
          <button onClick={logout}>
            <Icon name="logout" /> {session.demo || session.direct ? 'Thoát' : 'Đăng xuất'}
          </button>
        </div>
      )}
    </div>
  );
}
