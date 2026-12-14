/**
 * Bộ lập lịch chạy nền thực tế theo múi giờ Việt Nam (Cron Scheduler — OmniOps v5.1):
 * - Tự động kích hoạt 4 Playbook loại CRON theo lịch hành chính doanh nghiệp (08:00, 08:30, 09:00, mỗi 30 phút 08:00–18:00)
 * - Có khóa chống chạy trùng trong cùng phút (executedMinuteMap)
 * - Hỗ trợ chạy kiểm thử theo mốc giờ giả định (`evaluateScheduledPlaybooks(dateOverride)`)
 */

import { getDb } from '../storage/db.js';
import { initAutomationSchema, runPlaybook } from './playbook-engine.js';

const CRON_RULES = [
  {
    playbookId: 'pb_exec_morning_brief',
    userRole: 'bgd',
    label: '08:00 (Thứ 2 – Thứ 7)',
    match: ({ weekday, hour, minute }) => weekday >= 1 && weekday <= 6 && hour === 8 && minute === 0,
  },
  {
    playbookId: 'pb_fin_ar_reminder',
    userRole: 'ke_toan',
    label: '08:30 (Thứ 2 – Thứ 6)',
    match: ({ weekday, hour, minute }) => weekday >= 1 && weekday <= 5 && hour === 8 && minute === 30,
  },
  {
    playbookId: 'pb_proc_vendor_sla',
    userRole: 'bgd',
    label: '09:00 (Thứ 2 – Thứ 7)',
    match: ({ weekday, hour, minute }) => weekday >= 1 && weekday <= 6 && hour === 9 && minute === 0,
  },
  {
    playbookId: 'pb_sales_lead_sla',
    userRole: 'sale',
    label: 'Mỗi 30 phút (08:00–18:00, T2–T7)',
    match: ({ weekday, hour, minute }) => weekday >= 1 && weekday <= 6 && hour >= 8 && hour <= 18 && (minute === 0 || minute === 30),
  },
];

const executedMinuteMap = new Map();
let schedulerTimer = null;
let lastTickAt = null;
let totalCronTriggered = 0;

/** Đọc ngày giờ hiện tại theo múi giờ Việt Nam (UTC+7) */
export function getVietnamClockParts(dateInput = new Date()) {
  const vnMs = dateInput.getTime() + 7 * 60 * 60 * 1000;
  const d = new Date(vnMs);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  const hour = d.getUTCHours();
  const minute = d.getUTCMinutes();
  const weekday = d.getUTCDay(); // 0=CN, 1=T2..6=T7
  const minuteKey = `${year}-${month}-${day} ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  return { year, month, day, hour, minute, weekday, minuteKey };
}

/** Kiểm tra và chạy các Playbook CRON đang đến hạn (có chống chạy trùng theo phút) */
export async function evaluateScheduledPlaybooks(dateOverride = null, { dryRun = false } = {}) {
  initAutomationSchema();
  const nowDate = dateOverride ? new Date(dateOverride) : new Date();
  const clock = getVietnamClockParts(nowDate);
  lastTickAt = new Date().toISOString();

  const db = getDb();
  const enabledSet = new Set(
    db
      .prepare("SELECT id FROM automation_playbooks WHERE enabled = 1 AND trigger_type = 'CRON'")
      .all()
      .map((r) => r.id)
  );

  const triggered = [];
  for (const rule of CRON_RULES) {
    if (!enabledSet.has(rule.playbookId)) continue;
    if (!rule.match(clock)) continue;
    if (!dateOverride && executedMinuteMap.get(rule.playbookId) === clock.minuteKey) continue;

    if (dryRun) {
      triggered.push({ playbookId: rule.playbookId, minuteKey: clock.minuteKey, dryRun: true });
      continue;
    }

    executedMinuteMap.set(rule.playbookId, clock.minuteKey);
    try {
      const run = await runPlaybook(rule.playbookId, {
        triggerSource: `CRON_VN_${clock.minuteKey}`,
        userRole: rule.userRole,
      });
      totalCronTriggered += 1;
      triggered.push({ playbookId: rule.playbookId, runId: run.runId, status: run.status });
    } catch (err) {
      console.error(`[DEBUG][cron-scheduler] Lỗi chạy lịch ${rule.playbookId}:`, err.message);
    }
  }

  return { clock, triggered };
}

/** Khởi động Cron Scheduler chạy nền mỗi 30 giây */
export function startAutomationScheduler() {
  if (schedulerTimer) return getSchedulerStatus();
  if (String(process.env.DISABLE_CRON_SCHEDULER || 'false').toLowerCase() === 'true') {
    return getSchedulerStatus();
  }

  schedulerTimer = setInterval(() => {
    void evaluateScheduledPlaybooks().catch((err) => {
      console.error('[DEBUG][cron-scheduler] Tick error:', err.message);
    });
  }, 30_000);
  if (typeof schedulerTimer.unref === 'function') schedulerTimer.unref();

  console.log('[DEBUG][cron-scheduler] Đã kích hoạt bộ lập lịch nền cho', CRON_RULES.length, 'Playbook CRON (UTC+7).');
  return getSchedulerStatus();
}

export function stopAutomationScheduler() {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
}

export function getSchedulerStatus() {
  return {
    running: Boolean(schedulerTimer),
    timezone: 'Asia/Ho_Chi_Minh',
    scheduledRules: CRON_RULES.map((r) => ({ playbookId: r.playbookId, label: r.label })),
    totalCronTriggered,
    lastTickAt,
  };
}
