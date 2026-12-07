/**
 * Cầu nối khép kín giữa Đơn hàng TMĐT (OMS / Live Connectors) ↔ Kho vận ERP (WMS / BOM) ↔ AI Copilot:
 * - Đối chiếu tức thời danh sách đơn hàng sống xem đơn nào đã Xuất tách BOM, đơn RETURNED nào chưa Nhập hoàn (QT-KHO-01)
 * - Hỗ trợ 1-Click Đồng bộ lập phiếu Nhập hoàn (tự cập nhật kho_da_nhap_hoan = YES) hoặc Xuất bán tách BOM (chống xuất trùng)
 * - Sinh Inventory Snapshot định lượng 100% cho n8n `Data_Ops_Agent` và Resilient Fallback
 */

import { getDb } from '../storage/db.js';
import { getActiveDataset, saveActiveDataset } from '../data-store.js';
import {
  canRoleViewCost,
  getLowStockAlerts,
  listProducts,
  listVouchers,
  listWarehouses,
  postStockVoucher,
} from './inventory-service.js';

/** Đối chiếu danh sách đơn hàng sống với các chứng từ kho đã ghi sổ trong SQLite WAL */
export function getOrderInventorySyncStatus() {
  const db = getDb();
  const dataset = getActiveDataset();
  const postedVouchers = db
    .prepare(`SELECT voucher_no, voucher_type, ref_id FROM stock_vouchers WHERE ref_type = 'ECOM_ORDER' AND status = 'POSTED'`)
    .all();

  const outboundByOrder = new Map();
  const returnByOrder = new Map();
  for (const v of postedVouchers) {
    if (v.voucher_type === 'OUTBOUND_ORDER') outboundByOrder.set(v.ref_id, v.voucher_no);
    if (v.voucher_type === 'RETURN_INBOUND') returnByOrder.set(v.ref_id, v.voucher_no);
  }

  const pendingReturnOrders = [];
  const pendingOutboundOrders = [];
  const syncedOrders = [];

  for (const o of dataset.orders || []) {
    const orderId = String(o.order_id || '').trim();
    const status = String(o.trang_thai_san || 'COMPLETED').toUpperCase();
    const returnedFlag = String(o.kho_da_nhap_hoan || 'NO').toUpperCase();

    if (status === 'RETURNED') {
      if (returnedFlag !== 'YES' && !returnByOrder.has(orderId)) {
        pendingReturnOrders.push({
          orderId,
          san: o.san,
          sku: String(o.sku || '').toUpperCase(),
          qty: Number(o.so_luong || 1),
          sla: 'Trong 24h (QT-KHO-01)',
        });
      } else {
        syncedOrders.push({ orderId, type: 'RETURN_INBOUND', voucherNo: returnByOrder.get(orderId) || 'CONFIRMED' });
      }
    } else if (!outboundByOrder.has(orderId)) {
      pendingOutboundOrders.push({
        orderId,
        san: o.san,
        sku: String(o.sku || '').toUpperCase(),
        qty: Number(o.so_luong || 1),
      });
    } else {
      syncedOrders.push({ orderId, type: 'OUTBOUND_ORDER', voucherNo: outboundByOrder.get(orderId) });
    }
  }

  return {
    pendingReturnOrders,
    pendingOutboundOrders,
    syncedOrders,
  };
}

/**
 * 1-Click Đồng bộ đơn hàng TMĐT sang Chứng từ Kho (tự động tách BOM Combo & chống tạo trùng):
 * - action = 'return_inbound': Nhập hoàn các đơn RETURNED chưa nhập kho -> cập nhật `kho_da_nhap_hoan = YES`
 * - action = 'outbound_completed': Xuất kho tách BOM các đơn COMPLETED chưa ghi sổ xuất
 */
export function syncOrdersToStockVouchers({ action = 'return_inbound', orderIds = null, warehouseId, actor }) {
  const syncStatus = getOrderInventorySyncStatus();
  const targetList = action === 'outbound_completed' ? syncStatus.pendingOutboundOrders : syncStatus.pendingReturnOrders;
  const idFilter = Array.isArray(orderIds) && orderIds.length > 0 ? new Set(orderIds.map(String)) : null;
  const selected = idFilter ? targetList.filter((x) => idFilter.has(x.orderId)) : targetList;

  if (selected.length === 0) {
    return {
      ok: true,
      action,
      processedCount: 0,
      vouchers: [],
      skipped: [],
      message:
        action === 'outbound_completed'
          ? 'Toàn bộ đơn hàng COMPLETED hiện tại đã được xuất kho đầy đủ.'
          : 'Không còn đơn hàng hoàn (RETURNED) nào tồn đọng chưa nhập kho.',
    };
  }

  const targetWh = warehouseId || (action === 'outbound_completed' ? 'wh_hn_main' : 'wh_return');
  const createdVouchers = [];
  const skipped = [];
  const confirmedReturnIds = new Set();

  for (const item of selected) {
    try {
      const voucher = postStockVoucher(
        {
          voucherType: action === 'outbound_completed' ? 'OUTBOUND_ORDER' : 'RETURN_INBOUND',
          warehouseId: targetWh,
          refType: 'ECOM_ORDER',
          refId: item.orderId,
          note:
            action === 'outbound_completed'
              ? `Xuất bán tự động cho đơn ${item.orderId} (${item.san}) — tách BOM DM-SKU-03`
              : `Nhập hoàn đơn ${item.orderId} (${item.san}) theo SLA 24h QT-KHO-01`,
          lines: [{ sku: item.sku, qty: item.qty }],
        },
        actor
      );
      createdVouchers.push(voucher);
      if (action === 'return_inbound') confirmedReturnIds.add(item.orderId);
    } catch (err) {
      skipped.push({ orderId: item.orderId, sku: item.sku, reason: err.message });
    }
  }

  // Cập nhật ngay cờ kho_da_nhap_hoan = YES trong Active Dataset để bảng đối soát 3 chiều tự hết cảnh báo lỗi!
  if (confirmedReturnIds.size > 0) {
    const dataset = getActiveDataset();
    const updatedOrders = dataset.orders.map((o) =>
      confirmedReturnIds.has(String(o.order_id)) ? { ...o, kho_da_nhap_hoan: 'YES' } : o
    );
    saveActiveDataset({ ...dataset, orders: updatedOrders });
  }

  return {
    ok: true,
    action,
    processedCount: createdVouchers.length,
    vouchers: createdVouchers,
    skipped,
    message:
      action === 'outbound_completed'
        ? `Đã lập ${createdVouchers.length} phiếu Xuất kho (tự động tách BOM Combo) cho đơn hàng TMĐT.${skipped.length ? ` Bỏ qua ${skipped.length} đơn do chưa đủ SKU/tồn.` : ''}`
        : `Đã lập ${createdVouchers.length} phiếu Nhập hoàn vào kho ${targetWh} và tự động cập nhật trạng thái đối soát (kho_da_nhap_hoan = YES)!`,
  };
}

