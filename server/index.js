/**
 * Backend API Gateway v3.0 cho OmniOps AI Studio (Port 3001):
 * - Tầng 1: Lưu trữ Production-Scale (SQLite WAL + Adapter PostgreSQL/pgvector + Redis/SQLite Persistent Queue)
 * - Tầng 2: Hybrid Vector RAG (Dense 384-dim + Okapi BM25 + RRF + Pre-Filter RBAC cho Qdrant/pgvector/SQLite)
 * - Tầng 3: Xác thực SSO thật (Google OAuth2 RS256 JWKS / Lark SSO JWT) & Phân quyền Admin đa tài khoản
 * - Tầng 4: 9 Live Connectors (App Store Connect, Google Play, Shopee, TikTok Shop, MISA/PMS/POS, Lark/Slack/Telegram, Gmail OAuth2)
 * - Giữ nguyên chuẩn Backend Job Logging 6 file (`server/jobs/<job_id>/`) và tương thích ngược 100% API v2.1.
 */

import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cors from 'cors';

import { getStorageStatus, initStorageEngines } from './storage/db.js';
import { enqueueAndWait, enqueueJob, getQueueStats, initQueueEngine, registerQueueProcessor } from './storage/job-queue.js';
import { syncKnowledgeIndex } from './rag/hybrid-rag.js';
import { getVectorStoreStatus } from './rag/vector-store.js';
import {
  attachAuthContext,
  getAuthProvidersInfo,
  requireAdminAuth,
  requireSuperAdminAuth,
  signLegacyAdminToken,
  verifyAdminPin,
} from './auth/sso-service.js';
import { requireInternalOnly, requireRoleAccess } from './auth/route-guards.js';
import { VALID_ROLES } from './auth/user-store.js';
import { isGmailOAuthConfigured } from './connectors/gmail-oauth-connector.js';
import { getRawConnectorConfig, listConnectors } from './connectors/connector-manager.js';

import { createJobLogger, listJobs, readJobDetails } from './job-logger.js';
import {
  getActiveDataset,
  REPORTS_DIR,
  resolveAllErrorOrders,
  resolveReconciliationOrder,
  switchPreset,
  updateDepartmentTask,
  uploadCsvDataset,
} from './data-store.js';
import { analyzeAppReviews, buildCsvReport, evaluateTasks, reconcileOrders } from './deterministic-engine.js';
import { checkN8nHealth, executeMultiAgentViaN8n } from './n8n-client.js';
import { dispatchCsvReportEmail } from './email-service.js';
import { getAnalyticsSummary, trackAgentRun, trackEvent } from './analytics-store.js';
import {
  getAdminConfig,
  resetAdminConfig,
  saveActiveTasks,
  saveKnowledgeBase,
  saveScenarios,
  saveSystemSettings,
} from './admin-store.js';

import { createAuthRouter } from './routes/auth-routes.js';
import { createRagAndQueueRouter } from './routes/rag-queue-routes.js';
import { createConnectorRouter } from './routes/connector-routes.js';
import { createErpInventoryRouter } from './routes/erp-inventory-routes.js';
import { createErpPhase2Router } from './routes/erp-phase2-routes.js';
import { createErpFinanceRouter } from './routes/erp-finance-routes.js';
import { createAmisBridgeRouter } from './routes/amis-bridge-routes.js';
import { createLocalAiRouter } from './routes/local-ai-routes.js';
import { createAutomationRouter } from './routes/automation-routes.js';
import { createSaasRouter } from './routes/saas-routes.js';
import { initAmisBridgeSchema, startAmisFolderWatcher } from './connectors/amis-noapi-bridge.js';
import { getLocalAiOverview, initLocalAiSchema } from './ai/local-ai-router.js';
import { getAutomationOverview, initAutomationSchema } from './automation/playbook-engine.js';
import { startAutomationScheduler } from './automation/cron-scheduler.js';
import {
  attachTenantContext,
  checkAndConsumeQuota,
  getSaasControlPlaneOverview,
  initSaasSchema,
} from './saas/tenant-service.js';

