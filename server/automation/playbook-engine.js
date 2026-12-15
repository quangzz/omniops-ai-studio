/**
 * Event Bus & Department Automation Playbook Engine (OmniOps v5.0):
 * - Quản lý 12 luồng tự động hóa (Playbooks) chia theo 6 phòng ban doanh nghiệp (Kinh doanh, Kho & Giao lắp,
 *   Mua hàng, Kế toán, CSKH & Marketing, Ban Giám đốc & HCNS).
 * - Chạy trên số liệu ERP sống (SQLite WAL), tích hợp Local AI Router (Air-Gapped cho dữ liệu MẬT),
 *   và ghi đầy đủ 6 file Audit Log `server/jobs/<job_id>/` cho từng lần chạy.
 * - Hỗ trợ Event-Driven Trigger (`emitAutomationEvent`) & Inbound Webhook Gateway.
 */

import crypto from 'node:crypto';
import { getDb } from '../storage/db.js';
import { getActiveDataset } from '../data-store.js';
import { evaluateTasks, reconcileOrders } from '../deterministic-engine.js';
import { getLowStockAlerts, listProducts, listWarehouses } from '../erp/inventory-service.js';
import { listCustomers, listSalesOrders } from '../erp/oms-crm-service.js';
import { listApprovalRequests, listPurchaseOrders } from '../erp/procurement-approval-service.js';
import { getFinanceOverview } from '../erp/finance-service.js';
import { callLocalChatCompletion, getLocalAiOverview } from '../ai/local-ai-router.js';
import { createJobLogger } from '../job-logger.js';
import { trackEvent } from '../analytics-store.js';
import { DEFAULT_TENANT_ID } from '../saas/plan-catalog.js';
import { checkAndConsumeQuota, checkTenantFeature, getTenantById } from '../saas/tenant-service.js';
import {
  CUSTOM_CONDITION_TYPES,
  CUSTOM_PLAYBOOK_VARIABLES,
  VALID_CUSTOM_DEPARTMENTS,
  evaluateCustomCondition,
  parseConditionJson,
  renderCustomPromptTemplate,
} from './custom-playbook-helpers.js';

export const DEPARTMENT_CATALOG = [
  { id: 'sales', label: 'Kinh doanh & Báo giá', shortLabel: 'Kinh doanh' },
  { id: 'warehouse', label: 'Kho vận & Giao lắp', shortLabel: 'Kho vận' },
  { id: 'procurement', label: 'Mua hàng & Cung ứng', shortLabel: 'Mua hàng' },
  { id: 'finance', label: 'Tài chính & Kế toán', shortLabel: 'Kế toán' },
  { id: 'marketing_cs', label: 'CSKH & Marketing', shortLabel: 'CSKH & MKT' },
  { id: 'executive_hr', label: 'Ban Giám đốc & HCNS', shortLabel: 'BGĐ & HCNS' },
];

