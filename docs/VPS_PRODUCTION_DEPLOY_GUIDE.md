# Hướng Dẫn Triển Khai OmniOps ERP (`v4.2`) Lên VPS Production

Tài liệu hướng dẫn đưa toàn bộ hệ thống **OmniOps ERP** (Web React 19 + Express ERP Gateway + n8n Multi-Agent + PostgreSQL `pgvector` + Redis Queue + Qdrant Vector DB) lên VPS doanh nghiệp (Ubuntu 22.04/24.04) chỉ trong 5 phút.

---

## 1. Cấu Hình Bảo Mật Production (`server/.env`)

Sao chép `server/.env.example` thành `server/.env` và thiết lập bắt buộc các biến Production:

```bash
cp server/.env.example server/.env
```

Các biến bắt buộc cần đổi trước khi mở truy cập nội bộ/Internet:
- `AUTH_JWT_SECRET`: Chuỗi ngẫu nhiên tối thiểu 48 ký tự (`openssl rand -hex 32`).
- `ADMIN_DEFAULT_PASSWORD`: Đổi mật khẩu Super Admin mặc định ngay.
- `ALLOW_DEMO_ROLE_SWITCH=false` & `ALLOW_LEGACY_ADMIN_PIN=false`: Tắt hoàn toàn nút chuyển vai trò Demo & PIN nhanh để ép 100% nhân viên đăng nhập bằng **Google OAuth2 / Lark SSO / Tài khoản JWT phân quyền thật**.
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `LARK_APP_ID`, `LARK_APP_SECRET`: Điền thông tin ứng dụng SSO doanh nghiệp.
- `SSO_ADMIN_EMAILS`: Danh sách email Ban Giám đốc cách nhau dấu phẩy.

---

## 2. Khởi Chạy Toàn Bộ 6 Dịch Vụ Bằng Docker Compose

```bash
docker compose up -d --build
docker compose ps
```

Kiến trúc container sau khi chạy:
- **`omniops-erp-web` (`:8080`)**: Nginx phục vụ Frontend React 19 + tự động reverse proxy `/api/*` sang `gateway:3001` (gắn Caddy hoặc Nginx SSL phía trước để chạy HTTPS `https://erp.congty.vn`).
- **`omniops-erp-gateway` (`127.0.0.1:3001`)**: Express ERP API Gateway kết nối đồng thời SQLite WAL, PostgreSQL `pgvector`, Redis Queue và Qdrant.
- **`omniops-n8n` (`127.0.0.1:5678`)**: n8n Multi-Agent Orchestrator (import `workflows/multi_agent_studio_api.json`).
- **`omniops-postgres` (`127.0.0.1:5432`)**: PostgreSQL 16 + extension `pgvector`.
- **`omniops-redis` (`127.0.0.1:6379`)**: Redis 7 AOF cho hàng đợi bất đồng bộ.
- **`omniops-qdrant` (`127.0.0.1:6333`)**: Qdrant Vector Database cho Hybrid RAG >500 SOP.

---

## 3. Di Chuyển Dữ Liệu Từ SQLite WAL Local Lên PostgreSQL VPS

Kiểm tra trước danh sách 22 bảng & số bản ghi sẽ di chuyển (không ghi DB):
```bash
node scripts/migrate_sqlite_to_postgres.js --dry-run
```

Chạy di chuyển thật sang PostgreSQL (an toàn, chạy lại không trùng dữ liệu):
```bash
DATABASE_URL=postgres://omniops:omniops_secure_pass@127.0.0.1:5432/omniops \
  node scripts/migrate_sqlite_to_postgres.js
```

---

## 4. Sao Lưu Định Kỳ (Backup Cron Hàng Đêm)

```bash
# Backup SQLite WAL an toàn bằng sqlite3 .backup và PostgreSQL pg_dump vào 02:00 sáng
0 2 * * * docker exec omniops-postgres pg_dump -U omniops omniops | gzip > /backups/omniops_pg_$(date +\%F).sql.gz
```