const PORT = Number(process.env.API_PORT || 3001);

const app = express();

// Cấu hình CORS an toàn cho Vercel Production (*.vercel.app) và môi trường phát triển Local
const EXTRA_ALLOWED_ORIGINS = [
  ...String(process.env.CORS_ALLOWED_ORIGINS || '').split(','),
  ...(process.env.OMNIOPS_DOMAIN ? [`https://${process.env.OMNIOPS_DOMAIN}`, `http://${process.env.OMNIOPS_DOMAIN}`] : []),
]
  .map((s) => s.trim())
  .filter(Boolean);

function isAllowedCorsOrigin(origin) {
  if (!origin) return true;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) return true;
  if (/^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin)) return true;
  return EXTRA_ALLOWED_ORIGINS.includes(origin);
}

app.use(
  cors({
    origin: (origin, cb) => cb(null, isAllowedCorsOrigin(origin)),
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'x-omniops-session',
      'x-omniops-admin',
      'x-omniops-tenant',
      'ngrok-skip-browser-warning',
      'bypass-tunnel-reminder',
    ],
    exposedHeaders: ['Content-Disposition'],
  })
);
app.options('*', cors());
app.use(
  express.json({
    limit: '10mb',
    verify: (req, _res, buf) => {
      req.rawBody = buf.toString('utf8');
    },
  })
);

// Bộ giới hạn tần suất gọi API theo IP (Sliding Window Rate Limiter) chống spam LLM & RPA + tự dọn RAM mỗi 60s
const rateBuckets = new Map();
const ratePruneTimer = setInterval(() => {
  const cutoff = Date.now() - 120_000;
  for (const [k, v] of rateBuckets.entries()) {
    if (v.windowStart < cutoff) rateBuckets.delete(k);
  }
}, 60_000);
if (typeof ratePruneTimer.unref === 'function') ratePruneTimer.unref();

app.use('/api', (req, res, next) => {
  const clientIp = String(req.headers['cf-connecting-ip'] || req.ip || 'local');
  const isHeavy = req.path === '/agent/run' || req.path === '/amis-bridge/run-rpa-pull';
  const bucketKey = `${clientIp}:${isHeavy ? 'heavy' : 'std'}`;
  const maxReqs = isHeavy ? 25 : 240;
  const now = Date.now();
  const entry = rateBuckets.get(bucketKey);

  if (!entry || now - entry.windowStart > 60_000) {
    rateBuckets.set(bucketKey, { windowStart: now, count: 1 });
    return next();
  }
  entry.count += 1;
  if (entry.count > maxReqs) {
    return res.status(429).json({
      ok: false,
      message: 'Hệ thống đang nhận quá nhiều yêu cầu liên tiếp từ kết nối này. Vui lòng đợi ít giây rồi thử lại.',
    });
  }
  return next();
});

app.use(attachAuthContext);
app.use(attachTenantContext);

// Ghi log nhẹ cho mọi API request để dễ kiểm tra luồng debug
app.use((req, _res, next) => {
  console.log(`[DEBUG][api-gateway] ${req.method} ${req.path}`);
  next();
});