const DEFAULT_PLAYBOOKS = [
  {
    id: 'pb_sales_b2b_quote',
    code: 'P1.1',
    department: 'sales',
    name: 'Báo giá Dự án B2B & Check tồn 2 miền HN–HCM',
    description: 'Tự kiểm tra tồn kho khả dụng tại Kho Trung tâm HN & Chi nhánh HCM, tách bộ Combo BOM và lập nháp báo giá dự án trong 30 giây.',
    trigger_type: 'EVENT',
    trigger_spec: 'Khi có yêu cầu báo giá hoặc tạo đơn B2B',
    event_topic: 'quote.requested',
    ai_tier: 'fast',
    security_level: 'INTERNAL',
    channels: ['web_workspace', 'lark_webhook'],
    enabled: 1,
  },
  {
    id: 'pb_sales_lead_sla',
    code: 'P1.2',
    department: 'sales',
    name: 'Cảnh báo Lead & Đơn giữ chỗ sắp quá hạn SLA',
    description: 'Quét định kỳ các đơn nháp/giữ chỗ chưa chốt và đầu việc Kinh doanh trễ hạn để nhắc Sale phụ trách.',
    trigger_type: 'CRON',
    trigger_spec: 'Mỗi 30 phút (08:00–18:00, T2–T7)',
    event_topic: 'schedule.sales_sla',
    ai_tier: 'fast',
    security_level: 'INTERNAL',
    channels: ['lark_webhook', 'zalo_oa_zns'],
    enabled: 1,
  },
  {
    id: 'pb_wh_bom_transfer',
    code: 'P2.1',
    department: 'warehouse',
    name: 'Tách BOM Combo sản phẩm & Đề xuất Điều chuyển kho',
    description: 'Tự bóc tách mã Combo thành Master SKU lẻ khi đơn xác nhận, kiểm tra thiếu hàng ở kho giao để gợi ý điều chuyển liên kho.',
    trigger_type: 'EVENT',
    trigger_spec: 'Khi sự kiện order.confirmed phát sinh',
    event_topic: 'order.confirmed',
    ai_tier: 'none',
    security_level: 'INTERNAL',
    channels: ['web_workspace', 'telegram_bot'],
    enabled: 1,
  },
  {
    id: 'pb_wh_handover_warranty',
    code: 'P2.2',
    department: 'warehouse',
    name: 'Đối soát Bàn giao lắp đặt & Kích hoạt Bảo hành',
    description: 'Khi đơn hoàn tất giao lắp, tự chốt phiếu kho, cập nhật biên bản bàn giao và kích hoạt bảo hành điện tử qua Zalo ZNS.',
    trigger_type: 'EVENT',
    trigger_spec: 'Khi sự kiện order.delivered phát sinh',
    event_topic: 'order.delivered',
    ai_tier: 'fast',
    security_level: 'INTERNAL',
    channels: ['zalo_oa_zns', 'web_workspace'],
    enabled: 1,
  },
  {
    id: 'pb_proc_auto_po',
    code: 'P3.1',
    department: 'procurement',
    name: 'Dự báo thiếu hàng & Tự tạo nháp PO gửi duyệt',
    description: 'So sánh tồn khả dụng với định mức tối thiểu ngay sau khi MISA AMIS đồng bộ, gom danh sách cần nhập tạo nháp PO.',
    trigger_type: 'EVENT',
    trigger_spec: 'Khi sự kiện amis.stock.synced hoặc 08:30 hàng ngày',
    event_topic: 'amis.stock.synced',
    ai_tier: 'fast',
    security_level: 'INTERNAL',
    channels: ['web_workspace', 'lark_webhook'],
    enabled: 1,
  },
  {
    id: 'pb_proc_vendor_sla',
    code: 'P3.2',
    department: 'procurement',
    name: 'Theo dõi tiến độ NCC & Đơn hàng chờ duyệt BGĐ',
    description: 'Kiểm tra các đơn mua hàng PO quá hạn giao hoặc tờ trình chờ phê duyệt > 24h để nhắc đúng cấp duyệt.',
    trigger_type: 'CRON',
    trigger_spec: '09:00 hàng ngày (T2–T7)',
    event_topic: 'schedule.procurement_sla',
    ai_tier: 'none',
    security_level: 'INTERNAL',
    channels: ['lark_webhook', 'msteams_office365'],
    enabled: 1,
  },
  {
    id: 'pb_fin_3way_reconcile',
    code: 'P4.1',
    department: 'finance',
    name: 'Đối soát 3 chiều & Kiểm tra lệch sổ MISA AMIS',
    description: 'Đối soát tự động Đơn bán – Tiền về ví/ngân hàng – Sổ MISA (khóa Air-Gapped MAT-KT-99, 100% xử lý cục bộ).',
    trigger_type: 'EVENT',
    trigger_spec: 'Khi nạp file AMIS / CSV hoặc 17:30 cuối ngày',
    event_topic: 'amis.stock.synced',
    ai_tier: 'reasoning',
    security_level: 'SECRET',
    channels: ['web_workspace', 'gmail_oauth2'],
    enabled: 1,
  },
  {
    id: 'pb_fin_ar_reminder',
    code: 'P4.2',
    department: 'finance',
    name: 'Nhắc Công nợ Phải thu (AR) & Phải trả (AP) quá hạn',
    description: 'Tổng hợp hóa đơn B2B quá hạn thanh toán và lịch thanh toán NCC sắp đến hạn cho Kế toán & Sale phụ trách.',
    trigger_type: 'CRON',
    trigger_spec: '08:30 hàng ngày (T2–T6)',
    event_topic: 'ar.invoice.overdue',
    ai_tier: 'reasoning',
    security_level: 'SECRET',
    channels: ['gmail_oauth2', 'msteams_office365'],
    enabled: 1,
  },
  {
    id: 'pb_cs_zalo_journey',
    code: 'P5.1',
    department: 'marketing_cs',
    name: 'Chăm sóc đa chặng Zalo ZNS & Cảnh báo đánh giá xấu',
    description: 'Gửi tin Zalo theo mốc đơn hàng (chống gửi trùng) và phân loại phản hồi 1–2 sao để CSKH xử lý trong 2 giờ.',
    trigger_type: 'EVENT',
    trigger_spec: 'Khi đơn chuyển trạng thái hoặc có Review mới',
    event_topic: 'order.dispatched',
    ai_tier: 'fast',
    security_level: 'PUBLIC',
    channels: ['zalo_oa_zns', 'lark_webhook'],
    enabled: 1,
  },
  {
    id: 'pb_cs_warranty_ai',
    code: 'P5.2',
    department: 'marketing_cs',
    name: 'Trợ lý AI Tư vấn Sản phẩm & Tra cứu Bảo hành 24/7',
    description: 'Tra cứu tồn kho thực, thông số sản phẩm & tình trạng bảo hành bằng Local RAG (khóa cứng ẩn 100% giá vốn).',
    trigger_type: 'EVENT',
    trigger_spec: 'Khi khách nhắn tin Zalo OA / Website',
    event_topic: 'customer.inquiry',
    ai_tier: 'fast',
    security_level: 'PUBLIC',
    channels: ['zalo_oa_zns', 'website_crm_webhook'],
    enabled: 1,
  },
  {
    id: 'pb_exec_morning_brief',
    code: 'P6.1',
    department: 'executive_hr',
    name: 'Báo cáo Điều hành Sáng 08:00 cho Ban Giám đốc',
    description: 'Local Reasoning Model tổng hợp Doanh thu, P&L, Tồn kho cảnh báo, Công nợ AR/AP & Tờ trình chờ duyệt.',
    trigger_type: 'CRON',
    trigger_spec: '08:00 hàng ngày (T2–T7)',
    event_topic: 'schedule.morning_brief',
    ai_tier: 'reasoning',
    security_level: 'SECRET',
    channels: ['gmail_oauth2', 'telegram_bot'],
    enabled: 1,
  },
  {
    id: 'pb_hr_sop_rag',
    code: 'P6.2',
    department: 'executive_hr',
    name: 'Hỏi đáp Nội quy, SOP & Biểu mẫu Phòng ban (RAG)',
    description: 'Tự động trả lời câu hỏi quy trình nội bộ theo đúng cấp phân quyền phòng ban (Pre-Filter RBAC).',
    trigger_type: 'MANUAL',
    trigger_spec: 'Theo yêu cầu nhân viên trên AI Copilot Drawer',
    event_topic: 'hr.sop.query',
    ai_tier: 'fast',
    security_level: 'INTERNAL',
    channels: ['web_workspace'],
    enabled: 1,
  },
];

let schemaInitialized = false;

