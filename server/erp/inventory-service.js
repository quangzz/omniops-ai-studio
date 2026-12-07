/**
 * Lõi nghiệp vụ ERP Kho vận (WMS) & Master SKU / BOM (ACID Transaction + Field-Level RBAC):
 * - Quản lý đa kho, danh mục Master SKU (SINGLE / COMBO), định mức BOM chuẩn DM-SKU-03
 * - Ghi sổ chứng từ kho kép (stock_vouchers -> stock_voucher_lines -> stock_ledger -> inventory_balances)
 * - Tự động bung mã Combo (BOM Explosion) khi xuất bán, chuyển kho, nhập hoàn
 * - Tính giá vốn bình quân gia quyền (Moving Weighted Average) & chặn xuất âm kho 100%
 * - Cưỡng chế ẩn hoàn toàn giá vốn / giá trị tồn kho (MAT-KT-99) với mọi vai trò ngoài ['bgd', 'ke_toan']
 */

import crypto from 'node:crypto';
import { getDb, withTransaction } from '../storage/db.js';
import { trackEvent } from '../analytics-store.js';

export const COST_VISIBLE_ROLES = new Set(['bgd', 'ke_toan']);
export const STOCK_POST_ROLES = new Set(['bgd', 'kho']);

const VOUCHER_PREFIX = {
  INBOUND_PO: 'PNK',
  OUTBOUND_ORDER: 'PXK',
  RETURN_INBOUND: 'PNH',
  TRANSFER: 'PCK',
  ADJUSTMENT: 'PKK',
};

/** Kiểm tra vai trò có được phép xem thông tin giá vốn & giá trị tồn kho (MAT-KT-99) hay không */
export function canRoleViewCost(userRole) {
  return COST_VISIBLE_ROLES.has(String(userRole || 'sale').toLowerCase());
}

/** Ghi nhật ký kiểm toán ERP cho mọi thay đổi cấu trúc/tồn kho */
function recordErpAudit(tx, { entityType, entityId, action, actor, before = null, after = null }) {
  tx.prepare(
    `INSERT INTO erp_audit_logs (id, entity_type, entity_id, action, actor_email, actor_role, before_json, after_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    `aud_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    entityType,
    String(entityId),
    action,
    String(actor?.email || 'system@omniops.local'),
    String(actor?.role || 'bgd'),
    before ? JSON.stringify(before) : null,
    after ? JSON.stringify(after) : null,
    new Date().toISOString()
  );
}

/** Tạo mã chứng từ tuần tự theo ngày (VD: PXK-20261207-001) */
function nextVoucherNo(tx, voucherType) {
  const prefix = VOUCHER_PREFIX[voucherType] || 'VCH';
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const likePattern = `${prefix}-${day}-%`;
  const row = tx.prepare('SELECT COUNT(*) AS cnt FROM stock_vouchers WHERE voucher_no LIKE ?').get(likePattern);
  const seq = Number(row?.cnt || 0) + 1;
  return `${prefix}-${day}-${String(seq).padStart(3, '0')}`;
}

/** Danh sách kho hàng đang quản lý */
export function listWarehouses() {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM warehouses ORDER BY is_default DESC, code ASC').all();
  return rows.map((w) => ({
    id: w.id,
    code: w.code,
    name: w.name,
    warehouseType: w.warehouse_type,
    address: w.address,
    isDefault: Boolean(w.is_default),
    active: Boolean(w.active),
    createdAt: w.created_at,
  }));
}

/** Tạo mới hoặc cập nhật kho hàng */
export function saveWarehouse(input, actor) {
  const code = String(input?.code || '').trim().toUpperCase();
  const name = String(input?.name || '').trim();
  if (!code || !name) throw new Error('Mã kho và Tên kho không được để trống.');

  const now = new Date().toISOString();
  const id = String(input?.id || `wh_${code.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`);
  const warehouseType = ['MAIN', 'RETURN', 'BRANCH'].includes(String(input?.warehouseType).toUpperCase())
    ? String(input.warehouseType).toUpperCase()
    : 'BRANCH';

  withTransaction((tx) => {
    tx.prepare(
      `INSERT INTO warehouses (id, code, name, warehouse_type, address, is_default, active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         code = excluded.code,
         name = excluded.name,
         warehouse_type = excluded.warehouse_type,
         address = excluded.address,
         active = excluded.active,
         updated_at = excluded.updated_at`
    ).run(id, code, name, warehouseType, String(input?.address || '').trim(), input?.isDefault ? 1 : 0, input?.active === false ? 0 : 1, now, now);

    recordErpAudit(tx, { entityType: 'warehouse', entityId: id, action: 'UPSERT', actor, after: { code, name, warehouseType } });
  });

  return listWarehouses().find((w) => w.id === id);
}

