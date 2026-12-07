/**
 * Nhóm Route ERP Phase 2: OMS Đơn hàng & Khách hàng (CRM), Mua hàng Nhà cung cấp (PO / Auto-PO) & Luồng Phê duyệt Đa cấp:
 * - Cưỡng chế danh tính & vai trò trực tiếp từ JWT `req.auth` (chống giả mạo vai trò phê duyệt/nhập kho)
 * - Áp dụng Field-Level RBAC (MAT-KT-99) xuyên suốt COGS đơn bán, đơn giá PO và số tiền duyệt PO
 */

import express from 'express';
import {
  createSalesOrder,
  listCustomers,
  listSalesOrders,
  transitionSalesOrder,
  upsertCustomer,
} from '../erp/oms-crm-service.js';
import {
  autoGenerateLowStockPo,
  createApprovalRequest,
  createPurchaseOrder,
  decideApprovalRequest,
  listApprovalRequests,
  listPurchaseOrders,
  listSuppliers,
  receivePurchaseOrder,
  upsertSupplier,
} from '../erp/procurement-approval-service.js';
import { canRoleViewCost, listProducts, listWarehouses } from '../erp/inventory-service.js';

function resolveActor(req) {
  if (req.auth?.role) {
    return {
      email: req.auth.email || `${req.auth.role}@omniops.local`,
      role: String(req.auth.role).toLowerCase(),
      isAdmin: Boolean(req.auth.isAdmin),
    };
  }
  return { email: 'guest@omniops.local', role: 'sale', isAdmin: false };
}

function allowRoles(allowedRoles) {
  return (req, res, next) => {
    const actor = resolveActor(req);
    if (actor.isAdmin || allowedRoles.includes(actor.role)) {
      req.erpActor = actor;
      return next();
    }
    return res.status(403).json({
      ok: false,
      message: `Vai trò [${actor.role.toUpperCase()}] không có quyền thực hiện thao tác này (cần: ${allowedRoles.join(', ').toUpperCase()}).`,
    });
  };
}

