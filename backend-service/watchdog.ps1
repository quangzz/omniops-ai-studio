# Watchdog chạy ngầm độc lập cho OmniOps AI Studio:
# - Tự giữ sống n8n (:5678), Express API Gateway (:3001) và Cloudflare HTTPS Tunnel
# - Tự phát hiện URL https://xxxx.trycloudflare.com mới và đồng bộ lên GitHub Gist cho Frontend Vercel

$ErrorActionPreference = "SilentlyContinue"

# Chống chạy trùng lặp nhiều tiến trình Watchdog bằng Mutex toàn cục
$createdNew = $false
$mutex = New-Object System.Threading.Mutex($true, "Global\OmniOpsAIStudioWatchdogMutex", [ref]$createdNew)
if (-not $createdNew) {
    exit 0
}

$serviceDir = $PSScriptRoot
$rootDir = Split-Path -Parent $serviceDir
$logDir = Join-Path $rootDir "logs"
$reportsDir = Join-Path $rootDir "reports"
$dataDir = Join-Path $rootDir "data"
$serverDir = Join-Path $rootDir "server"
$gistId = "8e01bc0a78127c53023fab33bbd86528"

foreach ($d in @($logDir, $reportsDir, $dataDir)) {
    if (-not (Test-Path $d)) { New-Item -ItemType Directory -Path $d -Force | Out-Null }
}

$watchdogLog = Join-Path $logDir "watchdog.log"
$n8nOutLog = Join-Path $logDir "n8n-service.log"
$n8nErrLog = Join-Path $logDir "n8n-service-err.log"
$gwOutLog = Join-Path $logDir "gateway-service.log"
$gwErrLog = Join-Path $logDir "gateway-service-err.log"
$cfOutLog = Join-Path $logDir "cloudflared-service.log"
$cfErrLog = Join-Path $logDir "cloudflared-service-err.log"
$tunnelUrlFile = Join-Path $serviceDir "current-tunnel-url.txt"
$tunnelJsonFile = Join-Path $serviceDir "omniops-tunnel.json"
$pidFile = Join-Path $serviceDir "watchdog.pid"

Set-Content -Path $pidFile -Value $PID -Encoding UTF8

function Write-WatchdogLog([string]$msg) {
    $ts = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
    Add-Content -Path $watchdogLog -Value "[$ts] $msg" -Encoding UTF8
}

function Test-HttpOk([string]$url, [int]$timeoutSec = 4) {
    try {
        $resp = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec $timeoutSec
        return ($resp.StatusCode -ge 200 -and $resp.StatusCode -lt 300)
    } catch {
        return $false
    }
}

