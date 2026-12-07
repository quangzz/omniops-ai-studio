/**
 * Dịch vụ Mua hàng Nhà cung cấp (Suppliers, Purchase Orders PO, Auto-PO từ tồn thấp)
 * & Luồng Phê duyệt Đa cấp (Approval Workflow Engine):
 * - Tạo PO thủ công hoặc 1-Click Auto-PO gom toàn bộ Master SKU đang dưới ngưỡng tồn tối thiểu
 * - Tự động tạo yêu cầu phê duyệt (`approval_requests`) theo ngưỡng: >= 2.000.000đ bắt buộc BGĐ duyệt; dưới ngưỡng BGĐ/Kế toán duyệt
 * - Cưỡng chế quyền phê duyệt ở tầng Server theo JWT (`req.auth`), chặn vai trò không đủ thẩm quyền (403)
 * - PO sau khi được BGĐ duyệt (`APPROVED`) -> Kho/BGĐ bấm Nhận hàng -> tự lập phiếu `INBOUND_PO` cộng tồn & cập nhật Giá vốn bình quân gia quyền!
 */

import crypto from 'node:crypto';
import { getDb, withTransaction } from '../storage/db.js';
import { trackEvent } from '../analytics-store.js';
import { canRoleViewCost, getLowStockAlerts, postStockVoucherInTx } from './inventory-service.js';
import { createArApInTx } from './finance-service.js';
import { dispatchChatOpsAlert } from '../connectors/connector-manager.js';

const BGD_APPROVAL_THRESHOLD_VND = 2_000_000;

function nextSeqNo(tx, table, col, prefix) {
  const ym = new Date().toISOString().slice(0, 7).replace('-', '');
  const row = tx.prepare(`SELECT COUNT(*) AS cnt FROM ${table} WHERE ${col} LIKE ?`).get(`${prefix}-${ym}-%`);
  return `${prefix}-${ym}-${String(Number(row?.cnt || 0) + 1).padStart(3, '0')}`;
}

/** Danh sách Nhà cung cấp */
export function listSuppliers() {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM suppliers WHERE active = 1 ORDER BY rating DESC, name ASC').all();
  return rows.map((s) => ({
    id: s.id,
    code: s.code,
    name: s.name,
    contactName: s.contact_name,
    phone: s.phone,
    email: s.email,
    leadTimeDays: Number(s.lead_time_days || 5),
    paymentTerms: s.payment_terms,
    rating: Number(s.rating || 4.8),
  }));
}

/** Tạo hoặc cập nhật Nhà cung cấp */
export function upsertSupplier(input) {
  const name = String(input?.name || '').trim();
  if (!name) throw new Error('Tên nhà cung cấp không được để trống.');

  const db = getDb();
  const now = new Date().toISOString();
  const id = String(input?.id || `sup_${crypto.randomBytes(5).toString('hex')}`);
  const count = db.prepare('SELECT COUNT(*) AS c FROM suppliers').get()?.c || 0;
  const code = String(input?.code || `NCC-${String(count + 1).padStart(3, '0')}`).trim().toUpperCase();

  db.prepare(
    `INSERT INTO suppliers (id, code, name, contact_name, phone, email, lead_time_days, payment_terms, rating, active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       contact_name = excluded.contact_name,
       phone = excluded.phone,
       email = excluded.email,
       lead_time_days = excluded.lead_time_days,
       payment_terms = excluded.payment_terms,
       updated_at = excluded.updated_at`
  ).run(
    id,
    code,
    name,
    String(input?.contactName || '').trim(),
    String(input?.phone || '').trim(),
    String(input?.email || '').trim(),
    Math.max(1, Number(input?.leadTimeDays || 5)),
    String(input?.paymentTerms || 'Công nợ 15 ngày').trim(),
    Number(input?.rating || 4.8),
    now,
    now
  );

  return listSuppliers().find((s) => s.id === id);
}