/** Đọc bản đồ định mức BOM của tất cả mã Combo */
function loadBomMap(db) {
  const rows = db
    .prepare(
      `SELECT b.id, b.parent_sku, b.component_sku, b.qty_per_combo, p.name AS component_name, p.unit, p.cost_price_vnd
       FROM product_bom_items b
       LEFT JOIN products p ON p.sku = b.component_sku
       ORDER BY b.parent_sku ASC, b.component_sku ASC`
    )
    .all();

  const map = new Map();
  for (const r of rows) {
    if (!map.has(r.parent_sku)) map.set(r.parent_sku, []);
    map.get(r.parent_sku).push({
      id: r.id,
      parentSku: r.parent_sku,
      componentSku: r.component_sku,
      componentName: r.component_name || r.component_sku,
      unit: r.unit || 'Cái',
      qtyPerCombo: Number(r.qty_per_combo || 1),
      componentCostVnd: Number(r.cost_price_vnd || 0),
    });
  }
  return map;
}

/** Danh sách Master SKU kèm tồn kho thực tế, khả năng lắp Combo và Field-Level RBAC ẩn giá vốn */
export function listProducts({ userRole = 'sale', includeInactive = false } = {}) {
  const db = getDb();
  const showCost = canRoleViewCost(userRole);
  const whereClause = includeInactive ? '' : 'WHERE active = 1';
  const prodRows = db.prepare(`SELECT * FROM products ${whereClause} ORDER BY product_type DESC, sku ASC`).all();
  const balRows = db.prepare('SELECT * FROM inventory_balances').all();
  const bomMap = loadBomMap(db);

  const stockBySku = new Map();
  for (const b of balRows) {
    if (!stockBySku.has(b.sku)) stockBySku.set(b.sku, []);
    stockBySku.get(b.sku).push({
      warehouseId: b.warehouse_id,
      onHand: Number(b.on_hand || 0),
      reserved: Number(b.reserved || 0),
      available: Number(b.available || 0),
      avgUnitCostVnd: Number(b.avg_unit_cost_vnd || 0),
    });
  }

  const getAvailableTotal = (sku) =>
    (stockBySku.get(sku) || []).reduce((sum, x) => sum + (x.warehouseId === 'wh_return' ? 0 : x.available), 0);

  return prodRows.map((p) => {
    const balances = stockBySku.get(p.sku) || [];
    const totalOnHand = balances.reduce((s, b) => s + b.onHand, 0);
    const sellableAvailable = getAvailableTotal(p.sku);
    const bomRaw = bomMap.get(p.sku) || [];

    // Với mã COMBO: tính số bộ tối đa có thể lắp từ tồn lẻ hiện tại và giá vốn BOM tổng
    let maxBuildableCombos = null;
    let effectiveCost = Number(p.cost_price_vnd || 0);
    if (p.product_type === 'COMBO' && bomRaw.length > 0) {
      maxBuildableCombos = Math.min(
        ...bomRaw.map((item) => Math.floor(getAvailableTotal(item.componentSku) / Math.max(0.0001, item.qtyPerCombo)))
      );
      effectiveCost = Math.round(bomRaw.reduce((s, item) => s + item.qtyPerCombo * item.componentCostVnd, 0));
    }

    const totalStockValue = balances.reduce((s, b) => s + b.onHand * (b.avgUnitCostVnd || effectiveCost), 0);
    const sellPrice = Number(p.sell_price_vnd || 0);
    const grossMarginPct = sellPrice > 0 ? Number((((sellPrice - effectiveCost) / sellPrice) * 100).toFixed(1)) : 0;

    const effectiveAvail = p.product_type === 'COMBO' ? Number(maxBuildableCombos || 0) : sellableAvailable;
    const isLowStock = effectiveAvail <= Number(p.min_stock_level || 0);

    return {
      sku: p.sku,
      barcode: p.barcode || '',
      name: p.name,
      category: p.category,
      productType: p.product_type,
      unit: p.unit,
      sellPriceVnd: sellPrice,
      costPriceVnd: showCost ? effectiveCost : null,
      grossMarginPct: showCost ? grossMarginPct : null,
      stockValueVnd: showCost ? Math.round(totalStockValue) : null,
      costMaskedByRbac: !showCost,
      minStockLevel: Number(p.min_stock_level || 0),
      reorderQty: Number(p.reorder_qty || 0),
      totalOnHand,
      sellableAvailable,
      maxBuildableCombos,
      isLowStock,
      active: Boolean(p.active),
      warehouseStock: balances.map((b) => ({
        warehouseId: b.warehouseId,
        onHand: b.onHand,
        reserved: b.reserved,
        available: b.available,
        avgUnitCostVnd: showCost ? b.avgUnitCostVnd : null,
      })),
      bomItems: bomRaw.map((item) => ({
        id: item.id,
        componentSku: item.componentSku,
        componentName: item.componentName,
        unit: item.unit,
        qtyPerCombo: item.qtyPerCombo,
        componentAvailable: getAvailableTotal(item.componentSku),
        componentCostVnd: showCost ? item.componentCostVnd : null,
      })),
    };
  });
}

