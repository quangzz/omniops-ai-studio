/**
 * Hệ thống Hàng đợi Xử lý Bất đồng bộ Production-Scale:
 * - Chế độ 1 (Redis Queue): Khi có biến môi trường `REDIS_URL`, sử dụng `ioredis` quản lý hàng đợi phân tán
 *   (`omniops:queue:pending` + hash `omniops:queue:state:<id>`) sẵn sàng scale nhiều worker node.
 * - Chế độ 2 (SQLite WAL Persistent Queue): Mặc định zero-config, lưu bền vững vào bảng `job_queue`,
 *   chịu tải nhiều user đồng thời qua concurrency limiter (`QUEUE_CONCURRENCY`), retry tự động và tự hồi phục khi restart.
 */

import os from 'node:os';
import Redis from 'ioredis';
import { getDb } from './db.js';

const WORKER_ID = `worker_${os.hostname()}_${process.pid}`;
const DEFAULT_CONCURRENCY = Math.max(1, Math.min(16, Number(process.env.QUEUE_CONCURRENCY || 3)));
const REDIS_PENDING_KEY = 'omniops:queue:pending';
const REDIS_JOB_PREFIX = 'omniops:queue:job:';

let redisClient = null;
let redisReady = false;
let redisError = null;

let processorFn = null;
let activeWorkers = 0;
const waiters = new Map();

/** Khởi tạo kết nối Redis nếu người dùng cấu hình REDIS_URL */
export async function initQueueEngine() {
  const db = getDb();

  // Phục hồi các job từng đang RUNNING khi tiến trình trước đột ngột dừng
  const recovered = db
    .prepare(
      `UPDATE job_queue
       SET status = 'PENDING', worker_id = NULL, error = 'Khôi phục tự động sau khi khởi động lại server'
       WHERE status = 'RUNNING'`
    )
    .run();
  if (recovered.changes > 0) {
    console.log(`[DEBUG][job-queue] Đã khôi phục ${recovered.changes} job bị gián đoạn về PENDING.`);
  }

  const redisUrl = String(process.env.REDIS_URL || '').trim();
  if (!redisUrl) {
    console.log(`[DEBUG][job-queue] Chạy SQLite WAL Persistent Queue (concurrency=${DEFAULT_CONCURRENCY}).`);
    return getQueueStats();
  }

  try {
    redisClient = new Redis(redisUrl, {
      maxRetriesPerRequest: 2,
      connectTimeout: 3000,
      lazyConnect: true,
      retryStrategy: () => null,
    });
    await redisClient.connect();
    await redisClient.ping();
    redisReady = true;
    redisError = null;
    console.log(`[DEBUG][job-queue] Đã kết nối Redis Queue tại ${redisUrl} (concurrency=${DEFAULT_CONCURRENCY}).`);
  } catch (err) {
    redisReady = false;
    redisError = err.message;
    if (redisClient) {
      redisClient.disconnect();
      redisClient = null;
    }
    console.warn('[DEBUG][job-queue] Redis không khả dụng, tự động fallback về SQLite WAL Queue:', err.message);
  }

  return getQueueStats();
}

/** Đăng ký hàm xử lý công việc cho hàng đợi */
export function registerQueueProcessor(fn) {
  processorFn = fn;
  void drainQueue();
}

/** Lưu bản ghi job vào cả SQLite WAL (bền vững) và Redis (nếu đang bật) */
async function persistQueuedJob(jobRecord) {
  const db = getDb();
  db.prepare(
    `INSERT INTO job_queue (job_id, queue_name, status, priority, payload_json, attempts, max_attempts, created_at)
     VALUES (?, ?, 'PENDING', ?, ?, 0, ?, ?)`
  ).run(
    jobRecord.jobId,
    jobRecord.queueName,
    jobRecord.priority,
    JSON.stringify(jobRecord.payload),
    jobRecord.maxAttempts,
    jobRecord.createdAt
  );

  if (redisReady && redisClient) {
    try {
      await redisClient.hset(`${REDIS_JOB_PREFIX}${jobRecord.jobId}`, {
        status: 'PENDING',
        queueName: jobRecord.queueName,
        createdAt: jobRecord.createdAt,
      });
      await redisClient.expire(`${REDIS_JOB_PREFIX}${jobRecord.jobId}`, 86400);
      await redisClient.rpush(REDIS_PENDING_KEY, jobRecord.jobId);
    } catch (err) {
      console.warn('[DEBUG][job-queue] Lỗi ghi Redis, vẫn an toàn trên SQLite WAL:', err.message);
    }
  }
}

