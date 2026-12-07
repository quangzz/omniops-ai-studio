/**
 * Lõi nghiệp vụ Tài chính – Kế toán Doanh nghiệp (ERP Phase 3 — khóa chặt RBAC `bgd` & `ke_toan` theo MAT-KT-99):
 * - Quản lý Sổ Quỹ & Tài khoản Ngân hàng (ACID transaction, chặn chi âm quỹ)
 * - Tự động ghi nhận Công nợ Phải thu (AR từ đơn bán OMS) & Phải trả (AP từ PO nhập kho)
 * - Thanh toán / Thu nợ 1 phần hoặc toàn phần -> tự hạch toán vào Sổ Quỹ & đồng bộ trạng thái đơn hàng
 * - Báo cáo Lãi lỗ (P&L) thời gian thực theo Kênh bán & Master SKU (Doanh thu - Phí sàn - COGS - OPEX = Net Profit)
 * - Xuất file CSV UTF-8 BOM định khoản Nợ/Có chuẩn Thông tư 200/133 sẵn sàng import vào MISA AMIS Kế toán
 */

import crypto from 'node:crypto';
import { getDb, withTransaction } from '../storage/db.js';
import { getActiveDataset } from '../data-store.js';
import { trackEvent } from '../analytics-store.js';

function nextFinSeqNo(tx, table, col, prefix) {
  const ym = new Date().toISOString().slice(0, 7).replace('-', '');
  const row = tx.prepare(`SELECT COUNT(*) AS cnt FROM ${table} WHERE ${col} LIKE ?`).get(`${prefix}-${ym}-%`);
  return `${prefix}-${ym}-${String(Number(row?.cnt || 0) + 1).padStart(3, '0')}`;
}

/** Ánh xạ mã tài khoản đối ứng chuẩn TT200/133 MISA theo nhóm thu/chi */
function resolveGlPair(entryType, accountGl, category) {
  const cat = String(category || '').toUpperCase();
  if (entryType === 'RECEIPT') {
    const credit = cat.includes('AR') || cat.includes('SETTLEMENT') ? '131' : cat.includes('CAPITAL') ? '411' : '5111';
    return { debit: accountGl || '1121', credit };
  }
  const debit =
    cat.includes('AP') || cat.includes('SUPPLIER')
      ? '331'
      : cat.includes('MARKETING') || cat.includes('LOGISTICS') || cat.includes('SALES')
        ? '641'
        : '642';
  return { debit, credit: accountGl || '1121' };
}

