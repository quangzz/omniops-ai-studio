/**
 * ERP Phase 3 Database Schema & Seed dữ liệu Tài chính – Kế toán chuẩn Doanh nghiệp:
 * - Danh mục tài khoản tiền (`finance_accounts`: Quỹ tiền mặt, Techcombank DN, Ví đối soát Sàn TMĐT)
 * - Sổ nhật ký Thu–Chi (`cashflow_entries`: Phiếu thu PT-* / Phiếu chi PC-*, định khoản TK Nợ/Có chuẩn TT200/133 MISA)
 * - Sổ Công nợ Phải thu / Phải trả (`ar_ap_ledgers`: AR từ OMS/Sàn TMĐT & AP từ PO Nhà cung cấp)
 */

import crypto from 'node:crypto';

/** Khởi tạo toàn bộ bảng Tài chính – Kế toán Phase 3 */
export function initErpPhase3Schema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS finance_accounts (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      account_type TEXT NOT NULL DEFAULT 'BANK',
      gl_code TEXT NOT NULL DEFAULT '1121',
      currency TEXT NOT NULL DEFAULT 'VND',
      opening_balance_vnd REAL NOT NULL DEFAULT 0,
      current_balance_vnd REAL NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS cashflow_entries (
      id TEXT PRIMARY KEY,
      entry_no TEXT NOT NULL UNIQUE,
      entry_type TEXT NOT NULL,
      account_id TEXT NOT NULL,
      category TEXT NOT NULL,
      gl_debit TEXT NOT NULL,
      gl_credit TEXT NOT NULL,
      amount_vnd REAL NOT NULL,
      counterparty_name TEXT DEFAULT '',
      ref_type TEXT DEFAULT 'MANUAL',
      ref_id TEXT DEFAULT '',
      note TEXT DEFAULT '',
      created_by TEXT NOT NULL,
      created_role TEXT NOT NULL,
      entry_date TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_cf_date ON cashflow_entries (entry_date DESC, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_cf_type ON cashflow_entries (entry_type);

    CREATE TABLE IF NOT EXISTS ar_ap_ledgers (
      id TEXT PRIMARY KEY,
      ledger_no TEXT NOT NULL UNIQUE,
      ledger_type TEXT NOT NULL,
      counterparty_id TEXT DEFAULT '',
      counterparty_name TEXT NOT NULL,
      ref_type TEXT NOT NULL,
      ref_id TEXT NOT NULL,
      ref_no TEXT NOT NULL,
      total_amount_vnd REAL NOT NULL,
      paid_amount_vnd REAL NOT NULL DEFAULT 0,
      remaining_vnd REAL NOT NULL,
      due_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'OPEN',
      note TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_arap_type_status ON ar_ap_ledgers (ledger_type, status);
    CREATE INDEX IF NOT EXISTS idx_arap_ref ON ar_ap_ledgers (ref_type, ref_id);
  `);

  seedErpFinanceIfEmpty(db);
}

/** Seed 3 tài khoản quỹ, các bút toán vận hành & công nợ mẫu chuẩn doanh nghiệp */
function seedErpFinanceIfEmpty(db) {
  const accCount = db.prepare('SELECT COUNT(*) AS c FROM finance_accounts').get()?.c || 0;
  if (accCount > 0) return;

  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  const due15 = new Date(Date.now() + 15 * 86400_000).toISOString().slice(0, 10);
  const overdue3 = new Date(Date.now() - 3 * 86400_000).toISOString().slice(0, 10);

  const accounts = [
    { id: 'acc_cash', code: 'ACC-CASH', name: 'Quỹ Tiền mặt Công ty', type: 'CASH', gl: '1111', open: 85_000_000, cur: 81_200_000 },
    { id: 'acc_bank_tcb', code: 'ACC-BANK-TCB', name: 'Techcombank DN (Tài khoản chính)', type: 'BANK', gl: '1121', open: 420_000_000, cur: 407_500_000 },
    { id: 'acc_wallet_ecom', code: 'ACC-WALLET-ECOM', name: 'Ví Đối soát Sàn Shopee / TikTok', type: 'EWALLET', gl: '131', open: 35_000_000, cur: 41_450_000 },
  ];

  db.exec('BEGIN IMMEDIATE');
  try {
    const accStmt = db.prepare(
      `INSERT INTO finance_accounts
       (id, code, name, account_type, gl_code, currency, opening_balance_vnd, current_balance_vnd, active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'VND', ?, ?, 1, ?, ?)`
    );
    for (const a of accounts) {
      accStmt.run(a.id, a.code, a.name, a.type, a.gl, a.open, a.cur, now, now);
    }

    // Bút toán mẫu Thu–Chi vận hành tháng hiện tại (OPEX + Thu tiền ví sàn)
    const cfStmt = db.prepare(
      `INSERT INTO cashflow_entries
       (id, entry_no, entry_type, account_id, category, gl_debit, gl_credit, amount_vnd, counterparty_name, ref_type, ref_id, note, created_by, created_role, entry_date, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ketoan@omniops.local', 'ke_toan', ?, ?)`
    );
    cfStmt.run(
      `cf_${crypto.randomBytes(4).toString('hex')}`,
      'PT-202612-001',
      'RECEIPT',
      'acc_wallet_ecom',
      'REVENUE_SETTLEMENT',
      '1121',
      '131',
      6_450_000,
      'Ví Shopee Mall (Đợt quyết toán tuần 1)',
      'ECOM_SETTLEMENT',
      'SHP-W1',
      'Quyết toán tiền đơn thành công Shopee về ví sàn',
      today,
      now
    );
    cfStmt.run(
      `cf_${crypto.randomBytes(4).toString('hex')}`,
      'PC-202612-001',
      'PAYMENT',
      'acc_bank_tcb',
      'OPEX_MARKETING',
      '641',
      '1121',
      8_500_000,
      'TikTok Ads & Meta Ads Billing',
      'MARKETING_UA',
      'UA-2026-12',
      'Chi ngân sách quảng cáo Performance Ads tuần 1',
      today,
      now
    );
    cfStmt.run(
      `cf_${crypto.randomBytes(4).toString('hex')}`,
      'PC-202612-002',
      'PAYMENT',
      'acc_bank_tcb',
      'OPEX_WAREHOUSE',
      '642',
      '1121',
      4_000_000,
      'KCN Quang Minh — Phí thuê kho & điện nước',
      'RENTAL',
      'WH-RENT-12',
      'Thanh toán chi phí vận hành Kho Tổng Hà Nội tháng 12',
      today,
      now
    );
    cfStmt.run(
      `cf_${crypto.randomBytes(4).toString('hex')}`,
      'PC-202612-003',
      'PAYMENT',
      'acc_cash',
      'OPEX_LOGISTICS',
      '641',
      '1111',
      3_800_000,
      'Tổng kho Bao bì & Vật tư đóng gói',
      'PACKAGING',
      'PK-1201',
      'Mua thùng carton, xốp chống sốc & tem vận đơn',
      today,
      now
    );

    // Công nợ mẫu: 1 Phải thu (AR) từ Đại lý B2B & 1 Phải trả (AP) cho Xưởng CNC Bắc Ninh
    const arapStmt = db.prepare(
      `INSERT INTO ar_ap_ledgers
       (id, ledger_no, ledger_type, counterparty_id, counterparty_name, ref_type, ref_id, ref_no,
        total_amount_vnd, paid_amount_vnd, remaining_vnd, due_date, status, note, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    arapStmt.run(
      'arap_seed_ar_01',
      'AR-202612-001',
      'AR',
      'cus_04',
      'Studio Media Hoàng Gia (B2B)',
      'OMS_SALES_ORDER',
      'so_legacy_b2b',
      'SO-202611-088',
      12_500_000,
      5_000_000,
      7_500_000,
      overdue3,
      'PARTIAL',
      'Công nợ đợt hàng Studio tháng 11 (đã thu 5tr, quá hạn 3 ngày)',
      now,
      now
    );
    arapStmt.run(
      'arap_seed_ap_01',
      'AP-202612-001',
      'AP',
      'sup_cnc_bn',
      'Xưởng Gia Công CNC Chính Xác Bắc Ninh',
      'PURCHASE_ORDER',
      'po_legacy_01',
      'PO-202611-045',
      9_200_000,
      0,
      9_200_000,
      due15,
      'OPEN',
      'Công nợ 70% còn lại lô phụ kiện CNC tháng 11',
      now,
      now
    );

    db.exec('COMMIT');
    console.log('[DEBUG][erp-phase3-schema] Đã seed 3 tài khoản quỹ, 4 bút toán thu-chi & 2 sổ công nợ AR/AP.');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Bỏ qua lỗi rollback
    }
    throw err;
  }
}
