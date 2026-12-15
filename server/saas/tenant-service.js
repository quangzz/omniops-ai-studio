/**
 * Dịch vụ Multi-Tenant, Onboarding Doanh nghiệp 3 Bước & Cưỡng chế Quota/Feature Flags (OmniOps SaaS v6.0).
 * Lưu trữ ACID trên SQLite WAL (`tenants`, `tenant_usage_monthly`) và đồng bộ được sang PostgreSQL.
 */

import crypto from 'node:crypto';
import { getDb } from '../storage/db.js';
import { hashPassword } from '../auth/jwt-utils.js';
import {
  DEFAULT_TENANT_ID,
  INDUSTRY_TEMPLATES,
  SAAS_FEATURE_LABELS,
  SAAS_PLANS,
  getIndustryTemplate,
  getPlanDefinition,
  resolveEffectiveFeatures,
  resolveEffectiveQuotas,
} from './plan-catalog.js';

let initialized = false;

export function currentMonthKey(date = new Date()) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function safeJsonParse(raw, fallback = {}) {
  try {
    return JSON.parse(raw || '{}');
  } catch {
    return fallback;
  }
}

function slugify(input) {
  return String(input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
}

/** Khởi tạo 2 bảng SaaS Multi-Tenant (`tenants`, `tenant_usage_monthly`) + auto-migrate cột `tenant_id` trên `users` */
export function initSaasSchema() {
  if (initialized) return;
  initialized = true;
  const db = getDb();

  db.exec(`
    CREATE TABLE IF NOT EXISTS tenants (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      industry TEXT NOT NULL DEFAULT 'b2b_distribution',
      brand_color TEXT NOT NULL DEFAULT '#4f46e5',
      custom_domain TEXT DEFAULT '',
      plan_id TEXT NOT NULL DEFAULT 'pro',
      status TEXT NOT NULL DEFAULT 'active',
      onboarding_completed INTEGER NOT NULL DEFAULT 1,
      feature_flags_json TEXT NOT NULL DEFAULT '{}',
      quota_overrides_json TEXT NOT NULL DEFAULT '{}',
      created_by TEXT DEFAULT 'system',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tenant_usage_monthly (
      tenant_id TEXT NOT NULL,
      month_key TEXT NOT NULL,
      ai_runs INTEGER NOT NULL DEFAULT 0,
      playbook_runs INTEGER NOT NULL DEFAULT 0,
      webhook_calls INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (tenant_id, month_key)
    );
  `);

  // Auto-migrate cột tenant_id vào bảng users (tương thích ngược 100% DB cũ)
  const userCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!userCols.includes('tenant_id')) {
    db.exec(`ALTER TABLE users ADD COLUMN tenant_id TEXT NOT NULL DEFAULT '${DEFAULT_TENANT_ID}';`);
  }

  const now = new Date().toISOString();
  const upsertTenant = db.prepare(`
    INSERT OR IGNORE INTO tenants
    (id, slug, name, industry, brand_color, custom_domain, plan_id, status, onboarding_completed, feature_flags_json, quota_overrides_json, created_by, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'active', 1, '{}', '{}', 'system', ?, ?)
  `);

  // Seed 2 không gian doanh nghiệp mẫu (1 Enterprise chính + 1 Pro khách hàng B2B)
  upsertTenant.run(
    DEFAULT_TENANT_ID,
    'omniops-hq',
    'OmniOps Enterprise HQ',
    'b2b_distribution',
    '#4f46e5',
    'erp.omniops.vn',
    'enterprise',
    now,
    now
  );
  upsertTenant.run(
    'tenant_minhphat_b2b',
    'minhphat-b2b',
    'Công ty Phân phối Minh Phát',
    'retail_ecom',
    '#0d9488',
    'minhphat.omniops.vn',
    'pro',
    now,
    now
  );

  // Khởi tạo bản ghi tiêu thụ tháng hiện tại cho 2 tenant mặc định
  const month = currentMonthKey();
  const upsertUsage = db.prepare(`
    INSERT OR IGNORE INTO tenant_usage_monthly (tenant_id, month_key, ai_runs, playbook_runs, webhook_calls, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  upsertUsage.run(DEFAULT_TENANT_ID, month, 12, 34, 8, now);
  upsertUsage.run('tenant_minhphat_b2b', month, 5, 19, 4, now);
}

function getMonthlyUsage(db, tenantId, month = currentMonthKey()) {
  const row = db
    .prepare('SELECT ai_runs, playbook_runs, webhook_calls, updated_at FROM tenant_usage_monthly WHERE tenant_id = ? AND month_key = ?')
    .get(tenantId, month);
  return {
    monthKey: month,
    aiRuns: Number(row?.ai_runs || 0),
    playbookRuns: Number(row?.playbook_runs || 0),
    webhookCalls: Number(row?.webhook_calls || 0),
    updatedAt: row?.updated_at || null,
  };
}

function countTenantResources(db, tenantId) {
  const usersCount = Number(
    db.prepare('SELECT COUNT(*) AS c FROM users WHERE COALESCE(tenant_id, ?) = ?').get(DEFAULT_TENANT_ID, tenantId)?.c || 0
  );
  let customPlaybooksCount = 0;
  try {
    const cols = db.prepare('PRAGMA table_info(automation_playbooks)').all().map((c) => c.name);
    if (cols.includes('is_custom') && cols.includes('tenant_id')) {
      customPlaybooksCount = Number(
        db
          .prepare('SELECT COUNT(*) AS c FROM automation_playbooks WHERE is_custom = 1 AND COALESCE(tenant_id, ?) = ?')
          .get(DEFAULT_TENANT_ID, tenantId)?.c || 0
      );
    }
  } catch {
    customPlaybooksCount = 0;
  }
  return { usersCount, customPlaybooksCount };
}

export function formatTenant(row, db = getDb()) {
  if (!row) return null;
  const plan = getPlanDefinition(row.plan_id);
  const featureOverrides = safeJsonParse(row.feature_flags_json, {});
  const quotaOverrides = safeJsonParse(row.quota_overrides_json, {});
  const quotas = resolveEffectiveQuotas(plan.id, quotaOverrides);
  const features = resolveEffectiveFeatures(plan.id, featureOverrides);
  const usage = getMonthlyUsage(db, row.id);
  const resources = countTenantResources(db, row.id);

  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    industry: row.industry,
    industryLabel: getIndustryTemplate(row.industry).label,
    brandColor: row.brand_color || '#4f46e5',
    customDomain: row.custom_domain || '',
    planId: plan.id,
    planName: plan.name,
    monthlyPriceVnd: plan.monthlyPriceVnd,
    status: row.status || 'active',
    onboardingCompleted: Boolean(row.onboarding_completed),
    features,
    featureOverrides,
    quotas,
    quotaOverrides,
    usage: {
      ...usage,
      usersCount: resources.usersCount,
      customPlaybooksCount: resources.customPlaybooksCount,
    },
    createdBy: row.created_by || 'system',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listTenants() {
  initSaasSchema();
  const db = getDb();
  const rows = db.prepare('SELECT * FROM tenants ORDER BY CASE WHEN id = ? THEN 0 ELSE 1 END, created_at ASC').all(DEFAULT_TENANT_ID);
  return rows.map((r) => formatTenant(r, db));
}

export function getTenantById(tenantId = DEFAULT_TENANT_ID) {
  initSaasSchema();
  const db = getDb();
  const id = String(tenantId || DEFAULT_TENANT_ID).trim();
  const row = db.prepare('SELECT * FROM tenants WHERE id = ? OR slug = ?').get(id, id);
  return row ? formatTenant(row, db) : formatTenant(db.prepare('SELECT * FROM tenants WHERE id = ?').get(DEFAULT_TENANT_ID), db);
}

/** Toàn cảnh Cổng SuperAdmin SaaS: MRR/ARR, tổng tiêu thụ toàn sàn, danh sách gói cước & Tenants */
export function getSaasControlPlaneOverview(activeTenantId = DEFAULT_TENANT_ID) {
  initSaasSchema();
  const tenants = listTenants();
  const activeTenant = tenants.find((t) => t.id === activeTenantId) || tenants[0];
  const activeCount = tenants.filter((t) => t.status === 'active').length;
  const mrrVnd = tenants.filter((t) => t.status === 'active').reduce((s, t) => s + t.monthlyPriceVnd, 0);
  const totalAiRunsMonth = tenants.reduce((s, t) => s + t.usage.aiRuns, 0);
  const totalPlaybookRunsMonth = tenants.reduce((s, t) => s + t.usage.playbookRuns, 0);
  const totalUsersAll = tenants.reduce((s, t) => s + t.usage.usersCount, 0);

  return {
    ok: true,
    activeTenant,
    tenants,
    plans: Object.values(SAAS_PLANS),
    featureLabels: SAAS_FEATURE_LABELS,
    industryTemplates: INDUSTRY_TEMPLATES.map((t) => ({
      id: t.id,
      label: t.label,
      summary: t.summary,
      defaultColor: t.defaultColor,
      starterPlaybooksCount: t.starterPlaybooks.length,
    })),
    kpis: {
      totalTenants: tenants.length,
      activeTenants: activeCount,
      mrrVnd,
      arrVnd: mrrVnd * 12,
      totalUsersAll,
      totalAiRunsMonth,
      totalPlaybookRunsMonth,
      monthKey: currentMonthKey(),
    },
    infrastructure: {
      mode: process.env.DATABASE_URL ? 'postgresql_production' : 'sqlite_wal_embedded',
      customDomainConfigured: Boolean(process.env.OMNIOPS_DOMAIN),
      configuredDomain: process.env.OMNIOPS_DOMAIN || 'omniops-ai-studio.vercel.app',
      namedTunnelConfigured: Boolean(process.env.CLOUDFLARE_TUNNEL_TOKEN),
      multiTenantIsolated: true,
      totalEnterpriseTables: 31,
    },
  };
}

/** Onboarding Doanh nghiệp mới 3 bước: tạo Tenant + tài khoản Admin riêng + tự sinh Playbook mẫu theo ngành */
export function onboardNewTenant(input, actor = null, playbookCreator = null) {
  initSaasSchema();
  const db = getDb();
  const name = String(input?.name || '').trim();
  if (name.length < 2) throw new Error('Tên doanh nghiệp phải có ít nhất 2 ký tự.');

  const slug = slugify(input?.slug || name);
  if (slug.length < 2) throw new Error('Mã định danh (slug) doanh nghiệp không hợp lệ.');

  const dup = db.prepare('SELECT id FROM tenants WHERE lower(slug) = lower(?)').get(slug);
  if (dup) throw new Error(`Không gian "${slug}" đã tồn tại. Vui lòng chọn mã khác.`);

  const plan = getPlanDefinition(input?.planId || 'pro');
  const template = getIndustryTemplate(input?.industry || 'b2b_distribution');
  const brandColor = /^#[0-9a-f]{6}$/i.test(String(input?.brandColor || '')) ? input.brandColor : template.defaultColor;
  const customDomain = String(input?.customDomain || '').trim().toLowerCase().slice(0, 120);
  const tenantId = `tenant_${slug.replace(/-/g, '_')}_${crypto.randomBytes(2).toString('hex')}`;
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO tenants
    (id, slug, name, industry, brand_color, custom_domain, plan_id, status, onboarding_completed, feature_flags_json, quota_overrides_json, created_by, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'active', 1, '{}', '{}', ?, ?, ?)
  `).run(tenantId, slug, name, template.id, brandColor, customDomain, plan.id, actor?.email || 'superadmin', now, now);

  db.prepare(`
    INSERT OR IGNORE INTO tenant_usage_monthly (tenant_id, month_key, ai_runs, playbook_runs, webhook_calls, updated_at)
    VALUES (?, ?, 0, 0, 0, ?)
  `).run(tenantId, currentMonthKey(), now);

  // Tùy chọn tạo luôn tài khoản Admin riêng cho doanh nghiệp vừa onboarding
  let createdAdmin = null;
  const adminEmail = String(input?.adminEmail || '').trim().toLowerCase();
  const adminPassword = String(input?.adminPassword || 'Admin@2026');
  if (adminEmail && adminEmail.includes('@')) {
    const emailDup = db.prepare('SELECT id FROM users WHERE lower(email) = lower(?)').get(adminEmail);
    if (!emailDup) {
      const uid = `usr_${crypto.randomBytes(4).toString('hex')}`;
      const adminName = String(input?.adminName || `Admin ${name}`).trim();
      db.prepare(`
        INSERT INTO users
        (id, email, display_name, password_hash, role, is_admin, admin_level, tenant_id, provider, provider_sub, active, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'bgd', 1, 'admin', ?, 'local', NULL, 1, ?, ?)
      `).run(uid, adminEmail, adminName, hashPassword(adminPassword), tenantId, now, now);
      createdAdmin = { id: uid, email: adminEmail, displayName: adminName, adminLevel: 'admin', tenantId };
    }
  }

  // Tự động khởi tạo Playbook mẫu theo ngành nghề đã chọn (trừ mẫu trống blank_clean)
  const seededPlaybooks = [];
  if (typeof playbookCreator === 'function' && template.starterPlaybooks.length > 0) {
    for (const tpl of template.starterPlaybooks) {
      try {
        const pb = playbookCreator({ ...tpl, tenantId }, { skipQuotaCheck: true });
        seededPlaybooks.push(pb);
      } catch (err) {
        console.warn('[DEBUG][tenant-service] Không tạo được playbook mẫu ngành:', err.message);
      }
    }
  }

  return {
    tenant: getTenantById(tenantId),
    createdAdmin,
    seededPlaybooksCount: seededPlaybooks.length,
  };
}