/** Khởi tạo bảng Playbook & Nhật ký thực thi trong SQLite WAL */
export function initAutomationSchema() {
  if (schemaInitialized) return;
  schemaInitialized = true;
  const db = getDb();
  const now = new Date().toISOString();

  db.exec(`
    CREATE TABLE IF NOT EXISTS automation_playbooks (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL,
      department TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      trigger_type TEXT NOT NULL,
      trigger_spec TEXT NOT NULL,
      event_topic TEXT NOT NULL,
      ai_tier TEXT NOT NULL DEFAULT 'fast',
      security_level TEXT NOT NULL DEFAULT 'INTERNAL',
      channels_json TEXT NOT NULL DEFAULT '[]',
      enabled INTEGER NOT NULL DEFAULT 1,
      run_count INTEGER NOT NULL DEFAULT 0,
      last_run_at TEXT,
      last_status TEXT NOT NULL DEFAULT 'READY',
      last_summary TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS automation_runs (
      run_id TEXT PRIMARY KEY,
      playbook_id TEXT NOT NULL,
      playbook_code TEXT NOT NULL,
      department TEXT NOT NULL,
      trigger_source TEXT NOT NULL,
      status TEXT NOT NULL,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      ai_engine TEXT NOT NULL,
      summary TEXT NOT NULL,
      output_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_automation_runs_created ON automation_runs (created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_automation_runs_pb ON automation_runs (playbook_id, created_at DESC);
  `);

  // Auto-migrate các cột hỗ trợ Multi-Tenant & Trình tạo Playbook No-Code (Gói 1 + 3 — v6.0)
  const pbCols = db.prepare('PRAGMA table_info(automation_playbooks)').all().map((c) => c.name);
  if (!pbCols.includes('tenant_id')) {
    db.exec(`ALTER TABLE automation_playbooks ADD COLUMN tenant_id TEXT NOT NULL DEFAULT '${DEFAULT_TENANT_ID}';`);
  }
  if (!pbCols.includes('is_custom')) {
    db.exec(`ALTER TABLE automation_playbooks ADD COLUMN is_custom INTEGER NOT NULL DEFAULT 0;`);
  }
  if (!pbCols.includes('condition_json')) {
    db.exec(`ALTER TABLE automation_playbooks ADD COLUMN condition_json TEXT NOT NULL DEFAULT '{"type":"always"}';`);
  }
  if (!pbCols.includes('prompt_template')) {
    db.exec(`ALTER TABLE automation_playbooks ADD COLUMN prompt_template TEXT NOT NULL DEFAULT '';`);
  }

  const stmt = db.prepare(
    `INSERT OR IGNORE INTO automation_playbooks
     (id, code, department, name, description, trigger_type, trigger_spec, event_topic, ai_tier, security_level, channels_json, enabled, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const pb of DEFAULT_PLAYBOOKS) {
    stmt.run(
      pb.id,
      pb.code,
      pb.department,
      pb.name,
      pb.description,
      pb.trigger_type,
      pb.trigger_spec,
      pb.event_topic,
      pb.ai_tier,
      pb.security_level,
      JSON.stringify(pb.channels),
      pb.enabled,
      now
    );
  }
}

function formatPlaybookRow(row) {
  const dept = DEPARTMENT_CATALOG.find((d) => d.id === row.department);
  let channels = [];
  try {
    channels = JSON.parse(row.channels_json || '[]');
  } catch {
    channels = [];
  }
  return {
    id: row.id,
    code: row.code,
    department: row.department,
    departmentLabel: dept?.label || row.department,
    name: row.name,
    description: row.description,
    triggerType: row.trigger_type,
    triggerSpec: row.trigger_spec,
    eventTopic: row.event_topic,
    aiTier: row.ai_tier,
    securityLevel: row.security_level,
    channels,
    enabled: Boolean(row.enabled),
    runCount: Number(row.run_count || 0),
    lastRunAt: row.last_run_at || null,
    lastStatus: row.last_status || 'READY',
    lastSummary: row.last_summary || '',
    tenantId: row.tenant_id || DEFAULT_TENANT_ID,
    isCustom: Boolean(row.is_custom),
    condition: parseConditionJson(row.condition_json),
    promptTemplate: row.prompt_template || '',
    updatedAt: row.updated_at,
  };
}

/** Toàn cảnh Hệ thống Tự động hóa 6 Phòng ban (gồm 12 Playbook lõi + Playbook No-Code của Tenant) */
export function getAutomationOverview(limitRuns = 25, tenantId = null) {
  initAutomationSchema();
  const db = getDb();
  const playbooks = (
    tenantId
      ? db
          .prepare('SELECT * FROM automation_playbooks WHERE is_custom = 0 OR tenant_id = ? ORDER BY is_custom ASC, code ASC')
          .all(tenantId)
      : db.prepare('SELECT * FROM automation_playbooks ORDER BY is_custom ASC, code ASC').all()
  ).map(formatPlaybookRow);

  const runs = db
    .prepare('SELECT * FROM automation_runs ORDER BY created_at DESC LIMIT ?')
    .all(limitRuns)
    .map((r) => ({
      runId: r.run_id,
      playbookId: r.playbook_id,
      playbookCode: r.playbook_code,
      department: r.department,
      triggerSource: r.trigger_source,
      status: r.status,
      durationMs: Number(r.duration_ms || 0),
      aiEngine: r.ai_engine,
      summary: r.summary,
      output: (() => {
        try {
          return JSON.parse(r.output_json || '{}');
        } catch {
          return {};
        }
      })(),
      createdAt: r.created_at,
    }));

  const deptStats = DEPARTMENT_CATALOG.map((d) => {
    const list = playbooks.filter((p) => p.department === d.id);
    return {
      ...d,
      totalPlaybooks: list.length,
      activePlaybooks: list.filter((p) => p.enabled).length,
      totalRuns: list.reduce((acc, p) => acc + p.runCount, 0),
    };
  });

  return {
    ok: true,
    summary: {
      totalPlaybooks: playbooks.length,
      customPlaybooks: playbooks.filter((p) => p.isCustom).length,
      activePlaybooks: playbooks.filter((p) => p.enabled).length,
      secretAirGappedCount: playbooks.filter((p) => p.securityLevel === 'SECRET').length,
      totalRuns: playbooks.reduce((acc, p) => acc + p.runCount, 0),
      departmentsCovered: DEPARTMENT_CATALOG.length,
    },
    departments: deptStats,
    playbooks,
    recentRuns: runs,
    builderMeta: {
      variables: CUSTOM_PLAYBOOK_VARIABLES,
      conditionTypes: CUSTOM_CONDITION_TYPES,
    },
  };
}

/** Tạo Playbook Tự động hóa No-Code mới (Gói 3 — kiểm tra Feature Flag & Quota của Tenant) */
export function createCustomPlaybook(input = {}, { tenantId = DEFAULT_TENANT_ID, skipQuotaCheck = false } = {}) {
  initAutomationSchema();
  const targetTenant = String(input.tenantId || tenantId || DEFAULT_TENANT_ID).trim();

  if (!skipQuotaCheck) {
    const feat = checkTenantFeature(targetTenant, 'custom_playbooks');
    if (!feat.allowed) {
      const err = new Error(feat.message);
      err.statusCode = feat.status || 403;
      throw err;
    }
    const quota = checkAndConsumeQuota(targetTenant, 'custom_playbooks', { consume: false });
    if (!quota.allowed) {
      const err = new Error(quota.message);
      err.statusCode = quota.status || 402;
      throw err;
    }
  }

  const name = String(input.name || '').trim();
  if (name.length < 3) throw new Error('Tên Playbook cần ít nhất 3 ký tự.');
  const department = VALID_CUSTOM_DEPARTMENTS.has(input.department) ? input.department : 'sales';
  const triggerType = ['EVENT', 'SCHEDULE', 'MANUAL'].includes(String(input.triggerType || '').toUpperCase())
    ? String(input.triggerType).toUpperCase()
    : 'EVENT';
  const eventTopic = triggerType === 'EVENT' ? String(input.eventTopic || 'quote.requested').trim() : '';
  const triggerSpec =
    String(input.triggerSpec || '').trim() ||
    (triggerType === 'EVENT'
      ? `Khi sự kiện ${eventTopic} phát sinh`
      : triggerType === 'SCHEDULE'
        ? 'Chạy định kỳ 08:30 hàng ngày'
        : 'Chạy thủ công 1-Click');
  const securityLevel = String(input.securityLevel || 'INTERNAL').toUpperCase() === 'SECRET' ? 'SECRET' : 'INTERNAL';
  const aiTier = ['none', 'fast', 'reasoning'].includes(String(input.aiTier || 'fast')) ? String(input.aiTier || 'fast') : 'fast';
  const channels = Array.isArray(input.channels) && input.channels.length > 0 ? input.channels : ['web_workspace'];
  const condition = parseConditionJson(input.condition);
  const promptTemplate =
    String(input.promptTemplate || '').trim() ||
    `Phân tích nhanh số liệu vận hành tại {{tenant_name}} ngày {{date_vn}}: {{low_stock_count}} SKU sắp hết, {{error_orders}} đơn cần đối soát, doanh thu {{revenue_vnd}}. Đề xuất 3 hành động ngay.`;
  const description = String(input.description || '').trim() || `Luồng No-Code tùy chỉnh (${triggerSpec})`;

  const db = getDb();
  const customCount = Number(db.prepare('SELECT COUNT(*) AS c FROM automation_playbooks WHERE is_custom = 1').get()?.c || 0);
  const code = String(input.code || `C-${customCount + 1}`).trim().toUpperCase().slice(0, 12);
  const id = `pb_custom_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`;
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO automation_playbooks
     (id, code, department, name, description, trigger_type, trigger_spec, event_topic, ai_tier, security_level, channels_json, enabled, tenant_id, is_custom, condition_json, prompt_template, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 1, ?, ?, ?)`
  ).run(
    id,
    code,
    department,
    name,
    description,
    triggerType,
    triggerSpec,
    eventTopic,
    aiTier,
    securityLevel,
    JSON.stringify(channels),
    targetTenant,
    JSON.stringify(condition),
    promptTemplate,
    now
  );

  trackEvent('automation_custom_playbook_created', { playbookId: id, tenantId: targetTenant, department });
  return formatPlaybookRow(db.prepare('SELECT * FROM automation_playbooks WHERE id = ?').get(id));
}

