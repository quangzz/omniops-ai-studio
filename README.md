# OmniOps AI Studio (`v4.2`)

**Enterprise ERP, MISA AMIS No-API Automation Bridge & Multi-Agent Command Center**  
*Thiết kế & Phát triển bởi **Phạm Phúc Quang** ([github.com/quangzz](https://github.com/quangzz))*

- **Live Self-Serve Trial (Không cần đăng nhập):** https://omniops-ai-studio.vercel.app
- **Luồng Cầu nối MISA AMIS → Kho & Khách hàng:** https://omniops-ai-studio.vercel.app/?tab=amis_bridge
- **Luồng Đội 4 Trợ lý AI Đối soát & Điều hành:** https://omniops-ai-studio.vercel.app/?tab=command
- **Trang Quản Trị Hệ Thống (`/admin`):** https://omniops-ai-studio.vercel.app/admin

---

## Điểm Nổi Bật Kiến Trúc (`v4.2`)

1. **Cầu nối Tự động hóa MISA AMIS Không Cần Open API (`No-API Bridge`):**
   - Giải bài toán thực tế khi phần mềm kế toán MISA AMIS chưa mở gói API mà vẫn bảo vệ tuyệt đối 100% sổ cái gốc (*Read-Only Operational Cache*).
   - **Song kiếm thu thập dữ liệu:** **Auto Watch Folder** (chống khóa file `EBUSY` trên Windows khi mở Excel + tự cách ly file lỗi định dạng) kết hợp **Bot Playwright Headless Chrome** (`Single-Flight Mutex` + tài khoản `Read-Only`).
   - **Chạm trực tiếp tới Người dùng cuối:** Tự động phát tin **Zalo ZNS Giao lắp & Mã Bảo hành Điện tử 36 tháng** (chống gửi trùng tuyệt đối bằng `UNIQUE(order_no:stage)` Idempotency Key) + **Trợ lý AI báo tồn kho đa điểm & tra cứu đơn 24/7** có cơ chế tự động che thông tin cá nhân (`PII Privacy Masking`) trên kênh công khai.
2. **Giao diện Dùng thử 2 Chế độ (`Dual-Density Self-Serve UX`):**
   - Mặc định mở **Lộ trình Dùng thử Gọn (4 bước đánh số `1 → 4`)** kèm nút **`▶ Bấm Chạy Thử Tự Động 3 Bước (6 giây)`** hiển thị ngay trên màn hình đầu tiên cả trên Máy tính lẫn trình duyệt Zalo Mobile.
   - Hỗ trợ nút chuyển 1 chạm mở đầy đủ **10 Phân hệ ERP & Kỹ thuật Chuyên sâu** (`Kho vận & BOM`, `OMS/PO & Phê duyệt BGĐ`, `Tài chính P&L & Công nợ AR/AP`, `9 Live Connectors`, `Hybrid Vector RAG`, `Audit Logs`).
3. **Multi-Agent Orchestration trên n8n & Chuẩn `0% Hallucination`:**
   - `Manager_Agent` điều phối **4 Sub-Agents chuyên biệt** (`Data_Ops_Agent`, `Growth_Insight_Agent`, `RAG_Policy_Agent`, `Reporter_Critic_Agent`).
   - Toàn bộ phép tính tồn kho khả dụng, đối soát lệch tiền ví sàn TMĐT và tính SLA quá hạn đều thực thi 100% bằng Code/SQL xác định (`SQLite WAL ACID < 1ms`); LLM chỉ đảm nhiệm điều phối và diễn giải ngôn ngữ tự nhiên.
4. **Bảo mật Phân quyền từ Máy chủ (`Server-Enforced RBAC`):**
   - Ký xác thực phiên vai trò bằng **`HMAC-SHA256`** & hỗ trợ **SSO JWT**; cắt cứng cột `cost_price_vnd` (giá vốn nhập xưởng) và tài liệu kế toán mật (`MAT-KT-99`) ngay từ tầng truy vấn Backend trước khi dữ liệu chạm tới AI, đi kèm `CORS Whitelist` và `Sliding-Window Rate Limiter`.
5. **Backend Job Audit Logging 6-File & Zero-Touch Tunnel:**
   - Mọi phiên đồng bộ AMIS và phiên chạy Multi-Agent đều lưu đầy đủ 6 file kiểm toán độc lập trong `server/jobs/<job_id>/`.
   - Dịch vụ nền Windows Watchdog tự động giữ sống hệ thống 24/7 và đồng bộ địa chỉ HTTPS Tunnel qua Raw CDN Gist (không bị giới hạn 60 lượt mở/giờ theo IP văn phòng).

---

## Cài Đặt, Kiểm Thử & Khởi Chạy Nhanh (Local)

### 1. Cài đặt thư viện
```powershell
cd server; npm install
cd ..\web; npm install
```

### 2. Chạy bộ kiểm thử tự động End-to-End (8 bài test AMIS No-API + RBAC + PII Masking)
```powershell
node .\scripts\test_amis_noapi_e2e.mjs
```

### 3. Khởi chạy hệ thống
```powershell
powershell -ExecutionPolicy Bypass -File .\start-all-demo.ps1
```
- Web App: `http://localhost:5173` (Quản trị: `http://localhost:5173/admin`)
- API Gateway: `http://localhost:3001/api/health`
- n8n Canvas: `http://localhost:5678`

---

## Tài Liệu Chuyên Sâu
- [PROJECT_HANDOFF_CONTEXT.md](./PROJECT_HANDOFF_CONTEXT.md) — Bối cảnh kỹ thuật, danh sách API endpoints và lịch sử kiến trúc.
- [docs/SYSTEM_DEEP_DIVE_AND_DEMO_GUIDE.md](./docs/SYSTEM_DEEP_DIVE_AND_DEMO_GUIDE.md) — Giải phẫu kiến trúc đa tầng & hướng dẫn trình diễn hệ thống.