/** Cập nhật gói cước, trạng thái, thương hiệu, Feature Flags hoặc Quota Override của Tenant */
export function updateTenant(tenantId, patch = {}) {
  initSaasSchema();
  const db = getDb();
  const existing = db.prepare('SELECT * FROM tenants WHERE id = ?').get(tenantId);
  if (!existing) throw new Error('Không tìm thấy doanh nghiệp (Tenant).');

  const nextName = patch.name !== undefined ? String(patch.name).trim() || existing.name : existing.name;
  const nextIndustry = patch.industry !== undefined ? getIndustryTemplate(patch.industry).id : existing.industry;
  const nextBrand = /^#[0-9a-f]{6}$/i.test(String(patch.brandColor || '')) ? patch.brandColor : existing.brand_color;
  const nextDomain = patch.customDomain !== undefined ? String(patch.customDomain).trim().toLowerCase() : existing.custom_domain;
  const nextPlan = patch.planId !== undefined ? getPlanDefinition(patch.planId).id : existing.plan_id;
  const nextStatus =
    patch.status && ['active', 'suspended', 'trial'].includes(patch.status)
      ? tenantId === DEFAULT_TENANT_ID && patch.status === 'suspended'
        ? 'active'
        : patch.status
      : existing.status;

  const currentFeatureOv = safeJsonParse(existing.feature_flags_json, {});
  const nextFeatureOv =
    patch.featureOverrides && typeof patch.featureOverrides === 'object'
      ? { ...currentFeatureOv, ...patch.featureOverrides }
      : currentFeatureOv;

  const currentQuotaOv = safeJsonParse(existing.quota_overrides_json, {});
  const nextQuotaOv =
    patch.quotaOverrides && typeof patch.quotaOverrides === 'object'
      ? { ...currentQuotaOv, ...patch.quotaOverrides }
      : currentQuotaOv;

  const now = new Date().toISOString();
  db.prepare(`
    UPDATE tenants
    SET name = ?, industry = ?, brand_color = ?, custom_domain = ?, plan_id = ?, status = ?,
        feature_flags_json = ?, quota_overrides_json = ?, updated_at = ?
    WHERE id = ?
  `).run(
    nextName,
    nextIndustry,
    nextBrand,
    nextDomain,
    nextPlan,
    nextStatus,
    JSON.stringify(nextFeatureOv),
    JSON.stringify(nextQuotaOv),
    now,
    tenantId
  );

  return getTenantById(tenantId);
}