/** Hàm lõi xử lý 1 phiên Multi-Agent bên trong Queue Worker (ghi đầy đủ 6 file Audit Log `server/jobs/<job_id>/`) */
async function processAgentQueueJob(jobPayload) {
  const { jobId, mode, executionMode, enforcedRole, roleSource, userEmail, verifiedByToken, cleanPrompt } = jobPayload;
  const logger = createJobLogger(jobId, { mode, executionMode, userRole: enforcedRole, prompt: cleanPrompt });
  const startMs = Date.now();

  try {
    logger.updateStatus('RUNNING');
    const dataset = getActiveDataset();
    logger.appendLog('INFO', 'agent-run', 'Đã nạp dữ liệu sống từ SQLite WAL và xác thực phiên RBAC', {
      preset: dataset.presetName,
      executionMode,
      roleSource,
      enforcedRole,
      userEmail,
      orders: dataset.orders.length,
      reviews: dataset.reviews.length,
    });

    const adminConfig = getAdminConfig();
    const result = await executeMultiAgentViaN8n({
      jobId,
      mode,
      executionMode,
      userRole: enforcedRole,
      prompt: cleanPrompt,
      dataset,
      logger,
      customSystemDirectives: adminConfig.settings.customSystemDirectives,
      timeoutSec: adminConfig.settings.n8nTimeoutSec,
    });

    if (result.csv_content) {
      logger.writeCsvArtifact(result.csv_content);
    }

    const durationMs = Date.now() - startMs;
    const responsePayload = {
      ...result,
      jobId,
      executionMode,
      rbacVerifiedByHmac: Boolean(verifiedByToken),
      userEmail: userEmail || null,
      durationMs,
      csvDownloadApiUrl: `/api/jobs/${jobId}/csv`,
    };

    logger.writeResult(responsePayload);
    logger.updateStatus('SUCCESS', {
      engine: result.engine,
      executionMode,
      rbacBlocked: Boolean(result.rbac_blocked),
      agentSteps: Array.isArray(result.agent_trace) ? result.agent_trace.length : 0,
    });

    const agentsInvoked = (result.agent_trace || []).map((s) => s.agent);
    trackAgentRun({
      jobId,
      mode,
      executionMode,
      userRole: enforcedRole,
      userEmail,
      engine: result.engine,
      durationMs,
      rbacBlocked: Boolean(result.rbac_blocked),
      agentsInvoked,
      estimatedTokens: Math.max(900, Math.round((cleanPrompt.length + String(result.ai_output || '').length) * 1.4)),
    });

    return responsePayload;
  } catch (err) {
    logger.appendLog('ERROR', 'agent-run', 'Lỗi nghiêm trọng trong phiên chạy Multi-Agent', { error: err.message });
    logger.updateStatus('FAILED', { error: err.message });
    throw err;
  }
}

/** 1. Kiểm tra sức khỏe toàn hệ thống (Storage WAL/PG + Queue + Hybrid RAG + SSO + Connectors + n8n) */
app.get('/api/health', async (_req, res) => {
  const n8n = await checkN8nHealth();
  const latestCsvPath = path.join(REPORTS_DIR, 'Bao_Cao_Van_Hanh_Moi_Nhat.csv');
  const latestHtmlPath = path.join(REPORTS_DIR, 'Bao_Cao_Van_Hanh_Moi_Nhat.html');
  const gmailCfg = getRawConnectorConfig('gmail_oauth2');

  res.json({
    ok: true,
    version: '6.0.0',
    service: 'omniops-ai-studio-erp-gateway',
    timestamp: new Date().toISOString(),
    n8n,
    saas: getSaasControlPlaneOverview().kpis,
    localAi: getLocalAiOverview().summary,
    automation: getAutomationOverview(5).summary,
    storage: getStorageStatus(),
    queue: getQueueStats(),
    rag: getVectorStoreStatus(),
    authProviders: getAuthProvidersInfo(),
    connectorsCount: listConnectors().length,
    reportsReady: {
      csv: fs.existsSync(latestCsvPath),
      html: fs.existsSync(latestHtmlPath),
    },
    smtpConfigured: Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS),
    gmailOAuthConfigured: isGmailOAuthConfigured(gmailCfg),
  });
});

/** 2. Endpoint nội bộ để các n8n ToolCode fallback đọc dataset sống khi chạy trực tiếp từ n8n Chat (chỉ nội bộ LAN) */
app.get('/api/internal/context', requireInternalOnly, (_req, res) => {
  const dataset = getActiveDataset();
  res.json({ ok: true, activeRole: 'bgd', ...dataset });
});