/** Xóa 1 Playbook No-Code tự tạo (bảo vệ 12 Playbook hệ thống lõi không bị xóa nhầm) */
export function deleteCustomPlaybook(playbookId, tenantId = null, isSuperAdmin = false) {
  initAutomationSchema();
  const db = getDb();
  const row = db.prepare('SELECT * FROM automation_playbooks WHERE id = ?').get(String(playbookId || '').trim());
  if (!row) throw new Error(`Không tìm thấy Playbook: ${playbookId}`);
  if (!row.is_custom) {
    throw new Error('Không thể xóa 12 Playbook hệ thống mặc định (chỉ có thể Tắt/Bật hoặc tạo thêm Playbook No-Code).');
  }
  if (!isSuperAdmin && tenantId && row.tenant_id !== tenantId) {
    throw new Error('Từ chối phân quyền: Không thể xóa Playbook thuộc doanh nghiệp khác.');
  }
  db.prepare('DELETE FROM automation_playbooks WHERE id = ?').run(row.id);
  return { deletedId: row.id, code: row.code };
}

/** Cập nhật cấu hình 1 Playbook (bật/tắt, lịch chạy, kênh thông báo) */
export function updatePlaybookConfig(playbookId, patch = {}) {
  initAutomationSchema();
  const db = getDb();
  const row = db.prepare('SELECT * FROM automation_playbooks WHERE id = ?').get(String(playbookId || '').trim());
  if (!row) throw new Error(`Không tìm thấy Playbook: ${playbookId}`);

  const nextEnabled = patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : row.enabled;
  const nextTriggerSpec = patch.triggerSpec ? String(patch.triggerSpec).trim() : row.trigger_spec;
  const nextChannels = Array.isArray(patch.channels) ? JSON.stringify(patch.channels) : row.channels_json;
  const now = new Date().toISOString();

  db.prepare(
    `UPDATE automation_playbooks
     SET enabled = ?, trigger_spec = ?, channels_json = ?, updated_at = ?
     WHERE id = ?`
  ).run(nextEnabled, nextTriggerSpec, nextChannels, now, row.id);

  trackEvent('automation_playbook_updated', { playbookId: row.id, enabled: Boolean(nextEnabled) });
  return formatPlaybookRow(db.prepare('SELECT * FROM automation_playbooks WHERE id = ?').get(row.id));
}

