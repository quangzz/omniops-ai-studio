# Kiểm tra nhanh trạng thái toàn bộ dịch vụ nền OmniOps AI Studio
$serviceDir = $PSScriptRoot
$tunnelFile = Join-Path $serviceDir "current-tunnel-url.txt"
$pidFile = Join-Path $serviceDir "watchdog.pid"

Write-Host "=====================================================" -ForegroundColor Cyan
Write-Host "  OMNIOPS AI STUDIO - PERMANENT BACKEND STATUS       " -ForegroundColor Cyan
Write-Host "=====================================================" -ForegroundColor Cyan

$wdPid = if (Test-Path $pidFile) { (Get-Content $pidFile -Raw).Trim() } else { "" }
$wdAlive = if ($wdPid -and (Get-Process -Id $wdPid -ErrorAction SilentlyContinue)) { "RUNNING (PID=$wdPid)" } else { "STOPPED" }
Write-Host "Watchdog Service : $wdAlive"

try {
    $r1 = Invoke-WebRequest -Uri "http://127.0.0.1:5678/healthz" -UseBasicParsing -TimeoutSec 3
    Write-Host "n8n (:5678)      : ONLINE ($($r1.StatusCode))" -ForegroundColor Green
} catch { Write-Host "n8n (:5678)      : OFFLINE" -ForegroundColor Red }

try {
    $r2 = Invoke-WebRequest -Uri "http://127.0.0.1:3001/api/health" -UseBasicParsing -TimeoutSec 3
    Write-Host "API Gateway :3001: ONLINE ($($r2.StatusCode))" -ForegroundColor Green
} catch { Write-Host "API Gateway :3001: OFFLINE" -ForegroundColor Red }

$url = if (Test-Path $tunnelFile) { (Get-Content $tunnelFile -Raw).Trim() } else { "(chua co)" }
Write-Host "Tunnel URL       : $url" -ForegroundColor Yellow
if ($url -match "^https://") {
    try {
        $r3 = Invoke-WebRequest -Uri "$url/api/health" -UseBasicParsing -TimeoutSec 5
        Write-Host "Public HTTPS     : ONLINE ($($r3.StatusCode))" -ForegroundColor Green
    } catch { Write-Host "Public HTTPS     : KHONG TRUY CAP DUOC" -ForegroundColor Red }
}
Write-Host "Frontend Vercel  : https://omniops-ai-studio.vercel.app" -ForegroundColor Magenta