/** Tạo bản ghi Công nợ Phải thu (AR) hoặc Phải trả (AP) bên trong ACID transaction của OMS / PO */
export function createArApInTx(
  tx,
  { ledgerType, counterpartyId = '', counterpartyName, refType, refId, refNo, totalAmountVnd, dueDate, note = '' }
) {
  const amount = Math.round(Math.max(0, Number(totalAmountVnd || 0)));
  if (amount <= 0) return null;

  const type = ledgerType === 'AP' ? 'AP' : 'AR';
  const now = new Date().toISOString();
  const id = `arap_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const ledgerNo = nextFinSeqNo(tx, 'ar_ap_ledgers', 'ledger_no', type);
  const safeDue = dueDate || new Date(Date.now() + 15 * 86400_000).toISOString().slice(0, 10);

  tx.prepare(
    `INSERT INTO ar_ap_ledgers
     (id, ledger_no, ledger_type, counterparty_id, counterparty_name, ref_type, ref_id, ref_no,
      total_amount_vnd, paid_amount_vnd, remaining_vnd, due_date, status, note, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 'OPEN', ?, ?, ?)`
  ).run(
    id,
    ledgerNo,
    type,
    String(counterpartyId || ''),
    String(counterpartyName || 'Đối tác'),
    String(refType),
    String(refId),
    String(refNo),
    amount,
    amount,
    safeDue,
    String(note || ''),
    now,
    now
  );

  return { id, ledgerNo, ledgerType: type, totalAmountVnd: amount };
}

/** Hủy công nợ AR chưa thu khi đơn hàng OMS bị khách trả hoàn (RETURNED) */
export function voidArForReturnInTx(tx, salesOrderId) {
  const now = new Date().toISOString();
  tx.prepare(
    `UPDATE ar_ap_ledgers
     SET status = 'CANCELLED', remaining_vnd = 0, note = note || ' [Đã đối trừ do đơn hoàn RETURNED]', updated_at = ?
     WHERE ref_type = 'OMS_SALES_ORDER' AND ref_id = ? AND status IN ('OPEN', 'PARTIAL')`
  ).run(now, String(salesOrderId));
}

/** Hạch toán 1 Phiếu Thu / Phiếu Chi vào Sổ Quỹ bên trong Transaction sẵn có */
export function postCashflowEntryInTx(tx, input, actor) {
  const entryType = String(input?.entryType || '').toUpperCase() === 'PAYMENT' ? 'PAYMENT' : 'RECEIPT';
  const accountId = String(input?.accountId || (entryType === 'PAYMENT' ? 'acc_bank_tcb' : 'acc_bank_tcb')).trim();
  const amountVnd = Math.round(Number(input?.amountVnd || 0));
  if (amountVnd <= 0) throw new Error('Số tiền thu/chi phải lớn hơn 0 VNĐ.');

  const acc = tx.prepare('SELECT * FROM finance_accounts WHERE id = ? AND active = 1').get(accountId);
  if (!acc) throw new Error(`Không tìm thấy tài khoản quỹ/ngân hàng ${accountId}.`);

  const curBal = Number(acc.current_balance_vnd || 0);
  if (entryType === 'PAYMENT' && curBal < amountVnd) {
    throw new Error(
      `Số dư tài khoản ${acc.name} không đủ để chi ${amountVnd.toLocaleString('vi-VN')} VNĐ (Hiện có: ${curBal.toLocaleString('vi-VN')} VNĐ).`
    );
  }

  const nextBal = entryType === 'RECEIPT' ? curBal + amountVnd : curBal - amountVnd;
  const category = String(input?.category || (entryType === 'RECEIPT' ? 'REVENUE_OTHER' : 'OPEX_GENERAL')).trim().toUpperCase();
  const gl = resolveGlPair(entryType, acc.gl_code, category);
  const now = new Date().toISOString();
  const entryDate = String(input?.entryDate || now.slice(0, 10));
  const id = `cf_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const entryNo = nextFinSeqNo(tx, 'cashflow_entries', 'entry_no', entryType === 'RECEIPT' ? 'PT' : 'PC');

  tx.prepare('UPDATE finance_accounts SET current_balance_vnd = ?, updated_at = ? WHERE id = ?').run(nextBal, now, accountId);

  tx.prepare(
    `INSERT INTO cashflow_entries
     (id, entry_no, entry_type, account_id, category, gl_debit, gl_credit, amount_vnd, counterparty_name,
      ref_type, ref_id, note, created_by, created_role, entry_date, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    entryNo,
    entryType,
    accountId,
    category,
    gl.debit,
    gl.credit,
    amountVnd,
    String(input?.counterpartyName || '').trim(),
    String(input?.refType || 'MANUAL').trim(),
    String(input?.refId || '').trim(),
    String(input?.note || '').trim(),
    String(actor?.email || 'ketoan@omniops.local'),
    String(actor?.role || 'ke_toan'),
    entryDate,
    now
  );

  return {
    id,
    entryNo,
    entryType,
    accountId,
    accountName: acc.name,
    category,
    glDebit: gl.debit,
    glCredit: gl.credit,
    amountVnd,
    balanceAfterVnd: nextBal,
    entryDate,
  };
}

/** Lập Phiếu Thu / Chi độc lập (ACID transaction) */
export function postCashflowEntry(input, actor) {
  const posted = withTransaction((tx) => postCashflowEntryInTx(tx, input, actor));
  trackEvent('erp_cashflow_posted', { entryNo: posted.entryNo, entryType: posted.entryType, role: actor?.role });
  return {
    ok: true,
    entry: posted,
    message: `Đã ghi sổ ${posted.entryType === 'RECEIPT' ? 'Phiếu Thu' : 'Phiếu Chi'} ${posted.entryNo} (${posted.amountVnd.toLocaleString('vi-VN')} VNĐ · Nợ ${posted.glDebit} / Có ${posted.glCredit})!`,
  };
}

/** Danh sách tài khoản quỹ & ngân hàng */
export function listFinanceAccounts() {
  const db = getDb();
  return db
    .prepare('SELECT * FROM finance_accounts WHERE active = 1 ORDER BY code ASC')
    .all()
    .map((a) => ({
      id: a.id,
      code: a.code,
      name: a.name,
      accountType: a.account_type,
      glCode: a.gl_code,
      openingBalanceVnd: Number(a.opening_balance_vnd || 0),
      currentBalanceVnd: Number(a.current_balance_vnd || 0),
    }));
}

/** Danh sách bút toán Thu–Chi */
export function listCashflowEntries(limit = 60) {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT c.*, a.name AS account_name
       FROM cashflow_entries c
       LEFT JOIN finance_accounts a ON a.id = c.account_id
       ORDER BY c.entry_date DESC, c.created_at DESC
       LIMIT ?`
    )
    .all(limit);

  return rows.map((r) => ({
    id: r.id,
    entryNo: r.entry_no,
    entryType: r.entry_type,
    accountId: r.account_id,
    accountName: r.account_name || r.account_id,
    category: r.category,
    glDebit: r.gl_debit,
    glCredit: r.gl_credit,
    amountVnd: Number(r.amount_vnd || 0),
    counterpartyName: r.counterparty_name,
    refType: r.ref_type,
    refId: r.ref_id,
    note: r.note,
    createdBy: r.created_by,
    entryDate: r.entry_date,
    createdAt: r.created_at,
  }));
}

