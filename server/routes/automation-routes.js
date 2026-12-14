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
  emitAutomationEvent,
  getAutomationOverview,
  runPlaybook,
  updatePlaybookConfig,
} from '../automation/playbook-engine.js';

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

  router.get('/api/automation/overview', (req, res) => {
    try {
      const limit = Math.min(50, Math.max(5, Number(req.query.limit || 25)));
      res.json(getAutomationOverview(limit));
    } catch (err) {
      console.error('[DEBUG][automation-routes] Lỗi tải overview:', err.message);
      res.status(500).json({ ok: false, message: 'Không thể tải danh sách luồng tự động hóa.' });
    }
  });

  router.put('/api/automation/playbooks/:id', (req, res) => {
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
      const effectiveRole = req.auth?.role || String(req.body?.userRole || 'bgd');
      const run = await runPlaybook(req.params.id, {
        triggerSource: 'MANUAL_UI',
        userRole: effectiveRole,
        context: req.body?.context || {},
      });
      res.json({
        ...run,
        overview: getAutomationOverview(),
        message: run.ok
          ? `Đã chạy thành công [${run.playbookCode}] trong ${run.durationMs}ms.`
          : run.summary,
      });
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  });

  router.post('/api/automation/events/emit', async (req, res) => {
    try {
      const { eventTopic, payload = {} } = req.body || {};
      const effectiveRole = req.auth?.role || String(req.body?.userRole || 'bgd');
      const result = await emitAutomationEvent(eventTopic, payload, {
        userRole: effectiveRole,
        source: 'API_EVENT_BUS',
      });
      res.json({
        ...result,
        overview: getAutomationOverview(),
        message: `Đã phát sự kiện "${result.eventTopic}" → kích hoạt ${result.triggeredRuns.length} luồng tự động.`,
      });
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  });

  router.post('/api/automation/webhooks/:source', async (req, res) => {
    try {
      const source = String(req.params.source || 'generic').toLowerCase();
      const topic = String(req.body?.eventTopic || WEBHOOK_SOURCE_TOPIC_MAP[source] || 'quote.requested');
      const result = await emitAutomationEvent(topic, req.body || {}, {
        userRole: 'bgd',
        source: `WEBHOOK_${source.toUpperCase()}`,
      });
      res.json({
        ok: true,
        receivedFrom: source,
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