/** Tổng hợp dữ liệu thật từ ERP cho từng Playbook cụ thể */
function computePlaybookFacts(pb, userRole = 'bgd', extraContext = {}) {
  const effectiveRole = userRole;
  const warehouses = listWarehouses();
  const products = listProducts({ userRole: effectiveRole });
  const lowStockAlerts = getLowStockAlerts({ userRole: effectiveRole });
  const totalUnitsOnHand = products
    .filter((p) => p.productType === 'SINGLE')
    .reduce((acc, p) => acc + Number(p.totalOnHand || 0), 0);

  const inv = {
    products,
    lowStockAlerts,
    kpis: {
      totalWarehouses: warehouses.length,
      totalUnitsOnHand,
      lowStockCount: lowStockAlerts.length,
      pendingReturnOrdersCount: 0,
    },
  };
  const ops = {
    customers: listCustomers(),
    salesOrders: listSalesOrders({ userRole: effectiveRole }),
    purchaseOrders: listPurchaseOrders({ userRole: effectiveRole }),
    approvals: listApprovalRequests({ userRole: effectiveRole }),
  };

  const dataset = getActiveDataset();
  const rec = reconcileOrders(dataset.orders);
  const tasks = evaluateTasks(dataset.tasks);
  inv.kpis.pendingReturnOrdersCount = rec.items.filter(
    (o) => o.trang_thai_san === 'RETURNED' && o.kho_da_nhap_hoan !== 'YES'
  ).length;

  let fin = null;
  if (['bgd', 'ke_toan'].includes(effectiveRole)) {
    try {
      fin = getFinanceOverview();
    } catch (err) {
      console.error('[DEBUG][playbook-engine] Lỗi tải getFinanceOverview:', err.message);
      fin = null;
    }
  }

  if (pb.is_custom) {
    if (pb.security_level === 'SECRET' && !['bgd', 'ke_toan'].includes(effectiveRole)) {
      return {
        rbacBlocked: true,
        headline: `RBAC_BLOCKED: Luồng tùy chỉnh MẬT [${pb.code}] chỉ mở cho Ban Giám đốc / Kế toán trưởng.`,
        metrics: { role: effectiveRole },
        actions: ['Đăng nhập bằng tài khoản BGĐ hoặc Kế toán để chạy luồng Air-Gapped này.'],
      };
    }

    const pendingApprovals = (ops.approvals || []).filter((a) => a.status === 'PENDING').length;
    const revenueVnd = (ops.salesOrders || [])
      .filter((o) => o.status === 'FULFILLED')
      .reduce((s, o) => s + Number(o.subtotalVnd || 0), 0);
    const tenant = getTenantById(pb.tenant_id || DEFAULT_TENANT_ID);

    const liveMetrics = {
      lowStockCount: inv.kpis.lowStockCount,
      errorOrders: rec.summary.errorOrders,
      pendingApprovals,
      urgentTasks: tasks.summary.urgentTasks,
      revenueVnd,
      cashBalanceVnd: Number(fin?.kpis?.totalCashBalanceVnd || 0),
    };

    const condEval = evaluateCustomCondition(pb.condition_json, liveMetrics, extraContext);
    if (!condEval.passed) {
      return {
        conditionSkipped: true,
        headline: condEval.reason,
        metrics: liveMetrics,
        actions: ['Điều kiện lọc No-Code không thỏa nên hệ thống không gửi cảnh báo rác.'],
      };
    }

    const renderedPrompt = renderCustomPromptTemplate(pb.prompt_template || pb.description, {
      tenant_name: tenant?.name || 'OmniOps Enterprise',
      date_vn: new Date().toLocaleDateString('vi-VN'),
      low_stock_count: liveMetrics.lowStockCount,
      error_orders: liveMetrics.errorOrders,
      pending_approvals: liveMetrics.pendingApprovals,
      urgent_tasks: liveMetrics.urgentTasks,
      revenue_vnd: `${liveMetrics.revenueVnd.toLocaleString('vi-VN')} đ`,
      cash_balance_vnd: `${liveMetrics.cashBalanceVnd.toLocaleString('vi-VN')} đ`,
    });

    return {
      headline: renderedPrompt,
      metrics: liveMetrics,
      actions: [
        condEval.reason,
        `Dữ liệu thực tế (${tenant?.name || 'OmniOps'}): ${liveMetrics.lowStockCount} SKU dưới định mức · ${liveMetrics.errorOrders} đơn cần đối soát · ${liveMetrics.pendingApprovals} tờ trình chờ duyệt.`,
        `Doanh thu đã xuất giao: ${liveMetrics.revenueVnd.toLocaleString('vi-VN')} đ.`,
      ],
    };
  }

  switch (pb.id) {
    case 'pb_sales_b2b_quote': {
      const topProducts = (inv.products || []).slice(0, 5).map((p) => ({
        sku: p.sku,
        name: p.name,
        available: p.totalAvailable ?? p.totalOnHand ?? 0,
        priceVnd: p.sellPriceVnd,
      }));
      return {
        headline: `Đã đối chiếu tồn kho ${inv.kpis?.totalWarehouses || 2} điểm kho cho ${inv.products?.length || 0} mã sản phẩm sẵn sàng báo giá B2B.`,
        metrics: {
          availableUnits: inv.kpis?.totalUnitsOnHand || 0,
          activeOrders: ops.salesOrders?.length || 0,
          customersCount: ops.customers?.length || 0,
        },
        actions: topProducts.map((p) => `${p.sku}: tồn khả dụng ${p.available} · giá niêm yết ${Number(p.priceVnd || 0).toLocaleString('vi-VN')} đ`),
      };
    }
    case 'pb_sales_lead_sla': {
      const pendingOrders = (ops.salesOrders || []).filter((o) => o.status === 'DRAFT' || o.status === 'CONFIRMED');
      const urgentSalesTasks = tasks.items.filter((t) => t.can_nhac);
      return {
        headline: `Phát hiện ${pendingOrders.length} đơn đang chờ chốt/giao và ${urgentSalesTasks.length} đầu việc cần nhắc gấp.`,
        metrics: { pendingOrders: pendingOrders.length, urgentTasks: urgentSalesTasks.length },
        actions: [
          ...pendingOrders.slice(0, 3).map((o) => `Nhắc Sale theo sát đơn ${o.orderNo} (${o.customerName} — ${o.status})`),
          ...urgentSalesTasks.slice(0, 2).map((t) => `Quá hạn/đến hạn: [${t.phong_ban}] ${t.ten_viec}`),
        ],
      };
    }
    case 'pb_wh_bom_transfer': {
      const combos = (inv.products || []).filter((p) => p.productType === 'COMBO');
      return {
        headline: `Đã kiểm tra ${combos.length} mã Combo BOM và ${inv.lowStockAlerts?.length || 0} SKU dưới định mức tại ${inv.kpis?.totalWarehouses || 2} kho.`,
        metrics: { combosCount: combos.length, lowStockCount: inv.lowStockAlerts?.length || 0 },
        actions: (inv.lowStockAlerts || []).slice(0, 4).map(
          (a) => `Đề xuất điều chuyển/nhập gấp ${a.sku} (${a.name}): còn ${a.sellableAvailable ?? a.available ?? 0}/${a.minStockLevel}`
        ),
      };
    }
    case 'pb_wh_handover_warranty': {
      const delivered = (ops.salesOrders || []).filter((o) => o.status === 'FULFILLED' || o.status === 'CONFIRMED');
      return {
        headline: `Sẵn sàng kích hoạt bảo hành điện tử Zalo ZNS cho ${delivered.length} đơn đã bàn giao & kiểm tra ${inv.kpis?.pendingReturnOrdersCount || 0} đơn hoàn.`,
        metrics: { deliveredOrders: delivered.length, pendingReturns: inv.kpis?.pendingReturnOrdersCount || 0 },
        actions: delivered.slice(0, 3).map((o) => `Chốt biên bản & gửi Zalo Bảo hành cho đơn ${o.orderNo} (${o.customerName})`),
      };
    }
    case 'pb_proc_auto_po': {
      const lowItems = inv.lowStockAlerts || [];
      return {
        headline: `Phát hiện ${lowItems.length} mã SKU dưới định mức tồn tối thiểu — sẵn sàng lập nháp Đơn mua hàng (PO).`,
        metrics: { lowStockSkus: lowItems.length, activePos: ops.purchaseOrders?.length || 0 },
        actions:
          lowItems.length > 0
            ? lowItems.slice(0, 4).map((a) => `Gợi ý đặt mua ${a.sku}: thiếu tối thiểu ${a.suggestedReorderQty || Math.max(5, (a.minStockLevel || 10) - (a.sellableAvailable || 0))} chiếc`)
            : ['Tồn kho toàn bộ Master SKU hiện đang nằm trên ngưỡng an toàn.'],
      };
    }
    case 'pb_proc_vendor_sla': {
      const pendingApprovals = (ops.approvals || []).filter((a) => a.status === 'PENDING');
      return {
        headline: `Đang có ${pendingApprovals.length} tờ trình chờ phê duyệt và ${(ops.purchaseOrders || []).length} đơn mua NCC theo dõi.`,
        metrics: { pendingApprovals: pendingApprovals.length, purchaseOrders: ops.purchaseOrders?.length || 0 },
        actions:
          pendingApprovals.length > 0
            ? pendingApprovals.slice(0, 4).map((a) => `Nhắc cấp duyệt xử lý [${a.requestType}] ${a.title}`)
            : ['Không có tờ trình nào tồn đọng quá hạn 24h.'],
      };
    }
    case 'pb_fin_3way_reconcile': {
      if (!fin) {
        return {
          rbacBlocked: true,
          headline: 'Bị chặn bởi khóa bảo mật MAT-KT-99: chỉ Ban Giám đốc hoặc Kế toán được chạy đối soát tài chính.',
          metrics: { blocked: 1 },
          actions: ['Chuyển sang vai trò Ban Giám đốc (BGĐ) hoặc Kế toán để chạy Playbook tài chính mật.'],
        };
      }
      return {
        headline: `Đối soát 3 chiều ${rec.summary.totalOrders} đơn: phát hiện ${rec.summary.errorOrders} đơn lỗi (lệch ví ${rec.summary.totalDiffVnd.toLocaleString('vi-VN')} đ) — 100% Air-Gapped Local.`,
        metrics: {
          errorOrders: rec.summary.errorOrders,
          totalDiffVnd: rec.summary.totalDiffVnd,
          grossProfitVnd: fin.kpis?.grossProfitVnd || 0,
        },
        actions: rec.items
          .filter((o) => o.can_xu_ly)
          .slice(0, 4)
          .map((o) => `Đơn ${o.order_id} (${o.san}): ${o.ket_luan} — lệch ${o.lech_tien_vi.toLocaleString('vi-VN')} đ`),
      };
    }
    case 'pb_fin_ar_reminder': {
      if (!fin) {
        return {
          rbacBlocked: true,
          headline: 'Bị chặn bởi khóa bảo mật MAT-KT-99: chỉ BGĐ/Kế toán có quyền truy cập công nợ AR/AP.',
          metrics: { blocked: 1 },
          actions: ['Đăng nhập hoặc chuyển vai trò sang Kế toán / BGĐ.'],
        };
      }
      const openAr = (fin.arAp || []).filter((i) => i.ledgerType === 'AR' && i.status !== 'PAID');
      return {
        headline: `Công nợ Phải thu (AR) còn ${(fin.kpis?.openArVnd || 0).toLocaleString('vi-VN')} đ · Phải trả NCC (AP) ${(fin.kpis?.openApVnd || 0).toLocaleString('vi-VN')} đ.`,
        metrics: {
          arOpenVnd: fin.kpis?.openArVnd || 0,
          apOpenVnd: fin.kpis?.openApVnd || 0,
          openArCount: openAr.length,
        },
        actions: openAr.slice(0, 4).map((i) => `Nhắc công nợ ${i.ledgerNo} (${i.counterpartyName}): còn ${Number(i.remainingVnd || 0).toLocaleString('vi-VN')} đ`),
      };
    }
    case 'pb_cs_zalo_journey': {
      const badReviews = (dataset.reviews || []).filter((r) => Number(r.rating) <= 2);
      return {
        headline: `Đang giám sát ${dataset.reviews.length} đánh giá khách hàng (phát hiện ${badReviews.length} phản hồi 1–2 sao cần CSKH gọi lại trong 2h).`,
        metrics: { totalReviews: dataset.reviews.length, urgentNegativeReviews: badReviews.length },
        actions: badReviews.slice(0, 3).map((r) => `[${r.rating}★] ${r.category}: "${String(r.comment || '').slice(0, 80)}"`),
      };
    }
    case 'pb_cs_warranty_ai': {
      return {
        headline: `Trợ lý CSKH & Bảo hành 24/7 sẵn sàng trên ${inv.products?.length || 0} mã sản phẩm (đã khóa cứng ẩn giá vốn).`,
        metrics: { catalogItems: inv.products?.length || 0, kbDocs: dataset.knowledgeBase?.length || 0 },
        actions: ['Sẵn sàng tra cứu tồn kho đa chi nhánh (HN / TP.HCM) & mã bảo hành bằng SĐT khách hàng.'],
      };
    }
    case 'pb_exec_morning_brief': {
      if (!fin) {
        return {
          rbacBlocked: true,
          headline: 'Báo cáo Điều hành Sáng chứa số liệu P&L mật (MAT-KT-99), yêu cầu quyền Ban Giám đốc hoặc Kế toán.',
          metrics: { blocked: 1 },
          actions: ['Chuyển vai trò sang Ban Giám đốc (BGĐ) để xuất bản tin điều hành sáng 08:00.'],
        };
      }
      const pendingApprovals = (ops.approvals || []).filter((a) => a.status === 'PENDING').length;
      return {
        headline: `Bản tin Sáng BGĐ: Tiền mặt ${(fin.kpis?.totalCashBalanceVnd || 0).toLocaleString('vi-VN')} đ · ${inv.kpis?.lowStockCount || 0} SKU sắp hết · ${rec.summary.errorOrders} đơn lệch sổ · ${pendingApprovals} tờ trình chờ duyệt.`,
        metrics: {
          cashBalanceVnd: fin.kpis?.totalCashBalanceVnd || 0,
          lowStockAlerts: inv.kpis?.lowStockCount || 0,
          errorOrders: rec.summary.errorOrders,
          pendingApprovals,
        },
        actions: [
          `Tài chính: Lãi gộp ${(fin.kpis?.grossProfitVnd || 0).toLocaleString('vi-VN')} đ · AR ${(fin.kpis?.openArVnd || 0).toLocaleString('vi-VN')} đ`,
          `Kho vận: Tổng tồn ${inv.kpis?.totalUnitsOnHand || 0} đơn vị · ${inv.kpis?.lowStockCount || 0} mã dưới định mức`,
          `Điều hành: ${tasks.summary.urgentTasks}/${tasks.summary.totalTasks} đầu việc phòng ban cần đôn đốc hôm nay`,
        ],
      };
    }
    default: {
      return {
        headline: `Kho tri thức nội bộ có ${dataset.knowledgeBase?.length || 0} tài liệu SOP/Quy định sẵn sàng tra cứu theo phân quyền [${effectiveRole}].`,
        metrics: { docsCount: dataset.knowledgeBase?.length || 0, contextKeys: Object.keys(extraContext || {}).length },
        actions: (dataset.knowledgeBase || []).slice(0, 4).map((d) => `[${d.doc_id}] ${d.title}`),
      };
    }
  }
}