/** Danh sách Đơn mua hàng PO (Field-Level RBAC ẩn đơn giá & tổng giá trị mua khỏi role ngoài BGĐ/Kế toán) */
export function listPurchaseOrders({ userRole = 'sale', status = '', limit = 40 } = {}) {
  const db = getDb();
  const showCost = canRoleViewCost(userRole);
  const rows = status
    ? db.prepare('SELECT * FROM purchase_orders WHERE status = ? ORDER BY created_at DESC LIMIT ?').all(status, limit)
    : db.prepare('SELECT * FROM purchase_orders ORDER BY created_at DESC LIMIT ?').all(limit);
  const lineStmt = db.prepare('SELECT * FROM purchase_order_lines WHERE po_id = ?');

  return rows.map((po) => ({
    id: po.id,
    poNo: po.po_no,
    supplierId: po.supplier_id,
    supplierName: po.supplier_name,
    warehouseId: po.warehouse_id,
    status: po.status,
    totalQty: Number(po.total_qty || 0),
    totalAmountVnd: showCost ? Number(po.total_amount_vnd || 0) : null,
    costMaskedByRbac: !showCost,
    expectedDate: po.expected_date,
    receivedVoucherNo: po.received_voucher_no || '',
    approvalId: po.approval_id || '',
    note: po.note || '',
    createdBy: po.created_by,
    createdRole: po.created_role,
    approvedBy: po.approved_by,
    receivedAt: po.received_at,
    createdAt: po.created_at,
    lines: lineStmt.all(po.id).map((l) => ({
      id: l.id,
      sku: l.sku,
      productName: l.product_name,
      qty: Number(l.qty || 0),
      unitCostVnd: showCost ? Number(l.unit_cost_vnd || 0) : null,
      lineTotalVnd: showCost ? Number(l.line_total_vnd || 0) : null,
    })),
  }));
}

