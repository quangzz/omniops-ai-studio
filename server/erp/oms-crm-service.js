/**
 * Dịch vụ OMS Quản trị Đơn hàng Bán Đa kênh & Khách hàng (CRM) gắn chặt Sổ cái Tồn kho ACID:
 * - Quản lý Khách hàng CRM (tự cập nhật tổng đơn & tổng chi tiêu khi giao hàng thành công)
 * - Tạo Đơn hàng bán đa kênh (Shopee, TikTokShop, B2B_WHOLESALE, POS/Website)
 * - Quy trình trạng thái nghiêm ngặt nguyên tử:
 *   DRAFT -> CONFIRMED (tự động bung BOM Combo & giữ chỗ `inventory_balances.reserved`)
 *   CONFIRMED -> FULFILLED (giải phóng `reserved` + lập phiếu Xuất tách BOM + ghi COGS thật)
 *   DRAFT|CONFIRMED -> CANCELLED (nhả lại toàn bộ tồn kho đang giữ chỗ `reserved`)
 *   FULFILLED -> RETURNED (tự động lập phiếu Nhập hoàn vào `wh_return` theo QT-KHO-01)
 * - Field-Level RBAC (MAT-KT-99): ẩn `totalCogsVnd` và `grossProfitVnd` khỏi vai trò ngoài `['bgd', 'ke_toan']`.
 */

import crypto from 'node:crypto';
import { getDb, withTransaction } from '../storage/db.js';
import { trackEvent } from '../analytics-store.js';
import {
  adjustStockReservationInTx,
  canRoleViewCost,
  explodeSkuLines,
  postStockVoucherInTx,
} from './inventory-service.js';
import { createArApInTx, postCashflowEntryInTx, voidArForReturnInTx } from './finance-service.js';

const CHANNEL_FEE_RATE = {
  Shopee: 0.09,
  TikTokShop: 0.08,
  B2B_WHOLESALE: 0,
  POS_DIRECT: 0,
};

function nextSalesOrderNo(tx) {
  const ym = new Date().toISOString().slice(0, 7).replace('-', '');
  const row = tx.prepare('SELECT COUNT(*) AS cnt FROM sales_orders WHERE order_no LIKE ?').get(`SO-${ym}-%`);
  return `SO-${ym}-${String(Number(row?.cnt || 0) + 1).padStart(3, '0')}`;
}

/** Danh sách Khách hàng CRM */
export function listCustomers() {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM customers WHERE active = 1 ORDER BY total_spent_vnd DESC, created_at DESC').all();
  return rows.map((c) => ({
    id: c.id,
    code: c.code,
    name: c.name,
    phone: c.phone,
    email: c.email,
    channel: c.channel,
    tier: c.tier,
    address: c.address,
    totalOrders: Number(c.total_orders || 0),
    totalSpentVnd: Number(c.total_spent_vnd || 0),
    createdAt: c.created_at,
  }));
}

/** Tạo hoặc cập nhật hồ sơ Khách hàng CRM */
export function upsertCustomer(input) {
  const name = String(input?.name || '').trim();
  if (!name) throw new Error('Tên khách hàng không được để trống.');

  const db = getDb();
  const now = new Date().toISOString();
  const id = String(input?.id || `cus_${crypto.randomBytes(5).toString('hex')}`);
  const count = db.prepare('SELECT COUNT(*) AS c FROM customers').get()?.c || 0;
  const code = String(input?.code || `KH-${String(count + 1).padStart(3, '0')}`).trim().toUpperCase();

  db.prepare(
    `INSERT INTO customers (id, code, name, phone, email, channel, tier, address, total_orders, total_spent_vnd, active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 1, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       phone = excluded.phone,
       email = excluded.email,
       channel = excluded.channel,
       tier = excluded.tier,
       address = excluded.address,
       updated_at = excluded.updated_at`
  ).run(
    id,
    code,
    name,
    String(input?.phone || '').trim(),
    String(input?.email || '').trim(),
    String(input?.channel || 'Shopee').trim(),
    String(input?.tier || 'RETAIL').trim(),
    String(input?.address || '').trim(),
    now,
    now
  );

  return listCustomers().find((c) => c.id === id);
}

