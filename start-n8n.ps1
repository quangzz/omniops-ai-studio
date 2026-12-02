# Script khởi chạy n8n local kèm Full Console Debug Log & Error File Log
$logDir = Join-Path $PSScriptRoot "logs"
$reportsDir = Join-Path $PSScriptRoot "reports"
$dataDir = Join-Path $PSScriptRoot "data"
if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }
if (-not (Test-Path $reportsDir)) { New-Item -ItemType Directory -Path $reportsDir -Force | Out-Null }

$env:N8N_USER_FOLDER = Join-Path $PSScriptRoot ".n8n_local"
$env:GENERIC_TIMEZONE = "Asia/Ho_Chi_Minh"
$env:TZ = "Asia/Ho_Chi_Minh"
$env:N8N_PORT = "5678"
$env:N8N_SECURE_COOKIE = "false"

# Cấp quyền đọc/ghi tối thiểu cho node Read/Write Files trên n8n v2.x (chỉ mở reports & data)
$env:N8N_RESTRICT_FILE_ACCESS_TO = "$reportsDir;$dataDir"

# Bật Console Log báo lỗi & Debug chi tiết (xuất cả Terminal lẫn File)
$env:N8N_LOG_LEVEL = "debug"
$env:N8N_LOG_OUTPUT = "console,file"
$env:N8N_LOG_FILE_LOCATION = Join-Path $logDir "n8n-debug.log"
$env:N8N_LOG_FILE_MAXSIZE = "16"
$env:N8N_LOG_FILE_MAXCOUNT = "5"
$env:CODE_ENABLE_STDOUT = "true"

Write-Host "[DEBUG][n8n-boot] Khoi chay n8n tai: http://localhost:5678" -ForegroundColor Green
Write-Host "[DEBUG][n8n-boot] Thu muc du lieu: $env:N8N_USER_FOLDER" -ForegroundColor Cyan
Write-Host "[DEBUG][n8n-boot] Cho phep doc/ghi file tai: $env:N8N_RESTRICT_FILE_ACCESS_TO" -ForegroundColor Magenta
Write-Host "[DEBUG][n8n-boot] File console log: $env:N8N_LOG_FILE_LOCATION" -ForegroundColor Yellow
n8n start