/** Lập Đơn mua hàng PO mới và tự động tạo phiếu Yêu cầu Phê duyệt (BGĐ / Kế toán) */
export function createPurchaseOrder(input, actor) {
  const rawLines = Array.isArray(input?.lines) ? input.lines : [];
  if (rawLines.length === 0) throw new Error('Đơn mua hàng (PO) cần tối thiểu 1 Master SKU.');

  const db = getDb();
  const warehouseId = String(input?.warehouseId || 'wh_hn_main').trim();
  const sup = input?.supplierId ? db.prepare('SELECT * FROM suppliers WHERE id = ?').get(String(input.supplierId)) : null;
  const supplierName = sup?.name || String(input?.supplierName || 'Nhà cung cấp chuẩn').trim();
  const leadDays = Number(sup?.lead_time_days || 5);
  const expectedDate = String(input?.expectedDate || new Date(Date.now() + leadDays * 86400_000).toISOString().slice(0, 10));
  const canOverrideCost = canRoleViewCost(actor?.role);

  const preparedLines = rawLines.map((l) => {
    const sku = String(l.sku || '').trim().toUpperCase();
    const qty = Number(l.qty || 0);
    if (!sku || qty <= 0) throw new Error('Mã SKU và số lượng đặt mua (> 0) là bắt buộc.');
    const prod = db.prepare('SELECT sku, name, product_type, cost_price_vnd FROM products WHERE sku = ?').get(sku);
    if (!prod) throw new Error(`Không tìm thấy Master SKU ${sku}.`);
    if (prod.product_type === 'COMBO') {
      throw new Error(`Không đặt mua mã Combo ${sku} trực tiếp — hãy đặt mua các Master SKU thành phần!`);
    }
    const unitCost =
      canOverrideCost && l.unitCostVnd !== undefined && l.unitCostVnd !== ''
        ? Math.max(0, Number(l.unitCostVnd))
        : Number(prod.cost_price_vnd || 0);
    return {
      sku: prod.sku,
      productName: prod.name,
      qty,
      unitCostVnd: unitCost,
      lineTotalVnd: Math.round(qty * unitCost),
    };
  });

  const totalQty = preparedLines.reduce((s, l) => s + l.qty, 0);
  const totalAmountVnd = preparedLines.reduce((s, l) => s + l.lineTotalVnd, 0);
  const requiredRole = totalAmountVnd >= BGD_APPROVAL_THRESHOLD_VND ? 'bgd' : 'ke_toan';

  const now = new Date().toISOString();
  const poId = `po_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const aprId = `apr_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

  const created = withTransaction((tx) => {
    const poNo = nextSeqNo(tx, 'purchase_orders', 'po_no', 'PO');
    const aprNo = nextSeqNo(tx, 'approval_requests', 'request_no', 'APR');

    tx.prepare(
      `INSERT INTO purchase_orders
       (id, po_no, supplier_id, supplier_name, warehouse_id, status, total_qty, total_amount_vnd,
        expected_date, received_voucher_no, approval_id, note, created_by, created_role, approved_by, received_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'PENDING_APPROVAL', ?, ?, ?, '', ?, ?, ?, ?, NULL, NULL, ?, ?)`
    ).run(
      poId,
      poNo,
      sup?.id || null,
      supplierName,
      warehouseId,
      totalQty,
      totalAmountVnd,
      expectedDate,
      aprId,
      String(input?.note || '').trim(),
      String(actor?.email || 'kho@omniops.local'),
      String(actor?.role || 'kho'),
      now,
      now
    );

    const insLine = tx.prepare(
      `INSERT INTO purchase_order_lines (id, po_id, sku, product_name, qty, unit_cost_vnd, line_total_vnd)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    for (const l of preparedLines) {
      insLine.run(`pol_${crypto.randomBytes(4).toString('hex')}`, poId, l.sku, l.productName, l.qty, l.unitCostVnd, l.lineTotalVnd);
    }

    const summarySkus = preparedLines.map((l) => `${l.qty}x ${l.sku}`).join(', ');
    tx.prepare(
      `INSERT INTO approval_requests
       (id, request_no, request_type, ref_id, ref_no, title, description, amount_vnd, required_role, status,
        requested_by, requested_role, decided_by, decided_role, decision_note, decided_at, created_at)
       VALUES (?, ?, 'PURCHASE_ORDER', ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?, NULL, NULL, '', NULL, ?)`
    ).run(
      aprId,
      aprNo,
      poId,
      poNo,
      `Duyệt Đơn Mua Hàng ${poNo} (${supplierName})`,
      `Đặt nhập ${summarySkus} về kho ${warehouseId}. ${String(input?.note || '').trim()}`.trim(),
      totalAmountVnd,
      requiredRole,
      String(actor?.email || 'kho@omniops.local'),
      String(actor?.role || 'kho'),
      now
    );

    return { poId, poNo, aprId, aprNo, requiredRole };
  });

  trackEvent('erp_po_created', { poNo: created.poNo, requiredRole: created.requiredRole, role: actor?.role });
  const po = listPurchaseOrders({ userRole: actor?.role || 'kho', limit: 100 }).find((x) => x.id === poId);
  return {
    ok: true,
    purchaseOrder: po,
    approvalNo: created.aprNo,
    requiredRole: created.requiredRole,
    message: `Đã tạo Đơn mua hàng ${created.poNo} và gửi yêu cầu phê duyệt ${created.aprNo} tới [${created.requiredRole.toUpperCase()}]!`,
  };
}

/** 1-Click Tự động sinh Đơn mua hàng PO từ toàn bộ Master SKU đang cảnh báo tồn thấp (LOW_STOCK) */
export function autoGenerateLowStockPo({ supplierId = 'sup_cnc_bn', warehouseId = 'wh_hn_main' } = {}, actor) {
  const alerts = getLowStockAlerts({ userRole: 'bgd' });
  if (alerts.length === 0) {
    throw new Error('Hiện không có Master SKU nào dưới định mức tồn tối thiểu để tạo Auto-PO.');
  }

  return createPurchaseOrder(
    {
      supplierId,
      warehouseId,
      note: `Tự động tổng hợp từ ${alerts.length} cảnh báo tồn kho thấp (Auto-PO ERP).`,
      lines: alerts.map((a) => ({ sku: a.sku, qty: a.suggestedReorderQty })),
    },
    actor
  );
}

/** Nhận hàng từ PO đã được BGĐ/Kế toán phê duyệt (`APPROVED`) -> tự lập phiếu `INBOUND_PO` & cập nhật giá vốn bình quân */
export function receivePurchaseOrder(poId, actor) {
  const now = new Date().toISOString();
  const result = withTransaction((tx) => {
    const po = tx.prepare('SELECT * FROM purchase_orders WHERE id = ?').get(poId);
    if (!po) throw new Error(`Không tìm thấy đơn mua hàng ${poId}.`);
    if (po.status !== 'APPROVED') {
      throw new Error(`Đơn mua hàng ${po.po_no} đang ở trạng thái [${po.status}] — chỉ được nhập kho sau khi đã phê duyệt (APPROVED)!`);
    }

    const lines = tx.prepare('SELECT * FROM purchase_order_lines WHERE po_id = ?').all(poId);
    const voucher = postStockVoucherInTx(
      tx,
      {
        voucherType: 'INBOUND_PO',
        warehouseId: po.warehouse_id,
        supplierName: po.supplier_name,
        refType: 'PURCHASE_ORDER',
        refId: po.po_no,
        note: `Nhập kho theo Đơn mua hàng đã duyệt ${po.po_no} (${po.supplier_name})`,
        lines: lines.map((l) => ({ sku: l.sku, qty: Number(l.qty), unitCostVnd: Number(l.unit_cost_vnd) })),
      },
      actor
    );

    tx.prepare(
      `UPDATE purchase_orders
       SET status = 'RECEIVED', received_voucher_no = ?, received_at = ?, updated_at = ?
       WHERE id = ?`
    ).run(voucher.voucherNo, now, now, poId);

    // Tự động ghi nhận Công nợ Phải trả Nhà cung cấp (AP) theo đúng giá trị đơn PO đã nhận kho
    createArApInTx(tx, {
      ledgerType: 'AP',
      counterpartyId: po.supplier_id || '',
      counterpartyName: po.supplier_name,
      refType: 'PURCHASE_ORDER',
      refId: poId,
      refNo: po.po_no,
      totalAmountVnd: Number(po.total_amount_vnd || 0),
      note: `Công nợ phải trả NCC tự động khi nhận hàng PO ${po.po_no} (Phiếu ${voucher.voucherNo})`,
    });

    return { poNo: po.po_no, voucherNo: voucher.voucherNo, totalQty: voucher.totalQty };
  });

  trackEvent('erp_po_received', { poNo: result.poNo, voucherNo: result.voucherNo, role: actor?.role });
  const po = listPurchaseOrders({ userRole: actor?.role || 'kho', limit: 100 }).find((x) => x.id === poId);
  return {
    ok: true,
    purchaseOrder: po,
    voucherNo: result.voucherNo,
    message: `Đã nhận hàng PO ${result.poNo} & ghi sổ phiếu nhập kho ${result.voucherNo} (+${result.totalQty} sp, tự cập nhật giá vốn bình quân)!`,
  };
}

/** Danh sách Yêu cầu Phê duyệt Đa cấp (ẩn số tiền của PO nếu role không được xem giá vốn) */
export function listApprovalRequests({ userRole = 'sale', status = '', limit = 50 } = {}) {
  const db = getDb();
  const showCost = canRoleViewCost(userRole);
  const rows = status
    ? db.prepare('SELECT * FROM approval_requests WHERE status = ? ORDER BY created_at DESC LIMIT ?').all(status, limit)
    : db.prepare('SELECT * FROM approval_requests ORDER BY created_at DESC LIMIT ?').all(limit);

  return rows.map((r) => {
    const maskAmount = r.request_type === 'PURCHASE_ORDER' && !showCost;
    return {
      id: r.id,
      requestNo: r.request_no,
      requestType: r.request_type,
      refId: r.ref_id,
      refNo: r.ref_no,
      title: r.title,
      description: r.description,
      amountVnd: maskAmount ? null : Number(r.amount_vnd || 0),
      amountMaskedByRbac: maskAmount,
      requiredRole: r.required_role,
      status: r.status,
      requestedBy: r.requested_by,
      requestedRole: r.requested_role,
      decidedBy: r.decided_by,
      decidedRole: r.decided_role,
      decisionNote: r.decision_note,
      decidedAt: r.decided_at,
      createdAt: r.created_at,
    };
  });
}

/** Tạo Đề xuất Phê duyệt độc lập (Đề xuất chi phí Marketing/UA, Đề xuất chốt kiểm kê kho...) */
export function createApprovalRequest(input, actor) {
  const title = String(input?.title || '').trim();
  if (!title) throw new Error('Tiêu đề đề xuất phê duyệt không được để trống.');

  const requestType = ['EXPENSE_PROPOSAL', 'STOCK_ADJUSTMENT', 'PURCHASE_ORDER'].includes(String(input?.requestType).toUpperCase())
    ? String(input.requestType).toUpperCase()
    : 'EXPENSE_PROPOSAL';
  const amountVnd = Math.max(0, Number(input?.amountVnd || 0));
  const requiredRole =
    input?.requiredRole === 'ke_toan' && amountVnd < BGD_APPROVAL_THRESHOLD_VND ? 'ke_toan' : 'bgd';

  const now = new Date().toISOString();
  const id = `apr_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

  const requestNo = withTransaction((tx) => {
    const no = nextSeqNo(tx, 'approval_requests', 'request_no', 'APR');
    tx.prepare(
      `INSERT INTO approval_requests
       (id, request_no, request_type, ref_id, ref_no, title, description, amount_vnd, required_role, status,
        requested_by, requested_role, decided_by, decided_role, decision_note, decided_at, created_at)
       VALUES (?, ?, ?, '', '', ?, ?, ?, ?, 'PENDING', ?, ?, NULL, NULL, '', NULL, ?)`
    ).run(
      id,
      no,
      requestType,
      title,
      String(input?.description || '').trim(),
      amountVnd,
      requiredRole,
      String(actor?.email || 'user@omniops.local'),
      String(actor?.role || 'sale'),
      now
    );
    return no;
  });

  trackEvent('erp_approval_created', { requestNo, requestType, requiredRole });
  const item = listApprovalRequests({ userRole: actor?.role || 'bgd', limit: 60 }).find((a) => a.id === id);
  return { ok: true, approval: item, message: `Đã gửi đề xuất ${requestNo} tới cấp [${requiredRole.toUpperCase()}] chờ duyệt!` };
}

/** Phê duyệt hoặc Từ chối yêu cầu (Cưỡng chế kiểm tra thẩm quyền BGĐ / Kế toán trực tiếp từ JWT) */
export async function decideApprovalRequest(approvalId, { decision, decisionNote = '', notifyChatOps = false }, actor) {
  const safeDecision = String(decision || '').toUpperCase();
  if (!['APPROVED', 'REJECTED'].includes(safeDecision)) {
    throw new Error('Quyết định phê duyệt chỉ chấp nhận APPROVED hoặc REJECTED.');
  }

  const actorRole = String(actor?.role || 'sale').toLowerCase();
  const actorEmail = String(actor?.email || 'approver@omniops.local');
  const now = new Date().toISOString();

  const outcome = withTransaction((tx) => {
    const apr = tx.prepare('SELECT * FROM approval_requests WHERE id = ?').get(approvalId);
    if (!apr) throw new Error(`Không tìm thấy yêu cầu phê duyệt ${approvalId}.`);
    if (apr.status !== 'PENDING') {
      throw new Error(`Yêu cầu ${apr.request_no} đã được xử lý trước đó (${apr.status}).`);
    }

    // Kiểm tra thẩm quyền duyệt nghiêm ngặt từ Server JWT
    const hasAuthority =
      actor?.isAdmin ||
      actorRole === 'bgd' ||
      (apr.required_role === 'ke_toan' && actorRole === 'ke_toan');

    if (!hasAuthority) {
      const err = new Error(
        `Vai trò [${actorRole.toUpperCase()}] không đủ thẩm quyền duyệt yêu cầu ${apr.request_no} (yêu cầu cấp [${apr.required_role.toUpperCase()}]).`
      );
      err.statusCode = 403;
      throw err;
    }

    tx.prepare(
      `UPDATE approval_requests
       SET status = ?, decided_by = ?, decided_role = ?, decision_note = ?, decided_at = ?
       WHERE id = ?`
    ).run(safeDecision, actorEmail, actorRole, String(decisionNote || '').trim(), now, approvalId);

    // Tự động đồng bộ trạng thái Đơn mua hàng PO liên kết trong cùng Transaction
    if (apr.request_type === 'PURCHASE_ORDER' && apr.ref_id) {
      tx.prepare(
        `UPDATE purchase_orders SET status = ?, approved_by = ?, updated_at = ? WHERE id = ?`
      ).run(safeDecision, actorEmail, now, apr.ref_id);
    }

    return { requestNo: apr.request_no, title: apr.title, refNo: apr.ref_no, requestType: apr.request_type };
  });

  if (notifyChatOps) {
    await dispatchChatOpsAlert({
      channels: ['lark_webhook'],
      title: `[OmniOps ERP] ${safeDecision === 'APPROVED' ? 'ĐÃ PHÊ DUYỆT' : 'TỪ CHỐI'} ${outcome.requestNo}`,
      message: `**${outcome.title}** đã được **${actorEmail} (${actorRole.toUpperCase()})** xử lý: **${safeDecision}**.\nGhi chú: ${decisionNote || 'Không có'}`,
      severity: safeDecision === 'APPROVED' ? 'success' : 'danger',
    }).catch(() => {});
  }

  trackEvent('erp_approval_decided', { requestNo: outcome.requestNo, decision: safeDecision, role: actorRole });
  const updated = listApprovalRequests({ userRole: actorRole, limit: 60 }).find((a) => a.id === approvalId);
  return {
    ok: true,
    approval: updated,
    message: `Đã ${safeDecision === 'APPROVED' ? 'PHÊ DUYỆT' : 'TỪ CHỐI'} yêu cầu ${outcome.requestNo}${
      outcome.refNo ? ` (tự động cập nhật ${outcome.refNo})` : ''
    }!`,
  };
}