/** Định dạng 1 đơn hàng bán kèm Field-Level RBAC ẩn COGS/Lợi nhuận */
function formatSalesOrder(row, lines, showCost) {
  const netReceivable = Number(row.net_receivable_vnd || 0);
  const rawCogs = Number(row.total_cogs_vnd || 0);
  const grossProfit = row.status === 'FULFILLED' ? netReceivable - rawCogs : 0;

  return {
    id: row.id,
    orderNo: row.order_no,
    customerId: row.customer_id,
    customerName: row.customer_name,
    channel: row.channel,
    warehouseId: row.warehouse_id,
    status: row.status,
    paymentStatus: row.payment_status,
    subtotalVnd: Number(row.subtotal_vnd || 0),
    platformFeeVnd: Number(row.platform_fee_vnd || 0),
    netReceivableVnd: netReceivable,
    totalCogsVnd: showCost ? rawCogs : null,
    grossProfitVnd: showCost ? grossProfit : null,
    costMaskedByRbac: !showCost,
    stockReserved: Boolean(row.stock_reserved),
    voucherNo: row.voucher_no || '',
    note: row.note || '',
    createdBy: row.created_by,
    createdRole: row.created_role,
    confirmedAt: row.confirmed_at,
    fulfilledAt: row.fulfilled_at,
    createdAt: row.created_at,
    lines: lines.map((l) => ({
      id: l.id,
      sku: l.sku,
      productName: l.product_name,
      qty: Number(l.qty || 0),
      unitPriceVnd: Number(l.unit_price_vnd || 0),
      lineTotalVnd: Number(l.line_total_vnd || 0),
    })),
  };
}

/** Danh sách Đơn hàng bán OMS */
export function listSalesOrders({ userRole = 'sale', status = '', limit = 40 } = {}) {
  const db = getDb();
  const showCost = canRoleViewCost(userRole);
  const rows = status
    ? db.prepare('SELECT * FROM sales_orders WHERE status = ? ORDER BY created_at DESC LIMIT ?').all(status, limit)
    : db.prepare('SELECT * FROM sales_orders ORDER BY created_at DESC LIMIT ?').all(limit);
  const lineStmt = db.prepare('SELECT * FROM sales_order_lines WHERE order_id = ?');

  return rows.map((r) => formatSalesOrder(r, lineStmt.all(r.id), showCost));
}

/** Tạo Đơn hàng bán mới (hỗ trợ autoConfirm = true để giữ chỗ tồn kho ngay lập tức) */
export function createSalesOrder(input, actor) {
  const rawLines = Array.isArray(input?.lines) ? input.lines : [];
  if (rawLines.length === 0) throw new Error('Đơn hàng bán cần tối thiểu 1 sản phẩm.');

  const db = getDb();
  const warehouseId = String(input?.warehouseId || 'wh_hn_main').trim();
  const channel = String(input?.channel || 'Shopee').trim();
  const autoConfirm = Boolean(input?.autoConfirm);

  let customerId = input?.customerId ? String(input.customerId) : null;
  let customerName = String(input?.customerName || '').trim();
  if (customerId) {
    const cus = db.prepare('SELECT id, name FROM customers WHERE id = ?').get(customerId);
    if (cus) customerName = cus.name;
  }
  if (!customerName) customerName = 'Khách lẻ đa kênh';

  const preparedLines = rawLines.map((l) => {
    const sku = String(l.sku || '').trim().toUpperCase();
    const qty = Number(l.qty || 0);
    if (!sku || qty <= 0) throw new Error('Mã SKU và số lượng (> 0) trên đơn hàng là bắt buộc.');
    const prod = db.prepare('SELECT sku, name, sell_price_vnd FROM products WHERE sku = ?').get(sku);
    if (!prod) throw new Error(`Không tìm thấy sản phẩm ${sku}.`);
    const unitPrice = l.unitPriceVnd !== undefined ? Number(l.unitPriceVnd) : Number(prod.sell_price_vnd || 0);
    return {
      sku: prod.sku,
      productName: prod.name,
      qty,
      unitPriceVnd: unitPrice,
      lineTotalVnd: Math.round(qty * unitPrice),
    };
  });

  const subtotalVnd = preparedLines.reduce((s, l) => s + l.lineTotalVnd, 0);
  const feeRate = CHANNEL_FEE_RATE[channel] ?? 0;
  const platformFeeVnd =
    input?.platformFeeVnd !== undefined ? Math.max(0, Number(input.platformFeeVnd)) : Math.round(subtotalVnd * feeRate);
  const netReceivableVnd = Math.max(0, subtotalVnd - platformFeeVnd);

  const now = new Date().toISOString();
  const orderId = `so_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

  withTransaction((tx) => {
    const orderNo = nextSalesOrderNo(tx);
    let stockReserved = 0;

    if (autoConfirm) {
      const { resolvedLines } = explodeSkuLines(preparedLines.map((l) => ({ sku: l.sku, qty: l.qty })));
      adjustStockReservationInTx(tx, { warehouseId, resolvedLines, direction: 1 });
      stockReserved = 1;
    }

    tx.prepare(
      `INSERT INTO sales_orders
       (id, order_no, customer_id, customer_name, channel, warehouse_id, status, payment_status,
        subtotal_vnd, platform_fee_vnd, net_receivable_vnd, total_cogs_vnd, stock_reserved, voucher_no, note,
        created_by, created_role, confirmed_at, fulfilled_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'UNPAID', ?, ?, ?, 0, ?, '', ?, ?, ?, ?, NULL, ?, ?)`
    ).run(
      orderId,
      orderNo,
      customerId,
      customerName,
      channel,
      warehouseId,
      autoConfirm ? 'CONFIRMED' : 'DRAFT',
      subtotalVnd,
      platformFeeVnd,
      netReceivableVnd,
      stockReserved,
      String(input?.note || '').trim(),
      String(actor?.email || 'sale@omniops.local'),
      String(actor?.role || 'sale'),
      autoConfirm ? now : null,
      now,
      now
    );

    const insLine = tx.prepare(
      `INSERT INTO sales_order_lines (id, order_id, sku, product_name, qty, unit_price_vnd, line_total_vnd)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    for (const l of preparedLines) {
      insLine.run(`sol_${crypto.randomBytes(4).toString('hex')}`, orderId, l.sku, l.productName, l.qty, l.unitPriceVnd, l.lineTotalVnd);
    }
  });

  trackEvent('erp_sales_order_created', { orderId, channel, autoConfirm, role: actor?.role });
  const createdOrder = listSalesOrders({ userRole: actor?.role || 'sale', limit: 100 }).find((o) => o.id === orderId);
  if (autoConfirm && createdOrder) {
    setImmediate(() => {
      import('../automation/playbook-engine.js')
        .then((m) =>
          m.emitAutomationEvent('order.confirmed', { orderNo: createdOrder.orderNo, channel }, { userRole: actor?.role || 'sale', source: 'ERP_OMS_AUTO' })
        )
        .catch(() => {});
    });
  }
  return createdOrder;
}

