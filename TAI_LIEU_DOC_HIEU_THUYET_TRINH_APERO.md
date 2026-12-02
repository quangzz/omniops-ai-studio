# Tài Liệu Đọc Hiểu Hệ Thống & Cẩm Nang Thuyết Trình — OmniOps AI Studio v2.1

*(Bản lưu trực tiếp trong thư mục dự án `n8n-lab/` — đồng bộ với artifact `tai_lieu_doc_hieu_he_thong_omniops_apero.md`)*

## 1. Link Demo & Các Lệnh Quan Trọng Sáng Mai
- **Web App Production (Mở trên bất kỳ máy nào tại Apero):** https://omniops-ai-studio.vercel.app
- **Kiểm tra trạng thái máy ở nhà trước khi đi:**
  ```powershell
  powershell -ExecutionPolicy Bypass -File "C:\Users\Admin\.gemini\antigravity\scratch\n8n-lab\backend-service\check-backend-status.ps1"
  ```
- **Khởi chạy ngầm độc lập (nếu đã đóng IDE mà chưa khởi động lại Windows):** Nháy đúp `backend-service\launch-hidden.vbs`
- **Lưu ý nguồn điện:** Đặt Windows Power Settings → *Put computer to sleep when plugged in* = **Never**.

## 2. 4 Trụ Cột Kỹ Thuật Cốt Lõi Cần Nhớ Khi Trả Lời Hội Đồng
1. **Kiến trúc Hybrid (0% sai số, tiết kiệm >95% chi phí AI):** Code Tools thực hiện toàn bộ phép tính đối soát tiền, đếm ngày quá hạn SLA và thống kê App Reviews; Gemini (`3.1-flash-lite` Primary + `3.8-flash` Fallback) tập trung vào điều phối, suy luận Roadmap và viết kịch bản Ads.
2. **Multi-Agent 4 Chuyên Viên trên n8n (`MultiAgentApi001` — 19 nodes):** `Manager_Agent` điều phối `Data_Ops_Agent`, `Growth_Insight_Agent`, `RAG_Policy_Agent` và `Reporter_Critic_Agent` với 2 chế độ tốc độ (`Nhanh ~13s` vs `Kiểm duyệt Chéo 4-Agent`), kèm đồng hồ đếm & sơ đồ Agent Trace trực quan.
3. **Bảo mật 2 Lớp Chống Giả Mạo & Prompt Injection:**
   - Lớp 1 (HTTP): `POST /api/auth/session` ký mã phiên bằng **HMAC-SHA256** (`x-omniops-session`), xác thực bằng `crypto.timingSafeEqual` trên server (chống sửa `userRole` qua DevTools).
   - Lớp 2 (Agent/Tool): Code Tool `tra_cuu_quy_dinh_noi_bo` đọc vai trò từ **Server Context** (không đọc từ lời chat) → chặn cứng `ACCESS_DENIED` khi vai trò `sale` cố Prompt Injection đòi tài liệu mật `MAT-KT-99`.
4. **Zero-Touch Cloud-to-Local + Tự Hồi Phục:** Watchdog (`backend-service/watchdog.ps1`) giám sát 3 tiến trình mỗi 15 giây, tự khôi phục khi lỗi, tự lấy link Cloudflare Tunnel mới và đồng bộ (UTF-8 No-BOM) lên GitHub Gist (`8e01bc0a78127c53023fab33bbd86528`) để Frontend trên Vercel tự động nhận kết nối mới nhất ở mọi thiết bị.

## 3. Thứ Tự 4 Cú Click Trong 5 Phút Demo
1. **Tab `Growth & AI Creative`** → Chỉ 18 App Reviews đa quốc gia (App Store `4.63★` vs Google Play `1.60★`), 3 thẻ TikTok Ads chuẩn `ADS-SAFE-01` & Roadmap P0–P3 → bấm **Chạy LIVE Growth_Insight_Agent** → tải CSV & mở modal Gửi Mail CSV.
2. **Tab `Dữ liệu & Upload CSV`** → Bấm **Stress Test (12 đơn lỗi)** để chứng minh 100% dữ liệu động không hardcode → quay lại Tab 1 chạy **Kịch bản #1** ở chế độ **Nhanh (~10s)**.
3. **Tab `Trung tâm Multi-Agent`** → Bấm **Kịch bản #2 (Test Bảo mật RBAC)** → show khiên đỏ **`RBAC ACCESS DENIED`** + nhãn **`HMAC Session`**.
4. **Tab `Hành vi & Job Logs` & Tab `Kiến trúc & n8n Live`** → Show User Funnel, tiết kiệm `>95%` chi phí LLM, đọc trực tiếp file `log.txt` / `llm_calls.json` trong `server/jobs/<job_id>/` và ma trận phân quyền RBAC.
