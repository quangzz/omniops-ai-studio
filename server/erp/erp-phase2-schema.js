/**
 * ERP Phase 2 Database Schema & Seed dữ liệu doanh nghiệp:
 * - Khách hàng CRM (customers) & Đơn hàng bán đa kênh OMS (sales_orders, sales_order_lines) có giữ chỗ tồn kho (reserved)
 * - Nhà cung cấp (suppliers) & Đơn mua hàng PO (purchase_orders, purchase_order_lines)
 * - Luồng Phê duyệt Đa cấp (approval_requests) gắn chặt với PO, Đề xuất chi phí & Điều chỉnh kho
 */

import crypto from 'node:crypto';

/** Khởi tạo toàn bộ bảng ERP Phase 2 (chuẩn ANSI SQL chạy SQLite WAL, sẵn sàng chuyển PostgreSQL) */
export function initErpPhase2Schema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      phone TEXT DEFAULT '',
      email TEXT DEFAULT '',
      channel TEXT NOT NULL DEFAULT 'Shopee',
      tier TEXT NOT NULL DEFAULT 'RETAIL',
      address TEXT DEFAULT '',
      total_orders INTEGER NOT NULL DEFAULT 0,
      total_spent_vnd REAL NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS suppliers (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      contact_name TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      email TEXT DEFAULT '',
      lead_time_days INTEGER NOT NULL DEFAULT 5,
      payment_terms TEXT DEFAULT 'Công nợ 15 ngày',
      rating REAL NOT NULL DEFAULT 4.8,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sales_orders (
      id TEXT PRIMARY KEY,
      order_no TEXT NOT NULL UNIQUE,
      customer_id TEXT,
      customer_name TEXT NOT NULL,
      channel TEXT NOT NULL DEFAULT 'Shopee',
      warehouse_id TEXT NOT NULL DEFAULT 'wh_hn_main',
      status TEXT NOT NULL DEFAULT 'DRAFT',
      payment_status TEXT NOT NULL DEFAULT 'UNPAID',
      subtotal_vnd REAL NOT NULL DEFAULT 0,
      platform_fee_vnd REAL NOT NULL DEFAULT 0,
      net_receivable_vnd REAL NOT NULL DEFAULT 0,
      total_cogs_vnd REAL NOT NULL DEFAULT 0,
      stock_reserved INTEGER NOT NULL DEFAULT 0,
      voucher_no TEXT DEFAULT '',
      note TEXT DEFAULT '',
      created_by TEXT NOT NULL,
      created_role TEXT NOT NULL,
      confirmed_at TEXT,
      fulfilled_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_so_status ON sales_orders (status, created_at DESC);

    CREATE TABLE IF NOT EXISTS sales_order_lines (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL,
      sku TEXT NOT NULL,
      product_name TEXT NOT NULL,
      qty REAL NOT NULL,
      unit_price_vnd REAL NOT NULL DEFAULT 0,
      line_total_vnd REAL NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_so_lines_oid ON sales_order_lines (order_id);

    CREATE TABLE IF NOT EXISTS purchase_orders (
      id TEXT PRIMARY KEY,
      po_no TEXT NOT NULL UNIQUE,
      supplier_id TEXT,
      supplier_name TEXT NOT NULL,
      warehouse_id TEXT NOT NULL DEFAULT 'wh_hn_main',
      status TEXT NOT NULL DEFAULT 'PENDING_APPROVAL',
      total_qty REAL NOT NULL DEFAULT 0,
      total_amount_vnd REAL NOT NULL DEFAULT 0,
      expected_date TEXT DEFAULT '',
      received_voucher_no TEXT DEFAULT '',
      approval_id TEXT DEFAULT '',
      note TEXT DEFAULT '',
      created_by TEXT NOT NULL,
      created_role TEXT NOT NULL,
      approved_by TEXT,
      received_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_po_status ON purchase_orders (status, created_at DESC);

    CREATE TABLE IF NOT EXISTS purchase_order_lines (
      id TEXT PRIMARY KEY,
      po_id TEXT NOT NULL,
      sku TEXT NOT NULL,
      product_name TEXT NOT NULL,
      qty REAL NOT NULL,
      unit_cost_vnd REAL NOT NULL DEFAULT 0,
      line_total_vnd REAL NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_po_lines_pid ON purchase_order_lines (po_id);

    CREATE TABLE IF NOT EXISTS approval_requests (
      id TEXT PRIMARY KEY,
      request_no TEXT NOT NULL UNIQUE,
      request_type TEXT NOT NULL,
      ref_id TEXT DEFAULT '',
      ref_no TEXT DEFAULT '',
      title TEXT NOT NULL,
      description TEXT DEFAULT '',
      amount_vnd REAL NOT NULL DEFAULT 0,
      required_role TEXT NOT NULL DEFAULT 'bgd',
      status TEXT NOT NULL DEFAULT 'PENDING',
      requested_by TEXT NOT NULL,
      requested_role TEXT NOT NULL,
      decided_by TEXT,
      decided_role TEXT,
      decision_note TEXT DEFAULT '',
      decided_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_apr_status ON approval_requests (status, created_at DESC);
  `);

  seedErpPhase2IfEmpty(db);
}

/** Seed Khách hàng CRM, Nhà cung cấp, 1 Đơn OMS giữ chỗ & 1 PO chờ BGĐ duyệt */
function seedErpPhase2IfEmpty(db) {
  const supCount = db.prepare('SELECT COUNT(*) AS c FROM suppliers').get()?.c || 0;
  if (supCount > 0) return;

  const now = new Date().toISOString();
  const nextWeek = new Date(Date.now() + 5 * 86400_000).toISOString().slice(0, 10);

  const customers = [
    { id: 'cus_01', code: 'KH-DL-001', name: 'Công ty TNHH Cơ Khí Minh Phát (Đại lý B2B)', phone: '0912345601', email: 'muahang@minhphat.vn', channel: 'B2B_WHOLESALE', tier: 'VIP_B2B', address: 'Long Biên, Hà Nội', orders: 12, spent: 48500000 },
    { id: 'cus_02', code: 'KH-SHP-002', name: 'Nguyễn Văn Hùng (Shopee Mall)', phone: '0987654321', email: 'hung.nv@gmail.com', channel: 'Shopee', tier: 'RETAIL', address: 'Cầu Giấy, Hà Nội', orders: 3, spent: 2150000 },
    { id: 'cus_03', code: 'KH-TTS-003', name: 'Trần Thị Mai Linh (TikTok Creator)', phone: '0903456789', email: 'linh.creator@gmail.com', channel: 'TikTokShop', tier: 'VIP_RETAIL', address: 'Quận 3, TP.HCM', orders: 5, spent: 6400000 },
    { id: 'cus_04', code: 'KH-B2B-004', name: 'Studio Media Hoàng Gia (B2B)', phone: '0938112233', email: 'ops@hoanggiastudio.vn', channel: 'B2B_WHOLESALE', tier: 'VIP_B2B', address: 'Đống Đa, Hà Nội', orders: 7, spent: 31200000 },
  ];

  const suppliers = [
    { id: 'sup_cnc_bn', code: 'NCC-CNC-01', name: 'Xưởng Gia Công CNC Chính Xác Bắc Ninh', contact: 'Anh Hoàng Mạnh', phone: '0918223344', email: 'sales@cncbacninh.vn', lead: 4, terms: 'Thanh toán 30% cọc / 70% sau nhận hàng', rating: 4.9 },
    { id: 'sup_studio_ac', code: 'NCC-AP-02', name: 'Công ty Thiết bị Studio & Media Á Châu', contact: 'Chị Thảo Vy', phone: '0909887766', email: 'b2b@studioachau.vn', lead: 6, terms: 'Công nợ 15 ngày xuất VAT', rating: 4.7 },
    { id: 'sup_pack_vn', code: 'NCC-PK-03', name: 'Tổng kho Bao bì & Phụ kiện TMĐT Việt', contact: 'Anh Đức Anh', phone: '0966554433', email: 'order@baobiviet.vn', lead: 2, terms: 'Thanh toán chuyển khoản cuối tháng', rating: 4.8 },
  ];

  db.exec('BEGIN IMMEDIATE');
  try {
    const cStmt = db.prepare(
      `INSERT INTO customers (id, code, name, phone, email, channel, tier, address, total_orders, total_spent_vnd, active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
    );
    for (const c of customers) {
      cStmt.run(c.id, c.code, c.name, c.phone, c.email, c.channel, c.tier, c.address, c.orders, c.spent, now, now);
    }

    const sStmt = db.prepare(
      `INSERT INTO suppliers (id, code, name, contact_name, phone, email, lead_time_days, payment_terms, rating, active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
    );
    for (const s of suppliers) {
      sStmt.run(s.id, s.code, s.name, s.contact, s.phone, s.email, s.lead, s.terms, s.rating, now, now);
    }

    // Seed 1 Đơn hàng OMS ở trạng thái DRAFT để người dùng bấm Xác nhận (Giữ chỗ) -> Xuất giao (Tách BOM) ngay
    const draftOrderId = 'so_seed_001';
    db.prepare(
      `INSERT INTO sales_orders
       (id, order_no, customer_id, customer_name, channel, warehouse_id, status, payment_status,
        subtotal_vnd, platform_fee_vnd, net_receivable_vnd, total_cogs_vnd, stock_reserved, voucher_no, note,
        created_by, created_role, confirmed_at, fulfilled_at, created_at, updated_at)
       VALUES (?, 'SO-202612-001', 'cus_01', 'Công ty TNHH Cơ Khí Minh Phát (Đại lý B2B)', 'B2B_WHOLESALE', 'wh_hn_main',
        'DRAFT', 'UNPAID', 1500000, 0, 1500000, 0, 0, '', 'Đơn đặt 2 bộ CNC-COMBO-A giao trong ngày (tách BOM DM-SKU-03)',
        'sale@omniops.local', 'sale', NULL, NULL, ?, ?)`
    ).run(draftOrderId, now, now);

    db.prepare(
      `INSERT INTO sales_order_lines (id, order_id, sku, product_name, qty, unit_price_vnd, line_total_vnd)
       VALUES (?, ?, 'CNC-COMBO-A', 'Combo CNC Toàn Diện A (3 món — Tách BOM DM-SKU-03)', 2, 750000, 1500000)`
    ).run(`sol_${crypto.randomBytes(4).toString('hex')}`, draftOrderId);

    // Seed 1 Đơn mua hàng PO bổ sung 2 mã sắp hết hàng (CNC-SKU-02 & AP-PRO-03) kèm Yêu cầu BGĐ duyệt
    const poId = 'po_seed_001';
    const aprId = 'apr_seed_001';
    const poTotal = 40 * 145000 + 25 * 195000; // 5.800.000 + 4.875.000 = 10.675.000 VNĐ

    db.prepare(
      `INSERT INTO purchase_orders
       (id, po_no, supplier_id, supplier_name, warehouse_id, status, total_qty, total_amount_vnd,
        expected_date, received_voucher_no, approval_id, note, created_by, created_role, approved_by, received_at, created_at, updated_at)
       VALUES (?, 'PO-202612-001', 'sup_cnc_bn', 'Xưởng Gia Công CNC Chính Xác Bắc Ninh', 'wh_hn_main',
        'PENDING_APPROVAL', 65, ?, ?, '', ?, 'Nhập bổ sung tự động cho 2 SKU dưới định mức tồn tối thiểu',
        'kho@omniops.local', 'kho', NULL, NULL, ?, ?)`
    ).run(poId, poTotal, nextWeek, aprId, now, now);

    const poLineStmt = db.prepare(
      `INSERT INTO purchase_order_lines (id, po_id, sku, product_name, qty, unit_cost_vnd, line_total_vnd)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    poLineStmt.run(`pol_${crypto.randomBytes(4).toString('hex')}`, poId, 'CNC-SKU-02', 'Bộ Gá Nhôm CNC Chính Xác Cao', 40, 145000, 5800000);
    poLineStmt.run(`pol_${crypto.randomBytes(4).toString('hex')}`, poId, 'AP-PRO-03', 'Micro Không Dây Livestream Pro 03', 25, 195000, 4875000);

    db.prepare(
      `INSERT INTO approval_requests
       (id, request_no, request_type, ref_id, ref_no, title, description, amount_vnd, required_role, status,
        requested_by, requested_role, decided_by, decided_role, decision_note, decided_at, created_at)
       VALUES (?, 'APR-202612-001', 'PURCHASE_ORDER', ?, 'PO-202612-001',
        'Duyệt Đơn Mua Hàng Bổ Sung Tồn Kho PO-202612-001',
        'Đặt nhập 40x CNC-SKU-02 và 25x AP-PRO-03 đang dưới ngưỡng tồn tối thiểu tại Kho Tổng Hà Nội.',
        ?, 'bgd', 'PENDING', 'kho@omniops.local', 'kho', NULL, NULL, '', NULL, ?)`
    ).run(aprId, poId, poTotal, now);

    db.exec('COMMIT');
    console.log('[DEBUG][erp-phase2-schema] Đã seed 4 khách hàng CRM, 3 nhà cung cấp, 1 đơn OMS và 1 PO chờ BGĐ duyệt.');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Bỏ qua lỗi rollback
    }
    throw err;
  }
}
