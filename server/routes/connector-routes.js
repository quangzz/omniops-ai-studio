/**
 * Nhóm Route cho Live Connectors (/api/connectors/*):
 * - Quản lý cấu hình 9 kênh thực tế (App Store Connect, Google Play, Shopee, TikTok Shop, MISA/PMS/POS, Lark, Slack, Telegram, Gmail OAuth2)
 * - Kích hoạt Sync dữ liệu INBOUND (LIVE API hoặc Sandbox) vào thẳng SQLite Dataset
 * - Bắn cảnh báo OUTBOUND qua Lark Interactive Card, Slack Block Kit & Telegram Bot
 */

import express from 'express';
import {
  dispatchChatOpsAlert,
  listConnectorLogs,
  listConnectors,
  syncConnector,
  updateConnectorConfig,
} from '../connectors/connector-manager.js';
import { requireSuperAdminAuth } from '../auth/sso-service.js';

export function createConnectorRouter() {
  const router = express.Router();

  /** Danh sách toàn bộ Live Connectors + 20 nhật ký đồng bộ gần nhất */
  router.get('/api/connectors', (_req, res) => {
    res.json({
      ok: true,
      connectors: listConnectors(),
      logs: listConnectorLogs(20),
    });
  });

  /** Chỉ SuperAdmin mới được cập nhật API Key / Webhook / cấu hình kênh */
  router.put('/api/connectors/:id/config', requireSuperAdminAuth, (req, res) => {
    try {
      const updated = updateConnectorConfig(req.params.id, req.body || {});
      res.json({
        ok: true,
        connector: updated,
        message: `Đã lưu cấu hình kênh ${updated.name} an toàn (mọi khóa bí mật đã được ẩn).`,
      });
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  });

  /** Kéo dữ liệu thật (hoặc Sandbox) từ App Store / Google Play / Shopee / TikTok / MISA-PMS-POS */
  router.post('/api/connectors/:id/sync', async (req, res) => {
    try {
      const forceSandbox = Boolean(req.body?.forceSandbox);
      const result = await syncConnector(req.params.id, { forceSandbox });
      res.json(result);
    } catch (err) {
      console.error('[DEBUG][ERROR][connector-sync]', req.params.id, err.message);
      res.status(400).json({ ok: false, message: err.message });
    }
  });

  /** Bắn cảnh báo vận hành/Growth đa kênh (Lark Bot / Slack / Telegram) */
  router.post('/api/connectors/notify', async (req, res) => {
    try {
      const { channels, title, message, severity } = req.body || {};
      if (!String(message || '').trim()) {
        return res.status(400).json({ ok: false, message: 'Vui lòng nhập nội dung cảnh báo cần gửi.' });
      }
      const result = await dispatchChatOpsAlert({ channels, title, message, severity });
      return res.json(result);
    } catch (err) {
      console.error('[DEBUG][ERROR][connector-notify]', err.message);
      return res.status(400).json({ ok: false, message: err.message });
    }
  });

  /** Lịch sử đồng bộ & gửi thông báo */
  router.get('/api/connectors/logs', (req, res) => {
    const limit = Math.max(1, Math.min(100, Number(req.query.limit || 30)));
    res.json({ ok: true, logs: listConnectorLogs(limit) });
  });

  return router;
}
