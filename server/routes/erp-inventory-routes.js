/**
 * Nhóm Route ERP Kho vận (WMS) & Master SKU / BOM (/api/erp/*):
 * - Cưỡng chế Field-Level RBAC (ẩn giá vốn MAT-KT-99 khỏi mọi vai trò ngoài bgd & ke_toan) trực tiếp từ JWT req.auth
 * - Bảo vệ thao tác ghi chứng từ kho (chỉ bgd / kho / Admin) & thao tác danh mục (bgd / kho / ke_toan / Admin)
 * - Kết nối trực tiếp với ChatOps Connectors (bắn cảnh báo tồn thấp Lark/Slack/Telegram) & n8n Data_Ops_Agent
 */

import express from 'express';
import {
  exportStockLedgerCsv,
  explodeSkuLines,
  getLowStockAlerts,
  listProducts,
  listStockLedger,
  listVouchers,
  listWarehouses,
  postStockVoucher,
  saveProductBom,
  saveWarehouse,
  STOCK_POST_ROLES,
  upsertProduct,
} from '../erp/inventory-service.js';
import {
  buildAiInventorySnapshot,
  getErpInventoryOverview,
  syncOrdersToStockVouchers,
} from '../erp/erp-order-sync.js';
import { dispatchChatOpsAlert } from '../connectors/connector-manager.js';
import { requireAdminAuth } from '../auth/sso-service.js';
import { VALID_ROLES } from '../auth/user-store.js';
import { trackEvent } from '../analytics-store.js';

/** Trích xuất danh tính & vai trò ĐÃ XÁC THỰC TỪ SERVER (tuyệt đối không tin body/query để chống nâng quyền) */
function resolveErpActor(req) {
  if (req.auth?.role) {
    return {
      email: req.auth.email || `${req.auth.role}@omniops.local`,
      role: String(req.auth.role).toLowerCase(),
      isAdmin: Boolean(req.auth.isAdmin),
      verified: true,
    };
  }
  return { email: 'guest@omniops.local', role: 'sale', isAdmin: false, verified: false };
}

function requireStockWriteAuth(req, res, next) {
  const actor = resolveErpActor(req);
  if (actor.isAdmin || STOCK_POST_ROLES.has(actor.role)) {
    req.erpActor = actor;
    return next();
  }
  return res.status(403).json({
    ok: false,
    message: `Vai trò [${actor.role.toUpperCase()}] chỉ có quyền xem. Cần vai trò [KHO] hoặc [BGĐ] để lập và ghi sổ chứng từ kho.`,
  });
}

function requireCatalogWriteAuth(req, res, next) {
  const actor = resolveErpActor(req);
  if (actor.isAdmin || ['bgd', 'kho', 'ke_toan'].includes(actor.role)) {
    req.erpActor = actor;
    return next();
  }
  return res.status(403).json({
    ok: false,
    message: `Vai trò [${actor.role.toUpperCase()}] không có quyền chỉnh sửa danh mục Master SKU / BOM.`,
  });
}

