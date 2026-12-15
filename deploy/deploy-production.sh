#!/usr/bin/env bash
# Script triển khai 1 lệnh OmniOps SaaS Enterprise v6.0 trên Linux VPS / On-Premise
# Cách dùng:
#   bash deploy/deploy-production.sh                    # Chạy nội bộ cổng 8080
#   bash deploy/deploy-production.sh https              # Bật Domain cố định + Auto-SSL Caddy (80/443)
#   bash deploy/deploy-production.sh named-tunnel       # Bật Cloudflare Named Tunnel cố định
#   bash deploy/deploy-production.sh https --migrate-pg # Triển khai & migrate 31 bảng sang PostgreSQL

set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

MODE="${1:-local}"
MIGRATE_FLAG="${2:-}"

if [ ! -f ".env" ]; then
  echo "[INFO] Chưa thấy file .env -> tạo từ .env.production.example (hãy cập nhật mật khẩu & domain trước khi public!)"
  cp .env.production.example .env
fi

echo "[1/3] Build & khởi động cụm OmniOps SaaS v6.0 (mode=${MODE})..."
case "$MODE" in
  https)
    docker compose --profile https up -d --build
    ;;
  named-tunnel)
    docker compose --profile named-tunnel up -d --build
    ;;
  *)
    docker compose up -d --build
    ;;
esac

echo "[2/3] Kiểm tra sức khỏe Gateway..."
for i in $(seq 1 20); do
  if curl -fsS http://127.0.0.1:3001/api/health >/dev/null 2>&1; then
    echo "[OK] OmniOps Gateway v6.0 đang hoạt động!"
    break
  fi
  sleep 2
done

if [ "$MIGRATE_FLAG" = "--migrate-pg" ] || [ "$MODE" = "--migrate-pg" ]; then
  echo "[3/3] Chạy di chuyển 31 bảng Enterprise từ SQLite sang PostgreSQL..."
  set -a
  source .env
  set +a
  DATABASE_URL="postgres://${POSTGRES_USER:-omniops}:${POSTGRES_PASSWORD}@127.0.0.1:5432/${POSTGRES_DB:-omniops}" \
    node scripts/migrate_sqlite_to_postgres.js
else
  echo "[3/3] Hoàn tất! Thêm cờ --migrate-pg nếu cần chuyển dữ liệu SQLite sang PostgreSQL."
fi