/** Tạo mới hoặc cập nhật Master SKU (kiểm soát quyền sửa giá vốn theo RBAC MAT-KT-99) */
export function upsertProduct(input, actor) {
  const sku = String(input?.sku || '').trim().toUpperCase();
  const name = String(input?.name || '').trim();
  if (!sku || !name) throw new Error('Mã SKU và Tên sản phẩm là bắt buộc.');

  const productType = String(input?.productType || 'SINGLE').toUpperCase() === 'COMBO' ? 'COMBO' : 'SINGLE';
  const db = getDb();
  const existing = db.prepare('SELECT * FROM products WHERE sku = ?').get(sku);
  const canEditCost = canRoleViewCost(actor?.role);

  const nextCost =
    input?.costPriceVnd !== undefined && input?.costPriceVnd !== null
      ? canEditCost
        ? Math.max(0, Number(input.costPriceVnd || 0))
        : existing
          ? Number(existing.cost_price_vnd || 0)
          : 0
      : Number(existing?.cost_price_vnd || 0);

  const now = new Date().toISOString();
  withTransaction((tx) => {
    tx.prepare(
      `INSERT INTO products
       (sku, barcode, name, category, product_type, unit, sell_price_vnd, cost_price_vnd, min_stock_level, reorder_qty, active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
       ON CONFLICT(sku) DO UPDATE SET
         barcode = excluded.barcode,
         name = excluded.name,
         category = excluded.category,
         product_type = excluded.product_type,
         unit = excluded.unit,
         sell_price_vnd = excluded.sell_price_vnd,
         cost_price_vnd = excluded.cost_price_vnd,
         min_stock_level = excluded.min_stock_level,
         reorder_qty = excluded.reorder_qty,
         active = 1,
         updated_at = excluded.updated_at`
    ).run(
      sku,
      String(input?.barcode || existing?.barcode || '').trim(),
      name,
      String(input?.category || existing?.category || 'Hàng hóa').trim(),
      productType,
      String(input?.unit || existing?.unit || 'Cái').trim(),
      Math.max(0, Number(input?.sellPriceVnd ?? existing?.sell_price_vnd ?? 0)),
      nextCost,
      Math.max(0, Math.round(Number(input?.minStockLevel ?? existing?.min_stock_level ?? 10))),
      Math.max(1, Math.round(Number(input?.reorderQty ?? existing?.reorder_qty ?? 30))),
      now,
      now
    );

    recordErpAudit(tx, {
      entityType: 'product',
      entityId: sku,
      action: existing ? 'UPDATE' : 'CREATE',
      actor,
      before: existing || null,
      after: { sku, name, productType, sellPriceVnd: Number(input?.sellPriceVnd ?? existing?.sell_price_vnd ?? 0) },
    });
  });

  trackEvent('erp_product_upsert', { sku, productType, role: actor?.role });
  return listProducts({ userRole: actor?.role || 'bgd' }).find((p) => p.sku === sku);
}