/** Tổng hợp toàn cảnh Dashboard ERP Kho vận & BOM (tôn trọng Field-Level RBAC MAT-KT-99) */
export function getErpInventoryOverview({ userRole = 'sale' } = {}) {
  const showCost = canRoleViewCost(userRole);
  const warehouses = listWarehouses();
  const products = listProducts({ userRole });
  const lowStockAlerts = getLowStockAlerts({ userRole });
  const orderSync = getOrderInventorySyncStatus();
  const recentVouchers = listVouchers({ userRole, limit: 15 });

  const singleSkus = products.filter((p) => p.productType === 'SINGLE');
  const comboSkus = products.filter((p) => p.productType === 'COMBO');
  const totalUnitsOnHand = singleSkus.reduce((s, p) => s + p.totalOnHand, 0);
  const totalInventoryValueVnd = showCost
    ? singleSkus.reduce((s, p) => s + Number(p.stockValueVnd || 0), 0)
    : null;

  return {
    role: String(userRole || 'sale').toLowerCase(),
    canViewCost: showCost,
    kpis: {
      totalWarehouses: warehouses.length,
      totalMasterSkus: singleSkus.length,
      totalComboSkus: comboSkus.length,
      totalUnitsOnHand,
      lowStockCount: lowStockAlerts.length,
      pendingReturnOrdersCount: orderSync.pendingReturnOrders.length,
      pendingOutboundOrdersCount: orderSync.pendingOutboundOrders.length,
      totalInventoryValueVnd,
    },
    warehouses,
    products,
    lowStockAlerts,
    comboCapacity: comboSkus.map((c) => ({
      sku: c.sku,
      name: c.name,
      maxBuildableCombos: c.maxBuildableCombos ?? 0,
      sellPriceVnd: c.sellPriceVnd,
      costPriceVnd: c.costPriceVnd,
      grossMarginPct: c.grossMarginPct,
      components: c.bomItems,
    })),
    orderSync,
    recentVouchers,
  };
}

/** Snapshot định lượng 100% gửi trực tiếp cho n8n `Data_Ops_Agent` (Tool `kiem_tra_ton_kho_bom_code`) */
export function buildAiInventorySnapshot(userRole = 'sale') {
  const ov = getErpInventoryOverview({ userRole });
  const db = getDb();
  const pendingApprovals = db
    .prepare(`SELECT request_no, request_type, title, required_role, status FROM approval_requests WHERE status = 'PENDING' LIMIT 10`)
    .all();
  const pendingPos = db
    .prepare(`SELECT po_no, supplier_name, status, total_qty FROM purchase_orders WHERE status IN ('PENDING_APPROVAL', 'APPROVED') LIMIT 10`)
    .all();
  const activeOmsOrders = db
    .prepare(`SELECT order_no, customer_name, channel, status, stock_reserved FROM sales_orders WHERE status IN ('DRAFT', 'CONFIRMED') LIMIT 10`)
    .all();

  return {
    nguon_du_lieu: 'LIVE_ERP_SQLITE_WAL',
    vai_tro_xac_thuc: ov.role,
    duoc_xem_gia_von_mat_kt_99: ov.canViewCost,
    tong_quan: ov.kpis,
    canh_bao_sap_het_hang: ov.lowStockAlerts,
    nang_luc_lap_combo_bom: ov.comboCapacity.map((c) => ({
      combo_sku: c.sku,
      ten_combo: c.name,
      so_bo_co_the_ban_ngay: c.maxBuildableCombos,
      dinh_muc_bom: c.components.map((it) => `${it.qtyPerCombo}x ${it.componentSku} (tồn ${it.componentAvailable})`),
    })),
    don_hoan_cho_nhap_kho_24h: ov.orderSync.pendingReturnOrders,
    don_hoan_thanh_cho_xuat_kho: ov.orderSync.pendingOutboundOrders,
    don_ban_oms_dang_xu_ly: activeOmsOrders,
    don_mua_po_cho_xu_ly: pendingPos,
    de_xuat_cho_phe_duyet: pendingApprovals,
  };
}
