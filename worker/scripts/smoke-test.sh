#!/usr/bin/env bash
# Thử nhanh máy chủ đang chạy (mặc định máy chủ thử trên máy). Cần tài khoản quản trị đã tạo.
#   ADMIN_USER=thach ADMIN_PASS=... bash worker/scripts/smoke-test.sh [http://localhost:8787]
set -euo pipefail
B=${1:-http://localhost:8787}
J='Content-Type: application/json'
curl -sf "$B/health"; echo
T=$(curl -sf -XPOST "$B/auth/login" -H "$J" -d "{\"username\":\"$ADMIN_USER\",\"password\":\"$ADMIN_PASS\"}" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(JSON.parse(s).token))")
A="Authorization: Bearer $T"
curl -sf "$B/me" -H "$A"; echo
curl -sf -XPOST "$B/search" -H "$A" -H "$J" -d '{"engine":"google","queries":["\"trẻ sơ sinh cần được tiêm vắc xin viêm gan B\""],"scanId":"smoke"}'; echo
curl -s "$B/admin/usage" -H "$A" | head -c 400; echo
