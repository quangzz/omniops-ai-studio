# Dừng sạch toàn bộ dịch vụ nền OmniOps AI Studio (Watchdog + cloudflared + Express + n8n)
$pidFile = Join-Path $PSScriptRoot "watchdog.pid"
if (Test-Path $pidFile) {
    $wdPid = (Get-Content $pidFile -Raw).Trim()
    if ($wdPid) { Stop-Process -Id $wdPid -Force -ErrorAction SilentlyContinue }
    Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
}
Get-Process -Name "cloudflared" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" | Where-Object {
    ($_.CommandLine -match "n8n\\bin\\n8n") -or ($_.CommandLine -match "n8n\s+start") -or ($_.CommandLine -match "n8n-lab\\server\\index\.js") -or ($_.CommandLine -match "omniops-ai-studio\\server\\index\.js")
} | ForEach-Object {
    Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
}
Write-Host "[OK] Da dung toan bo dich vu nen OmniOps AI Studio." -ForegroundColor Yellow
