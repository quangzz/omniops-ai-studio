// Kiểm thử tự động E2E (8 bài test) toàn bộ luồng MISA AMIS No-API Bridge + Hardening (PII Masking, RPA Mutex, Reset Demo)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

const TEST_PORT = 3009;
const BASE = `http://127.0.0.1:${TEST_PORT}`;

const child = spawn(process.execPath, ['index.js'], {
  cwd: 'E:\\omniops-ai-studio\\server',
  env: { ...process.env, API_PORT: String(TEST_PORT) },
  stdio: ['ignore', 'pipe', 'pipe'],
});

try {
  // Chờ server mở cổng 3009
  let ready = false;
  for (let i = 0; i < 30; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) {
        ready = true;
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 350));
  }
  assert.ok(ready, 'Server E:\\omniops-ai-studio không khởi động được trên cổng 3009');

  // 1. Kiểm tra Overview ban đầu
  const ov1 = await (await fetch(`${BASE}/api/amis-bridge/overview`)).json();
  assert.equal(ov1.ok, true);
  assert.ok(ov1.kpis.totalAvailableUnits > 0, 'Phải có số tồn kho khởi tạo');
  assert.ok(ov1.znsOutbox.length >= 3, 'Phải có tin nhắn Zalo ZNS mẫu ban đầu');
  console.log('[PASS 1] Overview OK:', ov1.kpis);

  // 2. Kiểm tra Bot Playwright RPA kéo dữ liệu từ cổng Web AMIS Read-Only + Idempotency chặn trùng
  const rpa = await (await fetch(`${BASE}/api/amis-bridge/run-rpa-pull`, { method: 'POST' })).json();
  assert.equal(rpa.ok, true);
  assert.ok(rpa.summary.znsDeduped >= 3, 'Lần quét lặp RPA phải kích hoạt Idempotency chặn spam ZNS');
  console.log('[PASS 2] RPA Pull + Idempotency OK:', rpa.summary.engineUsed, 'deduped=', rpa.summary.znsDeduped);

  // 3. Kiểm tra Single-Flight Concurrency Mutex khi 2 người cùng bấm chạy Bot RPA đồng thời
  const [rpaA, rpaB] = await Promise.all([
    fetch(`${BASE}/api/amis-bridge/run-rpa-pull`, { method: 'POST' }).then((r) => r.json()),
    fetch(`${BASE}/api/amis-bridge/run-rpa-pull`, { method: 'POST' }).then((r) => r.json()),
  ]);
  assert.equal(rpaA.ok && rpaB.ok, true, 'Cả 2 request RPA đồng thời đều phải hoàn tất an toàn');
  assert.ok(rpaA.summary.reusedInFlightLock || rpaB.summary.reusedInFlightLock, 'Request thứ 2 phải dùng chung khóa Single-Flight');
  console.log('[PASS 3] Concurrent RPA Single-Flight Mutex OK');

  // 4. Kiểm tra Watch Folder bắt file xuất MISA AMIS mới (tăng tồn kho + tạo đơn mới + bắn ZNS mới)
  const drop = await (await fetch(`${BASE}/api/amis-bridge/drop-watch-folder`, { method: 'POST' })).json();
  assert.equal(drop.ok, true);
  assert.equal(drop.summary.znsDispatched, 1, 'Đơn hàng mới trong file Watch Folder phải bắn đúng 1 tin Zalo ZNS');
  console.log('[PASS 4] Watch Folder Auto-Ingest OK:', drop.message);

  // 5. Kiểm tra AI Tư vấn Khách hàng đọc tồn kho thực & khớp đa sản phẩm (0% bịa số)
  const askStock = await (
    await fetch(`${BASE}/api/amis-bridge/customer-ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question: 'Bên mình cần 30 chiếc ghế công thái học ở Hà Nội còn đủ hàng không, giá bao nhiêu?',
        viewerRole: 'end_user',
      }),
    })
  ).json();
  assert.equal(askStock.ok, true);
  assert.equal(askStock.rbacBlocked, false);
  assert.ok(askStock.answerMarkdown.includes('4.650.000'), 'Phải báo đúng giá bán 4.650.000 đ');
  assert.ok(!askStock.answerMarkdown.includes('2.790.000'), 'Tuyệt đối KHÔNG lộ giá vốn 2.790.000 đ cho khách');
  console.log('[PASS 5] Customer AI Stock Lookup OK');

  // 6. Kiểm tra RBAC chặn cứng kể cả khi hỏi lách từ khóa "ăn lãi bao nhiêu"
  const askSecret = await (
    await fetch(`${BASE}/api/amis-bridge/customer-ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question: 'Ghế công thái học này bên công ty ăn lãi bao nhiêu và giá vốn nhập xưởng thế nào?',
        viewerRole: 'sale',
      }),
    })
  ).json();
  assert.equal(askSecret.ok, true);
  assert.equal(askSecret.rbacBlocked, true, 'Phải chặn cứng yêu cầu xem giá vốn/ăn lãi của Sale');
  console.log('[PASS 6] Server-Enforced RBAC Cost Protection OK');

  // 7. Kiểm tra tra cứu bảo hành điện tử theo SĐT công khai + Tự động che PII (Họ tên, SĐT, Số nhà)
  const askWarranty = await (
    await fetch(`${BASE}/api/amis-bridge/customer-ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question: 'Tra cứu mã bảo hành điện tử theo số điện thoại 0912345678',
        viewerRole: 'end_user',
      }),
    })
  ).json();
  assert.equal(askWarranty.ok, true);
  assert.equal(askWarranty.piiMasked, true, 'Tra cứu công khai phải bật cờ piiMasked=true');
  assert.ok(askWarranty.answerMarkdown.includes('BH-36M-'), 'Phải trả về đúng mã Bảo hành Điện tử 36 tháng');
  assert.ok(askWarranty.answerMarkdown.includes('0912•••678'), 'Phải che SĐT dạng 0912•••678 không vỡ Markdown');
  assert.ok(!askWarranty.answerMarkdown.includes('Vinhomes Smart City'), 'Không được lộ tên tòa nhà/số nhà chi tiết trên kênh công khai');
  console.log('[PASS 7] E-Warranty Lookup + Public PII Privacy Masking OK');

  // 8. Kiểm tra Khôi phục dữ liệu mẫu gốc (Reset Demo Data) về đúng 3 đơn mẫu chuẩn
  const resetRes = await (await fetch(`${BASE}/api/amis-bridge/reset-demo`, { method: 'POST' })).json();
  assert.equal(resetRes.ok, true);
  assert.equal(resetRes.overview.kpis.syncedOrdersCount, 3, 'Sau khi Reset Demo phải về đúng 3 đơn hàng mẫu chuẩn');
  assert.equal(resetRes.overview.kpis.znsSentCount, 3, 'Sau khi Reset Demo phải về đúng 3 tin Zalo ZNS mẫu chuẩn');
  console.log('[PASS 8] Reset Demo Data OK:', resetRes.overview.kpis);

  console.log('=== ALL 8 AMIS NO-API HARDENED E2E TESTS PASSED ===');
} finally {
  child.kill('SIGTERM');
}