export function deleteTenant(tenantId) {
  initSaasSchema();
  if (tenantId === DEFAULT_TENANT_ID) {
    throw new Error('Không thể xóa Không gian Doanh nghiệp gốc (OmniOps Enterprise HQ).');
  }
  const db = getDb();
  const existing = db.prepare('SELECT id, name FROM tenants WHERE id = ?').get(tenantId);
  if (!existing) throw new Error('Không tìm thấy doanh nghiệp cần xóa.');

  db.prepare('DELETE FROM tenant_usage_monthly WHERE tenant_id = ?').run(tenantId);
  db.prepare('DELETE FROM users WHERE tenant_id = ? AND admin_level != ?').run(tenantId, 'superadmin');
  try {
    db.prepare('DELETE FROM automation_playbooks WHERE tenant_id = ? AND is_custom = 1').run(tenantId);
  } catch {
    // Bỏ qua nếu bảng playbook chưa migrate cột tenant_id
  }
  db.prepare('DELETE FROM tenants WHERE id = ?').run(tenantId);
  return { deletedId: tenantId, deletedName: existing.name };
}

/** Kiểm tra quyền sử dụng 1 Feature Flag theo gói cước / override của Tenant */
export function checkTenantFeature(tenantId, featureKey) {
  const tenant = getTenantById(tenantId);
  if (tenant.status === 'suspended') {
    return {
      allowed: false,
      status: 403,
      code: 'TENANT_SUSPENDED',
      message: `Không gian "${tenant.name}" đang tạm khóa. Vui lòng liên hệ SuperAdmin SaaS.`,
    };
  }
  if (!tenant.features[featureKey]) {
    const label = SAAS_FEATURE_LABELS[featureKey] || featureKey;
    return {
      allowed: false,
      status: 403,
      code: 'FEATURE_LOCKED',
      message: `Gói "${tenant.planName}" của "${tenant.name}" chưa mở tính năng "${label}". Nâng cấp gói hoặc bật Feature Flag tại Cổng SuperAdmin SaaS.`,
    };
  }
  return { allowed: true, tenant };
}