/** Cập nhật trạng thái job trên SQLite WAL và Redis */
async function updateQueuedJobState(jobId, patch) {
  const db = getDb();
  const sets = [];
  const params = [];
  if (patch.status !== undefined) {
    sets.push('status = ?');
    params.push(patch.status);
  }
  if (patch.result !== undefined) {
    sets.push('result_json = ?');
    params.push(JSON.stringify(patch.result));
  }
  if (patch.error !== undefined) {
    sets.push('error = ?');
    params.push(patch.error);
  }
  if (patch.attempts !== undefined) {
    sets.push('attempts = ?');
    params.push(patch.attempts);
  }
  if (patch.workerId !== undefined) {
    sets.push('worker_id = ?');
    params.push(patch.workerId);
  }
  if (patch.startedAt !== undefined) {
    sets.push('started_at = ?');
    params.push(patch.startedAt);
  }
  if (patch.finishedAt !== undefined) {
    sets.push('finished_at = ?');
    params.push(patch.finishedAt);
  }

  if (sets.length > 0) {
    params.push(jobId);
    db.prepare(`UPDATE job_queue SET ${sets.join(', ')} WHERE job_id = ?`).run(...params);
  }

  if (redisReady && redisClient && patch.status) {
    try {
      await redisClient.hset(`${REDIS_JOB_PREFIX}${jobId}`, {
        status: patch.status,
        updatedAt: new Date().toISOString(),
      });
    } catch {
      // Không chặn luồng chính nếu Redis mất kết nối tạm thời
    }
  }
}

/** Rút 1 job PENDING tiếp theo (ưu tiên Redis LPOP nếu bật, đảm bảo đồng bộ trên SQLite) */
async function claimNextJob() {
  const db = getDb();
  let candidateId = null;

  if (redisReady && redisClient) {
    try {
      candidateId = await redisClient.lpop(REDIS_PENDING_KEY);
    } catch {
      candidateId = null;
    }
  }

  let row = null;
  if (candidateId) {
    row = db.prepare(`SELECT * FROM job_queue WHERE job_id = ? AND status = 'PENDING'`).get(candidateId);
  }
  if (!row) {
    row = db
      .prepare(
        `SELECT * FROM job_queue
         WHERE status = 'PENDING'
         ORDER BY priority DESC, created_at ASC
         LIMIT 1`
      )
      .get();
  }
  if (!row) return null;

  const startedAt = new Date().toISOString();
  const nextAttempt = Number(row.attempts || 0) + 1;
  const claimed = db
    .prepare(
      `UPDATE job_queue
       SET status = 'RUNNING', attempts = ?, worker_id = ?, started_at = ?
       WHERE job_id = ? AND status = 'PENDING'`
    )
    .run(nextAttempt, WORKER_ID, startedAt, row.job_id);

  if (claimed.changes === 0) return null;

  return {
    jobId: row.job_id,
    queueName: row.queue_name,
    priority: row.priority,
    payload: JSON.parse(row.payload_json || '{}'),
    attempts: nextAttempt,
    maxAttempts: Number(row.max_attempts || 2),
    startedAt,
  };
}

/** Vòng điều phối worker tuân thủ giới hạn đồng thời QUEUE_CONCURRENCY */
async function drainQueue() {
  if (!processorFn) return;

  while (activeWorkers < DEFAULT_CONCURRENCY) {
    const job = await claimNextJob();
    if (!job) break;

    activeWorkers += 1;
    void runSingleQueuedJob(job).finally(() => {
      activeWorkers -= 1;
      void drainQueue();
    });
  }
}