/** Danh sách Công nợ Phải thu (AR) & Phải trả (AP) kèm đánh dấu quá hạn */
export function listArApLedgers({ ledgerType = '', status = '' } = {}) {
  const db = getDb();
  const clauses = [];
  const params = [];
  if (ledgerType) {
    clauses.push('ledger_type = ?');
    params.push(String(ledgerType).toUpperCase());
  }
  if (status) {
    clauses.push('status = ?');
    params.push(String(status).toUpperCase());
  }
  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const today = new Date().toISOString().slice(0, 10);

  return db
    .prepare(`SELECT * FROM ar_ap_ledgers ${where} ORDER BY CASE status WHEN 'OPEN' THEN 1 WHEN 'PARTIAL' THEN 2 ELSE 3 END, due_date ASC`)
    .all(...params)
    .map((r) => {
      const remaining = Number(r.remaining_vnd || 0);
      const isOverdue = remaining > 0 && r.status !== 'CANCELLED' && String(r.due_date) < today;
      return {
        id: r.id,
        ledgerNo: r.ledger_no,
        ledgerType: r.ledger_type,
        counterpartyId: r.counterparty_id,
        counterpartyName: r.counterparty_name,
        refType: r.ref_type,
        refId: r.ref_id,
        refNo: r.ref_no,
        totalAmountVnd: Number(r.total_amount_vnd || 0),
        paidAmountVnd: Number(r.paid_amount_vnd || 0),
        remainingVnd: remaining,
        dueDate: r.due_date,
        status: r.status,
        isOverdue,
        note: r.note,
        createdAt: r.created_at,
      };
    });
}

