<#
.SYNOPSIS
  Script triển khai 1 lệnh OmniOps SaaS Enterprise v6.0 trên Windows Server / On-Premise Docker Desktop.
.EXAMPLE
  .\scripts\deploy-production.ps1 -Mode local
  .\scripts\deploy-production.ps1 -Mode https -MigratePostgres
  .\scripts\deploy-production.ps1 -Mode named-tunnel
#>
param(
  [ValidateSet('local', 'https', 'named-tunnel')]
  [string]$Mode = 'local',
  [switch]$MigratePostgres
)

$ErrorActionPreference = 'Stop'
$RootDir = Split-Path -Parent $PSScriptRoot
Set-Location $RootDir

if (-not (Test-Path '.env')) {
  Write-Host '[INFO] Chưa có file .env -> tạo bản sao từ .env.production.example (hãy cập nhật secrets trước khi public!)' -ForegroundColor Yellow
  Copy-Item '.env.production.example' '.env'
}

Write-Host "[1/3] Build & khởi động cụm OmniOps SaaS v6.0 (Mode=$Mode)..." -ForegroundColor Cyan
if ($Mode -eq 'https') {
  docker compose --profile https up -d --build
} elseif ($Mode -eq 'named-tunnel') {
  docker compose --profile named-tunnel up -d --build
} else {
  docker compose up -d --build
}

Write-Host '[2/3] Kiểm tra sức khỏe API Gateway (:3001)...' -ForegroundColor Cyan
$ok = $false
for ($i = 0; $i -lt 20; $i++) {
  try {
    $h = Invoke-RestMethod -Uri 'http://127.0.0.1:3001/api/health' -TimeoutSec 3
    if ($h.ok) {
      Write-Host "[OK] OmniOps Gateway v$($h.version) online! Tenants=$($h.saas.totalTenants)" -ForegroundColor Green
      $ok = $true
      break
    }
  } catch { Start-Sleep -Seconds 2 }
}
if (-not $ok) { throw 'Gateway chưa phản hồi sau 40 giây. Kiểm tra: docker compose logs gateway' }

if ($MigratePostgres) {
  Write-Host '[3/3] Chạy migrate 31 bảng Enterprise từ SQLite sang PostgreSQL...' -ForegroundColor Cyan
  node scripts/migrate_sqlite_to_postgres.js
} else {
  Write-Host '[3/3] Hoàn tất! Truy cập http://localhost:8080 (hoặc domain cố định đã cấu hình).' -ForegroundColor Green
}