/** 3. Lấy toàn bộ dataset hiện tại kèm số liệu định lượng (đơn hàng, đầu việc, reviews, kho tri thức) */
app.get('/api/dataset/summary', (_req, res) => {
  try {
    const dataset = getActiveDataset();
    const recOrders = reconcileOrders(dataset.orders);
    const evalTasks = evaluateTasks(dataset.tasks);
    const reviewAnalytics = analyzeAppReviews(dataset.reviews);

    res.json({
      ok: true,
      presetName: dataset.presetName,
      ordersSource: dataset.ordersSource,
      reviewsSource: dataset.reviewsSource,
      updatedAt: dataset.updatedAt,
      orders: recOrders.items,
      ordersSummary: recOrders.summary,
      tasks: evalTasks.items,
      tasksSummary: evalTasks.summary,
      reviews: dataset.reviews,
      reviewAnalytics,
      knowledgeBase: dataset.knowledgeBase,
    });
  } catch (err) {
    console.error('[DEBUG][ERROR][dataset-summary]', err.message);
    res.status(500).json({ ok: false, message: 'Không thể tải dữ liệu hệ thống.' });
  }
});

/** 4. Upload file CSV thực tế (orders hoặc reviews) vào SQLite WAL */
app.post('/api/dataset/upload', (req, res) => {
  try {
    const { type, csvText, fileName } = req.body || {};
    const updated = uploadCsvDataset(type, csvText, fileName);
    trackEvent('csv_upload', { type, fileName, rowCount: type === 'orders' ? updated.orders.length : updated.reviews.length });

    const recOrders = reconcileOrders(updated.orders);
    const reviewAnalytics = analyzeAppReviews(updated.reviews);
    res.json({
      ok: true,
      message: `Đã nạp thành công file ${fileName || 'CSV'} (${type === 'orders' ? updated.orders.length + ' đơn hàng' : updated.reviews.length + ' đánh giá'}).`,
      presetName: updated.presetName,
      ordersSource: updated.ordersSource,
      reviewsSource: updated.reviewsSource,
      orders: recOrders.items,
      ordersSummary: recOrders.summary,
      reviews: updated.reviews,
      reviewAnalytics,
    });
  } catch (err) {
    console.error('[DEBUG][ERROR][dataset-upload]', err.message);
    res.status(400).json({ ok: false, message: err.message });
  }
});

/** 5. Đổi nhanh bộ dữ liệu mẫu 1-click (default | stress_test) */
app.post('/api/dataset/preset', (req, res) => {
  try {
    const { presetName } = req.body || {};
    const updated = switchPreset(presetName);
    trackEvent('preset_switch', { presetName: updated.presetName });
    res.json({
      ok: true,
      presetName: updated.presetName,
      ordersSource: updated.ordersSource,
      reviewsSource: updated.reviewsSource,
      ordersCount: updated.orders.length,
      reviewsCount: updated.reviews.length,
    });
  } catch (err) {
    res.status(400).json({ ok: false, message: err.message });
  }
});

