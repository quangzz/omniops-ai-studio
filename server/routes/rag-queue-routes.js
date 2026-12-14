/**
 * Nhóm Route cho Hybrid Vector RAG (Qdrant / pgvector / SQLite WAL RRF + Pre-Filter RBAC)
 * và Hàng đợi xử lý bất đồng bộ (Redis / SQLite WAL Queue)
 */

import express from 'express';
import { hybridRagSearch, syncKnowledgeIndex } from '../rag/hybrid-rag.js';
import { getVectorStoreStatus } from '../rag/vector-store.js';
import { getQueuedJob, getQueueStats, listQueuedJobs } from '../storage/job-queue.js';
import { requireAdminAuth } from '../auth/sso-service.js';
import { requireInternalOnly } from '../auth/route-guards.js';
import { VALID_ROLES } from '../auth/user-store.js';
import { trackEvent } from '../analytics-store.js';

export function createRagAndQueueRouter() {
  const router = express.Router();

  /** Trạng thái Vector Index & Backend RAG hiện tại */
  router.get('/api/rag/status', (_req, res) => {
    res.json({ ok: true, ...getVectorStoreStatus() });
  });

  /** Kiểm thử tìm kiếm Hybrid Vector RAG (Dense + BM25 + RRF + Pre-Filter RBAC cưỡng chế từ JWT) */
  router.post('/api/rag/search', async (req, res) => {
    try {
      const { query, topK = 5, userRole } = req.body || {};
      const verifiedRole = req.auth?.role;
      const enforcedRole = verifiedRole || (VALID_ROLES.has(String(userRole)) ? String(userRole) : 'sale');

      const result = await hybridRagSearch({
        query: String(query || ''),
        userRole: enforcedRole,
        topK: Math.max(1, Math.min(20, Number(topK || 5))),
      });
      trackEvent('rag_hybrid_search', {
        role: enforcedRole,
        status: result.status,
        backend: result.vectorBackend,
        latencyMs: result.latencyMs,
      });

      res.json({
        ok: true,
        rbacVerifiedByToken: Boolean(verifiedRole),
        ...result,
      });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  /** Endpoint nội bộ cho n8n ToolCode `tra_cuu_quy_dinh_noi_bo` gọi trực tiếp Hybrid Vector RAG (chỉ localhost / internal secret) */
  router.post('/api/internal/rag/search', requireInternalOnly, async (req, res) => {
    try {
      const { query, userRole = 'sale', topK = 5 } = req.body || {};
      const safeRole = VALID_ROLES.has(String(userRole).toLowerCase()) ? String(userRole).toLowerCase() : 'sale';
      const result = await hybridRagSearch({
        query: String(query || ''),
        userRole: safeRole,
        topK: Math.max(1, Math.min(10, Number(topK || 5))),
      });
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  /** Admin kích hoạt tái lập toàn bộ Dense Embedding + đồng bộ Qdrant / pgvector */
  router.post('/api/rag/reindex', requireAdminAuth, async (_req, res) => {
    try {
      const summary = await syncKnowledgeIndex({ forceReindex: true });
      trackEvent('rag_reindex', { totalDocs: summary.totalDocs, backend: summary.status.activeBackend });
      res.json({
        ...summary,
        message: `Đã tái lập chỉ mục Vector & BM25 cho ${summary.totalDocs} tài liệu (${summary.status.activeBackend})!`,
      });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  /** Thống kê hàng đợi Redis / SQLite WAL */
  router.get('/api/queue/status', (_req, res) => {
    res.json({ ok: true, ...getQueueStats() });
  });

  /** Danh sách các tác vụ gần nhất trong hàng đợi */
  router.get('/api/queue/jobs', (req, res) => {
    const limit = Math.max(1, Math.min(100, Number(req.query.limit || 30)));
    res.json({ ok: true, jobs: listQueuedJobs(limit), stats: getQueueStats() });
  });

  /** Kiểm tra trạng thái & kết quả của 1 tác vụ bất đồng bộ theo jobId */
  router.get('/api/queue/jobs/:jobId', (req, res) => {
    const item = getQueuedJob(req.params.jobId);
    if (!item) return res.status(404).json({ ok: false, message: 'Không tìm thấy tác vụ trong hàng đợi.' });
    return res.json({ ok: true, job: item });
  });

  return router;
}