export function createErpInventoryRouter() {
  const router = express.Router();

  /** 1. Tổng quan Dashboard ERP Kho vận, Master SKU, Năng lực lắp Combo, Cảnh báo tồn thấp & Đơn chờ đồng bộ */
  router.get('/api/erp/overview', (req, res) => {
    try {
      const actor = resolveErpActor(req);
      const overview = getErpInventoryOverview({ userRole: actor.role });
      res.json({ ok: true, actor: { email: actor.email, role: actor.role, isAdmin: actor.isAdmin }, ...overview });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  /** 2. Danh mục Đa kho */
  router.get('/api/erp/warehouses', (_req, res) => {
    res.json({ ok: true, warehouses: listWarehouses() });
  });

  router.post('/api/erp/warehouses', requireAdminAuth, (req, res) => {
    try {
      const actor = resolveErpActor(req);
      const warehouse = saveWarehouse(req.body || {}, actor);
      res.status(201).json({ ok: true, warehouse, message: `Đã lưu kho ${warehouse.code} (${warehouse.name}) thành công!` });
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  });

  /** 3. Danh mục Master SKU & định mức tồn (tự động ẩn giá vốn theo RBAC MAT-KT-99) */
  router.get('/api/erp/products', (req, res) => {
    const actor = resolveErpActor(req);
    const products = listProducts({ userRole: actor.role, includeInactive: req.query.includeInactive === 'true' });
    res.json({ ok: true, role: actor.role, products });
  });

  router.post('/api/erp/products', requireCatalogWriteAuth, (req, res) => {
    try {
      const product = upsertProduct(req.body || {}, req.erpActor);
      res.status(201).json({ ok: true, product, message: `Đã lưu Master SKU ${product.sku} thành công!` });
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  });

  router.put('/api/erp/products/:sku', requireCatalogWriteAuth, (req, res) => {
    try {
      const product = upsertProduct({ ...(req.body || {}), sku: req.params.sku }, req.erpActor);
      res.json({ ok: true, product, message: `Đã cập nhật Master SKU ${product.sku}!` });
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  });

  /** 4. Quản lý & Xem trước Bung mã Combo (BOM Explosion chuẩn DM-SKU-03) */
  router.put('/api/erp/bom/:parentSku', requireCatalogWriteAuth, (req, res) => {
    try {
      const updated = saveProductBom(req.params.parentSku, req.body?.items, req.erpActor);
      res.json({
        ok: true,
        product: updated,
        message: `Đã lưu định mức BOM cho ${updated.sku} (${updated.bomItems.length} thành phần)!`,
      });
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  });

  router.post('/api/erp/bom/explode', (req, res) => {
    try {
      const lines = Array.isArray(req.body?.lines) ? req.body.lines : [];
      const preview = explodeSkuLines(lines);
      res.json({ ok: true, ...preview });
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  });

  /** 5. Chứng từ Kho (Nhập mua, Xuất tách BOM, Nhập hoàn, Chuyển kho, Kiểm kê) */
  router.get('/api/erp/vouchers', (req, res) => {
    const actor = resolveErpActor(req);
    const limit = Math.max(1, Math.min(100, Number(req.query.limit || 30)));
    res.json({ ok: true, vouchers: listVouchers({ userRole: actor.role, limit }) });
  });

  router.post('/api/erp/vouchers', requireStockWriteAuth, (req, res) => {
    try {
      const voucher = postStockVoucher(req.body || {}, req.erpActor);
      res.status(201).json({
        ok: true,
        voucher,
        message: `Đã ghi sổ chứng từ ${voucher.voucherNo} (${voucher.voucherType}${
          voucher.bomExplodedCount > 0 ? ` · tự động tách ${voucher.bomExplodedCount} mã Combo BOM` : ''
        })!`,
      });
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  });

  /** 6. 1-Click Đồng bộ Đơn hàng TMĐT -> Chứng từ Kho (Nhập hoàn QT-KHO-01 hoặc Xuất bán tách BOM) */
  router.post('/api/erp/vouchers/from-orders', requireStockWriteAuth, (req, res) => {
    try {
      const { action = 'return_inbound', orderIds, warehouseId } = req.body || {};
      const result = syncOrdersToStockVouchers({ action, orderIds, warehouseId, actor: req.erpActor });
      res.json(result);
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  });

  /** 7. Sổ cái Tồn kho bất biến (Thẻ kho) & Xuất Excel UTF-8 BOM */
  router.get('/api/erp/inventory/ledger', (req, res) => {
    const actor = resolveErpActor(req);
    const entries = listStockLedger({
      userRole: actor.role,
      sku: String(req.query.sku || ''),
      warehouseId: String(req.query.warehouseId || ''),
      limit: Number(req.query.limit || 80),
    });
    res.json({ ok: true, role: actor.role, entries });
  });

  router.get('/api/erp/inventory/ledger.csv', (req, res) => {
    const actor = resolveErpActor(req);
    const csv = exportStockLedgerCsv({
      userRole: actor.role,
      sku: String(req.query.sku || ''),
      warehouseId: String(req.query.warehouseId || ''),
    });
    trackEvent('erp_ledger_csv_export', { role: actor.role });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="The_Kho_ERP_OmniOps.csv"');
    return res.send(Buffer.from(csv, 'utf8'));
  });

  /** 8. Bắn cảnh báo tồn kho thấp (LOW_STOCK) qua Lark / Slack / Telegram */
  router.post('/api/erp/alerts/dispatch', requireStockWriteAuth, async (req, res) => {
    try {
      const actor = req.erpActor;
      const alerts = getLowStockAlerts({ userRole: actor.role });
      const channels = Array.isArray(req.body?.channels) && req.body.channels.length > 0
        ? req.body.channels
        : ['lark_webhook', 'slack_webhook', 'telegram_bot'];

      const bodyLines =
        alerts.length === 0
          ? ['Tất cả Master SKU hiện đều đạt ngưỡng tồn kho an toàn.']
          : [
              `Phát hiện **${alerts.length} Master SKU** dưới định mức tồn tối thiểu:`,
              ...alerts.map(
                (a) =>
                  `- **${a.sku}** (${a.name}): Khả dụng **${a.sellableAvailable}** / Tối thiểu **${a.minStockLevel}** → Đề xuất đặt nhập **${a.suggestedReorderQty}**`
              ),
            ];

      const dispatched = await dispatchChatOpsAlert({
        channels,
        title: `[OmniOps ERP] Cảnh báo Tồn kho Thấp (${alerts.length} SKU cần bổ sung)`,
        message: bodyLines.join('\n'),
        severity: alerts.length > 0 ? 'danger' : 'success',
      });

      res.json({ ok: true, alertsCount: alerts.length, ...dispatched });
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  });

  /** 9. Endpoint nội bộ để n8n `Data_Ops_Agent` (Tool `kiem_tra_ton_kho_bom_code`) truy vấn tồn kho & BOM thời gian thực */
  router.get('/api/internal/erp/inventory-snapshot', (req, res) => {
    const rawRole = String(req.query.role || 'sale').toLowerCase();
    const safeRole = VALID_ROLES.has(rawRole) ? rawRole : 'sale';
    res.json({ ok: true, ...buildAiInventorySnapshot(safeRole) });
  });

  return router;
}
