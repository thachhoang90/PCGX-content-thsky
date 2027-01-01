/** Gọi máy chủ: bản PHP trên hosting (StableHost) hoặc bản Cloudflare Worker, cùng giao tiếp. */
import type { Engine, SearchHit } from '@qdv/core';

export interface PublicUser {
  id: number;
  username: string;
  displayName: string;
  role: 'admin' | 'user';
  monthlyQuota: number | null;
  allowedModes: string[];
  status: 'active' | 'locked';
  createdAt: number;
  lastLoginAt: number | null;
  usedThisMonth?: number;
}

export interface MeResponse {
  user: PublicUser;
  usage: { month: string; used: number; remaining: number | null };
  exclusions: string[];
  /** brave: Brave Search API, nguồn dự phòng khi Serper không có khóa, hết lượt hoặc lỗi (từ 1.0.6) */
  providers: { mock: boolean; google: boolean; bing: boolean; brave?: boolean };
  llm: { configured: boolean; confirm: boolean; ocr: boolean; query?: boolean };
  serverVersion: string;
}

export type KeyName =
  | 'serper_key'
  | 'brave_key'
  | 'dataforseo_login'
  | 'dataforseo_password'
  | 'kingofapi_key'
  | 'kingofapi_base'
  | 'model_confirm'
  | 'model_ocr'
  | 'model_query';

export interface KeysInfo {
  providers: MeResponse['providers'];
  llm: MeResponse['llm'];
  /** Chỉ máy chủ PHP trả về: tên model và địa chỉ KingOfAPI (không phải khóa bí mật) */
  models?: Partial<Record<KeyName, string>>;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
    // QuotaError: hết hạn mức của tài khoản trong ứng dụng. ProviderError: dịch vụ tìm kiếm chưa có khóa, hết lượt hoặc lỗi,
    // bộ quét sẽ chuyển sang nguồn dự phòng nếu có.
    this.name = code === 'quota_exceeded' ? 'QuotaError' : code === 'provider_error' ? 'ProviderError' : 'ApiError';
  }
}

export class Api {
  constructor(
    public baseUrl: string,
    public token: string | null = null,
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  async call<T>(path: string, init: RequestInit = {}): Promise<T> {
    let res: Response;
    try {
      res = await fetch(this.baseUrl + path, {
        ...init,
        headers: {
          ...(init.body ? { 'Content-Type': 'application/json' } : {}),
          // Gửi thêm X-QDV-Token vì một số hosting chia sẻ bỏ tiêu đề Authorization
          ...(this.token ? { Authorization: `Bearer ${this.token}`, 'X-QDV-Token': this.token } : {}),
          ...(init.headers || {}),
        },
      });
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e;
      throw new ApiError(0, 'network', 'Không kết nối được máy chủ. Kiểm tra mạng và địa chỉ máy chủ trong Cài đặt.');
    }
    if (!res.ok) {
      let data: { error?: string; message?: string } = {};
      try {
        data = await res.json();
      } catch {
        /* bỏ qua */
      }
      throw new ApiError(res.status, data.error || 'http_' + res.status, data.message || `Máy chủ trả lỗi ${res.status}`);
    }
    return (await res.json()) as T;
  }

  health() {
    return this.call<{ ok: boolean; version: string; providers: MeResponse['providers'] }>('/health');
  }
  login(username: string, password: string) {
    return this.call<{ token: string; user: PublicUser }>('/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) });
  }
  me() {
    return this.call<MeResponse>('/me');
  }
  changePassword(oldPassword: string, newPassword: string) {
    return this.call<{ ok: true }>('/auth/password', { method: 'POST', body: JSON.stringify({ oldPassword, newPassword }) });
  }
  search(engine: Engine, queries: string[], mode: string, scanId: string, signal?: AbortSignal) {
    return this.call<{ results: SearchHit[][]; billed: number; cached: number; failed: number }>('/search', {
      method: 'POST',
      body: JSON.stringify({ engine, queries, mode, scanId }),
      signal,
    });
  }
  async fetchRaw(url: string, signal?: AbortSignal): Promise<{ bytes: Uint8Array; contentType: string; finalUrl: string } | null> {
    const res = await fetch(this.baseUrl + '/fetch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.token}`, 'X-QDV-Token': this.token || '' },
      body: JSON.stringify({ url }),
      signal,
    });
    if (!res.ok) return null;
    return {
      bytes: new Uint8Array(await res.arrayBuffer()),
      contentType: res.headers.get('content-type') || '',
      finalUrl: res.headers.get('x-final-url') || url,
    };
  }
  confirmParaphrase(pairs: Array<{ a: string; b: string }>, scanId: string, signal?: AbortSignal) {
    return this.call<{ same: boolean[] }>('/llm/confirm', { method: 'POST', body: JSON.stringify({ pairs, scanId }), signal });
  }
  ocr(image: string) {
    return this.call<{ text: string }>('/llm/ocr', { method: 'POST', body: JSON.stringify({ image }) });
  }
  pickQueries(sentences: string[], scanId: string, signal?: AbortSignal) {
    return this.call<{ picks: Array<string | null> }>('/llm/queries', { method: 'POST', body: JSON.stringify({ sentences, scanId }), signal });
  }
  styleReview(text: string) {
    return this.call<{ review: string }>('/llm/style', { method: 'POST', body: JSON.stringify({ text }) });
  }
  // quản trị
  keysInfo() {
    return this.call<KeysInfo>('/admin/keys');
  }
  putKeys(keys: Partial<Record<KeyName, string>>) {
    return this.call<KeysInfo>('/admin/keys', { method: 'PUT', body: JSON.stringify(keys) });
  }
  models() {
    return this.call<{ models: string[] }>('/admin/models');
  }
  listUsers() {
    return this.call<{ users: PublicUser[] }>('/admin/users');
  }
  createUser(u: { username: string; password: string; displayName: string; role: string; monthlyQuota: number | null; allowedModes: string[] }) {
    return this.call<{ user: PublicUser }>('/admin/users', { method: 'POST', body: JSON.stringify(u) });
  }
  updateUser(id: number, patch: Record<string, unknown>) {
    return this.call<{ user: PublicUser }>(`/admin/users/${id}`, { method: 'PATCH', body: JSON.stringify(patch) });
  }
  usage(month: string) {
    return this.call<{
      month: string;
      summary: Array<{ user_id: number; username: string; engine: string; billed: number; cached: number; cost: number; scans: number }>;
      recent: Array<{ ts: number; username: string; kind: string; engine: string; scan_id: string; billed: number; cached: number; cost_usd: number }>;
    }>(`/admin/usage?month=${encodeURIComponent(month)}`);
  }
  getExclusions() {
    return this.call<{ exclusions: string[] }>('/admin/exclusions');
  }
  putExclusions(exclusions: string[]) {
    return this.call<{ exclusions: string[] }>('/admin/exclusions', { method: 'PUT', body: JSON.stringify({ exclusions }) });
  }
}
