# Theo dõi Console Log & Báo lỗi thời gian thực của hệ thống n8n Multi-Agent
$logFile = Join-Path $PSScriptRoot "logs\n8n-debug.log"
Write-Host "[DEBUG][log-watcher] Dang theo doi: $logFile" -ForegroundColor Cyan
Write-Host "Nhan Ctrl+C de dung theo doi.`n" -ForegroundColor DarkGray

if (-not (Test-Path $logFile)) {
    Write-Host "Chua thay file log. Hay bat start-n8n.ps1 truoc." -ForegroundColor Yellow
    exit 1
}

Get-Content -Path $logFile -Wait -Tail 60 | ForEach-Object {
    if ($_ -match "ERROR|error|503|404|429|401|Failed|Exception") {
        Write-Host $_ -ForegroundColor Red
    } elseif ($_ -match "\[DEBUG\]|WARN|warn|retry|Fallback") {
        Write-Host $_ -ForegroundColor Yellow
    } else {
        Write-Host $_ -ForegroundColor Gray
    }
}
