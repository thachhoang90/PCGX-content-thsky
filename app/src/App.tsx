import { useEffect, useState } from 'react';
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

type Tab = 'scan' | 'result' | 'ai' | 'library' | 'history' | 'admin' | 'settings';

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [booting, setBooting] = useState(true);
  const [tab, setTab] = useState<Tab>('scan');
  const [current, setCurrent] = useState<HistoryItem | null>(null);

  useEffect(() => {
    restoreSession().then((s) => {
      setSession(s);
      setBooting(false);
    });
  }, []);

  const refreshMe = async () => {
    if (session?.api) setSession({ ...session, me: await session.api.me() });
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

  const onScanned = async (report: ScanReport, name: string) => {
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
    setCurrent(item);
    setTab('result');
    refreshMe().catch(() => undefined);
  };

  const nav: Array<[Tab, string, boolean]> = [
    ['scan', 'Quét đạo văn', true],
    ['result', 'Kết quả', !!current],
    ['ai', 'Phát hiện AI', true],
    ['library', 'Kho tài liệu', true],
    ['history', 'Lịch sử', true],
    ['admin', 'Quản trị', isAdmin],
    ['settings', 'Cài đặt', true],
  ];

  return (
    <div className="layout">
      <aside className="side">
        <div className="brand">
          Quét đạo văn
          <small>{isDesktop ? 'Bản Windows' : 'Bản web'} {appVersion}</small>
        </div>
        <nav>
          {nav
            .filter(([, , show]) => show)
            .map(([id, label]) => (
              <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
                {label}
              </button>
            ))}
        </nav>
        <div className="who">
          {session.demo ? (
            <span>Chế độ dùng thử</span>
          ) : session.direct ? (
            <span>
              Dùng khóa riêng
              <br />
              <small>Không qua máy chủ</small>
            </span>
          ) : (
            <span>
              {session.me?.user.displayName || session.me?.user.username}
              <br />
              <small>{session.me?.user.role === 'admin' ? 'Quản trị' : 'Người dùng'}</small>
            </span>
          )}
          <button className="link" onClick={logout}>
            {session.demo || session.direct ? 'Thoát' : 'Đăng xuất'}
          </button>
        </div>
      </aside>
      <main className="main">
        {tab === 'scan' && <ScanScreen session={session} onDone={onScanned} />}
        {tab === 'result' && current && (
          <ResultScreen
            item={current}
            onChange={async (it) => {
              setCurrent(it);
              await history.save(it);
            }}
          />
        )}
        {tab === 'ai' && <AiScreen session={session} />}
        {tab === 'library' && <LibraryScreen />}
        {tab === 'history' && (
          <HistoryScreen
            onOpen={async (id) => {
              const it = await history.get(id);
              if (it) {
                setCurrent(it);
                setTab('result');
              }
            }}
          />
        )}
        {tab === 'admin' && isAdmin && session.api && <AdminScreen api={session.api} me={session.me!} />}
        {tab === 'settings' && <SettingsScreen session={session} onLogout={logout} onSession={setSession} />}
      </main>
    </div>
  );
}