/** Thu nợ (AR) hoặc Thanh toán NCC (AP) nguyên tử -> tự lập Phiếu Thu/Chi vào Sổ Quỹ & đồng bộ đơn OMS */
export function settleArApEntry(ledgerId, { amountVnd, accountId = 'acc_bank_tcb', note = '' }, actor) {
  const now = new Date().toISOString();

  const settled = withTransaction((tx) => {
    const row = tx.prepare('SELECT * FROM ar_ap_ledgers WHERE id = ?').get(ledgerId);
    if (!row) throw new Error(`Không tìm thấy sổ công nợ ${ledgerId}.`);
    if (['PAID', 'CANCELLED'].includes(row.status)) {
      throw new Error(`Khoản công nợ ${row.ledger_no} đã hoàn tất (${row.status}).`);
    }

    const remaining = Number(row.remaining_vnd || 0);
    const payAmt = amountVnd !== undefined && amountVnd !== '' ? Math.round(Number(amountVnd)) : remaining;
    if (payAmt <= 0 || payAmt > remaining) {
      throw new Error(`Số tiền thanh toán phải nằm trong khoảng 1 đến ${remaining.toLocaleString('vi-VN')} VNĐ.`);
    }

    const isAr = row.ledger_type === 'AR';
    const cf = postCashflowEntryInTx(
      tx,
      {
        entryType: isAr ? 'RECEIPT' : 'PAYMENT',
        accountId,
        category: isAr ? 'AR_COLLECTION' : 'AP_SUPPLIER_PAYMENT',
        amountVnd: payAmt,
        counterpartyName: row.counterparty_name,
        refType: row.ledger_type,
        refId: row.ledger_no,
        note: note || `${isAr ? 'Thu công nợ' : 'Thanh toán công nợ NCC'} ${row.ledger_no} (Ref: ${row.ref_no})`,
      },
      actor
    );

    const nextPaid = Number(row.paid_amount_vnd || 0) + payAmt;
    const nextRemaining = Math.max(0, Number(row.total_amount_vnd) - nextPaid);
    const nextStatus = nextRemaining === 0 ? 'PAID' : 'PARTIAL';

    tx.prepare(
      `UPDATE ar_ap_ledgers SET paid_amount_vnd = ?, remaining_vnd = ?, status = ?, updated_at = ? WHERE id = ?`
    ).run(nextPaid, nextRemaining, nextStatus, now, ledgerId);

    if (isAr && nextStatus === 'PAID' && row.ref_type === 'OMS_SALES_ORDER') {
      tx.prepare(`UPDATE sales_orders SET payment_status = 'PAID', updated_at = ? WHERE id = ?`).run(now, row.ref_id);
    }

    return {
      ledgerNo: row.ledger_no,
      ledgerType: row.ledger_type,
      paidNowVnd: payAmt,
      remainingVnd: nextRemaining,
      status: nextStatus,
      cashflowNo: cf.entryNo,
    };
  });

  trackEvent('erp_arap_settled', { ledgerNo: settled.ledgerNo, type: settled.ledgerType, status: settled.status });
  return {
    ok: true,
    ...settled,
    message: `Đã ${settled.ledgerType === 'AR' ? 'thu nợ' : 'thanh toán NCC'} ${settled.ledgerNo} số tiền ${settled.paidNowVnd.toLocaleString('vi-VN')} VNĐ qua phiếu ${settled.cashflowNo} (${settled.status})!`,
  };
}

