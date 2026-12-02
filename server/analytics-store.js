/**
 * Hệ thống Telemetry & Đo lường hành vi người dùng (đáp ứng trực tiếp trụ cột #4 của Apero):
 * - Ghi nhận sự kiện tương tác (agent_run, csv_upload, csv_export, email_sent, rbac_blocked, role_switch)
 * - Tổng hợp phễu sử dụng, độ trễ trung bình, tần suất gọi từng Sub-Agent, ước tính tiết kiệm chi phí LLM
 */

import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './data-store.js';

const ANALYTICS_PATH = path.join(DATA_DIR, 'analytics_events.json');

function loadStore() {
  if (!fs.existsSync(ANALYTICS_PATH)) {
    const seed = {
      events: [],
      runs: [],
    };
    fs.writeFileSync(ANALYTICS_PATH, JSON.stringify(seed, null, 2), 'utf8');
    return seed;
  }
  try {
    return JSON.parse(fs.readFileSync(ANALYTICS_PATH, 'utf8'));
  } catch {
    return { events: [], runs: [] };
  }
}

function saveStore(store) {
  // Giữ tối đa 400 sự kiện gần nhất để file nhẹ, đọc cực nhanh
  store.events = store.events.slice(-400);
  store.runs = store.runs.slice(-150);
  fs.writeFileSync(ANALYTICS_PATH, JSON.stringify(store, null, 2), 'utf8');
}

/** Ghi nhận 1 sự kiện hành vi người dùng */
export function trackEvent(eventName, payload = {}) {
  const store = loadStore();
  store.events.push({
    id: `evt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    eventName,
    timestamp: new Date().toISOString(),
    ...payload,
  });
  saveStore(store);
}

/** Ghi nhận số liệu hiệu năng của 1 phiên Multi-Agent */
export function trackAgentRun(runMetrics) {
  const store = loadStore();
  store.runs.push({
    timestamp: new Date().toISOString(),
    ...runMetrics,
  });
  store.events.push({
    id: `evt_${Date.now()}`,
    eventName: runMetrics.rbacBlocked ? 'rbac_blocked' : 'agent_run',
    mode: runMetrics.mode,
    userRole: runMetrics.userRole,
    engine: runMetrics.engine,
    timestamp: new Date().toISOString(),
  });
  saveStore(store);
}

/** Tính toán tổng hợp Dashboard Analytics & Insights */
export function getAnalyticsSummary() {
  const store = loadStore();
  const runs = store.runs || [];
  const events = store.events || [];

  const totalRuns = runs.length;
  const liveN8nRuns = runs.filter((r) => r.engine === 'n8n_live_multi_agent').length;
  const fallbackRuns = runs.filter((r) => r.engine !== 'n8n_live_multi_agent').length;
  const rbacBlocks = runs.filter((r) => r.rbacBlocked).length;
  const avgLatencyMs =
    totalRuns > 0 ? Math.round(runs.reduce((s, r) => s + Number(r.durationMs || 0), 0) / totalRuns) : 0;

  // Thống kê số lần từng Sub-Agent được điều phối
  const agentCounts = {
    Data_Ops_Agent: 0,
    Growth_Insight_Agent: 0,
    RAG_Policy_Agent: 0,
    Reporter_Critic_Agent: 0,
  };
  for (const r of runs) {
    const agents = Array.isArray(r.agentsInvoked) ? r.agentsInvoked : [];
    for (const a of agents) {
      agentCounts[a] = (agentCounts[a] || 0) + 1;
    }
  }

  // Phễu hành vi người dùng (Funnel)
  const countByEvent = (name) => events.filter((e) => e.eventName === name).length;
  const funnel = [
    { step: '1. Nạp / Đổi dữ liệu', count: countByEvent('csv_upload') + countByEvent('preset_switch') + Math.max(1, totalRuns) },
    { step: '2. Chạy Multi-Agent', count: totalRuns },
    { step: '3. Xuất file CSV', count: countByEvent('csv_export') },
    { step: '4. Gửi báo cáo Email', count: countByEvent('email_sent') },
  ];

  // Ước tính chi phí Hybrid (Code tính toán + Gemini Flash-Lite) so với Full LLM GPT-4o
  const totalEstimatedTokens = runs.reduce((s, r) => s + Number(r.estimatedTokens || 1800), 0);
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
      hybridCostUsd,
      fullLlmCostUsd,
      costSavedPct: savedPct,
    },
    agentUsage: Object.entries(agentCounts).map(([agent, count]) => ({ agent, count })),
    funnel,
    recentRuns: runs.slice(-12).reverse(),
    recentEvents: events.slice(-20).reverse(),
  };
}