/** Lưu định mức tách mã Combo (BOM chuẩn DM-SKU-03), chống tự tham chiếu và tự tính lại giá vốn Combo */
export function saveProductBom(parentSkuRaw, items = [], actor) {
  const parentSku = String(parentSkuRaw || '').trim().toUpperCase();
  const db = getDb();
  const parent = db.prepare('SELECT * FROM products WHERE sku = ?').get(parentSku);
  if (!parent) throw new Error(`Không tìm thấy sản phẩm cha ${parentSku}.`);
  if (parent.product_type !== 'COMBO') {
    throw new Error(`Sản phẩm ${parentSku} là SKU lẻ (SINGLE). Hãy chuyển sang loại COMBO trước khi gắn định mức BOM.`);
  }
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('Combo cần tối thiểu 1 Master SKU thành phần trong định mức BOM.');
  }

  const normalized = [];
  const seen = new Set();
  for (const it of items) {
    const compSku = String(it.componentSku || '').trim().toUpperCase();
    const qty = Number(it.qtyPerCombo || 0);
    if (!compSku || qty <= 0) throw new Error('Mã SKU thành phần và số lượng định mức (> 0) là bắt buộc.');
    if (compSku === parentSku) throw new Error('Lỗi vòng lặp BOM: Combo không thể chứa chính nó.');
    if (seen.has(compSku)) throw new Error(`SKU thành phần ${compSku} bị trùng lặp trong định mức BOM.`);
    const compRow = db.prepare('SELECT sku, product_type, cost_price_vnd FROM products WHERE sku = ?').get(compSku);
    if (!compRow) throw new Error(`Không tìm thấy SKU thành phần ${compSku} trong danh mục Master SKU.`);
    if (compRow.product_type === 'COMBO') {
      throw new Error(`SKU thành phần ${compSku} phải là Master SKU lẻ (SINGLE), tránh lồng Combo nhiều cấp.`);
    }
    seen.add(compSku);
    normalized.push({ componentSku: compSku, qtyPerCombo: qty, unitCost: Number(compRow.cost_price_vnd || 0) });
  }

  const now = new Date().toISOString();
  const comboCost = Math.round(normalized.reduce((s, x) => s + x.qtyPerCombo * x.unitCost, 0));

  withTransaction((tx) => {
    tx.prepare('DELETE FROM product_bom_items WHERE parent_sku = ?').run(parentSku);
    const ins = tx.prepare(
      `INSERT INTO product_bom_items (id, parent_sku, component_sku, qty_per_combo, updated_at)
       VALUES (?, ?, ?, ?, ?)`
    );
    for (const row of normalized) {
      ins.run(`bom_${crypto.randomBytes(5).toString('hex')}`, parentSku, row.componentSku, row.qtyPerCombo, now);
    }
    tx.prepare('UPDATE products SET cost_price_vnd = ?, updated_at = ? WHERE sku = ?').run(comboCost, now, parentSku);
    recordErpAudit(tx, { entityType: 'product_bom', entityId: parentSku, action: 'UPDATE_BOM', actor, after: normalized });
  });

  trackEvent('erp_bom_updated', { parentSku, componentsCount: normalized.length });
  return listProducts({ userRole: actor?.role || 'bgd' }).find((p) => p.sku === parentSku);
}

/** Bung danh sách dòng SKU đầu vào: nếu là mã COMBO -> tự động tách thành các Master SKU lẻ theo DM-SKU-03 */
export function explodeSkuLines(rawLines = []) {
  const db = getDb();
  const bomMap = loadBomMap(db);
  const resolvedLines = [];
  let bomExplodedCount = 0;

  for (const line of rawLines) {
    const inputSku = String(line.sku || line.inputSku || '').trim().toUpperCase();
    const qty = Number(line.qty ?? line.quantity ?? 0);
    if (!inputSku || !Number.isFinite(qty) || qty === 0) {
      throw new Error(`Dòng sản phẩm không hợp lệ: SKU=${inputSku || '(trống)'}, qty=${qty}`);
    }

    const prod = db.prepare('SELECT * FROM products WHERE sku = ?').get(inputSku);
    if (!prod) {
      throw new Error(`Mã SKU "${inputSku}" chưa tồn tại trong danh mục Master SKU.`);
    }

    if (prod.product_type === 'COMBO') {
      const components = bomMap.get(inputSku) || [];
      if (components.length === 0) {
        throw new Error(`Mã Combo "${inputSku}" chưa được khai báo định mức tách BOM (DM-SKU-03).`);
      }
      bomExplodedCount += 1;
      for (const comp of components) {
        resolvedLines.push({
          inputSku,
          resolvedSku: comp.componentSku,
          resolvedName: comp.componentName,
          isFromBom: true,
          parentComboSku: inputSku,
          qty: Number((qty * comp.qtyPerCombo).toFixed(4)),
          unitCostOverride: line.unitCostVnd !== undefined ? Number(line.unitCostVnd) : null,
        });
      }
    } else {
      resolvedLines.push({
        inputSku,
        resolvedSku: inputSku,
        resolvedName: prod.name,
        isFromBom: false,
        parentComboSku: null,
        qty,
        unitCostOverride: line.unitCostVnd !== undefined && line.unitCostVnd !== '' ? Number(line.unitCostVnd) : null,
      });
    }
  }

  return { resolvedLines, bomExplodedCount };
}

/** Giữ chỗ (direction = +1) hoặc giải phóng giữ chỗ (direction = -1) tồn kho nguyên tử trong ACID transaction */
export function adjustStockReservationInTx(tx, { warehouseId, resolvedLines, direction }) {
  const now = new Date().toISOString();
  const sign = direction >= 0 ? 1 : -1;

  for (const line of resolvedLines) {
    const qty = Math.abs(Number(line.qty || 0));
    if (qty <= 0) continue;
    const cur = tx.prepare('SELECT * FROM inventory_balances WHERE warehouse_id = ? AND sku = ?').get(warehouseId, line.resolvedSku);
    const onHand = Number(cur?.on_hand || 0);
    const oldReserved = Number(cur?.reserved || 0);
    const oldAvailable = onHand - oldReserved;

    if (sign > 0 && oldAvailable < qty) {
      throw new Error(
        `Không đủ tồn khả dụng để giữ chỗ cho SKU ${line.resolvedSku} tại kho ${warehouseId} (Cần ${qty}, khả dụng ${oldAvailable}).`
      );
    }

    const nextReserved = Math.max(0, Number((oldReserved + sign * qty).toFixed(4)));
    const nextAvailable = Number((onHand - nextReserved).toFixed(4));

    tx.prepare(
      `UPDATE inventory_balances
       SET reserved = ?, available = ?, updated_at = ?
       WHERE warehouse_id = ? AND sku = ?`
    ).run(nextReserved, nextAvailable, now, warehouseId, line.resolvedSku);
  }
}