/** Xây dựng Báo cáo Lãi Lỗ (P&L) theo Kênh bán & Master SKU từ toàn bộ dữ liệu thực trong SQLite WAL */
export function buildPnlReport() {
  const db = getDb();
  const prodCostRows = db.prepare('SELECT sku, name, cost_price_vnd FROM products').all();
  const costMap = new Map(prodCostRows.map((p) => [p.sku, { name: p.name, cost: Number(p.cost_price_vnd || 0) }]));

  const channelMap = new Map();
  const skuMap = new Map();

  const addChannel = (ch, rev, fee, cogs) => {
    const key = String(ch || 'Khác');
    if (!channelMap.has(key)) channelMap.set(key, { channel: key, revenueVnd: 0, platformFeeVnd: 0, cogsVnd: 0, ordersCount: 0 });
    const c = channelMap.get(key);
    c.revenueVnd += rev;
    c.platformFeeVnd += fee;
    c.cogsVnd += cogs;
    c.ordersCount += 1;
  };

  const addSku = (sku, name, qty, rev, cogs) => {
    if (!skuMap.has(sku)) skuMap.set(sku, { sku, name: name || sku, qtySold: 0, revenueVnd: 0, cogsVnd: 0 });
    const s = skuMap.get(sku);
    s.qtySold += qty;
    s.revenueVnd += rev;
    s.cogsVnd += cogs;
  };

  // 1. Nguồn 1: Các đơn bán OMS đã xuất giao thành công (FULFILLED) với COGS thật từ Sổ cái Kho
  const fulfilledOrders = db.prepare(`SELECT * FROM sales_orders WHERE status = 'FULFILLED'`).all();
  const lineStmt = db.prepare('SELECT * FROM sales_order_lines WHERE order_id = ?');

  for (const o of fulfilledOrders) {
    const rev = Number(o.subtotal_vnd || 0);
    const fee = Number(o.platform_fee_vnd || 0);
    const cogs = Number(o.total_cogs_vnd || 0);
    addChannel(o.channel, rev, fee, cogs);

    const lines = lineStmt.all(o.id);
    const lineSum = lines.reduce((s, l) => s + Number(l.line_total_vnd || 0), 0) || 1;
    for (const l of lines) {
      const lRev = Number(l.line_total_vnd || 0);
      const lCogs = Math.round((lRev / lineSum) * cogs);
      addSku(l.sku, l.product_name, Number(l.qty || 0), lRev, lCogs);
    }
  }

  // 2. Nguồn 2: Đơn hàng TMĐT COMPLETED trong dataset sống (Shopee/TikTok/MISA)
  const dataset = getActiveDataset();
  for (const o of dataset.orders || []) {
    if (String(o.trang_thai_san || 'COMPLETED').toUpperCase() !== 'COMPLETED') continue;
    const sku = String(o.sku || 'UNKNOWN').toUpperCase();
    const qty = Number(o.so_luong || 1);
    const rev = Number(o.doanh_thu_don || 0);
    const fee = Number(o.phi_san || 0);
    const unitCost = costMap.get(sku)?.cost ?? Math.round((rev / Math.max(1, qty)) * 0.46);
    const cogs = Math.round(unitCost * qty);
    addChannel(o.san || 'TMĐT', rev, fee, cogs);
    addSku(sku, costMap.get(sku)?.name || sku, qty, rev, cogs);
  }

  // 3. Chi phí vận hành (OPEX) từ Sổ Chi (loại trừ chi trả nợ NCC 331 vì đã tính vào Giá vốn COGS!)
  const opexRow = db
    .prepare(`SELECT COALESCE(SUM(amount_vnd), 0) AS total FROM cashflow_entries WHERE entry_type = 'PAYMENT' AND gl_debit IN ('641', '642')`)
    .get();
  const opexVnd = Math.round(Number(opexRow?.total || 0));

  const byChannel = Array.from(channelMap.values()).map((c) => {
    const netRevenueVnd = Math.round(c.revenueVnd - c.platformFeeVnd);
    const grossProfitVnd = Math.round(netRevenueVnd - c.cogsVnd);
    const grossMarginPct = netRevenueVnd > 0 ? Number(((grossProfitVnd / netRevenueVnd) * 100).toFixed(1)) : 0;
    return {
      ...c,
      revenueVnd: Math.round(c.revenueVnd),
      platformFeeVnd: Math.round(c.platformFeeVnd),
      netRevenueVnd,
      cogsVnd: Math.round(c.cogsVnd),
      grossProfitVnd,
      grossMarginPct,
    };
  });

  const grossRevenueVnd = byChannel.reduce((s, c) => s + c.revenueVnd, 0);
  const platformFeesVnd = byChannel.reduce((s, c) => s + c.platformFeeVnd, 0);
  const netRevenueVnd = grossRevenueVnd - platformFeesVnd;
  const totalCogsVnd = byChannel.reduce((s, c) => s + c.cogsVnd, 0);
  const grossProfitVnd = netRevenueVnd - totalCogsVnd;
  const netProfitVnd = grossProfitVnd - opexVnd;

  const bySku = Array.from(skuMap.values())
    .map((s) => {
      const grossProfitVnd = Math.round(s.revenueVnd - s.cogsVnd);
      return {
        ...s,
        revenueVnd: Math.round(s.revenueVnd),
        cogsVnd: Math.round(s.cogsVnd),
        grossProfitVnd,
        grossMarginPct: s.revenueVnd > 0 ? Number(((grossProfitVnd / s.revenueVnd) * 100).toFixed(1)) : 0,
      };
    })
    .sort((a, b) => b.revenueVnd - a.revenueVnd);

  return {
    summary: {
      grossRevenueVnd,
      platformFeesVnd,
      netRevenueVnd,
      totalCogsVnd,
      grossProfitVnd,
      grossMarginPct: netRevenueVnd > 0 ? Number(((grossProfitVnd / netRevenueVnd) * 100).toFixed(1)) : 0,
      opexVnd,
      netProfitVnd,
      netMarginPct: netRevenueVnd > 0 ? Number(((netProfitVnd / netRevenueVnd) * 100).toFixed(1)) : 0,
    },
    byChannel,
    bySku,
  };
}