/** Chuyển trạng thái Đơn hàng OMS nguyên tử (confirm -> fulfill -> return | cancel) */
export function transitionSalesOrder(orderId, action, actor) {
  const act = String(action || '').toLowerCase();
  const now = new Date().toISOString();

  const summary = withTransaction((tx) => {
    const order = tx.prepare('SELECT * FROM sales_orders WHERE id = ?').get(orderId);
    if (!order) throw new Error(`Không tìm thấy đơn hàng ${orderId}.`);
    const lines = tx.prepare('SELECT * FROM sales_order_lines WHERE order_id = ?').all(orderId);
    const simpleLines = lines.map((l) => ({ sku: l.sku, qty: Number(l.qty) }));

    if (act === 'confirm') {
      if (order.status !== 'DRAFT') throw new Error(`Chỉ xác nhận giữ chỗ được đơn DRAFT (hiện tại: ${order.status}).`);
      const { resolvedLines } = explodeSkuLines(simpleLines);
      adjustStockReservationInTx(tx, { warehouseId: order.warehouse_id, resolvedLines, direction: 1 });
      tx.prepare(
        `UPDATE sales_orders SET status = 'CONFIRMED', stock_reserved = 1, confirmed_at = ?, updated_at = ? WHERE id = ?`
      ).run(now, now, orderId);
      return { orderNo: order.order_no, nextStatus: 'CONFIRMED', voucherNo: '', message: `Đã xác nhận & giữ chỗ tồn kho (tách BOM) cho đơn ${order.order_no}!` };
    }

    if (act === 'fulfill') {
      if (!['DRAFT', 'CONFIRMED'].includes(order.status)) {
        throw new Error(`Không thể xuất giao đơn ở trạng thái ${order.status}.`);
      }
      if (order.stock_reserved) {
        const { resolvedLines } = explodeSkuLines(simpleLines);
        adjustStockReservationInTx(tx, { warehouseId: order.warehouse_id, resolvedLines, direction: -1 });
      }
      const voucher = postStockVoucherInTx(
        tx,
        {
          voucherType: 'OUTBOUND_ORDER',
          warehouseId: order.warehouse_id,
          refType: 'OMS_SALES_ORDER',
          refId: order.order_no,
          note: `Xuất giao đơn bán ${order.order_no} (${order.customer_name} · ${order.channel})`,
          lines: simpleLines,
        },
        actor
      );

      const isDirectPos = order.channel === 'POS_DIRECT';
      tx.prepare(
        `UPDATE sales_orders
         SET status = 'FULFILLED', payment_status = ?, stock_reserved = 0,
             voucher_no = ?, total_cogs_vnd = ?, fulfilled_at = ?, updated_at = ?
         WHERE id = ?`
      ).run(isDirectPos ? 'PAID' : 'UNPAID', voucher.voucherNo, voucher.totalCostVnd, now, now, orderId);

      // Tự động hạch toán Tài chính: POS trực tiếp vào Quỹ tiền mặt; Sàn TMĐT / B2B sinh Công nợ Phải thu (AR)
      if (isDirectPos) {
        postCashflowEntryInTx(
          tx,
          {
            entryType: 'RECEIPT',
            accountId: 'acc_cash',
            category: 'REVENUE_POS',
            amountVnd: Number(order.net_receivable_vnd || order.subtotal_vnd || 0),
            counterpartyName: order.customer_name,
            refType: 'OMS_SALES_ORDER',
            refId: order.order_no,
            note: `Thu tiền bán hàng trực tiếp POS đơn ${order.order_no}`,
          },
          actor
        );
      } else {
        createArApInTx(tx, {
          ledgerType: 'AR',
          counterpartyId: order.customer_id || '',
          counterpartyName: order.channel === 'B2B_WHOLESALE' ? order.customer_name : `Ví ${order.channel} (${order.customer_name})`,
          refType: 'OMS_SALES_ORDER',
          refId: orderId,
          refNo: order.order_no,
          totalAmountVnd: Number(order.net_receivable_vnd || order.subtotal_vnd || 0),
          note: `Phải thu tự động từ đơn OMS ${order.order_no} (${order.channel})`,
        });
      }

      if (order.customer_id) {
        tx.prepare(
          `UPDATE customers SET total_orders = total_orders + 1, total_spent_vnd = total_spent_vnd + ?, updated_at = ? WHERE id = ?`
        ).run(Number(order.subtotal_vnd || 0), now, order.customer_id);
      }

      return {
        orderNo: order.order_no,
        nextStatus: 'FULFILLED',
        voucherNo: voucher.voucherNo,
        message: `Đã xuất giao đơn ${order.order_no} qua phiếu ${voucher.voucherNo}${
          voucher.bomExplodedCount > 0 ? ` (tự tách ${voucher.bomExplodedCount} mã Combo BOM)` : ''
        }!`,
      };
    }

    if (act === 'cancel') {
      if (!['DRAFT', 'CONFIRMED'].includes(order.status)) {
        throw new Error(`Chỉ có thể hủy đơn DRAFT/CONFIRMED (đơn đã xuất giao cần dùng thao tác Nhập hoàn).`);
      }
      if (order.stock_reserved) {
        const { resolvedLines } = explodeSkuLines(simpleLines);
        adjustStockReservationInTx(tx, { warehouseId: order.warehouse_id, resolvedLines, direction: -1 });
      }
      tx.prepare(`UPDATE sales_orders SET status = 'CANCELLED', stock_reserved = 0, updated_at = ? WHERE id = ?`).run(now, orderId);
      return { orderNo: order.order_no, nextStatus: 'CANCELLED', voucherNo: '', message: `Đã hủy đơn ${order.order_no} và giải phóng toàn bộ tồn kho giữ chỗ.` };
    }

    if (act === 'return') {
      if (order.status !== 'FULFILLED') throw new Error('Chỉ có thể lập hoàn cho đơn đã xuất giao (FULFILLED).');
      const retVoucher = postStockVoucherInTx(
        tx,
        {
          voucherType: 'RETURN_INBOUND',
          warehouseId: 'wh_return',
          refType: 'OMS_RETURN',
          refId: order.order_no,
          note: `Nhập hoàn đơn bán ${order.order_no} vào Kho Hoàn (QT-KHO-01)`,
          lines: simpleLines,
        },
        actor
      );
      tx.prepare(
        `UPDATE sales_orders SET status = 'RETURNED', payment_status = 'REFUNDED', voucher_no = ?, updated_at = ? WHERE id = ?`
      ).run(retVoucher.voucherNo, now, orderId);
      voidArForReturnInTx(tx, orderId);
      return {
        orderNo: order.order_no,
        nextStatus: 'RETURNED',
        voucherNo: retVoucher.voucherNo,
        message: `Đã nhập hoàn đơn ${order.order_no} vào Kho Hoàn qua phiếu ${retVoucher.voucherNo}!`,
      };
    }

    throw new Error(`Thao tác chuyển trạng thái không hợp lệ: ${action}`);
  });

  trackEvent('erp_sales_order_transition', { orderId, action: act, nextStatus: summary.nextStatus });
  const updated = listSalesOrders({ userRole: actor?.role || 'sale', limit: 100 }).find((o) => o.id === orderId);
  if (summary.nextStatus === 'CONFIRMED' || summary.nextStatus === 'FULFILLED') {
    const topic = summary.nextStatus === 'CONFIRMED' ? 'order.confirmed' : 'order.delivered';
    setImmediate(() => {
      import('../automation/playbook-engine.js')
        .then((m) =>
          m.emitAutomationEvent(topic, { orderNo: summary.orderNo, voucherNo: summary.voucherNo }, { userRole: actor?.role || 'sale', source: 'ERP_OMS_AUTO' })
        )
        .catch(() => {});
    });
  }
  return { ok: true, order: updated, ...summary };
}
