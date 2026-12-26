-- Cơ sở dữ liệu D1 của máy chủ quét đạo văn.
-- Không lưu nội dung tài liệu hay báo cáo: chỉ tài khoản, nhật ký dùng, bộ nhớ đệm kết quả tìm kiếm.

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL CHECK (role IN ('admin', 'user')),
  pass_hash TEXT NOT NULL,
  pass_salt TEXT NOT NULL,
  pass_iter INTEGER NOT NULL,
  -- NULL = không giới hạn
  monthly_quota INTEGER,
  allowed_modes TEXT NOT NULL DEFAULT 'fast,standard,deep',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'locked')),
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER,
  -- tăng lên khi đổi mật khẩu hoặc khóa tài khoản để hủy mọi phiên đăng nhập cũ
  token_version INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_login_at INTEGER
);

CREATE TABLE IF NOT EXISTS usage (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  ts INTEGER NOT NULL,
  month TEXT NOT NULL,
  kind TEXT NOT NULL,            -- search | llm | fetch
  engine TEXT,                   -- google | bing | model
  scan_id TEXT,
  billed INTEGER NOT NULL DEFAULT 0,   -- số lượt tính tiền
  cached INTEGER NOT NULL DEFAULT 0,   -- số lượt lấy từ bộ nhớ đệm
  tokens INTEGER NOT NULL DEFAULT 0,
  cost_usd REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS usage_user_month ON usage (user_id, month);
CREATE INDEX IF NOT EXISTS usage_month ON usage (month);

CREATE TABLE IF NOT EXISTS search_cache (
  key TEXT PRIMARY KEY,
  engine TEXT NOT NULL,
  results TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS search_cache_created ON search_cache (created_at);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