/** Cưỡng chế hạn mức Quota (users / custom_playbooks / ai_runs / playbook_runs / webhook_calls) & cộng bộ đếm tháng */
export function checkAndConsumeQuota(tenantId, metric, { consume = true, amount = 1 } = {}) {
  initSaasSchema();
  const tenant = getTenantById(tenantId);
  if (tenant.status === 'suspended') {
    return {
      allowed: false,
      status: 403,
      code: 'TENANT_SUSPENDED',
      message: `Không gian "${tenant.name}" đang tạm ngưng hoạt động.`,
    };
  }

  const limitMap = {
    users: { current: tenant.usage.usersCount, max: tenant.quotas.maxUsers, label: 'số lượng tài khoản người dùng' },
    custom_playbooks: {
      current: tenant.usage.customPlaybooksCount,
      max: tenant.quotas.maxCustomPlaybooks,
      label: 'số lượng Playbook No-Code tự tạo',
    },
    ai_runs: { current: tenant.usage.aiRuns, max: tenant.quotas.maxAiRunsPerMonth, label: 'lượt chạy Trợ lý AI trong tháng' },
    playbook_runs: {
      current: tenant.usage.playbookRuns,
      max: tenant.quotas.maxPlaybookRunsPerMonth,
      label: 'lượt chạy Playbook tự động trong tháng',
    },
    webhook_calls: {
      current: tenant.usage.webhookCalls,
      max: tenant.quotas.maxPlaybookRunsPerMonth * 2,
      label: 'lượt nhận Webhook trong tháng',
    },
  };

  const spec = limitMap[metric];
  if (!spec) return { allowed: true, tenant };

  if (spec.current + amount > spec.max) {
    return {
      allowed: false,
      status: 402,
      code: 'QUOTA_EXCEEDED',
      message: `Đã chạm hạn mức gói ${tenant.planName} (${spec.current}/${spec.max} ${spec.label}). Vui lòng nâng cấp gói hoặc điều chỉnh Quota Override trong Cổng SuperAdmin SaaS.`,
      current: spec.current,
      max: spec.max,
    };
  }

  if (consume && ['ai_runs', 'playbook_runs', 'webhook_calls'].includes(metric)) {
    const db = getDb();
    const month = currentMonthKey();
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO tenant_usage_monthly (tenant_id, month_key, ai_runs, playbook_runs, webhook_calls, updated_at)
      VALUES (?, ?, 0, 0, 0, ?)
      ON CONFLICT(tenant_id, month_key) DO NOTHING
    `).run(tenant.id, month, now);
    db.prepare(`UPDATE tenant_usage_monthly SET ${metric} = ${metric} + ?, updated_at = ? WHERE tenant_id = ? AND month_key = ?`).run(
      amount,
      now,
      tenant.id,
      month
    );
  }

  return { allowed: true, tenant };
}

/** Express Middleware gắn ngữ cảnh Tenant (`req.tenantId`, `req.tenant`) & cưỡng chế cô lập chéo doanh nghiệp */
export function attachTenantContext(req, _res, next) {
  try {
    initSaasSchema();
    const requestedHeader = String(req.headers['x-omniops-tenant'] || req.query?.tenantId || '').trim();
    const userTenantId = req.auth?.tenantId || DEFAULT_TENANT_ID;

    let effectiveTenantId = DEFAULT_TENANT_ID;
    const isRealUser = req.auth?.tokenType === 'user_jwt';
    if (isRealUser) {
      // SuperAdmin được quyền chuyển đổi giữa mọi Tenant; Admin & Nhân viên khóa cứng vào Tenant của mình
      effectiveTenantId = req.auth.isSuperAdmin && requestedHeader ? requestedHeader : userTenantId;
    } else if (requestedHeader) {
      effectiveTenantId = requestedHeader;
    }

    const tenant = getTenantById(effectiveTenantId);
    req.tenantId = tenant.id;
    req.tenant = tenant;
  } catch (err) {
    console.warn('[DEBUG][tenant-middleware] Fallback default tenant:', err.message);
    req.tenantId = DEFAULT_TENANT_ID;
    req.tenant = null;
  }
  next();
}
