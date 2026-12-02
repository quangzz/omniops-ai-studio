# Script 1-Click khởi chạy toàn bộ OmniOps AI Studio cho buổi Demo Apero:
# 1. n8n Multi-Agent Engine   -> http://localhost:5678
# 2. Express API Gateway      -> http://localhost:3001
# 3. React Web Command Center -> http://localhost:5173

$root = $PSScriptRoot
Write-Host "=====================================================" -ForegroundColor Cyan
Write-Host "  OMNIOPS AI STUDIO - 1-CLICK DEMO LAUNCHER (APERO)  " -ForegroundColor Cyan
Write-Host "=====================================================" -ForegroundColor Cyan

# Mở cửa sổ 1: n8n Multi-Agent Engine
Start-Process powershell -ArgumentList "-NoExit", "-ExecutionPolicy", "Bypass", "-File", "`"$root\start-n8n.ps1`""

# Mở cửa sổ 2: Express API Gateway & Job Logger
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd `"$root\server`"; Write-Host '[BOOT] Starting Express API Gateway :3001' -ForegroundColor Green; node index.js"

# Mở cửa sổ 3: React Web App Command Center
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd `"$root\web`"; Write-Host '[BOOT] Starting React Web App :5173' -ForegroundColor Magenta; npm run dev"

Write-Host "`n[OK] Da khoi dong ca 3 dich vu:" -ForegroundColor Green
Write-Host "  - Web App Demo (trinh bay chinh): http://localhost:5173" -ForegroundColor White
Write-Host "  - n8n Multi-Agent Canvas:         http://localhost:5678" -ForegroundColor White
Write-Host "  - API Gateway Health Check:       http://localhost:3001/api/health" -ForegroundColor White
