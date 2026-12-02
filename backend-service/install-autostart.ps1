# Cài đặt tự khởi động ngầm OmniOps AI Studio Backend mỗi khi đăng nhập Windows (không cần quyền Admin)
$startupDir = [Environment]::GetFolderPath("Startup")
$targetVbs = Join-Path $PSScriptRoot "launch-hidden.vbs"
$startupVbs = Join-Path $startupDir "OmniOps-AI-Studio-Backend.vbs"

$vbsContent = @"
' Tu khoi dong ngam OmniOps AI Studio Backend (n8n + Express Gateway + Cloudflare Tunnel + Gist Sync)
Set shell = CreateObject("WScript.Shell")
shell.Run "wscript.exe ""$targetVbs""", 0, False
"@

Set-Content -Path $startupVbs -Value $vbsContent -Encoding ASCII
Write-Host "[OK] Da cai tu khoi dong cung Windows tai:" -ForegroundColor Green
Write-Host "     $startupVbs" -ForegroundColor Cyan