function Ensure-N8nRunning {
    if (Test-HttpOk "http://127.0.0.1:5678/healthz" 3) { return $true }

    # Chỉ nhận diện đúng tiến trình n8n thực sự (tránh khớp nhầm tên thư mục 'n8n-lab' của Vite/Express)
    $existing = Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" | Where-Object {
        ($_.CommandLine -match "n8n\\bin\\n8n") -or ($_.CommandLine -match "n8n\s+start")
    }
    if ($existing) {
        Write-WatchdogLog "[WAIT] n8n dang khoi dong (PID=$($existing[0].ProcessId))..."
        return $false
    }

    Write-WatchdogLog "[START] Dang khoi chay n8n Multi-Agent Engine (:5678)..."
    $localN8nFolder = Join-Path $rootDir ".n8n_local"
    $legacyN8nFolder = "C:\Users\Admin\.gemini\antigravity\scratch\n8n-lab\.n8n_local"
    if (Test-Path $localN8nFolder) {
        $env:N8N_USER_FOLDER = $localN8nFolder
    } elseif (Test-Path $legacyN8nFolder) {
        $env:N8N_USER_FOLDER = $legacyN8nFolder
    } else {
        $env:N8N_USER_FOLDER = $localN8nFolder
    }
    $env:GENERIC_TIMEZONE = "Asia/Ho_Chi_Minh"
    $env:TZ = "Asia/Ho_Chi_Minh"
    $env:N8N_PORT = "5678"
    $env:N8N_SECURE_COOKIE = "false"
    $env:N8N_RESTRICT_FILE_ACCESS_TO = "$reportsDir;$dataDir;C:\Users\Admin\.gemini\antigravity\scratch\n8n-lab\reports;C:\Users\Admin\.gemini\antigravity\scratch\n8n-lab\data"
    $env:N8N_LOG_LEVEL = "info"
    $env:N8N_LOG_OUTPUT = "file"
    $env:N8N_LOG_FILE_LOCATION = Join-Path $logDir "n8n-debug.log"
    $env:CODE_ENABLE_STDOUT = "true"

    Start-Process -FilePath "cmd.exe" `
        -ArgumentList "/c n8n start" `
        -WorkingDirectory $rootDir `
        -WindowStyle Hidden `
        -RedirectStandardOutput $n8nOutLog `
        -RedirectStandardError $n8nErrLog | Out-Null
    return $false
}

function Ensure-GatewayRunning {
    if (Test-HttpOk "http://127.0.0.1:3001/api/health" 3) { return $true }

    $existing = Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" | Where-Object {
        $_.CommandLine -match "index\.js" -and ($_.CommandLine -match "omniops-ai-studio" -or $_.CommandLine -match "n8n-lab")
    }
    if ($existing) {
        Write-WatchdogLog "[WAIT] Express API Gateway dang khoi dong..."
        return $false
    }

    Write-WatchdogLog "[START] Dang khoi chay Express API Gateway (:3001)..."
    Start-Process -FilePath "node.exe" `
        -ArgumentList "`"$(Join-Path $serverDir 'index.js')`"" `
        -WorkingDirectory $serverDir `
        -WindowStyle Hidden `
        -RedirectStandardOutput $gwOutLog `
        -RedirectStandardError $gwErrLog | Out-Null
    return $false
}

function Sync-TunnelUrlToGist([string]$tunnelUrl) {
    $payload = @{
        service    = "omniops-ai-studio"
        apiBaseUrl = $tunnelUrl
        updatedAt  = (Get-Date).ToString("yyyy-MM-ddTHH:mm:ssK")
        note       = "Public HTTPS tunnel endpoint for OmniOps AI Studio (auto-synced by local watchdog)"
    } | ConvertTo-Json -Depth 3

    # Ghi file UTF-8 KHÔNG CÓ BOM để trình duyệt JS (JSON.parse) đọc 100% chuẩn xác
    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($tunnelUrlFile, $tunnelUrl, $utf8NoBom)
    [System.IO.File]::WriteAllText($tunnelJsonFile, $payload, $utf8NoBom)

    $ghCmd = (Get-Command gh -ErrorAction SilentlyContinue).Source
    if (-not $ghCmd) { $ghCmd = "C:\Program Files\GitHub CLI\gh.exe" }
    if (Test-Path $ghCmd) {
        Write-WatchdogLog "[SYNC] Dang cap nhat Tunnel URL len GitHub Gist ($gistId): $tunnelUrl"
        & $ghCmd gist edit $gistId -f "omniops-tunnel.json" $tunnelJsonFile 2>&1 | Out-Null
        if ($LASTEXITCODE -eq 0) {
            Write-WatchdogLog "[SYNC-OK] Da dong bo thanh cong Tunnel URL len GitHub Gist!"
        } else {
            Write-WatchdogLog "[SYNC-WARN] Khong the cap nhat GitHub Gist (exit=$LASTEXITCODE)"
        }
    }
}

$tunnelFailCount = 0

function Ensure-CloudflareTunnelRunning {
    $currentUrl = if (Test-Path $tunnelUrlFile) { (Get-Content $tunnelUrlFile -Raw).Trim() } else { "" }
    $cfProc = Get-Process -Name "cloudflared" -ErrorAction SilentlyContinue

    if ($cfProc -and $currentUrl -match "^https://[a-z0-9-]+\.trycloudflare\.com$") {
        if (Test-HttpOk "$currentUrl/api/health" 5) {
            $script:tunnelFailCount = 0
            return $true
        }
        $script:tunnelFailCount += 1
        Write-WatchdogLog "[WARN] Tunnel health fail #$($script:tunnelFailCount) cho $currentUrl"
        if ($script:tunnelFailCount -lt 3) { return $false }
    }

    # Dọn tiến trình cloudflared cũ bị treo nếu có
    if ($cfProc) {
        Write-WatchdogLog "[RESTART] Dung cloudflared cu de tao ket noi moi..."
        $cfProc | Stop-Process -Force -ErrorAction SilentlyContinue
        Start-Sleep -Seconds 1
    }

    if (Test-Path $cfOutLog) { Remove-Item $cfOutLog -Force -ErrorAction SilentlyContinue }
    if (Test-Path $cfErrLog) { Remove-Item $cfErrLog -Force -ErrorAction SilentlyContinue }

    $cfExe = (Get-Command cloudflared -ErrorAction SilentlyContinue).Source
    if (-not $cfExe) { $cfExe = "C:\Program Files (x86)\cloudflared\cloudflared.exe" }

    Write-WatchdogLog "[START] Dang mo Cloudflare Quick Tunnel toi http://127.0.0.1:3001 ..."
    Start-Process -FilePath $cfExe `
        -ArgumentList "tunnel --url http://127.0.0.1:3001 --no-autoupdate" `
        -WorkingDirectory $rootDir `
        -WindowStyle Hidden `
        -RedirectStandardOutput $cfOutLog `
        -RedirectStandardError $cfErrLog | Out-Null

    # Chờ tối đa 24 giây để đọc link https://xxxx.trycloudflare.com từ log
    $newUrl = ""
    for ($i = 0; $i -lt 24; $i++) {
        Start-Sleep -Seconds 1
        $combined = ""
        if (Test-Path $cfErrLog) { $combined += (Get-Content $cfErrLog -Raw -ErrorAction SilentlyContinue) }
        if (Test-Path $cfOutLog) { $combined += (Get-Content $cfOutLog -Raw -ErrorAction SilentlyContinue) }
        if ($combined -match "https://[a-z0-9-]+\.trycloudflare\.com") {
            $newUrl = $Matches[0]
            break
        }
    }

    if ($newUrl) {
        Write-WatchdogLog "[TUNNEL-OK] Phat hien Tunnel URL moi: $newUrl"
        Start-Sleep -Seconds 2
        Sync-TunnelUrlToGist $newUrl
        $script:tunnelFailCount = 0
        return $true
    } else {
        Write-WatchdogLog "[TUNNEL-ERR] Chua doc duoc URL sau 24s, se thu lai o chu ky tiep theo."
        return $false
    }
}

Write-WatchdogLog "================================================================"
Write-WatchdogLog "[BOOT] OmniOps AI Studio Permanent Watchdog STARTED (PID=$PID)"
Write-WatchdogLog "================================================================"

try {
    while ($true) {
        $n8nOk = Ensure-N8nRunning
        $gwOk = Ensure-GatewayRunning
        if ($gwOk) {
            Ensure-CloudflareTunnelRunning | Out-Null
        }
        Start-Sleep -Seconds 15
    }
} finally {
    Write-WatchdogLog "[STOP] Watchdog stopped."
    if ($mutex) {
        $mutex.ReleaseMutex() | Out-Null
        $mutex.Dispose()
    }
}