export function createErpPhase2Router() {
  const router = express.Router();

  /** 1. Tổng quan Dashboard ERP Phase 2 (OMS + CRM + Purchasing PO + Approvals) */
  router.get('/api/erp/operations/overview', (req, res) => {
    try {
      const actor = resolveActor(req);
      const showCost = canRoleViewCost(actor.role);
      const customers = listCustomers();
      const salesOrders = listSalesOrders({ userRole: actor.role, limit: 40 });
      const suppliers = listSuppliers();
      const purchaseOrders = listPurchaseOrders({ userRole: actor.role, limit: 40 });
      const approvals = listApprovalRequests({ userRole: actor.role, limit: 50 });

      const activeReservedOrders = salesOrders.filter((o) => o.status === 'CONFIRMED' && o.stockReserved).length;
      const fulfilledRevenueVnd = salesOrders
        .filter((o) => o.status === 'FULFILLED')
        .reduce((s, o) => s + o.subtotalVnd, 0);
      const pendingPos = purchaseOrders.filter((p) => p.status === 'PENDING_APPROVAL').length;
      const approvedPosWaitingReceive = purchaseOrders.filter((p) => p.status === 'APPROVED').length;
      const pendingApprovals = approvals.filter((a) => a.status === 'PENDING').length;

      res.json({
        ok: true,
        role: actor.role,
        canViewCost: showCost,
        kpis: {
          totalCustomers: customers.length,
          totalSalesOrders: salesOrders.length,
          activeReservedOrders,
          fulfilledRevenueVnd,
          totalSuppliers: suppliers.length,
          pendingPos,
          approvedPosWaitingReceive,
          pendingApprovals,
        },
        warehouses: listWarehouses(),
        products: listProducts({ userRole: actor.role }),
        customers,
        salesOrders,
        suppliers,
        purchaseOrders,
        approvals,
      });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  /** 2. Khách hàng CRM */
  router.get('/api/erp/customers', (_req, res) => {
    res.json({ ok: true, customers: listCustomers() });
  });

  router.post('/api/erp/customers', allowRoles(['bgd', 'sale', 'product_growth', 'ke_toan']), (req, res) => {
    try {
      const customer = upsertCustomer(req.body || {});
      res.status(201).json({ ok: true, customer, message: `Đã lưu khách hàng ${customer.code} (${customer.name})!` });
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  });

  /** 3. Đơn hàng Bán Đa kênh OMS (có giữ chỗ tồn kho & xuất tách BOM) */
  router.get('/api/erp/sales-orders', (req, res) => {
    const actor = resolveActor(req);
    res.json({ ok: true, salesOrders: listSalesOrders({ userRole: actor.role, status: String(req.query.status || '') }) });
  });

  router.post('/api/erp/sales-orders', allowRoles(['bgd', 'sale', 'kho', 'product_growth']), (req, res) => {
    try {
      const order = createSalesOrder(req.body || {}, req.erpActor);
      res.status(201).json({
        ok: true,
        order,
        message: `Đã tạo đơn bán ${order.orderNo} (${order.stockReserved ? 'đã giữ chỗ tồn kho' : 'Bản nháp DRAFT'})!`,
      });
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  });

  router.post('/api/erp/sales-orders/:id/transition', (req, res) => {
    const actor = resolveActor(req);
    const action = String(req.body?.action || '').toLowerCase();
    const needsWarehouseAuth = ['fulfill', 'return'].includes(action);
    const allowed = needsWarehouseAuth ? ['bgd', 'kho'] : ['bgd', 'sale', 'kho'];

    if (!actor.isAdmin && !allowed.includes(actor.role)) {
      return res.status(403).json({
        ok: false,
        message: `Vai trò [${actor.role.toUpperCase()}] không được phép thực hiện thao tác [${action.toUpperCase()}] trên đơn hàng OMS (cần: ${allowed.join(', ').toUpperCase()}).`,
      });
    }

    try {
      const result = transitionSalesOrder(req.params.id, action, actor);
      return res.json(result);
    } catch (err) {
      return res.status(400).json({ ok: false, message: err.message });
    }
  });

  /** 4. Nhà cung cấp & Đơn mua hàng PO */
  router.get('/api/erp/suppliers', (_req, res) => {
    res.json({ ok: true, suppliers: listSuppliers() });
  });

  router.post('/api/erp/suppliers', allowRoles(['bgd', 'kho', 'ke_toan']), (req, res) => {
    try {
      const supplier = upsertSupplier(req.body || {});
      res.status(201).json({ ok: true, supplier, message: `Đã lưu nhà cung cấp ${supplier.code} (${supplier.name})!` });
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  });

  router.get('/api/erp/purchase-orders', (req, res) => {
    const actor = resolveActor(req);
    res.json({
      ok: true,
      purchaseOrders: listPurchaseOrders({ userRole: actor.role, status: String(req.query.status || '') }),
    });
  });

  router.post('/api/erp/purchase-orders', allowRoles(['bgd', 'kho', 'ke_toan']), (req, res) => {
    try {
      const created = createPurchaseOrder(req.body || {}, req.erpActor);
      res.status(201).json(created);
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  });

  router.post('/api/erp/purchase-orders/auto-low-stock', allowRoles(['bgd', 'kho', 'ke_toan']), (req, res) => {
    try {
      const created = autoGenerateLowStockPo(req.body || {}, req.erpActor);
      res.status(201).json(created);
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  });

  router.post('/api/erp/purchase-orders/:id/receive', allowRoles(['bgd', 'kho']), (req, res) => {
    try {
      const received = receivePurchaseOrder(req.params.id, req.erpActor);
      res.json(received);
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  });

  /** 5. Trung tâm Phê duyệt Đa cấp (Approval Workflow) */
  router.get('/api/erp/approvals', (req, res) => {
    const actor = resolveActor(req);
    res.json({
      ok: true,
      approvals: listApprovalRequests({ userRole: actor.role, status: String(req.query.status || '') }),
    });
  });

  router.post('/api/erp/approvals', (req, res) => {
    try {
      const actor = resolveActor(req);
      const created = createApprovalRequest(req.body || {}, actor);
      res.status(201).json(created);
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  });

  router.post('/api/erp/approvals/:id/decide', async (req, res) => {
    try {
      const actor = resolveActor(req);
      const result = await decideApprovalRequest(req.params.id, req.body || {}, actor);
      res.json(result);
    } catch (err) {
      res.status(err.statusCode || 400).json({ ok: false, message: err.message });
    }
  });

  return router;
}
