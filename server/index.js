/**
 * Backend API Gateway cho OmniOps AI Studio (Port 3001):
 * - Kết nối trực tiếp Frontend React Command Center với n8n Multi-Agent Engine (Port 5678)
 * - Quản lý Upload CSV thực tế, chuyển Preset, Job Logging chuẩn (`server/jobs/<job_id>/`),
 *   xuất file CSV UTF-8 BOM, gửi Email kèm CSV và Telemetry đo lường hành vi người dùng.
 */

import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cors from 'cors';

import { createJobLogger, listJobs, readJobDetails } from './job-logger.js';
import {
  getActiveDataset,
  REPORTS_DIR,
  switchPreset,
  uploadCsvDataset,
} from './data-store.js';
import {
  analyzeAppReviews,
  buildCsvReport,
  evaluateTasks,
  reconcileOrders,
} from './deterministic-engine.js';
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

const PORT = Number(process.env.API_PORT || 3001);
const SESSION_HMAC_SECRET = process.env.SESSION_HMAC_SECRET || crypto.randomBytes(24).toString('hex');
const ADMIN_PIN = process.env.ADMIN_PIN || 'apero2026';
const VALID_ROLES = new Set(['bgd', 'product_growth', 'ke_toan', 'marketing', 'sale', 'kho']);

/** Ký mã phiên Admin bằng HMAC-SHA256 để bảo vệ các endpoint ghi dữ liệu /api/admin/* */
function signAdminToken() {
  const iat = Date.now();
  const payload = `admin.${iat}`;
  const sig = crypto.createHmac('sha256', SESSION_HMAC_SECRET).update(payload).digest('hex').slice(0, 28);
  return `${payload}.${sig}`;
}

function verifyAdminToken(token) {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'admin') return false;
  const [, iat, sig] = parts;
  const expected = crypto.createHmac('sha256', SESSION_HMAC_SECRET).update(`admin.${iat}`).digest('hex').slice(0, 28);
  if (sig.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}

function requireAdminAuth(req, res, next) {
  const token = req.headers['x-omniops-admin'];
  if (!verifyAdminToken(token)) {
    return res.status(401).json({ ok: false, message: 'Cần mở khóa Admin PIN để lưu thay đổi hệ thống.' });
  }
  return next();
}

/** Ký mã phiên vai trò RBAC bằng HMAC-SHA256 để chống giả mạo userRole qua HTTP request */
function signRoleToken(role) {
  const safeRole = VALID_ROLES.has(role) ? role : 'sale';
  const iat = Date.now();
  const payload = `${safeRole}.${iat}`;
  const sig = crypto.createHmac('sha256', SESSION_HMAC_SECRET).update(payload).digest('hex').slice(0, 24);
  return `${payload}.${sig}`;
}

/** Xác thực chữ ký HMAC-SHA256 của header x-omniops-session */
function verifyRoleToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [role, iat, sig] = parts;
  if (!VALID_ROLES.has(role)) return null;
  const expected = crypto.createHmac('sha256', SESSION_HMAC_SECRET).update(`${role}.${iat}`).digest('hex').slice(0, 24);
  if (sig.length !== expected.length) return null;
  const isValid = crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
  return isValid ? role : null;
}

const app = express();

// Cấu hình CORS chuẩn cho Frontend deploy trên Vercel (*.vercel.app) kết nối qua HTTPS Tunnel
app.use(
  cors({
    origin: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'x-omniops-session',
      'x-omniops-admin',
      'ngrok-skip-browser-warning',
      'bypass-tunnel-reminder',
    ],
    exposedHeaders: ['Content-Disposition'],
  })
);
app.options('*', cors());
app.use(express.json({ limit: '6mb' }));

// Ghi log nhẹ cho mọi API request để dễ kiểm tra luồng debug
app.use((req, _res, next) => {
  console.log(`[DEBUG][api-gateway] ${req.method} ${req.path}`);
  next();
});

/** 1. Kiểm tra sức khỏe toàn hệ thống (API Gateway + n8n + trạng thái file báo cáo) */
app.get('/api/health', async (_req, res) => {
  const n8n = await checkN8nHealth();
  const latestCsvPath = path.join(REPORTS_DIR, 'Bao_Cao_Van_Hanh_Moi_Nhat.csv');
  const latestHtmlPath = path.join(REPORTS_DIR, 'Bao_Cao_Van_Hanh_Moi_Nhat.html');
  res.json({
    ok: true,
    service: 'omniops-ai-studio-gateway',
    timestamp: new Date().toISOString(),
    n8n,
    reportsReady: {
      csv: fs.existsSync(latestCsvPath),
      html: fs.existsSync(latestHtmlPath),
    },
    smtpConfigured: Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS),
  });
});

