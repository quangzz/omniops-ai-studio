/**
 * Express Router cho Hệ thống Tự động hóa Phòng ban & Universal Webhook Event Bus (OmniOps v5.0):
 * - GET  /api/automation/overview             -> Toàn cảnh 12 Playbooks của 6 phòng ban & lịch sử chạy
 * - PUT  /api/automation/playbooks/:id        -> Bật/tắt, chỉnh lịch chạy hoặc kênh thông báo
 * - POST /api/automation/playbooks/:id/run    -> Chạy ngay 1 Playbook trên dữ liệu ERP thực tế
 * - POST /api/automation/events/emit          -> Bắn sự kiện vào Event Bus để kích hoạt hàng loạt Playbook liên quan
 * - POST /api/automation/webhooks/:source     -> Cổng nhận Webhook mở rộng từ Website / CRM / GHTK / Zalo
 */

import express from 'express';
import {
  createCustomPlaybook,
  deleteCustomPlaybook,
  emitAutomationEvent,
  getAutomationOverview,
  runPlaybook,
  updatePlaybookConfig,
} from '../automation/playbook-engine.js';
import { evaluateScheduledPlaybooks, getSchedulerStatus } from '../automation/cron-scheduler.js';
import { getRawConnectorConfig } from '../connectors/connector-manager.js';
import { requireRoleAccess, verifyInboundWebhook } from '../auth/route-guards.js';

const WEBHOOK_SOURCE_TOPIC_MAP = {
  website: 'quote.requested',
  crm: 'quote.requested',
  pancake: 'customer.inquiry',
  zalo: 'customer.inquiry',
  shipping: 'order.delivered',
  ghtk: 'order.delivered',
  amis: 'amis.stock.synced',
  erp: 'order.confirmed',
};

export function createAutomationRouter() {
  const router = express.Router();
  const requireAutomationAdmin = requireRoleAccess(['bgd', 'ke_toan'], 'quản trị Luồng Tự động hóa');

  router.get('/api/automation/overview', (req, res) => {
    try {
      const limit = Math.min(50, Math.max(5, Number(req.query.limit || 25)));
      res.json({ ...getAutomationOverview(limit, req.tenantId), scheduler: getSchedulerStatus() });
    } catch (err) {
      console.error('[DEBUG][automation-routes] Lỗi tải overview:', err.message);
      res.status(500).json({ ok: false, message: 'Không thể tải danh sách luồng tự động hóa.' });
    }
  });

  /** Gói 3: Tạo mới Playbook Tự động hóa No-Code (có kiểm tra Feature Flag & Quota của Tenant) */
  router.post('/api/automation/playbooks', requireAutomationAdmin, (req, res) => {
    try {
      const created = createCustomPlaybook(req.body || {}, { tenantId: req.tenantId });
      res.status(201).json({
        ok: true,
        playbook: created,
        overview: getAutomationOverview(25, req.tenantId),
        message: `Đã tạo luồng No-Code [${created.code}] ${created.name}!`,
      });
    } catch (err) {
      res.status(err.statusCode || 400).json({ ok: false, message: err.message });
    }
  });

  /** Gói 3: Xóa Playbook No-Code tự tạo */
  router.delete('/api/automation/playbooks/:id', requireAutomationAdmin, (req, res) => {
    try {
      const deleted = deleteCustomPlaybook(req.params.id, req.tenantId, Boolean(req.auth?.isSuperAdmin));
      res.json({
        ok: true,
        ...deleted,
        overview: getAutomationOverview(25, req.tenantId),
        message: `Đã xóa luồng tự tạo [${deleted.code}].`,
      });
    } catch (err) {
      const st = String(err.message || '').startsWith('Từ chối phân quyền') ? 403 : 400;
      res.status(st).json({ ok: false, message: err.message });
    }
  });

  router.post('/api/automation/scheduler/tick', requireAutomationAdmin, async (req, res) => {
    try {
      const { simulatedIsoTime = null, dryRun = false } = req.body || {};
      const out = await evaluateScheduledPlaybooks(simulatedIsoTime, { dryRun: Boolean(dryRun) });
      res.json({
        ok: true,
        ...out,
        scheduler: getSchedulerStatus(),
        overview: getAutomationOverview(),
      });
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  });

  router.put('/api/automation/playbooks/:id', requireAutomationAdmin, (req, res) => {
    try {
      const updated = updatePlaybookConfig(req.params.id, req.body || {});
      res.json({
        ok: true,
        playbook: updated,
        overview: getAutomationOverview(),
        message: `Đã cập nhật cấu hình luồng [${updated.code}] ${updated.name}.`,
      });
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  });

  router.post('/api/automation/playbooks/:id/run', async (req, res) => {
    try {
      const effectiveRole = req.auth?.role || String(req.body?.userRole || 'sale');
      const run = await runPlaybook(req.params.id, {
        triggerSource: 'MANUAL_UI',
        userRole: effectiveRole,
        context: req.body?.context || {},
        tenantId: req.tenantId,
      });
      res.json({
        ...run,
        overview: getAutomationOverview(25, req.tenantId),
        message: run.ok
          ? `Đã chạy thành công [${run.playbookCode}] trong ${run.durationMs}ms.`
          : run.summary,
      });
    } catch (err) {
      res.status(err.statusCode || 400).json({ ok: false, message: err.message });
    }
  });

  router.post('/api/automation/events/emit', requireAutomationAdmin, async (req, res) => {
    try {
      const { eventTopic, payload = {} } = req.body || {};
      const effectiveRole = req.auth?.role || 'sale';
      const result = await emitAutomationEvent(eventTopic, payload, {
        userRole: effectiveRole,
        source: 'API_EVENT_BUS',
        tenantId: req.tenantId,
      });
      res.json({
        ...result,
        overview: getAutomationOverview(25, req.tenantId),
        message: `Đã phát sự kiện "${result.eventTopic}" → kích hoạt ${result.triggeredRuns.length} luồng tự động.`,
      });
    } catch (err) {
      res.status(err.statusCode || 400).json({ ok: false, message: err.message });
    }
  });

  router.post('/api/automation/webhooks/:source', async (req, res) => {
    try {
      const source = String(req.params.source || 'generic').toLowerCase();
      const webCfg = getRawConnectorConfig('website_crm_webhook');
      const authCheck = verifyInboundWebhook(req, webCfg?.webhookSecret || '');
      if (!authCheck.ok) {
        return res.status(authCheck.status || 401).json({ ok: false, message: authCheck.message });
      }

      const topic = String(req.body?.eventTopic || WEBHOOK_SOURCE_TOPIC_MAP[source] || 'quote.requested');
      // Chạy bằng vai trò hạn chế (sale) khi đến từ Webhook bên ngoài để không vượt rào MAT-KT-99
      const webhookRole = authCheck.verified && source === 'amis' ? 'ke_toan' : 'sale';
      const result = await emitAutomationEvent(topic, req.body || {}, {
        userRole: webhookRole,
        source: `WEBHOOK_${source.toUpperCase()}`,
      });
      res.json({
        ok: true,
        receivedFrom: source,
        signatureVerified: authCheck.verified,
        authMode: authCheck.mode,
        mappedTopic: topic,
        triggeredCount: result.triggeredRuns.length,
        runs: result.triggeredRuns.map((r) => ({ runId: r.runId, code: r.playbookCode, status: r.status })),
      });
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  });

  return router;
}
