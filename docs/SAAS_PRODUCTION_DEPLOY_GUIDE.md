# Hướng dẫn Triển khai Thương mại OmniOps SaaS & ERP v6.0 (Gói 4)

Tài liệu triển khai 1-click cho **Cloud SaaS (VPS + Tên miền cố định HTTPS)** và **On-Premise Văn phòng (Cloudflare Named Tunnel + PostgreSQL `pgvector`)**, thay thế hoàn toàn Quick Tunnel tạm thời.

---

## 1. Chuẩn bị file môi trường Production
Sao chép mẫu cấu hình và cập nhật mật khẩu, khóa bí mật:
```bash
cp .env.production.example .env
```
Các biến bắt buộc cần đổi: `OMNIOPS_DOMAIN`, `POSTGRES_PASSWORD`, `AUTH_JWT_SECRET`, `INTERNAL_API_SECRET`, `WEBHOOK_SIGNING_SECRET`.

---

## 2. Phương án A — Cloud SaaS trên VPS với Tên miền Cố định + Auto-HTTPS (Khuyên dùng)
1. Trỏ bản ghi DNS **A** của tên miền thương mại (VD: `erp.omniops.vn`) về IP Public của VPS.
2. Mở cổng `80` và `443` trên firewall VPS.
3. Chạy 1 lệnh duy nhất:
   ```bash
   bash deploy/deploy-production.sh https --migrate-pg
   ```
   Caddy sẽ tự động xin và gia hạn chứng chỉ **SSL Let's Encrypt**, proxy `/api/*` → Gateway (`:3001`) và `/*` → Web (`:80`), đồng thời tự di chuyển toàn bộ **31 bảng Enterprise** (`tenants`, `tenant_usage_monthly`, `users`, ERP, Local AI, Automation...) từ SQLite sang PostgreSQL 16 + `pgvector`.

---

## 3. Phương án B — Triển khai On-Premise Văn phòng bằng Cloudflare Named Tunnel Cố định
Phù hợp khi đặt máy chủ tại văn phòng (không có IP tĩnh, chạy song song Local AI LAN):
1. Vào **Cloudflare Zero Trust → Networks → Tunnels → Create a Tunnel** (chọn `Cloudflared`).
2. Gắn **Public Hostname** cố định (VD: `api.omniops.vn` → `http://web:80` hoặc `http://gateway:3001`).
3. Dán `CLOUDFLARE_TUNNEL_TOKEN=...` vào file `.env`.
4. Chạy 1 lệnh:
   - Linux: `bash deploy/deploy-production.sh named-tunnel`
   - Windows Server: `.\scripts\deploy-production.ps1 -Mode named-tunnel`

Ưu điểm: URL cố định vĩnh viễn, không bao giờ xoay địa chỉ hay gặp lỗi Cloudflare `1033`.

---

## 4. Kiểm tra di chuyển PostgreSQL Dry-Run (không ghi DB)
```bash
node scripts/migrate_sqlite_to_postgres.js --dry-run
```
Kết quả xác nhận đủ **31 bảng Enterprise** sẵn sàng đồng bộ ACID sang PostgreSQL 16 + `pgvector`.
