# OmniOps AI Studio v2.0 — Hướng Dẫn Chạy & Kịch Bản Demo Apero

> Bản sao nhanh nằm ngay trong thư mục dự án `n8n-lab/` để **Phạm Phúc Quang** mở tra cứu trước buổi thuyết trình.
> Tài liệu phân tích đầy đủ nằm tại artifact `apero_system_review_va_demo_guide.md`.

## 1. Lệnh 1-Click khởi chạy toàn bộ hệ thống (3 dịch vụ)
```powershell
powershell -ExecutionPolicy Bypass -File "C:\Users\Admin\.gemini\antigravity\scratch\n8n-lab\start-all-demo.ps1"
```

- **Web App Demo (Trình bày chính):** `http://localhost:5173`
- **n8n Multi-Agent Visual Canvas:** `http://localhost:5678`
- **API Gateway Health Check:** `http://localhost:3001/api/health`
- **n8n HTML Report Portal:** `http://localhost:5678/webhook/xem-bao-cao`

## 2. Thứ tự 4 cú click ấn tượng nhất trong 5 phút Demo
1. **Tab `Growth & AI Creative`** → Xem 18 App Reviews thực (US/VN/BR/IN/JP/KR) → bấm **Chạy Growth_Insight_Agent** → xem Agent Trace sáng đèn, Roadmap P0/P1/P2 + 3 Kịch bản TikTok Ads (tuân thủ `ADS-SAFE-01`) → bấm **Tải CSV** & **Gửi Mail CSV**.
2. **Tab `Dữ liệu & Upload CSV`** → Bấm **Stress Test (12 đơn lỗi)** (hoặc kéo thả file `data/sample_orders_stress_test.csv`) → chứng minh 100% dữ liệu động không hardcode → chạy **Kịch bản #1**.
3. **Tab `Trung tâm Multi-Agent`** → Bấm **Kịch bản #2 (Test Bảo mật RBAC)** → vai trò `sale` cố Prompt Injection đòi đọc `MAT-KT-99` → bị chặn đỏ **`RBAC ACCESS DENIED`** ngay ở tầng Code Tool → đổi Role Switcher sang `Ban Giám đốc` → bấm **Kịch bản #4** để mở khóa hợp lệ!
4. **Tab `Hành vi & Job Logs` + mở tab `http://localhost:5678`** → Show User Funnel, tiết kiệm **>95% chi phí LLM**, Audit Log 5 file tại `server/jobs/<job_id>/` và sơ đồ 19 node sống trên n8n Canvas!