/** 5b. Xử lý / chỉnh sửa 1 đơn hàng lệch đối soát (1-click chuẩn SOP hoặc sửa số liệu thủ công) */
app.post(
  '/api/dataset/orders/:orderId/resolve',
  requireRoleAccess(['bgd', 'ke_toan', 'kho', 'sale'], 'xử lý đối soát đơn hàng'),
  (req, res) => {
    try {
      const updated = resolveReconciliationOrder(req.params.orderId, req.body || {});
      const recOrders = reconcileOrders(updated.orders);
      trackEvent('order_resolved', { orderId: req.params.orderId, action: req.body?.action || 'auto_fix', role: req.auth?.role });
      res.json({
        ok: true,
        message: `Đã xử lý đối soát đơn ${req.params.orderId} thành công! (Còn ${recOrders.summary.errorOrders} đơn cần xử lý).`,
        orders: recOrders.items,
        ordersSummary: recOrders.summary,
      });
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  }
);

/** 5c. Chốt xử lý hàng loạt tất cả các đơn lỗi đang tồn đọng về sạch lỗi (0 lỗi) */
app.post(
  '/api/dataset/orders/resolve-all',
  requireRoleAccess(['bgd', 'ke_toan'], 'chốt đối soát hàng loạt'),
  (req, res) => {
    try {
      const { dataset: updated, resolvedCount } = resolveAllErrorOrders();
      const recOrders = reconcileOrders(updated.orders);
      trackEvent('orders_resolved_all', { resolvedCount, role: req.auth?.role });
      res.json({
        ok: true,
        resolvedCount,
        message:
          resolvedCount > 0
            ? `Đã chốt xử lý sạch toàn bộ ${resolvedCount} đơn lỗi đối soát (0/${recOrders.summary.totalOrders} lỗi)!`
            : 'Toàn bộ đơn hàng hiện đã khớp 100%, không còn đơn lỗi.',
        orders: recOrders.items,
        ordersSummary: recOrders.summary,
      });
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  }
);

/** 5d. Đánh dấu Hoàn thành hoặc gia hạn hạn chót cho 1 đầu việc phòng ban */
app.patch(
  '/api/dataset/tasks/:taskId',
  requireRoleAccess(['bgd', 'ke_toan', 'kho', 'sale', 'marketing', 'product_growth'], 'cập nhật trạng thái đầu việc'),
  (req, res) => {
    try {
      const updated = updateDepartmentTask(req.params.taskId, req.body || {});
      const evalTasks = evaluateTasks(updated.tasks);
      trackEvent('task_updated', { taskId: req.params.taskId, status: req.body?.trang_thai, role: req.auth?.role });
      res.json({
        ok: true,
        message: `Đã cập nhật đầu việc ${req.params.taskId} (Còn ${evalTasks.summary.urgentTasks}/${evalTasks.summary.totalTasks} việc gấp).`,
        tasks: evalTasks.items,
        tasksSummary: evalTasks.summary,
      });
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  }
);

/** 6. Chạy đội hình Multi-Agent qua Queue Engine (hỗ trợ cả sync mặc định và async=true trả 202 Accepted) */
app.post('/api/agent/run', async (req, res) => {
  const { prompt, mode = 'ops', executionMode = 'fast', userRole = 'bgd', async: runAsync = false } = req.body || {};
  const cleanPrompt = String(prompt || '').trim();
  if (!cleanPrompt) {
    return res.status(400).json({ ok: false, message: 'Vui lòng nhập yêu cầu cho đội ngũ Multi-Agent.' });
  }

  // Gói 2: Cưỡng chế hạn mức AI tháng theo gói SaaS của Tenant hiện hành
  const aiQuota = checkAndConsumeQuota(req.tenantId, 'ai_runs', { consume: true, amount: 1 });
  if (!aiQuota.allowed) {
    return res.status(aiQuota.status || 402).json({ ok: false, code: aiQuota.code, message: aiQuota.message });
  }

  // Ưu tiên tuyệt đối vai trò đã xác thực bằng chữ ký JWT trong req.auth (chống giả mạo userRole trong body)
  const verifiedRole = req.auth?.role || null;
  const enforcedRole = verifiedRole || (VALID_ROLES.has(String(userRole)) ? String(userRole) : 'sale');
  const safeExecMode = executionMode === 'strict' ? 'strict' : 'fast';
  const jobId = `job_${new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)}_${Math.random().toString(36).slice(2, 6)}`;

  const queuePayload = {
    jobId,
    mode,
    executionMode: safeExecMode,
    enforcedRole,
    roleSource: req.auth?.verifiedBy || 'BODY_FALLBACK',
    userEmail: req.auth?.email || null,
    verifiedByToken: Boolean(verifiedRole),
    cleanPrompt,
  };

  try {
    if (runAsync) {
      await enqueueJob({ jobId, payload: queuePayload, priority: req.auth?.isAdmin ? 8 : 5 });
      return res.status(202).json({
        ok: true,
        queued: true,
        jobId,
        status: 'PENDING',
        statusUrl: `/api/queue/jobs/${jobId}`,
      });
    }

    const responsePayload = await enqueueAndWait({ jobId, payload: queuePayload, priority: req.auth?.isAdmin ? 8 : 5 });
    return res.json(responsePayload);
  } catch (err) {
    return res.status(500).json({
      ok: false,
      jobId,
      message: 'Hệ thống gặp sự cố khi chạy Multi-Agent. Vui lòng kiểm tra Job Log để xem chi tiết.',
    });
  }
});

/** 7. Danh sách và chi tiết Job Audit Logs (`server/jobs/<job_id>/`) */
app.get('/api/jobs', (_req, res) => {
  res.json({ ok: true, jobs: listJobs(30) });
});

app.get('/api/jobs/:jobId', (req, res) => {
  const details = readJobDetails(req.params.jobId);
  if (!details) return res.status(404).json({ ok: false, message: 'Không tìm thấy Job ID.' });
  return res.json({ ok: true, ...details });
});

/** 8. Tải file CSV chuẩn Excel (UTF-8 BOM) theo Job ID hoặc theo dataset hiện tại */
app.get('/api/jobs/:jobId/csv', (req, res) => {
  const { jobId } = req.params;
  const details = readJobDetails(jobId);
  if (!details) return res.status(404).json({ ok: false, message: 'Không tìm thấy file CSV của Job.' });

  const csvPath = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), 'jobs', jobId, 'report.csv');
  if (!fs.existsSync(csvPath)) {
    return res.status(404).json({ ok: false, message: 'Job này chưa có file CSV đính kèm.' });
  }
  trackEvent('csv_export', { jobId });
  const fileName = details.result?.csv_file_name || `Bao_Cao_${jobId}.csv`;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  return res.send(fs.readFileSync(csvPath));
});

app.get('/api/reports/latest.csv', (req, res) => {
  const mode = String(req.query.mode || 'ops');
  const dataset = getActiveDataset();
  const csvContent = buildCsvReport({
    mode,
    orders: reconcileOrders(dataset.orders).items,
    tasks: evaluateTasks(dataset.tasks).items,
    reviews: dataset.reviews,
  });
  trackEvent('csv_export', { source: 'live_dataset', mode });
  const fileName = mode === 'growth' ? 'Bao_Cao_User_Insight_Moi_Nhat.csv' : 'Bao_Cao_Van_Hanh_Moi_Nhat.csv';
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  return res.send(Buffer.from(csvContent, 'utf8'));
});

/** 9. Gửi Email đính kèm file CSV (Gmail OAuth2 -> Real SMTP -> RFC-2822 .eml) */
app.post('/api/email/send', async (req, res) => {
  try {
    const { toEmail, subject, note, jobId, mode = 'ops', smtpOverride } = req.body || {};
    let csvText = '';
    let csvFileName = '';

    if (jobId) {
      const details = readJobDetails(jobId);
      if (details?.result?.csv_content) {
        csvText = details.result.csv_content;
        csvFileName = details.result.csv_file_name;
      }
    }
    if (!csvText) {
      const dataset = getActiveDataset();
      csvText = buildCsvReport({
        mode,
        orders: reconcileOrders(dataset.orders).items,
        tasks: evaluateTasks(dataset.tasks).items,
        reviews: dataset.reviews,
      });
      csvFileName = mode === 'growth' ? 'Bao_Cao_User_Insight.csv' : 'Bao_Cao_Van_Hanh_OmniOps.csv';
    }

    const dispatch = await dispatchCsvReportEmail({ toEmail, subject, note, csvText, csvFileName, smtpOverride });
    trackEvent('email_sent', { toEmail, deliveryMode: dispatch.deliveryMode, mode });
    res.json(dispatch);
  } catch (err) {
    console.error('[DEBUG][ERROR][email-send]', err.message);
    res.status(400).json({ ok: false, message: err.message });
  }
});

app.get('/api/email/eml/:fileName', (req, res) => {
  const safeName = path.basename(req.params.fileName);
  if (!safeName.endsWith('.eml')) return res.status(400).json({ ok: false, message: 'Tên file không hợp lệ.' });
  const emlPath = path.join(REPORTS_DIR, safeName);
  if (!fs.existsSync(emlPath)) return res.status(404).json({ ok: false, message: 'Không tìm thấy gói thư .eml.' });
  res.setHeader('Content-Type', 'message/rfc822');
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
  return res.send(fs.readFileSync(emlPath));
});

/** Cổng xem Báo cáo HTML từ xa qua HTTPS Tunnel (thay thế hoàn toàn link localhost:5678 cho người dùng thử ở máy khác) */
app.get('/api/reports/latest-html', async (_req, res) => {
  try {
    const n8nResp = await fetch('http://127.0.0.1:5678/webhook/xem-bao-cao', { signal: AbortSignal.timeout(4000) }).catch(
      () => null
    );
    if (n8nResp && n8nResp.ok) {
      const html = await n8nResp.text();
      if (html && html.includes('<')) {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        return res.send(html);
      }
    }
  } catch {
    // Fallback render HTML trực tiếp từ dữ liệu sống bên dưới
  }

  const dataset = getActiveDataset();
  const rec = reconcileOrders(dataset.orders);
  const rowsHtml = rec.items
    .map(
      (o) => `<tr>
        <td><strong>${o.order_id}</strong></td>
        <td>${o.san}</td>
        <td>${o.sku}</td>
        <td style="text-align:right">${Number(o.doanh_thu_don).toLocaleString('vi-VN')} đ</td>
        <td style="text-align:right;color:${o.lech_tien_vi !== 0 ? '#dc2626' : '#059669'}">${Number(o.lech_tien_vi).toLocaleString('vi-VN')} đ</td>
        <td>${o.ket_luan}</td>
        <td>${o.phong_xu_ly}</td>
      </tr>`
    )
    .join('');

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.send(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>Báo cáo Điều hành OmniOps AI Studio</title>
    <style>
      body{font-family:'Segoe UI',system-ui,sans-serif;background:#0f172a;color:#f8fafc;padding:32px;margin:0}
      .wrap{max-width:1040px;margin:0 auto;background:#1e293b;border-radius:18px;padding:28px;border:1px solid #334155}
      h1{margin:0 0 6px;font-size:22px} p{margin:0 0 20px;color:#94a3b8;font-size:13px}
      table{width:100%;border-collapse:collapse;font-size:13px}
      th,td{padding:10px 12px;border-bottom:1px solid #334155;text-align:left}
      th{color:#cbd5e1;background:#0f172a}
    </style></head><body><div class="wrap">
      <h1>Báo cáo Đối soát &amp; Vận hành Trực tiếp — OmniOps AI Studio</h1>
      <p>Kết xuất thời gian thực lúc ${new Date().toLocaleString('vi-VN')} · Nguồn dữ liệu: ${dataset.ordersSource}</p>
      <table><thead><tr><th>Mã đơn</th><th>Kênh</th><th>SKU</th><th>Doanh thu</th><th>Lệch ví</th><th>Kết luận</th><th>Bộ phận xử lý</th></tr></thead>
      <tbody>${rowsHtml}</tbody></table>
    </div></body></html>`);
});

/** 10. Telemetry & Analytics Hành vi người dùng */
app.get('/api/analytics', (_req, res) => {
  res.json({ ok: true, ...getAnalyticsSummary() });
});

app.post('/api/analytics/event', (req, res) => {
  const { eventName, payload } = req.body || {};
  if (eventName) trackEvent(String(eventName), payload || {});
  res.json({ ok: true });
});

/** 11. API Quản trị /admin: hỗ trợ cả SSO Admin JWT và Legacy PIN Unlock */
app.get('/api/config/public', (_req, res) => {
  res.json({ ok: true, ...getAdminConfig() });
});

app.post('/api/admin/unlock', (req, res) => {
  const pin = String(req.body?.pin || '').trim();
  if (!verifyAdminPin(pin)) {
    return res.status(401).json({ ok: false, message: 'Mã PIN quản trị chưa đúng hoặc đã bị tắt.' });
  }
  const adminToken = signLegacyAdminToken();
  trackEvent('admin_unlock', { ok: true, method: 'pin_legacy' });
  return res.json({ ok: true, adminToken, message: 'Đã mở khóa quyền quản trị /admin thành công!' });
});

app.put('/api/admin/scenarios', requireAdminAuth, (req, res) => {
  try {
    const updated = saveScenarios(req.body?.scenarios);
    trackEvent('admin_update_scenarios', { count: updated.scenarios.length });
    res.json({ ok: true, ...updated, message: `Đã lưu ${updated.scenarios.length} kịch bản Demo thành công!` });
  } catch (err) {
    res.status(400).json({ ok: false, message: err.message });
  }
});

app.put('/api/admin/settings', requireAdminAuth, (req, res) => {
  try {
    const updated = saveSystemSettings(req.body?.settings);
    trackEvent('admin_update_settings', { defaultMode: updated.settings.defaultExecutionMode });
    res.json({ ok: true, ...updated, message: 'Đã lưu cấu hình hệ thống & chỉ thị Manager_Agent thành công!' });
  } catch (err) {
    res.status(400).json({ ok: false, message: err.message });
  }
});

app.put('/api/admin/knowledge-base', requireAdminAuth, async (req, res) => {
  try {
    const docs = saveKnowledgeBase(req.body?.knowledgeBase);
    const ragSync = await syncKnowledgeIndex({ forceReindex: true });
    trackEvent('admin_update_kb', { count: docs.length, vectorBackend: ragSync.status.activeBackend });
    res.json({
      ok: true,
      knowledgeBase: docs,
      ragStatus: ragSync.status,
      message: `Đã cập nhật ${docs.length} tài liệu & tái lập Vector Index (${ragSync.status.activeBackend})!`,
    });
  } catch (err) {
    res.status(400).json({ ok: false, message: err.message });
  }
});

app.put('/api/admin/tasks', requireAdminAuth, (req, res) => {
  try {
    const tasks = saveActiveTasks(req.body?.tasks);
    trackEvent('admin_update_tasks', { count: tasks.length });
    res.json({ ok: true, tasks, message: `Đã cập nhật ${tasks.length} đầu việc phòng ban!` });
  } catch (err) {
    res.status(400).json({ ok: false, message: err.message });
  }
});

app.post('/api/admin/reset', requireSuperAdminAuth, (_req, res) => {
  const fresh = resetAdminConfig();
  trackEvent('admin_reset_defaults', {});
  res.json({ ok: true, ...fresh, message: 'Đã khôi phục kịch bản và cấu hình về mặc định ban đầu.' });
});

// Mount các nhóm route v3.0 -> v5.0: Auth/SSO, Hybrid RAG & Queue, 14 Connectors, ERP WMS/OMS/Finance, AMIS Bridge, Local AI & Automation Hub
app.use(createAuthRouter());
app.use(createRagAndQueueRouter());
app.use(createConnectorRouter());
app.use(createErpInventoryRouter());
app.use(createErpPhase2Router());
app.use(createErpFinanceRouter());
app.use(createAmisBridgeRouter(PORT));
app.use(createLocalAiRouter());
app.use(createAutomationRouter());
app.use(createSaasRouter());

/** Khởi chạy các engine hạ tầng theo đúng thứ tự trước khi mở cổng HTTP */
async function bootstrapServer() {
  await initStorageEngines();
  initSaasSchema();
  initAmisBridgeSchema();
  initLocalAiSchema();
  initAutomationSchema();
  startAmisFolderWatcher();
  startAutomationScheduler();
  await initQueueEngine();
  await syncKnowledgeIndex();
  registerQueueProcessor(processAgentQueueJob);

  app.listen(PORT, () => {
    console.log(`[DEBUG][api-gateway] OmniOps SaaS Enterprise & ERP v6.0 dang chay tai http://localhost:${PORT}`);
  });
}

void bootstrapServer();
