# Project Tech Stack — OmniOps AI Studio (`n8n-lab`)

## 1. Mục tiêu
Hệ thống **OmniOps AI Studio** của **Phạm Phúc Quang** — nền tảng **Multi-Agent Điều phối Vận hành, Phân tích User & Tự động hóa Growth** hoàn chỉnh cho buổi Demo kỹ thuật & sản phẩm tại **Apero (AI Generalist / AI Builder)**, kết hợp đủ 4 trụ cột: **AI Content/Ads**, **Web Product Prototype**, **n8n Multi-Agent Workflow**, và **User Behavior Telemetry / Insights**.

## 2. Tech Stack & Phiên bản
- **Tầng 1 — Frontend Web App (`web/`):** React `19.0` + TypeScript `5.7` + Vite `6.0` + Tailwind CSS `v4` (`@tailwindcss/vite`, CSS-based config trong `theme.css`/`fonts.css`/`index.css`) + Recharts `2.15` + Lucide Icons. Chạy tại `http://localhost:5173`.
- **Tầng 2 — Backend API Gateway & Job Logger (`server/`):** Node.js `v22.18` + Express `4.21` + Nodemailer `6.9` (SMTP thực hoặc đóng gói RFC-2822 `.eml` kèm CSV Base64). Chạy tại `http://localhost:3001`.
- **Tầng 3 — Multi-Agent Orchestrator (`workflows/`):** `n8n@2.22.6` local (SQLite) tại `http://localhost:5678`, workflow Production `MultiAgentApi001` (`POST /webhook/multi-agent-studio`) gồm `Manager_Agent` + 4 Sub-Agents (`Data_Ops_Agent`, `Growth_Insight_Agent`, `RAG_Policy_Agent`, `Reporter_Critic_Agent`) + 4 Deterministic Code Tools + Dual Gemini (`models/gemini-3.1-flash-lite` Primary + `models/gemini-3.8-flash` Fallback).
- **Múi giờ chuẩn:** `Asia/Ho_Chi_Minh`.

## 3. Cấu trúc thư mục thực tế
```text
n8n-lab/
├── .agents/rules/project-tech-stack.md
├── start-all-demo.ps1                   # Script 1-Click bật đủ 3 tầng (5678 + 3001 + 5173)
├── start-n8n.ps1                        # Bật n8n + Least-Privilege Sandbox + Console Debug Log
├── data/                                # Dữ liệu động (Orders CSV, Stress Test CSV, App Reviews CSV, Knowledge Base JSON)
├── reports/                             # File CSV UTF-8 BOM, HTML Portal & gói .eml xuất ra
├── workflows/                           # Bản backup JSON của toàn bộ workflow n8n
├── scripts/                             # Script build workflow & kiểm thử End-to-End
├── server/                              # Express API Gateway + Job Logger (`server/jobs/<job_id>/`)
└── web/                                 # React 19 + Tailwind CSS v4 Command Center
```

## 4. State Management & Quy ước Dự án
- **State Management:** Sử dụng React `useState`/`useCallback` cục bộ theo đúng chuẩn right-sizing (5 view trong cùng ứng dụng điều phối, không lạm dụng Redux).
- **Backend Job Logging:** Mọi phiên gọi `/api/agent/run` đều ghi trực tiếp từng bước vào `server/jobs/<job_id>/{status.json, log.txt, llm_calls.json, api_calls.json, result.json, report.csv}`.
- **Bảo mật & RBAC:** Phân quyền tài liệu mật (`MAT-KT-99`) được cưỡng chế từ tầng Server Context (`userRole`) bên trong Code Tool, chống Prompt Injection. Không lưu API Key hay mật khẩu SMTP vào mã nguồn/Git.
