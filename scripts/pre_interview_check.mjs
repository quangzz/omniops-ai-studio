// Script kiểm tra tự động 1 chạm (5 giây) trước giờ phỏng vấn Online:
// 1. Kiểm tra Express :3001, n8n :5678, SQLite WAL
// 2. Kiểm tra Cloudflare HTTPS Tunnel trên Raw CDN Gist thông suốt cho người bên ngoài bấm link
// 3. Tự động Reset dữ liệu Demo về trạng thái sạch chuẩn (100 sản phẩm · 3 đơn hàng · 3 tin Zalo)

const LOCAL_API = 'http://127.0.0.1:3001';
const GIST_RAW =
  'https://gist.githubusercontent.com/quangzz/8e01bc0a78127c53023fab33bbd86528/raw/omniops-tunnel.json';

async function main() {
  console.log('=== KIỂM TRA SẴN SÀNG TRƯỚC GIỜ PHỎNG VẤN ONLINE ===\n');

  // 1. Kiểm tra Backend Local & n8n
  const healthRes = await fetch(`${LOCAL_API}/api/health`);
  if (!healthRes.ok) throw new Error('Express Backend (:3001) chưa bật! Hãy chạy watchdog.ps1.');
  const health = await healthRes.json();
  console.log(
    `[1/4] Backend Local (:3001): OK | Database: ${health.storage?.journalMode} | n8n (:5678): ${
      health.n8n?.online ? 'LIVE' : 'Fallback Mode'
    }`
  );

  // 2. Reset dữ liệu MISA AMIS về bộ mẫu chuẩn sạch đẹp
  const resetRes = await fetch(`${LOCAL_API}/api/amis-bridge/reset-demo`, { method: 'POST' });
  const resetData = await resetRes.json();
  console.log(
    `[2/4] Đã làm sạch số liệu Demo: ${resetData.overview?.kpis?.totalAvailableUnits} sp · ${resetData.overview?.kpis?.syncedOrdersCount} đơn mẫu · ${resetData.overview?.kpis?.znsSentCount} tin Zalo`
  );

  // 3. Kiểm tra URL Tunnel công khai từ Gist CDN (để gửi vào ô chat Google Meet/Zoom cho Hội đồng cùng bấm)
  const gistRes = await fetch(`${GIST_RAW}?_t=${Date.now()}`);
  const gistJson = await gistRes.json();
  const tunnelUrl = gistJson?.apiBaseUrl;
  if (!tunnelUrl) throw new Error('Không đọc được apiBaseUrl từ Gist CDN.');

  const pubHealth = await fetch(`${tunnelUrl}/api/health`);
  if (!pubHealth.ok) throw new Error(`Tunnel công khai ${tunnelUrl} chưa thông suốt (HTTP ${pubHealth.status}).`);
  console.log(`[3/4] Đường truyền HTTPS Tunnel ra ngoài: OK (${tunnelUrl})`);

  console.log(
    `[4/4] SẴN SÀNG 100%! Link mở Share Screen & gửi vào khung chat Google Meet/Zoom:\n      👉 https://omniops-ai-studio.vercel.app/?tab=amis_bridge\n`
  );
}

main().catch((err) => {
  console.error('\n[LỖI CẦN XỬ LÝ TRƯỚC GIỜ PHỎNG VẤN]:', err.message);
  process.exit(1);
});
