/**
 * Nhóm Route Tài chính – Kế toán & MISA AMIS (/api/erp/finance/*):
 * - CƯỠNG CHẾ TUYỆT ĐỐI RBAC (MAT-KT-99): Chỉ cho phép `bgd`, `ke_toan` hoặc Admin JWT.
 * - Mọi vai trò khác (`sale`, `kho`, `marketing`, `product_growth`) nhận ngay `403 Forbidden`.
 */

import express from 'express';
import {
  buildPnlReport,
  exportMisaAmisCsv,
  getFinanceOverview,
  listArApLedgers,
  listCashflowEntries,
  listFinanceAccounts,
  postCashflowEntry,
  settleArApEntry,
} from '../erp/finance-service.js';
import { trackEvent } from '../analytics-store.js';

const FINANCE_ALLOWED_ROLES = new Set(['bgd', 'ke_toan']);

function requireFinanceAuth(req, res, next) {
  const role = String(req.auth?.role || 'sale').toLowerCase();
  const isAdmin = Boolean(req.auth?.isAdmin);

  if (isAdmin || FINANCE_ALLOWED_ROLES.has(role)) {
    req.erpActor = {
      email: req.auth?.email || `${role}@omniops.local`,
      role,
      isAdmin,
    };
    return next();
  }

  return res.status(403).json({
    ok: false,
    rbacBlocked: true,
    policy: 'MAT-KT-99',
    message: `TỪ CHỐI TRUY CẬP (MAT-KT-99): Phân hệ Tài chính – Kế toán, Công nợ & Báo cáo P&L chỉ cấp quyền cho [BGĐ] và [KẾ TOÁN]. Vai trò hiện tại [${role.toUpperCase()}] đã bị chặn từ tầng Server.`,
  });
}

export function createErpFinanceRouter() {
  const router = express.Router();

  // Khóa toàn bộ namespace /api/erp/finance/* bằng middleware RBAC MAT-KT-99
  router.use('/api/erp/finance', requireFinanceAuth);

  /** 1. Tổng quan Tài chính, Quỹ, AR/AP & P&L */
  router.get('/api/erp/finance/overview', (req, res) => {
    try {
      res.json({ ok: true, role: req.erpActor.role, ...getFinanceOverview() });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  /** 2. Tài khoản quỹ & ngân hàng */
  router.get('/api/erp/finance/accounts', (_req, res) => {
    res.json({ ok: true, accounts: listFinanceAccounts() });
  });

  /** 3. Sổ Thu–Chi (Phiếu Thu / Phiếu Chi) */
  router.get('/api/erp/finance/cashflow', (req, res) => {
    const limit = Math.max(1, Math.min(200, Number(req.query.limit || 60)));
    res.json({ ok: true, entries: listCashflowEntries(limit) });
  });

  router.post('/api/erp/finance/cashflow', (req, res) => {
    try {
      const result = postCashflowEntry(req.body || {}, req.erpActor);
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  });

  /** 4. Công nợ Phải thu (AR) & Phải trả (AP) + Thanh toán 1-Click */
  router.get('/api/erp/finance/ar-ap', (req, res) => {
    res.json({
      ok: true,
      items: listArApLedgers({
        ledgerType: String(req.query.type || ''),
        status: String(req.query.status || ''),
      }),
    });
  });

  router.post('/api/erp/finance/ar-ap/:id/settle', (req, res) => {
    try {
      const settled = settleArApEntry(req.params.id, req.body || {}, req.erpActor);
      res.json(settled);
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  });

  /** 5. Báo cáo P&L theo Kênh bán & Master SKU */
  router.get('/api/erp/finance/pnl', (_req, res) => {
    res.json({ ok: true, ...buildPnlReport() });
  });

  /** 6. Xuất bảng định khoản Nợ/Có chuẩn Import MISA AMIS (CSV UTF-8 BOM) */
  router.get('/api/erp/finance/export/misa.csv', (req, res) => {
    const csv = exportMisaAmisCsv();
    trackEvent('erp_misa_csv_export', { role: req.erpActor.role });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="Chung_Tu_Hach_Toan_MISA_AMIS.csv"');
    return res.send(Buffer.from(csv, 'utf8'));
  });

  return router;
}
