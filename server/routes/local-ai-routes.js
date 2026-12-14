/**
 * Express Router cho Cụm Máy chủ AI Nội bộ Văn phòng (Local AI Hub):
 * - GET    /api/local-ai/overview          -> Toàn cảnh cụm node AI LAN, VRAM concurrency & chính sách Air-Gapped
 * - POST   /api/local-ai/nodes             -> Thêm / cập nhật máy chủ Ollama hoặc vLLM/LM Studio nội bộ
 * - DELETE /api/local-ai/nodes/:nodeId     -> Gỡ node khỏi cụm
 * - POST   /api/local-ai/nodes/:nodeId/probe -> Ping trực tiếp LAN server & đọc danh sách model đang nạp
 * - PUT    /api/local-ai/policy            -> Lưu chính sách Zero-Leak Air-Gapped, chọn node Fast/Reasoning/Embed
 * - POST   /api/local-ai/test              -> Chạy thử suy luận trực tiếp & đo latency thực tế
 */

import express from 'express';
import {
  deleteLocalAiNode,
  getLocalAiOverview,
  probeLocalAiNode,
  testLocalAiInference,
  updateLocalAiPolicy,
  upsertLocalAiNode,
} from '../ai/local-ai-router.js';
import { requireRoleAccess, requireSuperAdminOrDemoBgd } from '../auth/route-guards.js';

export function createLocalAiRouter() {
  const router = express.Router();
  const requireInfraAdmin = requireSuperAdminOrDemoBgd('cấu hình Cụm Máy chủ AI Nội bộ');

  router.get('/api/local-ai/overview', (_req, res) => {
    try {
      res.json(getLocalAiOverview());
    } catch (err) {
      console.error('[DEBUG][local-ai-routes] Lỗi tải overview:', err.message);
      res.status(500).json({ ok: false, message: 'Không thể tải trạng thái máy chủ AI nội bộ.' });
    }
  });

  router.post('/api/local-ai/nodes', requireInfraAdmin, (req, res) => {
    try {
      const node = upsertLocalAiNode(req.body || {});
      res.json({
        ok: true,
        node,
        overview: getLocalAiOverview(),
        message: `Đã lưu cấu hình máy chủ AI nội bộ "${node.name}".`,
      });
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  });

  router.delete('/api/local-ai/nodes/:nodeId', requireInfraAdmin, (req, res) => {
    try {
      const out = deleteLocalAiNode(req.params.nodeId);
      res.json({
        ok: true,
        ...out,
        overview: getLocalAiOverview(),
        message: `Đã gỡ máy chủ AI ${req.params.nodeId}.`,
      });
    } catch (err) {
      res.status(404).json({ ok: false, message: err.message });
    }
  });

  router.post('/api/local-ai/nodes/:nodeId/probe', requireInfraAdmin, async (req, res) => {
    try {
      const probe = await probeLocalAiNode(req.params.nodeId);
      res.json({
        ...probe,
        overview: getLocalAiOverview(),
        message: probe.node?.lastMessage || (probe.ok ? 'Kết nối LAN thành công.' : 'Chưa kết nối được LAN server.'),
      });
    } catch (err) {
      res.status(404).json({ ok: false, message: err.message });
    }
  });

  router.put('/api/local-ai/policy', requireInfraAdmin, (req, res) => {
    try {
      const policy = updateLocalAiPolicy(req.body || {});
      res.json({
        ok: true,
        policy,
        overview: getLocalAiOverview(),
        message: 'Đã cập nhật chính sách định tuyến & bảo mật Air-Gapped cho AI nội bộ.',
      });
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  });

  router.post('/api/local-ai/test', requireRoleAccess(['bgd', 'product_growth', 'ke_toan'], 'kiểm thử AI nội bộ'), async (req, res) => {
    try {
      const result = await testLocalAiInference(req.body || {});
      res.json({
        ...result,
        overview: getLocalAiOverview(),
      });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  return router;
}
