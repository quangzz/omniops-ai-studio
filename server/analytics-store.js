/**
 * Hệ thống Telemetry & Đo lường hành vi người dùng trên SQLite WAL (hỗ trợ mirror sang PostgreSQL):
 * - Ghi nhận ACID đồng thời sự kiện tương tác (`analytics_events`) và chỉ số mỗi phiên Agent (`agent_runs`)
 * - Tự động migrate dữ liệu cũ từ `data/analytics_events.json` nếu có
 * - Tổng hợp phễu sử dụng, độ trễ trung bình, tần suất gọi Sub-Agent, ước tính tiết kiệm chi phí LLM
 */

import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, getDb, withTransaction } from './storage/db.js';
import { getPostgresPool } from './storage/pg-adapter.js';

const LEGACY_ANALYTICS_PATH = path.join(DATA_DIR, 'analytics_events.json');
let migrated = false;

/** Migrate dữ liệu telemetry từ file JSON legacy vào SQLite WAL một lần duy nhất */
function ensureMigrated() {
  if (migrated) return;
  migrated = true;
  const db = getDb();
  const hasAny =
    (db.prepare('SELECT COUNT(*) AS c FROM analytics_events').get()?.c || 0) > 0 ||
    (db.prepare('SELECT COUNT(*) AS c FROM agent_runs').get()?.c || 0) > 0;
  if (hasAny || !fs.existsSync(LEGACY_ANALYTICS_PATH)) return;

  try {
    const legacy = JSON.parse(fs.readFileSync(LEGACY_ANALYTICS_PATH, 'utf8'));
    withTransaction((tx) => {
      const evStmt = tx.prepare(
        `INSERT OR IGNORE INTO analytics_events (id, event_name, payload_json, created_at)
         VALUES (?, ?, ?, ?)`
      );
      for (const e of legacy.events || []) {
        const { id, eventName, timestamp, ...rest } = e;
        evStmt.run(
          String(id || `evt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`),
          String(eventName || 'unknown'),
          JSON.stringify(rest),
          String(timestamp || new Date().toISOString())
        );
      }

      const runStmt = tx.prepare(
        `INSERT OR IGNORE INTO agent_runs
         (job_id, mode, execution_mode, user_role, user_email, engine, duration_ms, rbac_blocked, agents_invoked_json, estimated_tokens, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const r of legacy.runs || []) {
        runStmt.run(
          String(r.jobId || `job_legacy_${Math.random().toString(36).slice(2, 8)}`),
          String(r.mode || 'ops'),
          String(r.executionMode || 'fast'),
          String(r.userRole || 'bgd'),
          r.userEmail || null,
          String(r.engine || 'n8n_live_multi_agent'),
          Number(r.durationMs || 0),
          r.rbacBlocked ? 1 : 0,
          JSON.stringify(Array.isArray(r.agentsInvoked) ? r.agentsInvoked : []),
          Number(r.estimatedTokens || 1800),
          String(r.timestamp || new Date().toISOString())
        );
      }
    });
  } catch {
    // Bỏ qua nếu file JSON cũ lỗi
  }
}

/** Ghi nhận 1 sự kiện hành vi người dùng */
export function trackEvent(eventName, payload = {}) {
  ensureMigrated();
  const db = getDb();
  const id = `evt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const createdAt = new Date().toISOString();

  db.prepare(
    `INSERT INTO analytics_events (id, event_name, payload_json, created_at)
     VALUES (?, ?, ?, ?)`
  ).run(id, String(eventName), JSON.stringify(payload || {}), createdAt);

  // Mirror bất đồng bộ sang PostgreSQL nếu đang bật
  const pgPool = getPostgresPool();
  if (pgPool) {
    pgPool
      .query(
        `INSERT INTO omniops_analytics_events (id, event_name, payload, created_at)
         VALUES ($1, $2, $3::jsonb, $4) ON CONFLICT DO NOTHING`,
        [id, String(eventName), JSON.stringify(payload || {}), createdAt]
      )
      .catch(() => {});
  }
}

/** Ghi nhận số liệu hiệu năng của 1 phiên Multi-Agent */
export function trackAgentRun(runMetrics) {
  ensureMigrated();
  const db = getDb();
  const createdAt = new Date().toISOString();
  const jobId = String(runMetrics.jobId || `job_${Date.now()}`);
  const agents = Array.isArray(runMetrics.agentsInvoked) ? runMetrics.agentsInvoked : [];

  withTransaction((tx) => {
    tx.prepare(
      `INSERT OR REPLACE INTO agent_runs
       (job_id, mode, execution_mode, user_role, user_email, engine, duration_ms, rbac_blocked, agents_invoked_json, estimated_tokens, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      jobId,
      String(runMetrics.mode || 'ops'),
      String(runMetrics.executionMode || 'fast'),
      String(runMetrics.userRole || 'bgd'),
      runMetrics.userEmail || null,
      String(runMetrics.engine || 'n8n_live_multi_agent'),
      Number(runMetrics.durationMs || 0),
      runMetrics.rbacBlocked ? 1 : 0,
      JSON.stringify(agents),
      Number(runMetrics.estimatedTokens || 1800),
      createdAt
    );

    tx.prepare(
      `INSERT INTO analytics_events (id, event_name, payload_json, created_at)
       VALUES (?, ?, ?, ?)`
    ).run(
      `evt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      runMetrics.rbacBlocked ? 'rbac_blocked' : 'agent_run',
      JSON.stringify({
        jobId,
        mode: runMetrics.mode,
        userRole: runMetrics.userRole,
        userEmail: runMetrics.userEmail || null,
        engine: runMetrics.engine,
      }),
      createdAt
    );
  });

  // Mirror sang PostgreSQL nếu có
  const pgPool = getPostgresPool();
  if (pgPool) {
    pgPool
      .query(
        `INSERT INTO omniops_agent_runs
         (job_id, mode, execution_mode, user_role, user_email, engine, duration_ms, rbac_blocked, agents_invoked, estimated_tokens, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11)
         ON CONFLICT (job_id) DO NOTHING`,
        [
          jobId,
          String(runMetrics.mode || 'ops'),
          String(runMetrics.executionMode || 'fast'),
          String(runMetrics.userRole || 'bgd'),
          runMetrics.userEmail || null,
          String(runMetrics.engine || 'n8n_live_multi_agent'),
          Number(runMetrics.durationMs || 0),
          Boolean(runMetrics.rbacBlocked),
          JSON.stringify(agents),
          Number(runMetrics.estimatedTokens || 1800),
          createdAt,
        ]
      )
      .catch(() => {});
  }
}

/** Tính toán tổng hợp Dashboard Analytics & Insights trực tiếp từ SQLite WAL */
export function getAnalyticsSummary() {
  ensureMigrated();
  const db = getDb();

  const runRows = db.prepare('SELECT * FROM agent_runs ORDER BY created_at DESC LIMIT 300').all();
  const eventCountsRows = db
    .prepare('SELECT event_name, COUNT(*) AS cnt FROM analytics_events GROUP BY event_name')
    .all();
  const recentEventRows = db
    .prepare('SELECT id, event_name, payload_json, created_at FROM analytics_events ORDER BY created_at DESC LIMIT 25')
    .all();

  const eventMap = Object.fromEntries(eventCountsRows.map((r) => [r.event_name, Number(r.cnt || 0)]));
  const countByEvent = (name) => eventMap[name] || 0;

  const totalRuns = runRows.length;
  const liveN8nRuns = runRows.filter((r) => r.engine === 'n8n_live_multi_agent').length;
  const fallbackRuns = totalRuns - liveN8nRuns;
  const rbacBlocks = runRows.filter((r) => Boolean(r.rbac_blocked)).length;
  const avgLatencyMs =
    totalRuns > 0 ? Math.round(runRows.reduce((s, r) => s + Number(r.duration_ms || 0), 0) / totalRuns) : 0;

  const agentCounts = {
    Data_Ops_Agent: 0,
    Growth_Insight_Agent: 0,
    RAG_Policy_Agent: 0,
    Reporter_Critic_Agent: 0,
  };
  let totalEstimatedTokens = 0;

  for (const r of runRows) {
    totalEstimatedTokens += Number(r.estimated_tokens || 1800);
    const agents = JSON.parse(r.agents_invoked_json || '[]');
    for (const a of agents) {
      agentCounts[a] = (agentCounts[a] || 0) + 1;
    }
  }

  const funnel = [
    {
      step: '1. Nạp / Sync dữ liệu',
      count: countByEvent('csv_upload') + countByEvent('preset_switch') + countByEvent('connector_sync') + Math.max(1, totalRuns),
    },
    { step: '2. Chạy Multi-Agent', count: totalRuns },
    { step: '3. Xuất file CSV', count: countByEvent('csv_export') },
    { step: '4. Gửi Email / ChatOps', count: countByEvent('email_sent') + countByEvent('connector_notify') },
  ];

  const hybridCostUsd = Number(((totalEstimatedTokens / 1_000_000) * 0.15).toFixed(4));
  const fullLlmCostUsd = Number((((totalEstimatedTokens * 2.4) / 1_000_000) * 5.0).toFixed(4));
  const savedPct = fullLlmCostUsd > 0 ? Math.round(((fullLlmCostUsd - hybridCostUsd) / fullLlmCostUsd) * 100) : 92;

  return {
    kpis: {
      totalRuns,
      liveN8nRuns,
      fallbackRuns,
      liveSuccessRatePct: totalRuns > 0 ? Math.round((liveN8nRuns / totalRuns) * 100) : 100,
      rbacBlocks,
      avgLatencyMs,
      csvExports: countByEvent('csv_export'),
      emailsSent: countByEvent('email_sent'),
      connectorSyncs: countByEvent('connector_sync'),
      hybridCostUsd,
      fullLlmCostUsd,
      costSavedPct: savedPct,
    },
    agentUsage: Object.entries(agentCounts).map(([agent, count]) => ({ agent, count })),
    funnel,
    recentRuns: runRows.slice(0, 12).map((r) => ({
      jobId: r.job_id,
      mode: r.mode,
      executionMode: r.execution_mode,
      userRole: r.user_role,
      userEmail: r.user_email,
      engine: r.engine,
      durationMs: r.duration_ms,
      rbacBlocked: Boolean(r.rbac_blocked),
      agentsInvoked: JSON.parse(r.agents_invoked_json || '[]'),
      timestamp: r.created_at,
    })),
    recentEvents: recentEventRows.map((e) => {
      const payload = JSON.parse(e.payload_json || '{}');
      return {
        id: e.id,
        eventName: e.event_name,
        timestamp: e.created_at,
        ...payload,
      };
    }),
  };
}
