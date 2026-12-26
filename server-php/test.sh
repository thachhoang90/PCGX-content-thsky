#!/usr/bin/env bash
# Chạy thử máy chủ PHP trên máy: SQLite, kết quả tìm kiếm giả lập, không tốn tiền.
#   bash server-php/test.sh        rồi nhập http://127.0.0.1:8899 làm địa chỉ máy chủ, đăng nhập thach / matkhau-thu-123
set -euo pipefail
DIR=$(cd "$(dirname "$0")" && pwd)
TMP=${TMPDIR:-/tmp}/qdv-php-test
mkdir -p "$TMP"
cat > "$TMP/config.php" <<PHP
<?php return ['db_dsn'=>'sqlite:$TMP/qdv.db','db_user'=>null,'db_pass'=>null,'session_secret'=>'$(head -c 32 /dev/urandom | base64 | tr -d '=+/')','mock_search'=>true,'cors_origin'=>'*','max_batch'=>10,'cache_days'=>30];
PHP
export QDV_CONFIG="$TMP/config.php"
cd "$DIR/qdv-api"
php -r 'require "lib/core.php"; require "lib/schema.php"; create_schema(db()); if (!q1("SELECT id FROM users WHERE username = ?", ["thach"])) { $h = hash_password("matkhau-thu-123"); $t = now_ms(); q("INSERT INTO users (username, display_name, role, pass_hash, pass_salt, pass_iter, monthly_quota, allowed_modes, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)", ["thach", "Thạch", "admin", $h["hash"], $h["salt"], $h["iter"], null, "fast,standard,deep", $t, $t]); } echo "Tài khoản thử: thach / matkhau-thu-123\n";'
exec php -S 127.0.0.1:8899 index.php
