# PROJECT HANDOFF CONTEXT — OmniOps AI Studio (`v2.1`)

> **Tài liệu gom toàn bộ bối cảnh dự án để mở phiên chat phát triển độc lập tại `E:\omniops-ai-studio`.**
> **Tác giả / Chủ sở hữu:** Phạm Phúc Quang (`Pham Phuc Quang`) · GitHub: https://github.com/quangzz · Email: `quangsicmedia@gmail.com`

---

## 0. PROMPT MẪU ĐỂ BẮT ĐẦU PHIÊN CHAT MỚI (Copy & Dán)

Khi mở thư mục `E:\omniops-ai-studio` làm Active Workspace trong một phiên chat mới, chỉ cần dán câu này:

```text
Hãy đọc file PROJECT_HANDOFF_CONTEXT.md và .agents/rules/project-tech-stack.md trong workspace E:\omniops-ai-studio để nắm toàn bộ kiến trúc, API, workflow n8n và quy ước của dự án OmniOps AI Studio. Sau khi đọc xong, xác nhận đã nắm ngữ cảnh để chúng ta phát triển tiếp tính năng mới.
```

---

## 1. Tổng Quan Dự Án & Hạ Tầng Live Hiện Tại

**OmniOps AI Studio** là hệ thống **Multi-Agent Điều phối Vận hành, Phân tích User & Tự động hóa Growth** hoàn chỉnh 4 tầng:
1. **Frontend Web App (React 19 + TypeScript + Vite 6 + Tailwind CSS v4 + Recharts):**
   - **Live Production URL (Vercel):** https://omniops-ai-studio.vercel.app
   - **Trang quản trị trực tiếp (`/admin`):** https://omniops-ai-studio.vercel.app/admin *(PIN mặc định: `apero2026`, đổi qua biến `ADMIN_PIN` trong `server/.env`)*.
   - **Vercel Project:** `quang-c988/omniops-ai-studio` (deploy bằng `cd web && npx vercel deploy --prod --yes`).
   - **Zero-Touch Auto-Discovery:** Tự đọc URL Cloudflare Tunnel mới nhất từ GitHub Gist `8e01bc0a78127c53023fab33bbd86528` (`omniops-tunnel.json`) ngay khi mở trên bất kỳ thiết bị nào mà không cần truyền `?api=` hay deploy lại Vercel.
2. **Backend Express API Gateway & Job Logger (`server/`, Port `3001`):**
   - Quản lý Single Source of Truth (`data/`), Upload CSV RFC-4180 thật, chuyển Preset (`default` 5 đơn ↔ `stress_test` 12 đơn), ký phiên RBAC & Admin bằng **`HMAC-SHA256`** (`crypto.timingSafeEqual`), ghi **Backend Job Logging chuẩn 6 file** tại `server/jobs/<job_id>/`, xuất CSV UTF-8 BOM, gửi Email (SMTP thật hoặc `.eml` Base64 đính kèm sẵn CSV), Telemetry User Funnel & Resilient Fallback chống 503.
3. **n8n Multi-Agent Orchestrator (`workflows/multi_agent_studio_api.json`, Port `5678`):**
   - Chạy trên `n8n@2.22.6` local (Node `v22.18.0`), workflow Production **`MultiAgentApi001`** (`POST /webhook/multi-agent-studio`, `19 nodes`):
     - `Manager_Agent` (v3.1, `retryOnFail`, `returnIntermediateSteps: true`, Dual Gemini `models/gemini-3.1-flash-lite` Primary + `models/gemini-3.8-flash` Fallback).
     - **4 Sub-Agents (`agentTool` v3):** `Data_Ops_Agent`, `Growth_Insight_Agent`, `RAG_Policy_Agent` (Server-Enforced RBAC), `Reporter_Critic_Agent`.
     - **4 Deterministic Code Tools (`toolCode` v1.3):** `doi_soat_don_hang_code`, `kiem_tra_tien_do_5_phong`, `phan_tich_review_user_code`, `tra_cuu_quy_dinh_noi_bo`.
     - Hỗ trợ 2 chế độ tốc độ: `FAST_DIRECT` (`~13s`, mặc định) và `STRICT_4_AGENT` (kiểm duyệt chéo 4 Agent).
     - Nhận trực tiếp `customSystemDirectives` từ trang `/admin`.