/** Ghi sổ biến động 1 dòng tồn kho nguyên tử (Moving Weighted Average + chống xuất âm kho) */
function applyBalanceMovement(tx, { warehouseId, sku, deltaQty, unitCostOverride, isInboundPurchase }) {
  const now = new Date().toISOString();
  const prod = tx.prepare('SELECT cost_price_vnd FROM products WHERE sku = ?').get(sku);
  const cur = tx.prepare('SELECT * FROM inventory_balances WHERE warehouse_id = ? AND sku = ?').get(warehouseId, sku);

  const oldOnHand = Number(cur?.on_hand || 0);
  const oldReserved = Number(cur?.reserved || 0);
  const oldAvgCost = Number(cur?.avg_unit_cost_vnd || prod?.cost_price_vnd || 0);
  const oldAvailable = oldOnHand - oldReserved;

  if (deltaQty < 0 && oldAvailable + deltaQty < 0) {
    throw new Error(
      `Không đủ tồn kho khả dụng cho SKU ${sku} tại kho ${warehouseId} (Cần xuất ${Math.abs(deltaQty)}, hiện khả dụng ${oldAvailable}). Hệ thống đã hủy giao dịch để chống xuất âm kho!`
    );
  }

  const nextOnHand = Number((oldOnHand + deltaQty).toFixed(4));
  const nextAvailable = Number((nextOnHand - oldReserved).toFixed(4));
  let appliedUnitCost = oldAvgCost;
  let nextAvgCost = oldAvgCost;

  if (deltaQty > 0) {
    const inCost = unitCostOverride !== null && unitCostOverride >= 0 ? unitCostOverride : oldAvgCost;
    appliedUnitCost = inCost;
    if (oldOnHand + deltaQty > 0) {
      nextAvgCost = Math.round((oldOnHand * oldAvgCost + deltaQty * inCost) / (oldOnHand + deltaQty));
    }
  }

  tx.prepare(
    `INSERT INTO inventory_balances (warehouse_id, sku, on_hand, reserved, available, avg_unit_cost_vnd, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(warehouse_id, sku) DO UPDATE SET
       on_hand = excluded.on_hand,
       available = excluded.available,
       avg_unit_cost_vnd = excluded.avg_unit_cost_vnd,
       updated_at = excluded.updated_at`
  ).run(warehouseId, sku, nextOnHand, oldReserved, nextAvailable, nextAvgCost, now);

  // Khi nhập mua mới từ NCC, cập nhật lại giá vốn chuẩn của Master SKU
  if (isInboundPurchase && nextAvgCost > 0) {
    tx.prepare('UPDATE products SET cost_price_vnd = ?, updated_at = ? WHERE sku = ?').run(nextAvgCost, now, sku);
  }

  return {
    balanceAfter: nextOnHand,
    unitCostVnd: appliedUnitCost,
    totalValueVnd: Math.round(Math.abs(deltaQty) * appliedUnitCost),
  };
}

/**
 * Ghi sổ Chứng từ Kho bên trong một ACID Transaction sẵn có (dùng chung cho WMS, OMS Fulfill & PO Receive):
 * Trả về số liệu đầy đủ (bao gồm rawTotalCostVnd nội bộ để ghi nhận COGS chính xác trong DB).
 */