async function runSingleQueuedJob(job) {
  try {
    const result = await processorFn(job.payload, job);
    await updateQueuedJobState(job.jobId, {
      status: 'COMPLETED',
      result,
      error: null,
      finishedAt: new Date().toISOString(),
    });

    const waiter = waiters.get(job.jobId);
    if (waiter) {
      waiters.delete(job.jobId);
      waiter.resolve(result);
    }
  } catch (err) {
    const canRetry = job.attempts < job.maxAttempts;
    if (canRetry) {
      await updateQueuedJobState(job.jobId, {
        status: 'PENDING',
        workerId: null,
        error: `Thử lại lần ${job.attempts + 1}: ${err.message}`,
      });
      if (redisReady && redisClient) {
        await redisClient.rpush(REDIS_PENDING_KEY, job.jobId).catch(() => {});
      }
      setTimeout(() => void drainQueue(), 600 * job.attempts);
      return;
    }

    await updateQueuedJobState(job.jobId, {
      status: 'FAILED',
      error: err.message,
      finishedAt: new Date().toISOString(),
    });

    const waiter = waiters.get(job.jobId);
    if (waiter) {
      waiters.delete(job.jobId);
      waiter.reject(err);
    }
  }
}

/** Đưa job vào hàng đợi bất đồng bộ (trả ngay jobId cho chế độ 202 Accepted) */
export async function enqueueJob({ jobId, payload, priority = 5, maxAttempts = 2, queueName = 'agent-runs' }) {
  const createdAt = new Date().toISOString();
  await persistQueuedJob({ jobId, queueName, priority, payload, maxAttempts, createdAt });
  void drainQueue();
  return { jobId, status: 'PENDING', queueName, createdAt };
}

/** Đưa job vào hàng đợi và đợi hoàn tất (dùng cho POST /api/agent/run mặc định nhưng vẫn kiểm soát concurrency) */
export async function enqueueAndWait({ jobId, payload, priority = 5, maxAttempts = 1, queueName = 'agent-runs' }) {
  return new Promise((resolve, reject) => {
    waiters.set(jobId, { resolve, reject });
    enqueueJob({ jobId, payload, priority, maxAttempts, queueName }).catch((err) => {
      waiters.delete(jobId);
      reject(err);
    });
  });
}

/** Tra cứu chi tiết 1 job trong hàng đợi */
export function getQueuedJob(jobId) {
  const db = getDb();
  const row = db.prepare('SELECT * FROM job_queue WHERE job_id = ?').get(jobId);
  if (!row) return null;
  return {
    jobId: row.job_id,
    queueName: row.queue_name,
    status: row.status,
    priority: row.priority,
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
    workerId: row.worker_id,
    error: row.error,
    createdAt: row.created_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    payload: safeJsonParse(row.payload_json, {}),
    result: row.result_json ? safeJsonParse(row.result_json, null) : null,
  };
}

/** Danh sách các job gần nhất trong hàng đợi */
export function listQueuedJobs(limit = 30) {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT job_id, queue_name, status, priority, attempts, max_attempts, worker_id, error, created_at, started_at, finished_at
       FROM job_queue
       ORDER BY created_at DESC
       LIMIT ?`
    )
    .all(limit);

  return rows.map((r) => ({
    jobId: r.job_id,
    queueName: r.queue_name,
    status: r.status,
    priority: r.priority,
    attempts: r.attempts,
    maxAttempts: r.max_attempts,
    workerId: r.worker_id,
    error: r.error,
    createdAt: r.created_at,
    startedAt: r.started_at,
    finishedAt: r.finished_at,
  }));
}

/** Thống kê sức khỏe hàng đợi cho /api/health và /api/queue/status */
export function getQueueStats() {
  const db = getDb();
  const rows = db.prepare('SELECT status, COUNT(*) AS cnt FROM job_queue GROUP BY status').all();
  const counts = { PENDING: 0, RUNNING: 0, COMPLETED: 0, FAILED: 0 };
  for (const r of rows) {
    counts[r.status] = Number(r.cnt || 0);
  }

  return {
    backend: redisReady ? 'redis_plus_sqlite_wal' : 'sqlite_wal_persistent_queue',
    redisConfigured: Boolean(process.env.REDIS_URL),
    redisConnected: redisReady,
    redisError,
    workerId: WORKER_ID,
    concurrency: DEFAULT_CONCURRENCY,
    activeWorkers,
    counts: {
      pending: counts.PENDING,
      running: counts.RUNNING,
      completed: counts.COMPLETED,
      failed: counts.FAILED,
    },
  };
}

function safeJsonParse(text, fallback) {
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}