4. **Dịch vụ Nền Tự Hồi Phục (`backend-service/`):**
   - `watchdog.ps1` + `launch-hidden.vbs` + `install-autostart.ps1`: Giám sát mỗi 15 giây `n8n :5678`, `Express :3001` và `cloudflared` QUIC Tunnel; tự khởi động lại nếu sập và tự đồng bộ URL Tunnel mới (UTF-8 **không BOM**) lên GitHub Gist `8e01bc0a78127c53023fab33bbd86528`.
   - **Lưu ý phân biệt 2 thư mục trên máy hiện tại:**
     - **Thư mục runtime đang phục vụ live Vercel (đã gắn Windows Startup):** `C:\Users\Admin\.gemini\antigravity\scratch\n8n-lab` *(chứa `.n8n_local/` với Credential Gemini `Kz79qqj8Ny9Ni2Vt` đã cài sẵn)*.
     - **Thư mục phát triển độc lập & Git Repository (ổ E):** `E:\omniops-ai-studio` *(đẩy lên GitHub: https://github.com/quangzz/omniops-ai-studio)*.
     - Nếu muốn chuyển hẳn runtime chính sang `E:\omniops-ai-studio`: chạy `npm install` trong `server/` & `web/`, copy `.n8n_local/` (hoặc cấu hình mới Gemini Credential trong n8n), chạy `backend-service/install-autostart.ps1` và nháy đúp `backend-service/launch-hidden.vbs`.

---

## 2. Bản Đồ Toàn Bộ Mã Nguồn (`E:\omniops-ai-studio`)

```text
E:\omniops-ai-studio/
├── PROJECT_HANDOFF_CONTEXT.md         # File tổng hợp ngữ cảnh (chính là file này)
├── README.md                          # Giới thiệu & hướng dẫn cài đặt trên GitHub
├── .agents/rules/project-tech-stack.md# Quy ước tech stack & kiến trúc dự án
├── docker-compose.yml                 # Cấu hình Production Docker (n8n + PostgreSQL)
├── start-all-demo.ps1                 # Bật nhanh 3 cửa sổ local (n8n + Gateway + Vite)
├── start-n8n.ps1                      # Bật n8n kèm sandbox N8N_RESTRICT_FILE_ACCESS_TO
├── start-tunnel-local.ps1             # Mở thủ công Cloudflare Quick Tunnel -> :3001
├── backend-service/
│   ├── watchdog.ps1                   # Watchdog tự hồi phục 3 dịch vụ + đồng bộ GitHub Gist
│   ├── launch-hidden.vbs              # Khởi chạy Watchdog ẩn hoàn toàn (không cửa sổ đen)
│   ├── install-autostart.ps1          # Cài tự khởi động vào Windows Startup
│   ├── check-backend-status.ps1       # Xem trạng thái Watchdog, n8n, Gateway, Tunnel
│   ├── stop-permanent-backend.ps1     # Dừng sạch toàn bộ dịch vụ nền
│   └── omniops-tunnel.json            # File JSON công khai lưu URL Tunnel (không có secrets)
├── data/
│   ├── admin_config.json              # Cấu hình /admin: tiêu đề, timeout, prompt, 4 kịch bản
│   ├── knowledge_base.json            # 6 tài liệu SOP & RBAC (QT-KHO-01..MAT-KT-99)
│   ├── sample_shopee_orders.csv       # Bộ mẫu chuẩn 5 đơn hàng TMĐT
│   ├── sample_orders_stress_test.csv  # Bộ Stress Test 12 đơn hàng nhiều sai lệch
│   ├── sample_app_reviews.csv         # 18 đánh giá App Store/Google Play đa quốc gia
│   └── sample_tasks_5_phong.json      # 5 đầu việc liên phòng ban
├── workflows/
│   ├── multi_agent_studio_api.json    # Workflow chính MultiAgentApi001 (19 nodes, Active)
│   ├── multi_agent_van_hanh_cnc.json  # Workflow Chat Trigger demo trên n8n Canvas
│   ├── report_portal_csv_html.json    # Cổng GET /webhook/xem-bao-cao & /tai-bao-cao-csv
│   ├── send_mail_csv_report.json      # Luồng gửi Email SMTP qua n8n (tùy chọn)
│   └── multi_agent_error_monitor.json # Error Trigger ghi console.error chuẩn debug
├── scripts/
│   ├── build_n8n_workflows.py         # Script sinh JSON chuẩn cho MultiAgentApi001
│   ├── test_backend_e2e.py            # Smoke test Health + RBAC + File Sandbox
│   ├── test_full_scenarios.py         # Test Ops + Growth + Email .eml
│   ├── test_v21_upgrades.py           # Test HMAC Anti-Spoof + FAST_DIRECT + RAG đồng nghĩa
│   └── verify_zero_touch.py           # Xác minh đồng bộ Watchdog <-> GitHub Gist
├── server/                            # Express API Gateway (:3001)
│   ├── .env.example                   # Mẫu biến môi trường (ADMIN_PIN, SMTP, HMAC)
│   ├── index.js                       # Entry Express + 18 REST endpoints + CORS + HMAC Auth
│   ├── admin-store.js                 # Lưu/đọc cấu hình /admin, KB, Tasks
│   ├── data-store.js                  # Parse CSV RFC-4180, quản lý dataset sống & Preset
│   ├── deterministic-engine.js        # Tính đối soát 0% sai số, SLA, App Reviews, Ads Cards, CSV
│   ├── n8n-client.js                  # Gọi LIVE n8n Webhook + Resilient Local Fallback
│   ├── job-logger.js                  # Ghi 6 file Audit Log trong server/jobs/<job_id>/
│   ├── email-service.js               # Nodemailer SMTP thực hoặc đóng gói .eml kèm CSV Base64
│   └── analytics-store.js             # User Funnel, tần suất Sub-Agent, chi phí Hybrid AI
├── web/                               # React 19 + TS + Vite 6 + Tailwind v4 (:5173 / Vercel)
│   ├── vercel.json                    # SPA rewrite cho /admin và mọi đường dẫn
│   ├── vite.config.ts                 # Tailwind v4 + manualChunks (charts/icons) + proxy /api
│   └── src/
│       ├── main.tsx & vite-env.d.ts
│       ├── styles/{fonts.css, theme.css, index.css}
│       └── app/
│           ├── App.tsx                # Root Router (/ & /admin) + React.lazy() + ErrorBoundary
│           ├── types/studio.ts        # Toàn bộ TypeScript interfaces
│           ├── utils/{api-client.ts, demo-scenarios.ts}
│           └── components/
│               ├── layout/{Sidebar.tsx, TopHeader.tsx}
│               ├── ui/{ErrorBoundary.tsx, Badge.tsx, KpiCard.tsx, MarkdownReport.tsx}
│               └── features/
│                   ├── CommandStudioView.tsx, AgentTracePanel.tsx, LiveRunProgress.tsx
│                   ├── DataWorkspaceView.tsx, OrdersTasksTables.tsx
│                   ├── GrowthStudioView.tsx, GrowthAdsCards.tsx
│                   ├── AnalyticsJobsView.tsx, ArchitectureView.tsx, EmailReportModal.tsx
│                   └── admin/{AdminPanelView.tsx, AdminScenariosEditor.tsx, AdminKnowledgeEditor.tsx, AdminSettingsTasksEditor.tsx}
└── docs/
    ├── SYSTEM_DEEP_DIVE_AND_DEMO_GUIDE.md
    └── SYSTEM_REVIEW_V1_TO_V2.md
```

---

## 3. Danh Sách Đầy Đủ 18 REST API Endpoints (`server/index.js`, Port `3001`)

| Method | Endpoint | Auth / Bảo vệ | Chức năng |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Kiểm tra Gateway, ping `n8n /healthz`, trạng thái CSV/HTML & SMTP |
| `GET` | `/api/internal/context` | Local n8n | Fallback để ToolCode trong n8n đọc dataset sống khi chạy từ Chat Trigger |
| `POST` | `/api/auth/session` | Public | Cấp token phiên RBAC ký `HMAC-SHA256` (`x-omniops-session`) |
| `GET` | `/api/dataset/summary` | Public | Trả đơn hàng đã đối soát, đầu việc SLA, reviews + analytics + 3 Ads Cards + Roadmap + KB |
| `POST` | `/api/dataset/upload` | Public | Nạp CSV thực tế (`type: 'orders' \| 'reviews'`, `csvText`, `fileName`) |
| `POST` | `/api/dataset/preset` | Public | Đổi 1-click giữa `default` (5 đơn) và `stress_test` (12 đơn) |
| `POST` | `/api/agent/run` | `x-omniops-session` | Chạy Multi-Agent LIVE trên n8n (`mode`, `executionMode`, `prompt`) + ghi `server/jobs/<job_id>/` |
| `GET` | `/api/jobs` | Public | Danh sách 30 phiên chạy gần nhất |
| `GET` | `/api/jobs/:jobId` | Public | Đọc chi tiết `status.json`, `log.txt`, `llm_calls.json`, `api_calls.json`, `result.json` |
| `GET` | `/api/jobs/:jobId/csv` | Public | Tải file CSV UTF-8 BOM của đúng phiên `jobId` |
| `GET` | `/api/reports/latest.csv` | Public | Tải nhanh CSV theo dataset sống hiện tại (`?mode=ops\|growth`) |
| `POST` | `/api/email/send` | Public | Gửi CSV qua SMTP thực (nếu có) hoặc đóng gói `.eml` Base64 |
| `GET` | `/api/email/eml/:fileName` | Public | Tải file `.eml` đã đóng gói kèm CSV |
| `GET` | `/api/analytics` | Public | KPI vận hành, User Funnel, tần suất 4 Sub-Agents, mức tiết kiệm chi phí |
| `POST` | `/api/analytics/event` | Public | Ghi nhận sự kiện tương tác từ Frontend |
| `GET` | `/api/config/public` | Public | Lấy danh sách kịch bản & thiết lập chung từ `/admin` |
| `POST` | `/api/admin/unlock` | `pin` | Xác thực `ADMIN_PIN` → trả token `x-omniops-admin` ký `HMAC-SHA256` |
| `PUT/POST` | `/api/admin/{scenarios,settings,knowledge-base,tasks,reset}` | `x-omniops-admin` | Cập nhật trực tiếp kịch bản, cấu hình hệ thống, kho tri thức RBAC, đầu việc |

---

## 4. Kinh Nghiệm Kỹ Thuật Quan Trọng & Bẫy Đã Khắc Phục (Đọc Kỹ Trước Khi Code Tiếp!)

1. **Gemini Models trên n8n (`2026`):**
   - `models/gemini-2.5-flash` đã ngừng cấp cho key mới (`404 Not Found`).
   - `models/gemini-3.8-flash` hay dính `503 Service Unavailable` giờ cao điểm → dùng làm **Fallback (`index: 1`)**.
   - `models/gemini-3.1-flash-lite` chạy nhanh, ổn định → dùng làm **Primary (`index: 0`)**.
2. **Ràng buộc bắt buộc của `n8n@2.22.6`:**
   - Node `@n8n/n8n-nodes-langchain.agentTool` (v3) khi nối Gemini **BẮT BUỘC phải có ít nhất 1 tham số `$fromAI(...)`** (nếu không Gemini báo lỗi `properties: should be non-empty for OBJECT type`).
   - Node `Webhook` (v2.1) phải có `webhookId` (UUID) thì `n8n publish:workflow --id=<id>` mới kích hoạt production webhook.
   - Sau khi chạy CLI `n8n import:workflow` & `n8n publish:workflow`, **phải restart tiến trình n8n** thì route/code mới mới có hiệu lực.
   - Node `Read/Write Files` trên n8n v2.x yêu cầu set biến `N8N_RESTRICT_FILE_ACCESS_TO="$reportsDir;$dataDir"` (dùng dấu `;` trên Windows, đường dẫn ghi dùng `/`).
   - Trong `workflows/multi_agent_studio_api.json` & `scripts/build_n8n_workflows.py`, nếu chạy từ thư mục `E:\omniops-ai-studio`, hãy cập nhật đường dẫn `BASE_DIR` và đường dẫn ghi `reports/` từ `C:/Users/Admin/.../n8n-lab` sang `E:/omniops-ai-studio` rồi chạy lại `build_n8n_workflows.py` + `n8n import/publish`.
3. **Bẫy Windows & PowerShell 5.1:**
   - **UTF-8 BOM:** `Set-Content -Encoding UTF8` trong PowerShell 5.1 luôn chèn BOM (`\uFEFF`) làm `JSON.parse()` trên trình duyệt lỗi! Luôn ghi JSON bằng `[System.IO.File]::WriteAllText($p, $s, (New-Object System.Text.UTF8Encoding($false)))`.
   - **Regex tên tiến trình n8n:** Không dùng `-match "n8n"` vì sẽ khớp nhầm đường dẫn thư mục `n8n-lab` của Node/Vite! Luôn khớp chính xác `n8n\\bin\\n8n` hoặc `n8n\s+start`.
   - **PowerShell Python inline:** Tránh escape `\"` trong `python -c "..."`; luôn viết ra file `.py` để chạy sạch.
4. **Quy ước dự án (Bắt buộc tuân thủ):**
   - Phản hồi & comment code bằng **tiếng Việt**, tên biến/hàm/component bằng **tiếng Anh**.
   - Component React `< 300` dòng, hàm `< 50` dòng, Tailwind CSS v4 cấu hình CSS-based (`theme.css`/`fonts.css`/`index.css`), không tạo `tailwind.config.js`.
   - Mọi phiên xử lý backend quan trọng phải ghi log tức thời vào `server/jobs/<job_id>/`.
   - Tuyệt đối không commit `.env`, `.n8n_local/`, API keys (`AIzaSy`, `AQ.Ab8RN6`, `sk-`, `ghp_`), hoặc `.vercel/`.

---

## 5. Lộ Trình Phát Triển Tiếp (v3.0 Roadmap Gợi Ý Cho Phiên Chat Mới)

1. **Nâng cấp Lưu trữ lên Production Scale:** Chuyển từ file JSON (`active_dataset_state.json`, `analytics_events.json`, `admin_config.json`) sang **SQLite WAL / PostgreSQL + Redis Queue** để chịu tải đa người dùng đồng thời.
2. **Nâng cấp RAG lên Hybrid Vector Search:** Tích hợp **Qdrant hoặc `pgvector`** (Dense Embedding + BM25 + Metadata Filter theo `allowed_depts` trước bước vector search) thay cho bộ khớp từ khóa khi kho SOP mở rộng lên `500+` tài liệu.
3. **Xác thực SSO thật & Phân quyền Admin đa tài khoản:** Thay `ADMIN_PIN` & Demo Role Switcher bằng **Google OAuth2 / Lark SSO JWT** (giữ nguyên cơ chế verify chữ ký ở tầng Express Middleware).
4. **Kết nối Kênh Thực tế (Live Connectors):**
   - Kéo review trực tiếp từ **App Store Connect API & Google Play Developer API**.
   - Kết nối trực tiếp **Shopee/TikTok Seller API**, **PMS/POS/MISA** (cho bài toán doanh nghiệp/khách sạn).
   - Bắn thông báo tự động qua **Lark Bot Webhook / Slack / Telegram** và gửi mail tự động qua **Gmail OAuth2**.
5. **Mở rộng GenAI Creative (Apero Style):** Từ 3 thẻ kịch bản TikTok Ads trên Tab Growth, nối thêm node HTTP trong n8n gọi **Image Gen + ElevenLabs TTS + Video Gen API** để render video/ảnh quảng cáo preview ngay trong Web App.
6. **AI Observability & Eval:** Tích hợp **Langfuse** hoặc bộ chấm điểm **LLM-as-a-Judge** đo tỷ lệ hallucination, độ trễ P95 và chi phí thực tế từng Sub-Agent.