/** Xuất bảng hạch toán chứng từ chuẩn định khoản MISA AMIS (TT200/133, UTF-8 BOM CSV) */
export function exportMisaAmisCsv() {
  const db = getDb();
  const esc = (v) => {
    const s = String(v ?? '').replace(/\r?\n/g, ' ');
    return s.includes(',') || s.includes('"') ? `"${s.replace(/"/g, '""')}"` : s;
  };

  const rows = [
    [
      'Ngày hạch toán',
      'Số chứng từ',
      'Loại chứng từ MISA',
      'Đối tượng',
      'Diễn giải',
      'TK Nợ',
      'TK Có',
      'Số tiền (VNĐ)',
      'Mã tham chiếu',
    ]
      .map(esc)
      .join(','),
  ];

  // 1. Bút toán Thu–Chi từ Sổ Quỹ
  const cfRows = listCashflowEntries(200);
  for (const c of cfRows) {
    rows.push(
      [
        c.entryDate,
        c.entryNo,
        c.entryType === 'RECEIPT' ? 'Phiếu thu / Báo có NH' : 'Phiếu chi / Ủy nhiệm chi',
        c.counterpartyName || c.accountName,
        c.note || c.category,
        c.glDebit,
        c.glCredit,
        c.amountVnd,
        c.refId || c.entryNo,
      ]
        .map(esc)
        .join(',')
    );
  }

  // 2. Bút toán Ghi nhận Doanh thu (131/5111) + Phí sàn (641/131) + Giá vốn (632/1561) của Đơn bán OMS
  const soRows = db.prepare(`SELECT * FROM sales_orders WHERE status = 'FULFILLED' ORDER BY fulfilled_at DESC`).all();
  for (const o of soRows) {
    const date = String(o.fulfilled_at || o.created_at).slice(0, 10);
    rows.push([date, o.order_no, 'Chứng từ bán hàng', o.customer_name, `Doanh thu bán hàng kênh ${o.channel}`, '131', '5111', Math.round(o.subtotal_vnd), o.order_no].map(esc).join(','));
    if (Number(o.platform_fee_vnd) > 0) {
      rows.push([date, o.order_no, 'Chi phí sàn TMĐT', o.channel, `Phí sàn đơn ${o.order_no}`, '641', '131', Math.round(o.platform_fee_vnd), o.order_no].map(esc).join(','));
    }
    if (Number(o.total_cogs_vnd) > 0) {
      rows.push([date, o.voucher_no || o.order_no, 'Phiếu xuất kho bán hàng', o.customer_name, `Ghi nhận giá vốn đơn ${o.order_no}`, '632', '1561', Math.round(o.total_cogs_vnd), o.order_no].map(esc).join(','));
    }
  }

  // 3. Bút toán Nhập mua hàng NCC (1561/331) của PO đã nhận kho
  const poRows = db.prepare(`SELECT * FROM purchase_orders WHERE status = 'RECEIVED' ORDER BY received_at DESC`).all();
  for (const p of poRows) {
    const date = String(p.received_at || p.created_at).slice(0, 10);
    rows.push([date, p.received_voucher_no || p.po_no, 'Chứng từ mua hàng nhập kho', p.supplier_name, `Nhập hàng theo ${p.po_no}`, '1561', '331', Math.round(p.total_amount_vnd), p.po_no].map(esc).join(','));
  }

  return '\uFEFF' + rows.join('\r\n');
}

/** Tổng hợp toàn cảnh Dashboard Tài chính – Kế toán Phase 3 */
export function getFinanceOverview() {
  const accounts = listFinanceAccounts();
  const cashflow = listCashflowEntries(50);
  const arAp = listArApLedgers();
  const pnl = buildPnlReport();

  const totalCashBalanceVnd = accounts.reduce((s, a) => s + a.currentBalanceVnd, 0);
  const openArVnd = arAp
    .filter((x) => x.ledgerType === 'AR' && ['OPEN', 'PARTIAL'].includes(x.status))
    .reduce((s, x) => s + x.remainingVnd, 0);
  const openApVnd = arAp
    .filter((x) => x.ledgerType === 'AP' && ['OPEN', 'PARTIAL'].includes(x.status))
    .reduce((s, x) => s + x.remainingVnd, 0);
  const overdueCount = arAp.filter((x) => x.isOverdue).length;

  return {
    kpis: {
      totalCashBalanceVnd,
      openArVnd,
      openApVnd,
      overdueCount,
      netRevenueVnd: pnl.summary.netRevenueVnd,
      grossProfitVnd: pnl.summary.grossProfitVnd,
      grossMarginPct: pnl.summary.grossMarginPct,
      netProfitVnd: pnl.summary.netProfitVnd,
      netMarginPct: pnl.summary.netMarginPct,
    },
    accounts,
    cashflow,
    arAp,
    pnl,
  };
}