export function postStockVoucherInTx(tx, input, actor) {
  const voucherType = String(input?.voucherType || '').toUpperCase();
  if (!VOUCHER_PREFIX[voucherType]) {
    throw new Error(`Loại chứng từ kho không hợp lệ: ${voucherType}`);
  }

  const warehouseId = String(input?.warehouseId || (voucherType === 'RETURN_INBOUND' ? 'wh_return' : 'wh_hn_main')).trim();
  const targetWarehouseId = voucherType === 'TRANSFER' ? String(input?.targetWarehouseId || '').trim() : null;
  if (voucherType === 'TRANSFER' && (!targetWarehouseId || targetWarehouseId === warehouseId)) {
    throw new Error('Phiếu chuyển kho cần chọn Kho nhận khác với Kho xuất.');
  }

  if (!tx.prepare('SELECT id FROM warehouses WHERE id = ?').get(warehouseId)) {
    throw new Error(`Không tìm thấy kho ${warehouseId}.`);
  }
  if (targetWarehouseId && !tx.prepare('SELECT id FROM warehouses WHERE id = ?').get(targetWarehouseId)) {
    throw new Error(`Không tìm thấy kho nhận ${targetWarehouseId}.`);
  }

  const rawLines = Array.isArray(input?.lines) ? input.lines : [];
  if (rawLines.length === 0) throw new Error('Chứng từ kho cần tối thiểu 1 dòng sản phẩm.');

  const { resolvedLines, bomExplodedCount } = explodeSkuLines(rawLines);
  const now = new Date().toISOString();
  const voucherId = `vch_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const actorEmail = String(actor?.email || 'system@omniops.local');
  const actorRole = String(actor?.role || 'bgd');
  const voucherNo = nextVoucherNo(tx, voucherType);
  let totalQty = 0;
  let totalCostVnd = 0;
  const processedLines = [];

  for (const line of resolvedLines) {
    if (voucherType !== 'ADJUSTMENT' && line.qty <= 0) {
      throw new Error(`Số lượng của SKU ${line.resolvedSku} phải lớn hơn 0.`);
    }

    if (voucherType === 'TRANSFER') {
      const outMove = applyBalanceMovement(tx, {
        warehouseId,
        sku: line.resolvedSku,
        deltaQty: -Math.abs(line.qty),
        unitCostOverride: null,
        isInboundPurchase: false,
      });
      const inMove = applyBalanceMovement(tx, {
        warehouseId: targetWarehouseId,
        sku: line.resolvedSku,
        deltaQty: Math.abs(line.qty),
        unitCostOverride: outMove.unitCostVnd,
        isInboundPurchase: false,
      });

      tx.prepare(
        `INSERT INTO stock_ledger (id, voucher_id, voucher_no, warehouse_id, sku, movement_type, qty_delta, balance_after, unit_cost_vnd, total_value_vnd, ref_order_id, note, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, 'TRANSFER_OUT', ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        `led_${crypto.randomBytes(5).toString('hex')}`,
        voucherId,
        voucherNo,
        warehouseId,
        line.resolvedSku,
        -Math.abs(line.qty),
        outMove.balanceAfter,
        outMove.unitCostVnd,
        outMove.totalValueVnd,
        String(input?.refId || ''),
        `Chuyển sang kho ${targetWarehouseId}${line.isFromBom ? ` (tách từ ${line.parentComboSku})` : ''}`,
        actorEmail,
        now
      );

      tx.prepare(
        `INSERT INTO stock_ledger (id, voucher_id, voucher_no, warehouse_id, sku, movement_type, qty_delta, balance_after, unit_cost_vnd, total_value_vnd, ref_order_id, note, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, 'TRANSFER_IN', ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        `led_${crypto.randomBytes(5).toString('hex')}`,
        voucherId,
        voucherNo,
        targetWarehouseId,
        line.resolvedSku,
        Math.abs(line.qty),
        inMove.balanceAfter,
        inMove.unitCostVnd,
        inMove.totalValueVnd,
        String(input?.refId || ''),
        `Nhận chuyển từ kho ${warehouseId}`,
        actorEmail,
        now
      );

      totalQty += Math.abs(line.qty);
      totalCostVnd += outMove.totalValueVnd;
      processedLines.push({ ...line, qty: Math.abs(line.qty), unitCostVnd: outMove.unitCostVnd, totalCostVnd: outMove.totalValueVnd });
      continue;
    }

    const deltaQty =
      voucherType === 'OUTBOUND_ORDER'
        ? -Math.abs(line.qty)
        : voucherType === 'ADJUSTMENT'
          ? line.qty
          : Math.abs(line.qty);

    const move = applyBalanceMovement(tx, {
      warehouseId,
      sku: line.resolvedSku,
      deltaQty,
      unitCostOverride: line.unitCostOverride,
      isInboundPurchase: voucherType === 'INBOUND_PO',
    });

    const movementLabel =
      voucherType === 'INBOUND_PO'
        ? 'INBOUND_PO'
        : voucherType === 'OUTBOUND_ORDER'
          ? line.isFromBom
            ? 'OUTBOUND_BOM'
            : 'OUTBOUND_ORDER'
          : voucherType === 'RETURN_INBOUND'
            ? 'RETURN_IN'
            : deltaQty >= 0
              ? 'ADJUST_IN'
              : 'ADJUST_OUT';

    tx.prepare(
      `INSERT INTO stock_ledger (id, voucher_id, voucher_no, warehouse_id, sku, movement_type, qty_delta, balance_after, unit_cost_vnd, total_value_vnd, ref_order_id, note, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      `led_${crypto.randomBytes(5).toString('hex')}`,
      voucherId,
      voucherNo,
      warehouseId,
      line.resolvedSku,
      movementLabel,
      deltaQty,
      move.balanceAfter,
      move.unitCostVnd,
      move.totalValueVnd,
      String(input?.refId || ''),
      String(input?.note || (line.isFromBom ? `Tự động tách BOM từ ${line.parentComboSku}` : '')).trim(),
      actorEmail,
      now
    );

    totalQty += Math.abs(deltaQty);
    totalCostVnd += move.totalValueVnd;
    processedLines.push({
      ...line,
      qty: deltaQty,
      unitCostVnd: move.unitCostVnd,
      totalCostVnd: move.totalValueVnd,
    });
  }

  tx.prepare(
    `INSERT INTO stock_vouchers
     (id, voucher_no, voucher_type, status, warehouse_id, target_warehouse_id, supplier_name, ref_type, ref_id, note,
      total_qty, total_cost_vnd, bom_exploded_count, created_by, created_role, approved_by, posted_at, created_at)
     VALUES (?, ?, ?, 'POSTED', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    voucherId,
    voucherNo,
    voucherType,
    warehouseId,
    targetWarehouseId,
    String(input?.supplierName || '').trim(),
    String(input?.refType || 'MANUAL').trim(),
    String(input?.refId || '').trim(),
    String(input?.note || '').trim(),
    totalQty,
    Math.round(totalCostVnd),
    bomExplodedCount,
    actorEmail,
    actorRole,
    actorEmail,
    now,
    now
  );

  const lineIns = tx.prepare(
    `INSERT INTO stock_voucher_lines (id, voucher_id, input_sku, resolved_sku, is_from_bom, parent_combo_sku, qty, unit_cost_vnd, total_cost_vnd)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const pl of processedLines) {
    lineIns.run(
      `vl_${crypto.randomBytes(5).toString('hex')}`,
      voucherId,
      pl.inputSku,
      pl.resolvedSku,
      pl.isFromBom ? 1 : 0,
      pl.parentComboSku,
      pl.qty,
      pl.unitCostVnd,
      pl.totalCostVnd
    );
  }

  recordErpAudit(tx, {
    entityType: 'stock_voucher',
    entityId: voucherNo,
    action: `POST_${voucherType}`,
    actor,
    after: { voucherId, voucherNo, warehouseId, totalQty, bomExplodedCount },
  });

  return {
    voucherId,
    voucherNo,
    voucherType,
    warehouseId,
    targetWarehouseId,
    totalQty,
    totalCostVnd: Math.round(totalCostVnd),
    bomExplodedCount,
    lines: processedLines,
    postedAt: now,
  };
}