/** 2. Endpoint nội bộ để các n8n ToolCode fallback đọc dataset sống khi chạy trực tiếp từ n8n Chat */
app.get('/api/internal/context', (_req, res) => {
  const dataset = getActiveDataset();
  res.json({
    ok: true,
    activeRole: 'bgd',
    ...dataset,
  });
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

/** 4. Upload file CSV thực tế (orders hoặc reviews) */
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

/** 1b. Cấp phát token phiên RBAC ký mã HMAC-SHA256 từ Server */
app.post('/api/auth/session', (req, res) => {
  const requestedRole = String(req.body?.userRole || 'sale').toLowerCase();
  const role = VALID_ROLES.has(requestedRole) ? requestedRole : 'sale';
  const sessionToken = signRoleToken(role);
  trackEvent('role_switch', { userRole: role, signed: true });
  res.json({ ok: true, userRole: role, sessionToken });
});

/** 6. Chạy đội hình Multi-Agent (kết nối LIVE n8n + ghi Job Logging từng bước) */
app.post('/api/agent/run', async (req, res) => {
  const { prompt, mode = 'ops', executionMode = 'fast', userRole = 'bgd' } = req.body || {};
  const cleanPrompt = String(prompt || '').trim();
  if (!cleanPrompt) {
    return res.status(400).json({ ok: false, message: 'Vui lòng nhập yêu cầu cho đội ngũ Multi-Agent.' });
  }

  // Ưu tiên vai trò đã xác thực bằng chữ ký HMAC-SHA256 trong header x-omniops-session
  const headerToken = req.headers['x-omniops-session'];
  const verifiedRole = verifyRoleToken(headerToken);
  const enforcedRole = verifiedRole || (VALID_ROLES.has(String(userRole)) ? String(userRole) : 'sale');
  const safeExecMode = executionMode === 'strict' ? 'strict' : 'fast';

  const jobId = `job_${new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)}_${Math.random().toString(36).slice(2, 6)}`;
  const logger = createJobLogger(jobId, { mode, executionMode: safeExecMode, userRole: enforcedRole, prompt: cleanPrompt });
  const startMs = Date.now();

  try {
    logger.updateStatus('RUNNING');
    const dataset = getActiveDataset();
    logger.appendLog('INFO', 'agent-run', 'Đã nạp dữ liệu sống và xác thực phiên RBAC', {
      preset: dataset.presetName,
      executionMode: safeExecMode,
      roleSource: verifiedRole ? 'HMAC_SIGNED_SESSION' : 'BODY_FALLBACK',
      enforcedRole,
      orders: dataset.orders.length,
      reviews: dataset.reviews.length,
    });

    const adminConfig = getAdminConfig();
    const result = await executeMultiAgentViaN8n({
      jobId,
      mode,
      executionMode: safeExecMode,
      userRole: enforcedRole,
      prompt: cleanPrompt,
      dataset,
      logger,
      customSystemDirectives: adminConfig.settings.customSystemDirectives,
      timeoutSec: adminConfig.settings.n8nTimeoutSec,
    });

    // Lưu file CSV riêng của job để tra cứu lịch sử độc lập
    if (result.csv_content) {
      logger.writeCsvArtifact(result.csv_content);
    }

    const durationMs = Date.now() - startMs;
    const responsePayload = {
      ...result,
      jobId,
      executionMode: safeExecMode,
      rbacVerifiedByHmac: Boolean(verifiedRole),
      durationMs,
      csvDownloadApiUrl: `/api/jobs/${jobId}/csv`,
    };

    logger.writeResult(responsePayload);
    logger.updateStatus('SUCCESS', {
      engine: result.engine,
      executionMode: safeExecMode,
      rbacBlocked: Boolean(result.rbac_blocked),
      agentSteps: Array.isArray(result.agent_trace) ? result.agent_trace.length : 0,
    });

    const agentsInvoked = (result.agent_trace || []).map((s) => s.agent);
    trackAgentRun({
      jobId,
      mode,
      executionMode: safeExecMode,
      userRole: enforcedRole,
      engine: result.engine,
      durationMs,
      rbacBlocked: Boolean(result.rbac_blocked),
      agentsInvoked,
      estimatedTokens: Math.max(900, Math.round((cleanPrompt.length + String(result.ai_output || '').length) * 1.4)),
    });

    return res.json(responsePayload);
  } catch (err) {
    logger.appendLog('ERROR', 'agent-run', 'Lỗi nghiêm trọng trong phiên chạy Multi-Agent', { error: err.message });
    logger.updateStatus('FAILED', { error: err.message });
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

/** 9. Gửi Email đính kèm file CSV + tải file .eml đóng gói sẵn */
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

    const dispatch = await dispatchCsvReportEmail({
      toEmail,
      subject,
      note,
      csvText,
      csvFileName,
      smtpOverride,
    });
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

/** 10. Telemetry & Analytics Hành vi người dùng */
app.get('/api/analytics', (_req, res) => {
  res.json({ ok: true, ...getAnalyticsSummary() });
});

app.post('/api/analytics/event', (req, res) => {
  const { eventName, payload } = req.body || {};
  if (eventName) trackEvent(String(eventName), payload || {});
  res.json({ ok: true });
});

/** 11. API Quản trị /admin: Đọc cấu hình công khai (kịch bản & tiêu đề) và cập nhật có khóa HMAC PIN */
app.get('/api/config/public', (_req, res) => {
  const cfg = getAdminConfig();
  res.json({ ok: true, ...cfg });
});

app.post('/api/admin/unlock', (req, res) => {
  const pin = String(req.body?.pin || '').trim();
  if (pin !== ADMIN_PIN) {
    return res.status(401).json({ ok: false, message: 'Mã PIN quản trị chưa đúng.' });
  }
  const adminToken = signAdminToken();
  trackEvent('admin_unlock', { ok: true });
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

app.put('/api/admin/knowledge-base', requireAdminAuth, (req, res) => {
  try {
    const docs = saveKnowledgeBase(req.body?.knowledgeBase);
    trackEvent('admin_update_kb', { count: docs.length });
    res.json({ ok: true, knowledgeBase: docs, message: `Đã cập nhật ${docs.length} tài liệu Kho Tri thức & RBAC!` });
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

app.post('/api/admin/reset', requireAdminAuth, (_req, res) => {
  const fresh = resetAdminConfig();
  trackEvent('admin_reset_defaults', {});
  res.json({ ok: true, ...fresh, message: 'Đã khôi phục kịch bản và cấu hình về mặc định ban đầu.' });
});

app.listen(PORT, () => {
  console.log(`[DEBUG][api-gateway] OmniOps AI Studio API Gateway dang chay tai http://localhost:${PORT}`);
});
