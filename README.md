# OmniOps AI Studio (`v2.1`)

**Multi-Agent Command Center cho Tự động hóa Vận hành, Phân tích Hành vi User & Sáng tạo Growth AI**  
*Phát triển bởi **Phạm Phúc Quang** ([github.com/quangzz](https://github.com/quangzz))*

- **Live Production Web App (Vercel):** https://omniops-ai-studio.vercel.app
- **Live Admin Control Panel (`/admin`):** https://omniops-ai-studio.vercel.app/admin

---

## Điểm Nổi Bật Kiến Trúc

1. **Multi-Agent Orchestration trên n8n (`19 nodes`):** `Manager_Agent` điều phối **4 Sub-Agents chuyên biệt** (`Data_Ops_Agent`, `Growth_Insight_Agent`, `RAG_Policy_Agent`, `Reporter_Critic_Agent`) kèm **Dual Gemini Resilience** (`gemini-3.1-flash-lite` Primary + `gemini-3.8-flash` Fallback) và 2 chế độ tốc độ (`Nhanh ~13s` vs `Kiểm duyệt Chéo 4-Agent`).
2. **Hybrid Code + LLM (0% Sai số, Giảm `>95%` Chi phí AI):** 100% phép tính đối soát 3 chiều (Sàn TMĐT – MISA – Kho), tính SLA quá hạn và thống kê App Reviews đa quốc gia thực hiện bằng Code Tool; LLM tập trung điều phối, lập Product Roadmap `P0–P3` và sinh 3 kịch bản TikTok/Reels Ads tuân thủ Brand Safety (`ADS-SAFE-01`).
3. **Bảo mật 2 Lớp Chống Giả Mạo & Prompt Injection:**
   - **Tầng HTTP:** Cấp phát phiên vai trò RBAC & Admin ký mã **`HMAC-SHA256`** (`crypto.timingSafeEqual`).
   - **Tầng Agent/Tool:** `RAG_Policy_Agent` cưỡng chế quyền truy cập từ Server Context (nằm ngoài câu chat), chặn cứng `ACCESS_DENIED` khi vai trò không đủ quyền cố yêu cầu tài liệu mật (`MAT-KT-99`).
4. **100% Dữ Liệu Sống + Trang Quản Trị `/admin`:** Hỗ trợ Upload CSV đơn hàng & App Reviews thật (RFC-4180, UTF-8 BOM), chuyển bộ Stress-Test 1-Click, chỉnh sửa trực tiếp kịch bản Demo, Kho Tri thức RBAC, Prompt chỉ đạo & Đầu việc ngay tại `/admin`.
5. **Backend Job Logging & Telemetry:** Ghi chi tiết 6 file audit theo từng phiên tại `server/jobs/<job_id>/` (`status.json`, `log.txt`, `llm_calls.json`, `api_calls.json`, `result.json`, `report.csv`), xuất CSV chuẩn Excel, gửi Email SMTP hoặc đóng gói `.eml` đính kèm sẵn CSV.
6. **Zero-Touch Cloud-to-Local Deployment:** Frontend deploy trên Vercel tự động nhận URL Cloudflare QUIC Tunnel mới nhất từ Watchdog chạy ngầm tự hồi phục trên máy local.

---

## Cài Đặt & Khởi Chạy Nhanh (Local)

### 1. Cài dependencies
```powershell
cd server; npm install
cd ..\web; npm install
```

### 2. Cấu hình môi trường (tùy chọn)
Sao chép `server/.env.example` thành `server/.env` và cập nhật `ADMIN_PIN`, `SMTP_*` (nếu cần gửi Gmail thực).  
Nhập workflow `workflows/multi_agent_studio_api.json` vào n8n và gắn Credential Google Gemini API của bạn.

### 3. Khởi chạy 1-Click
```powershell
powershell -ExecutionPolicy Bypass -File .\start-all-demo.ps1
```
- Web App: `http://localhost:5173` (Trang quản trị: `http://localhost:5173/admin`)
- API Gateway: `http://localhost:3001/api/health`
- n8n Canvas: `http://localhost:5678`

---

## Tài Liệu Chuyên Sâu
- [PROJECT_HANDOFF_CONTEXT.md](./PROJECT_HANDOFF_CONTEXT.md) — Bối cảnh kỹ thuật đầy đủ, danh sách 18 API endpoints, bài học triển khai n8n và roadmap v3.0.
- [docs/SYSTEM_DEEP_DIVE_AND_DEMO_GUIDE.md](./docs/SYSTEM_DEEP_DIVE_AND_DEMO_GUIDE.md) — Giải phẫu kiến trúc 4 tầng & kịch bản thuyết trình.