/**
 * Lập & ghi sổ Chứng từ Kho chuẩn Sổ cái kép (ACID Transaction):
 * Hỗ trợ: INBOUND_PO | OUTBOUND_ORDER | RETURN_INBOUND | TRANSFER | ADJUSTMENT
 */
export function postStockVoucher(input, actor) {
  const actorRole = String(actor?.role || 'bgd');
  const posted = withTransaction((tx) => postStockVoucherInTx(tx, input, actor));

  trackEvent('erp_stock_voucher_posted', {
    voucherType: posted.voucherType,
    voucherNo: posted.voucherNo,
    bomExplodedCount: posted.bomExplodedCount,
    role: actorRole,
  });

  const showCost = canRoleViewCost(actorRole);
  return {
    ...posted,
    totalCostVnd: showCost ? posted.totalCostVnd : null,
    costMaskedByRbac: !showCost,
    lines: posted.lines.map((l) => ({
      ...l,
      unitCostVnd: showCost ? l.unitCostVnd : null,
      totalCostVnd: showCost ? l.totalCostVnd : null,
    })),
  };
}

/** Danh sách chứng từ kho gần nhất (có Field-Level RBAC ẩn giá vốn) */
export function listVouchers({ userRole = 'sale', limit = 30 } = {}) {
  const db = getDb();
  const showCost = canRoleViewCost(userRole);
  const rows = db.prepare('SELECT * FROM stock_vouchers ORDER BY created_at DESC LIMIT ?').all(limit);
  const lineStmt = db.prepare('SELECT * FROM stock_voucher_lines WHERE voucher_id = ?');

  return rows.map((v) => ({
    id: v.id,
    voucherNo: v.voucher_no,
    voucherType: v.voucher_type,
    status: v.status,
    warehouseId: v.warehouse_id,
    targetWarehouseId: v.target_warehouse_id,
    supplierName: v.supplier_name,
    refType: v.ref_type,
    refId: v.ref_id,
    note: v.note,
    totalQty: Number(v.total_qty || 0),
    totalCostVnd: showCost ? Number(v.total_cost_vnd || 0) : null,
    costMaskedByRbac: !showCost,
    bomExplodedCount: Number(v.bom_exploded_count || 0),
    createdBy: v.created_by,
    createdRole: v.created_role,
    postedAt: v.posted_at,
    lines: lineStmt.all(v.id).map((l) => ({
      id: l.id,
      inputSku: l.input_sku,
      resolvedSku: l.resolved_sku,
      isFromBom: Boolean(l.is_from_bom),
      parentComboSku: l.parent_combo_sku,
      qty: Number(l.qty || 0),
      unitCostVnd: showCost ? Number(l.unit_cost_vnd || 0) : null,
      totalCostVnd: showCost ? Number(l.total_cost_vnd || 0) : null,
    })),
  }));
}

