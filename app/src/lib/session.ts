import { Api, type MeResponse } from './api';
import { createMockWeb, CORPUS, type SearchFn } from '@qdv/core';
import { makeFetchPage } from './platform';

export interface Session {
  demo: boolean;
  api: Api | null;
  me: MeResponse | null;
}

const KEY = 'qdv.session.v1';
const SERVER_KEY = 'qdv.server.v1';

export const defaultServer = (): string =>
  localStorage.getItem(SERVER_KEY) || (import.meta.env.VITE_API_URL as string | undefined) || '';

export function saveServer(url: string) {
  localStorage.setItem(SERVER_KEY, url.trim().replace(/\/+$/, ''));
}

export function storeSession(api: Api) {
  localStorage.setItem(KEY, JSON.stringify({ baseUrl: api.baseUrl, token: api.token }));
}

export function clearSession() {
  localStorage.removeItem(KEY);
}

export async function restoreSession(): Promise<Session | null> {
  const raw = localStorage.getItem(KEY);
  if (!raw) return null;
  try {
    const { baseUrl, token } = JSON.parse(raw) as { baseUrl: string; token: string };
    const api = new Api(baseUrl, token);
    const me = await api.me();
    return { demo: false, api, me };
  } catch {
    clearSession();
    return null;
  }
}

export function demoSession(): Session {
  return { demo: true, api: null, me: null };
}

/** Hàm tìm kiếm và tải trang theo phiên: thật (qua máy chủ) hoặc giả lập (dùng thử). */
export function scanBackends(session: Session, mode: string, scanId: string): { search: SearchFn; fetchPage: ReturnType<typeof makeFetchPage> } {
  if (session.demo || !session.api) {
    const web = createMockWeb(CORPUS);
    const slow: SearchFn = async (engine, queries) => {
      await new Promise((r) => setTimeout(r, 250));
      return web.search(engine, queries);
    };
    return { search: slow, fetchPage: web.fetchPage };
  }
  const api = session.api;
  return {
    search: async (engine, queries, signal) => (await api.search(engine, queries, mode, scanId, signal)).results,
    fetchPage: makeFetchPage(api),
  };
}
