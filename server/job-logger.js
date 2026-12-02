/**
 * Bộ ghi nhận Job Log chuẩn Backend:
 * Mỗi phiên thực thi tạo 1 thư mục riêng `server/jobs/<job_id>/` gồm:
 * - status.json: Trạng thái hiện tại (PENDING -> RUNNING -> SUCCESS | FAILED)
 * - log.txt: Toàn bộ console log và stderr của phiên (ghi tức thời theo từng bước)
 * - llm_calls.json: Chi tiết các bước Agent/LLM, ước tính token và chi phí
 * - api_calls.json: Chi tiết lời gọi Webhook n8n / dịch vụ bên ngoài
 * - result.json: Kết quả đầu ra cuối cùng
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const JOBS_ROOT_DIR = path.join(__dirname, 'jobs');

/** Đảm bảo thư mục gốc jobs/ tồn tại */
export function ensureJobsDir() {
  if (!fs.existsSync(JOBS_ROOT_DIR)) {
    fs.mkdirSync(JOBS_ROOT_DIR, { recursive: true });
  }
}

/** Tạo một bộ logger gắn với một job_id cụ thể */
export function createJobLogger(jobId, meta = {}) {
  ensureJobsDir();
  const jobDir = path.join(JOBS_ROOT_DIR, jobId);
  fs.mkdirSync(jobDir, { recursive: true });

  const statusPath = path.join(jobDir, 'status.json');
  const logPath = path.join(jobDir, 'log.txt');
  const llmCallsPath = path.join(jobDir, 'llm_calls.json');
  const apiCallsPath = path.join(jobDir, 'api_calls.json');
  const resultPath = path.join(jobDir, 'result.json');

  const llmCalls = [];
  const apiCalls = [];
  const startedAt = new Date().toISOString();

  let statusData = {
    jobId,
    status: 'PENDING',
    mode: meta.mode || 'ops',
    userRole: meta.userRole || 'bgd',
    prompt: meta.prompt || '',
    engine: 'pending',
    startedAt,
    updatedAt: startedAt,
    finishedAt: null,
    durationMs: 0,
    error: null,
  };

  // Khởi tạo đồng bộ tất cả file ngay khi tạo job để chống mất log khi crash
  fs.writeFileSync(statusPath, JSON.stringify(statusData, null, 2), 'utf8');
  fs.writeFileSync(llmCallsPath, '[]', 'utf8');
  fs.writeFileSync(apiCallsPath, '[]', 'utf8');
  fs.writeFileSync(resultPath, '{}', 'utf8');
  fs.writeFileSync(logPath, `[${startedAt}] [INFO][job-init] Khởi tạo phiên làm việc ${jobId}\n`, 'utf8');

  const startMs = Date.now();

  function appendLog(level, moduleName, message, extra) {
    const ts = new Date().toISOString();
    const extraStr = extra !== undefined ? ` ${JSON.stringify(extra)}` : '';
    const line = `[${ts}] [${level}][${moduleName}] ${message}${extraStr}\n`;
    fs.appendFileSync(logPath, line, 'utf8');
    if (level === 'ERROR') {
      console.error(`[DEBUG][${moduleName}] ${message}`, extra || '');
    } else {
      console.log(`[DEBUG][${moduleName}] ${message}`, extra || '');
    }
  }

  function updateStatus(nextStatus, patch = {}) {
    const nowIso = new Date().toISOString();
    statusData = {
      ...statusData,
      ...patch,
      status: nextStatus,
      updatedAt: nowIso,
      durationMs: Date.now() - startMs,
      finishedAt: ['SUCCESS', 'FAILED'].includes(nextStatus) ? nowIso : statusData.finishedAt,
    };
    fs.writeFileSync(statusPath, JSON.stringify(statusData, null, 2), 'utf8');
  }

  function recordApiCall(entry) {
    apiCalls.push({ timestamp: new Date().toISOString(), ...entry });
    fs.writeFileSync(apiCallsPath, JSON.stringify(apiCalls, null, 2), 'utf8');
  }

  function recordLlmCall(entry) {
    llmCalls.push({ timestamp: new Date().toISOString(), ...entry });
    fs.writeFileSync(llmCallsPath, JSON.stringify(llmCalls, null, 2), 'utf8');
  }

  function writeResult(payload) {
    fs.writeFileSync(resultPath, JSON.stringify(payload, null, 2), 'utf8');
  }

  function writeCsvArtifact(csvContent) {
    const csvPath = path.join(jobDir, 'report.csv');
    fs.writeFileSync(csvPath, csvContent, 'utf8');
    return csvPath;
  }

  return {
    jobId,
    jobDir,
    appendLog,
    updateStatus,
    recordApiCall,
    recordLlmCall,
    writeResult,
    writeCsvArtifact,
  };
}

/** Đọc danh sách các job gần nhất (sắp xếp mới nhất lên đầu) */
export function listJobs(limit = 25) {
  ensureJobsDir();
  const dirs = fs.readdirSync(JOBS_ROOT_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);

  const items = [];
  for (const jobId of dirs) {
    const stFile = path.join(JOBS_ROOT_DIR, jobId, 'status.json');
    if (fs.existsSync(stFile)) {
      try {
        items.push(JSON.parse(fs.readFileSync(stFile, 'utf8')));
      } catch {
        // Bỏ qua file lỗi định dạng
      }
    }
  }
  return items
    .sort((a, b) => String(b.startedAt || '').localeCompare(String(a.startedAt || '')))
    .slice(0, limit);
}

/** Đọc toàn bộ chi tiết 5 file log của 1 job cụ thể */
export function readJobDetails(jobId) {
  // Chặn path traversal chỉ cho phép ký tự an toàn
  if (!/^[a-zA-Z0-9_-]+$/.test(jobId)) return null;
  const jobDir = path.join(JOBS_ROOT_DIR, jobId);
  if (!fs.existsSync(jobDir)) return null;

  const safeJson = (name, fallback) => {
    const p = path.join(jobDir, name);
    if (!fs.existsSync(p)) return fallback;
    try {
      return JSON.parse(fs.readFileSync(p, 'utf8'));
    } catch {
      return fallback;
    }
  };

  const logPath = path.join(jobDir, 'log.txt');
  const csvPath = path.join(jobDir, 'report.csv');

  return {
    jobId,
    status: safeJson('status.json', {}),
    logText: fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8') : '',
    llmCalls: safeJson('llm_calls.json', []),
    apiCalls: safeJson('api_calls.json', []),
    result: safeJson('result.json', {}),
    hasCsv: fs.existsSync(csvPath),
  };
}
