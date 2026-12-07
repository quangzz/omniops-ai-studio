/**
 * ERP Phase 1 Database Schema & Seed dữ liệu doanh nghiệp chuẩn Thương mại Đa kênh / TMĐT:
 * - Thiết kế thuần ANSI SQL trên SQLite WAL (chuyển sang PostgreSQL không phải đổi nghiệp vụ)
 * - Bao gồm: Đa kho (warehouses), Master SKU (products), Định mức Combo (product_bom_items),
 *   Tồn kho hiện thời (inventory_balances), Chứng từ Kho (stock_vouchers + stock_voucher_lines),
 *   Thẻ kho bất biến (stock_ledger) và Nhật ký kiểm toán (erp_audit_logs).
 * - Khớp 100% với bộ SKU thực tế trong CSV (CNC-* & AP-*) và SOP nội bộ (DM-SKU-03, QT-KHO-01, MAT-KT-99).
 */

import crypto from 'node:crypto';
import { initErpPhase2Schema } from './erp-phase2-schema.js';
import { initErpPhase3Schema } from './erp-phase3-schema.js';

/** Khởi tạo toàn bộ bảng ERP Phase 1 (an toàn khi gọi lặp với IF NOT EXISTS) */
export function initErpSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS warehouses (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      warehouse_type TEXT NOT NULL DEFAULT 'MAIN',
      address TEXT NOT NULL DEFAULT '',
      is_default INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS products (
      sku TEXT PRIMARY KEY,
      barcode TEXT DEFAULT '',
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Hàng hóa',
      product_type TEXT NOT NULL DEFAULT 'SINGLE',
      unit TEXT NOT NULL DEFAULT 'Cái',
      sell_price_vnd REAL NOT NULL DEFAULT 0,
      cost_price_vnd REAL NOT NULL DEFAULT 0,
      min_stock_level INTEGER NOT NULL DEFAULT 10,
      reorder_qty INTEGER NOT NULL DEFAULT 30,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS product_bom_items (
      id TEXT PRIMARY KEY,
      parent_sku TEXT NOT NULL,
      component_sku TEXT NOT NULL,
      qty_per_combo REAL NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL,
      UNIQUE (parent_sku, component_sku)
    );
    CREATE INDEX IF NOT EXISTS idx_bom_parent ON product_bom_items (parent_sku);

    CREATE TABLE IF NOT EXISTS inventory_balances (
      warehouse_id TEXT NOT NULL,
      sku TEXT NOT NULL,
      on_hand REAL NOT NULL DEFAULT 0,
      reserved REAL NOT NULL DEFAULT 0,
      available REAL NOT NULL DEFAULT 0,
      avg_unit_cost_vnd REAL NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (warehouse_id, sku)
    );
    CREATE INDEX IF NOT EXISTS idx_inv_sku ON inventory_balances (sku);

    CREATE TABLE IF NOT EXISTS stock_vouchers (
      id TEXT PRIMARY KEY,
      voucher_no TEXT NOT NULL UNIQUE,
      voucher_type TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'POSTED',
      warehouse_id TEXT NOT NULL,
      target_warehouse_id TEXT,
      supplier_name TEXT DEFAULT '',
      ref_type TEXT DEFAULT 'MANUAL',
      ref_id TEXT DEFAULT '',
      note TEXT DEFAULT '',
      total_qty REAL NOT NULL DEFAULT 0,
      total_cost_vnd REAL NOT NULL DEFAULT 0,
      bom_exploded_count INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL,
      created_role TEXT NOT NULL,
      approved_by TEXT,
      posted_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_vouchers_created ON stock_vouchers (created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_vouchers_ref ON stock_vouchers (ref_type, ref_id);

    CREATE TABLE IF NOT EXISTS stock_voucher_lines (
      id TEXT PRIMARY KEY,
      voucher_id TEXT NOT NULL,
      input_sku TEXT NOT NULL,
      resolved_sku TEXT NOT NULL,
      is_from_bom INTEGER NOT NULL DEFAULT 0,
      parent_combo_sku TEXT,
      qty REAL NOT NULL,
      unit_cost_vnd REAL NOT NULL DEFAULT 0,
      total_cost_vnd REAL NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_voucher_lines_vid ON stock_voucher_lines (voucher_id);

    CREATE TABLE IF NOT EXISTS stock_ledger (
      id TEXT PRIMARY KEY,
      voucher_id TEXT NOT NULL,
      voucher_no TEXT NOT NULL,
      warehouse_id TEXT NOT NULL,
      sku TEXT NOT NULL,
      movement_type TEXT NOT NULL,
      qty_delta REAL NOT NULL,
      balance_after REAL NOT NULL,
      unit_cost_vnd REAL NOT NULL DEFAULT 0,
      total_value_vnd REAL NOT NULL DEFAULT 0,
      ref_order_id TEXT DEFAULT '',
      note TEXT DEFAULT '',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ledger_sku_time ON stock_ledger (sku, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_ledger_wh_time ON stock_ledger (warehouse_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS erp_audit_logs (
      id TEXT PRIMARY KEY,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      action TEXT NOT NULL,
      actor_email TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      before_json TEXT,
      after_json TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_erp_audit_created ON erp_audit_logs (created_at DESC);
  `);

  seedErpMasterDataIfEmpty(db);
  initErpPhase2Schema(db);
  initErpPhase3Schema(db);
}

/** Seed dữ liệu Kho, Master SKU, BOM Combo và Tồn đầu kỳ khớp hoàn toàn với dataset mẫu của doanh nghiệp */
function seedErpMasterDataIfEmpty(db) {
  const whCount = db.prepare('SELECT COUNT(*) AS c FROM warehouses').get()?.c || 0;
  if (whCount > 0) return;

  const now = new Date().toISOString();

  const warehouses = [
    {
      id: 'wh_hn_main',
      code: 'WH-HN-MAIN',
      name: 'Kho Tổng Hà Nội (Fulfillment)',
      type: 'MAIN',
      address: 'KCN Quang Minh, Mê Linh, Hà Nội',
      isDefault: 1,
    },
    {
      id: 'wh_return',
      code: 'WH-RETURN',
      name: 'Kho Hoàn & Kiểm định Sàn TMĐT',
      type: 'RETURN',
      address: 'Khu B — Kho Tổng Hà Nội (SLA 24h QT-KHO-01)',
      isDefault: 0,
    },
    {
      id: 'wh_hcm',
      code: 'WH-HCM',
      name: 'Kho Chi nhánh TP.HCM',
      type: 'BRANCH',
      address: 'Quận 12, TP. Hồ Chí Minh',
      isDefault: 0,
    },
  ];

  // Giá vốn SKU chủ lực CNC-SKU-01 = 115.000 VNĐ (khớp chính xác biên LN 54% trong MAT-KT-99)
  const products = [
    { sku: 'CNC-SKU-01', barcode: '8936011000011', name: 'Phụ kiện CNC Chủ lực Bản Tiêu chuẩn', category: 'Nhóm CNC', type: 'SINGLE', unit: 'Cái', sell: 250000, cost: 115000, min: 15, reorder: 50, initHn: 42, initHcm: 12 },
    { sku: 'CNC-SKU-02', barcode: '8936011000028', name: 'Bộ Gá Nhôm CNC Chính Xác Cao', category: 'Nhóm CNC', type: 'SINGLE', unit: 'Bộ', sell: 320000, cost: 145000, min: 10, reorder: 40, initHn: 6, initHcm: 3 },
    { sku: 'CNC-SKU-03', barcode: '8936011000035', name: 'Mô-đun Nâng Cấp CNC Thế Hệ 2', category: 'Nhóm CNC', type: 'SINGLE', unit: 'Cái', sell: 300000, cost: 138000, min: 12, reorder: 35, initHn: 28, initHcm: 8 },
    { sku: 'CNC-COMBO-A', barcode: '8936011000998', name: 'Combo CNC Toàn Diện A (3 món — Tách BOM DM-SKU-03)', category: 'Combo TMĐT', type: 'COMBO', unit: 'Combo', sell: 750000, cost: 398000, min: 5, reorder: 20, initHn: 0, initHcm: 0 },
    { sku: 'AP-PRO-01', barcode: '8936022000014', name: 'Đèn Studio AI Pro Series 01', category: 'Nhóm Studio/Retail', type: 'SINGLE', unit: 'Bộ', sell: 320000, cost: 140000, min: 12, reorder: 40, initHn: 35, initHcm: 10 },
    { sku: 'AP-PRO-02', barcode: '8936022000021', name: 'Chân Tripod Quay Reels Pro 02', category: 'Nhóm Studio/Retail', type: 'SINGLE', unit: 'Cái', sell: 320000, cost: 142000, min: 10, reorder: 30, initHn: 24, initHcm: 6 },
    { sku: 'AP-PRO-03', barcode: '8936022000038', name: 'Micro Không Dây Livestream Pro 03', category: 'Nhóm Studio/Retail', type: 'SINGLE', unit: 'Bộ', sell: 440000, cost: 195000, min: 8, reorder: 25, initHn: 4, initHcm: 2 },
    { sku: 'AP-LITE-03', barcode: '8936022000045', name: 'Phông Nền Tách Nền AI Lite 03', category: 'Nhóm Studio/Retail', type: 'SINGLE', unit: 'Tấm', sell: 200000, cost: 88000, min: 15, reorder: 50, initHn: 52, initHcm: 15 },
    { sku: 'AP-COMBO-X', barcode: '8936022000984', name: 'Combo Creator Studio X (2xPRO-01 + PRO-02 + LITE-03)', category: 'Combo TMĐT', type: 'COMBO', unit: 'Combo', sell: 1250000, cost: 510000, min: 5, reorder: 15, initHn: 0, initHcm: 0 },
    { sku: 'AP-COMBO-Y', barcode: '8936022000991', name: 'Combo Livestream Y (PRO-01 + PRO-03 + LITE-03)', category: 'Combo TMĐT', type: 'COMBO', unit: 'Combo', sell: 950000, cost: 423000, min: 5, reorder: 15, initHn: 0, initHcm: 0 },
  ];

  // Định mức BOM chuẩn quy định DM-SKU-03
  const bomItems = [
    { parent: 'CNC-COMBO-A', comp: 'CNC-SKU-01', qty: 1 },
    { parent: 'CNC-COMBO-A', comp: 'CNC-SKU-02', qty: 1 },
    { parent: 'CNC-COMBO-A', comp: 'CNC-SKU-03', qty: 1 },
    { parent: 'AP-COMBO-X', comp: 'AP-PRO-01', qty: 2 },
    { parent: 'AP-COMBO-X', comp: 'AP-PRO-02', qty: 1 },
    { parent: 'AP-COMBO-X', comp: 'AP-LITE-03', qty: 1 },
    { parent: 'AP-COMBO-Y', comp: 'AP-PRO-01', qty: 1 },
    { parent: 'AP-COMBO-Y', comp: 'AP-PRO-03', qty: 1 },
    { parent: 'AP-COMBO-Y', comp: 'AP-LITE-03', qty: 1 },
  ];

  db.exec('BEGIN IMMEDIATE');
  try {
    const whStmt = db.prepare(
      `INSERT INTO warehouses (id, code, name, warehouse_type, address, is_default, active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`
    );
    for (const w of warehouses) {
      whStmt.run(w.id, w.code, w.name, w.type, w.address, w.isDefault, now, now);
    }

    const prodStmt = db.prepare(
      `INSERT INTO products
       (sku, barcode, name, category, product_type, unit, sell_price_vnd, cost_price_vnd, min_stock_level, reorder_qty, active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
    );
    for (const p of products) {
      prodStmt.run(p.sku, p.barcode, p.name, p.category, p.type, p.unit, p.sell, p.cost, p.min, p.reorder, now, now);
    }

    const bomStmt = db.prepare(
      `INSERT INTO product_bom_items (id, parent_sku, component_sku, qty_per_combo, updated_at)
       VALUES (?, ?, ?, ?, ?)`
    );
    for (const b of bomItems) {
      bomStmt.run(`bom_${crypto.randomBytes(5).toString('hex')}`, b.parent, b.comp, b.qty, now);
    }

    // Lập 1 Chứng từ Tồn đầu kỳ chính thức (PNK-OPENING-001) để Sổ cái Tồn kho hoàn toàn nhất quán từ ngày đầu
    const openVoucherId = 'vch_opening_001';
    const singleProducts = products.filter((p) => p.type === 'SINGLE');
    const totalInitQty = singleProducts.reduce((s, p) => s + p.initHn, 0);
    const totalInitValue = singleProducts.reduce((s, p) => s + p.initHn * p.cost, 0);

    db.prepare(
      `INSERT INTO stock_vouchers
       (id, voucher_no, voucher_type, status, warehouse_id, target_warehouse_id, supplier_name, ref_type, ref_id, note,
        total_qty, total_cost_vnd, bom_exploded_count, created_by, created_role, approved_by, posted_at, created_at)
       VALUES (?, 'PNK-OPENING-001', 'INBOUND_PO', 'POSTED', 'wh_hn_main', NULL, 'Tồn đầu kỳ ERP', 'OPENING_BALANCE', 'INIT-2026',
        'Khởi tạo tồn kho đầu kỳ Kho Tổng Hà Nội (chuẩn sổ cái kép)', ?, ?, 0, 'quangsicmedia@gmail.com', 'bgd', 'quangsicmedia@gmail.com', ?, ?)`
    ).run(openVoucherId, totalInitQty, totalInitValue, now, now);

    const balStmt = db.prepare(
      `INSERT INTO inventory_balances (warehouse_id, sku, on_hand, reserved, available, avg_unit_cost_vnd, updated_at)
       VALUES (?, ?, ?, 0, ?, ?, ?)`
    );
    const lineStmt = db.prepare(
      `INSERT INTO stock_voucher_lines (id, voucher_id, input_sku, resolved_sku, is_from_bom, parent_combo_sku, qty, unit_cost_vnd, total_cost_vnd)
       VALUES (?, ?, ?, ?, 0, NULL, ?, ?, ?)`
    );
    const ledStmt = db.prepare(
      `INSERT INTO stock_ledger (id, voucher_id, voucher_no, warehouse_id, sku, movement_type, qty_delta, balance_after, unit_cost_vnd, total_value_vnd, ref_order_id, note, created_by, created_at)
       VALUES (?, ?, 'PNK-OPENING-001', ?, ?, 'OPENING_IN', ?, ?, ?, ?, '', ?, 'quangsicmedia@gmail.com', ?)`
    );

    for (const p of singleProducts) {
      if (p.initHn > 0) {
        balStmt.run('wh_hn_main', p.sku, p.initHn, p.initHn, p.cost, now);
        lineStmt.run(`vl_${crypto.randomBytes(5).toString('hex')}`, openVoucherId, p.sku, p.sku, p.initHn, p.cost, p.initHn * p.cost);
        ledStmt.run(
          `led_${crypto.randomBytes(5).toString('hex')}`,
          openVoucherId,
          'wh_hn_main',
          p.sku,
          p.initHn,
          p.initHn,
          p.cost,
          p.initHn * p.cost,
          'Nhập tồn kho đầu kỳ Kho Tổng Hà Nội',
          now
        );
      }
      if (p.initHcm > 0) {
        balStmt.run('wh_hcm', p.sku, p.initHcm, p.initHcm, p.cost, now);
      }
    }

    db.exec('COMMIT');
    console.log('[DEBUG][erp-schema] Đã seed thành công 3 kho, 10 Master SKU, 9 định mức BOM và tồn đầu kỳ ERP.');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Bỏ qua lỗi rollback
    }
    throw err;
  }
}
