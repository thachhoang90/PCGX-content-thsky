<?php
/** Bảng dữ liệu. Không lưu nội dung tài liệu hay báo cáo: chỉ tài khoản, nhật ký dùng, bộ nhớ đệm tìm kiếm. */

function schema_statements(bool $sqlite): array
{
    if ($sqlite) {
        return [
            "CREATE TABLE IF NOT EXISTS users (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              username TEXT NOT NULL UNIQUE COLLATE NOCASE,
              display_name TEXT NOT NULL DEFAULT '',
              role TEXT NOT NULL,
              pass_hash TEXT NOT NULL, pass_salt TEXT NOT NULL, pass_iter INTEGER NOT NULL,
              monthly_quota INTEGER,
              allowed_modes TEXT NOT NULL DEFAULT 'fast,standard,deep',
              status TEXT NOT NULL DEFAULT 'active',
              failed_attempts INTEGER NOT NULL DEFAULT 0,
              locked_until INTEGER,
              token_version INTEGER NOT NULL DEFAULT 0,
              created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, last_login_at INTEGER)",
            "CREATE TABLE IF NOT EXISTS usage_log (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              user_id INTEGER NOT NULL, ts INTEGER NOT NULL, month TEXT NOT NULL,
              kind TEXT NOT NULL, engine TEXT, scan_id TEXT,
              billed INTEGER NOT NULL DEFAULT 0, cached INTEGER NOT NULL DEFAULT 0,
              tokens INTEGER NOT NULL DEFAULT 0, cost_usd REAL NOT NULL DEFAULT 0)",
            "CREATE INDEX IF NOT EXISTS usage_user_month ON usage_log (user_id, month)",
            "CREATE INDEX IF NOT EXISTS usage_month ON usage_log (month)",
            "CREATE TABLE IF NOT EXISTS search_cache (ckey TEXT PRIMARY KEY, engine TEXT NOT NULL, results TEXT NOT NULL, created_at INTEGER NOT NULL)",
            "CREATE INDEX IF NOT EXISTS search_cache_created ON search_cache (created_at)",
            "CREATE TABLE IF NOT EXISTS settings (skey TEXT PRIMARY KEY, svalue TEXT NOT NULL)",
        ];
    }
    $t = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';
    return [
        "CREATE TABLE IF NOT EXISTS users (
          id INT AUTO_INCREMENT PRIMARY KEY,
          username VARCHAR(32) NOT NULL UNIQUE,
          display_name VARCHAR(80) NOT NULL DEFAULT '',
          role VARCHAR(10) NOT NULL,
          pass_hash VARCHAR(64) NOT NULL, pass_salt VARCHAR(32) NOT NULL, pass_iter INT NOT NULL,
          monthly_quota INT NULL,
          allowed_modes VARCHAR(40) NOT NULL DEFAULT 'fast,standard,deep',
          status VARCHAR(10) NOT NULL DEFAULT 'active',
          failed_attempts INT NOT NULL DEFAULT 0,
          locked_until BIGINT NULL,
          token_version INT NOT NULL DEFAULT 0,
          created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL, last_login_at BIGINT NULL) $t",
        "CREATE TABLE IF NOT EXISTS usage_log (
          id BIGINT AUTO_INCREMENT PRIMARY KEY,
          user_id INT NOT NULL, ts BIGINT NOT NULL, month CHAR(7) NOT NULL,
          kind VARCHAR(10) NOT NULL, engine VARCHAR(10) NULL, scan_id VARCHAR(64) NULL,
          billed INT NOT NULL DEFAULT 0, cached INT NOT NULL DEFAULT 0,
          tokens INT NOT NULL DEFAULT 0, cost_usd DOUBLE NOT NULL DEFAULT 0,
          INDEX usage_user_month (user_id, month), INDEX usage_month (month)) $t",
        "CREATE TABLE IF NOT EXISTS search_cache (
          ckey CHAR(64) NOT NULL PRIMARY KEY, engine VARCHAR(10) NOT NULL,
          results MEDIUMTEXT NOT NULL, created_at BIGINT NOT NULL,
          INDEX search_cache_created (created_at)) $t",
        "CREATE TABLE IF NOT EXISTS settings (skey VARCHAR(40) NOT NULL PRIMARY KEY, svalue MEDIUMTEXT NOT NULL) $t",
    ];
}

function create_schema(PDO $pdo): void
{
    foreach (schema_statements($pdo->getAttribute(PDO::ATTR_DRIVER_NAME) === 'sqlite') as $sql) $pdo->exec($sql);
}