/** Chạy 1 Playbook cụ thể: kiểm tra Quota Tenant + tính toán định lượng ERP + gọi Local LAN AI nếu online + ghi Audit Job Log */
export async function runPlaybook(
  playbookId,
  { triggerSource = 'MANUAL', userRole = 'bgd', context = {}, tenantId = null, skipQuotaCheck = false } = {}
) {
  initAutomationSchema();
  const db = getDb();
  const pb = db.prepare('SELECT * FROM automation_playbooks WHERE id = ?').get(String(playbookId || '').trim());
  if (!pb) throw new Error(`Không tìm thấy Playbook: ${playbookId}`);

  const effectiveTenantId = String(tenantId || pb.tenant_id || DEFAULT_TENANT_ID);
  if (!skipQuotaCheck) {
    const quota = checkAndConsumeQuota(effectiveTenantId, 'playbook_runs', { consume: true, amount: 1 });
    if (!quota.allowed) {
      const err = new Error(quota.message);
      err.statusCode = quota.status || 402;
      throw err;
    }
  }

  const startedAt = Date.now();
  const runId = `auto_${new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)}_${crypto.randomBytes(2).toString('hex')}`;
  const logger = createJobLogger(runId, {
    mode: `automation:${pb.department}`,
    executionMode: pb.ai_tier,
    userRole,
    prompt: `[${pb.code}] ${pb.name}`,
  });

  logger.updateStatus('RUNNING');
  const facts = computePlaybookFacts(pb, userRole, context);
  let aiSummary = facts.headline;
  let aiEngine = facts.rbacBlocked
    ? 'rbac_guard_blocked'
    : facts.conditionSkipped
      ? 'nocode_condition_guard'
      : 'deterministic_erp_engine';

  // Nếu Playbook cần AI và không bị chặn RBAC / điều kiện -> gọi ưu tiên Local LAN AI nếu đang ONLINE
  if (!facts.rbacBlocked && !facts.conditionSkipped && pb.ai_tier !== 'none') {
    const localOverview = getLocalAiOverview();
    const hasOnlineLan = localOverview.nodes.some((n) => n.enabled && n.lastStatus === 'ONLINE');
    if (hasOnlineLan) {
      const localRes = await callLocalChatCompletion({
        tier: pb.ai_tier === 'reasoning' ? 'reasoning' : 'fast',
        securityLevel: pb.security_level,
        messages: [
          {
            role: 'system',
            content: 'Bạn là Trợ lý Tự động hóa Doanh nghiệp chạy cục bộ trên máy chủ LAN văn phòng. Tóm tắt ngắn gọn 2–3 dòng hành động ưu tiên bằng tiếng Việt từ số liệu thực.',
          },
          {
            role: 'user',
            content: `Playbook [${pb.code}] ${pb.name}\nTóm tắt số liệu: ${facts.headline}\nChi tiết:\n- ${(facts.actions || []).join('\n- ')}`,
          },
        ],
        maxTokens: 280,
        timeoutMs: 12000,
      });

      if (localRes.ok) {
        aiSummary = localRes.content;
        aiEngine = `${localRes.provider}:${localRes.model}`;
        logger.recordLlmCall({
          provider: localRes.provider,
          model: localRes.model,
          fallbackUsed: false,
          latencyMs: localRes.latencyMs,
          estimatedTokens: 350,
          estimatedCostUsd: 0,
        });
      }
    }
  }

  const durationMs = Date.now() - startedAt;
  const status = facts.rbacBlocked ? 'RBAC_BLOCKED' : facts.conditionSkipped ? 'SKIPPED_CONDITION' : 'SUCCESS';
  const configuredChannels = (() => {
    try {
      return JSON.parse(pb.channels_json || '[]');
    } catch {
      return [];
    }
  })();

  // Tự động bắn cảnh báo thật tới các kênh ChatOps (Lark / Slack / Telegram / MS Teams) đã cấu hình LIVE
  const dispatchedAlerts = [];
  if (!facts.rbacBlocked && !facts.conditionSkipped && configuredChannels.length > 0) {
    const chatopsList = configuredChannels.filter((c) =>
      ['lark_webhook', 'slack_webhook', 'telegram_bot', 'msteams_office365'].includes(c)
    );
    if (chatopsList.length > 0) {
      try {
        const { dispatchChatOpsAlert, listConnectors } = await import('../connectors/connector-manager.js');
        const liveSet = new Set(
          listConnectors()
            .filter((c) => c.enabled && c.liveConfigured)
            .map((c) => c.connectorId)
        );
        const liveTargets = chatopsList.filter((ch) => liveSet.has(ch));
        if (liveTargets.length > 0) {
          const alertRes = await dispatchChatOpsAlert({
            channels: liveTargets,
            title: `[OmniOps ${pb.code}] ${pb.name}`,
            message: `${aiSummary}\n\n${(facts.actions || []).slice(0, 4).map((a) => `• ${a}`).join('\n')}`,
            severity: pb.security_level === 'SECRET' ? 'warning' : 'success',
          });
          dispatchedAlerts.push(...(alertRes.deliveries || []));
        }
      } catch (err) {
        console.warn('[DEBUG][playbook-engine] Lỗi bắn ChatOps tự động:', err.message);
      }
    }
  }

  const outputPayload = {
    playbookCode: pb.code,
    department: pb.department,
    securityLevel: pb.security_level,
    headline: facts.headline,
    aiSummary,
    metrics: facts.metrics || {},
    actions: facts.actions || [],
    channelsNotified: configuredChannels,
    dispatchedAlerts,
  };

  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO automation_runs
     (run_id, playbook_id, playbook_code, department, trigger_source, status, duration_ms, ai_engine, summary, output_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    runId,
    pb.id,
    pb.code,
    pb.department,
    triggerSource,
    status,
    durationMs,
    aiEngine,
    aiSummary.slice(0, 500),
    JSON.stringify(outputPayload),
    now
  );

  db.prepare(
    `UPDATE automation_playbooks
     SET run_count = run_count + 1, last_run_at = ?, last_status = ?, last_summary = ?, updated_at = ?
     WHERE id = ?`
  ).run(now, status, aiSummary.slice(0, 260), now, pb.id);

  logger.writeResult({ ok: !facts.rbacBlocked, runId, status, aiEngine, output: outputPayload });
  logger.updateStatus(facts.rbacBlocked ? 'FAILED' : 'SUCCESS', { aiEngine, playbookId: pb.id });
  trackEvent('automation_playbook_run', { playbookId: pb.id, department: pb.department, status, triggerSource });

  return {
    ok: !facts.rbacBlocked,
    runId,
    playbookId: pb.id,
    playbookCode: pb.code,
    department: pb.department,
    status,
    durationMs,
    aiEngine,
    summary: aiSummary,
    output: outputPayload,
    createdAt: now,
  };
}