/** Đọc Sổ cái Tồn kho bất biến (Thẻ kho) có lọc theo SKU & Kho */
export function listStockLedger({ userRole = 'sale', sku = '', warehouseId = '', limit = 80 } = {}) {
  const db = getDb();
  const showCost = canRoleViewCost(userRole);
  const clauses = [];
  const params = [];

  if (sku) {
    clauses.push('sku = ?');
    params.push(String(sku).trim().toUpperCase());
  }
  if (warehouseId) {
    clauses.push('warehouse_id = ?');
    params.push(String(warehouseId).trim());
  }
  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  params.push(Math.max(1, Math.min(300, Number(limit || 80))));

  const rows = db.prepare(`SELECT * FROM stock_ledger ${where} ORDER BY created_at DESC, rowid DESC LIMIT ?`).all(...params);
  return rows.map((r) => ({
    id: r.id,
    voucherId: r.voucher_id,
    voucherNo: r.voucher_no,
    warehouseId: r.warehouse_id,
    sku: r.sku,
    movementType: r.movement_type,
    qtyDelta: Number(r.qty_delta || 0),
    balanceAfter: Number(r.balance_after || 0),
    unitCostVnd: showCost ? Number(r.unit_cost_vnd || 0) : null,
    totalValueVnd: showCost ? Number(r.total_value_vnd || 0) : null,
    costMaskedByRbac: !showCost,
    refOrderId: r.ref_order_id || '',
    note: r.note || '',
    createdBy: r.created_by,
    createdAt: r.created_at,
  }));
}

/** Xuất Thẻ kho chuẩn Excel tiếng Việt (UTF-8 BOM), tự động ẩn cột Giá vốn nếu không phải BGĐ/Kế toán */
export function exportStockLedgerCsv({ userRole = 'sale', sku = '', warehouseId = '' } = {}) {
  const showCost = canRoleViewCost(userRole);
  const entries = listStockLedger({ userRole, sku, warehouseId, limit: 300 });
  const esc = (v) => {
    const s = String(v ?? '').replace(/\r?\n/g, ' ');
    return s.includes(',') || s.includes('"') ? `"${s.replace(/"/g, '""')}"` : s;
  };

  const headers = [
    'Thời gian',
    'Số chứng từ',
    'Kho',
    'Mã SKU',
    'Loại biến động',
    'Thay đổi SL',
    'Tồn sau giao dịch',
    ...(showCost ? ['Đơn giá vốn (VNĐ)', 'Giá trị (VNĐ)'] : []),
    'Mã đơn tham chiếu',
    'Ghi chú',
    'Người lập',
  ];

  const rows = [headers.map(esc).join(',')];
  for (const e of entries) {
    const cols = [
      e.createdAt,
      e.voucherNo,
      e.warehouseId,
      e.sku,
      e.movementType,
      e.qtyDelta,
      e.balanceAfter,
      ...(showCost ? [e.unitCostVnd ?? 0, e.totalValueVnd ?? 0] : []),
      e.refOrderId,
      e.note,
      e.createdBy,
    ];
    rows.push(cols.map(esc).join(','));
  }

  return '\uFEFF' + rows.join('\r\n');
}

/** Danh sách cảnh báo tồn kho thấp kèm số lượng đề xuất nhập mua (Reorder Suggestion) */
export function getLowStockAlerts({ userRole = 'sale' } = {}) {
  const showCost = canRoleViewCost(userRole);
  const products = listProducts({ userRole });

  return products
    .filter((p) => p.productType === 'SINGLE' && p.isLowStock)
    .map((p) => ({
      sku: p.sku,
      name: p.name,
      category: p.category,
      sellableAvailable: p.sellableAvailable,
      minStockLevel: p.minStockLevel,
      deficitQty: Math.max(0, p.minStockLevel - p.sellableAvailable),
      suggestedReorderQty: p.reorderQty,
      estimatedPurchaseVnd: showCost && p.costPriceVnd !== null ? Math.round(p.reorderQty * p.costPriceVnd) : null,
      costMaskedByRbac: !showCost,
    }));
}
