# Script mở Cloudflare HTTPS Tunnel (tốc độ cao, không giới hạn băng thông) nối vào Backend local (cổng 3001)
# Dùng cùng Frontend đã deploy chính thức tại: https://omniops-ai-studio.vercel.app

Write-Host "==============================================================" -ForegroundColor Cyan
Write-Host "  CLOUDFLARE HTTPS TUNNEL -> LOCAL BACKEND (127.0.0.1:3001)   " -ForegroundColor Cyan
Write-Host "==============================================================" -ForegroundColor Cyan
Write-Host "[INFO] Sau khi hien link https://xxxx.trycloudflare.com, hay mo:" -ForegroundColor Yellow
Write-Host "       https://omniops-ai-studio.vercel.app/?api=https://xxxx.trycloudflare.com" -ForegroundColor Green
Write-Host ""
cloudflared tunnel --url http://127.0.0.1:3001 --no-autoupdate