/** Phát sự kiện vào Event Bus -> Tự động kích hoạt tất cả Playbook đang BẬT lắng nghe topic tương ứng */
export async function emitAutomationEvent(
  eventTopic,
  payload = {},
  { userRole = 'bgd', source = 'EVENT_BUS', tenantId = DEFAULT_TENANT_ID } = {}
) {
  initAutomationSchema();
  const db = getDb();
  const topic = String(eventTopic || '').trim();
  if (!topic) throw new Error('Thiếu tên sự kiện (eventTopic).');

  const matching = db
    .prepare('SELECT id FROM automation_playbooks WHERE enabled = 1 AND event_topic = ? AND (is_custom = 0 OR tenant_id = ?)')
    .all(topic, tenantId);

  const triggeredRuns = [];
  for (const row of matching) {
    try {
      const run = await runPlaybook(row.id, {
        triggerSource: `${source}:${topic}`,
        userRole,
        context: payload,
        tenantId,
      });
      triggeredRuns.push(run);
    } catch (err) {
      console.error(`[DEBUG][event-bus] Lỗi chạy playbook ${row.id} cho sự kiện ${topic}:`, err.message);
    }
  }

  trackEvent('automation_event_emitted', { topic, triggeredCount: triggeredRuns.length, source });
  return {
    ok: true,
    eventTopic: topic,
    matchedPlaybooks: matching.length,
    triggeredRuns,
  };
}
