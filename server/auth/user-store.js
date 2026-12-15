/**
 * Quản lý Tài khoản Đa Người dùng & Phân cấp 3 Cấp Quyền (SUPERADMIN > ADMIN > STAFF) trên SQLite WAL:
 * - Tự động migrate thêm cột `admin_level` cho DB đang chạy mà không mất dữ liệu
 * - Seed sẵn đầy đủ tài khoản SuperAdmin, Admin Vận hành và 6 tài khoản Nhân viên các phòng ban OmniOps (@omniops.vn)
 * - Chống leo thang đặc quyền (Anti-Privilege Escalation): Admin thường KHÔNG thể tạo/sửa/khóa/xóa Admin hoặc SuperAdmin
 */

import crypto from 'node:crypto';
import { getDb } from '../storage/db.js';
import { hashPassword, verifyPassword } from './jwt-utils.js';
import { DEFAULT_TENANT_ID } from '../saas/plan-catalog.js';
import { checkAndConsumeQuota, initSaasSchema } from '../saas/tenant-service.js';

export const VALID_ROLES = new Set(['bgd', 'product_growth', 'ke_toan', 'marketing', 'sale', 'kho']);
export const VALID_ADMIN_LEVELS = new Set(['superadmin', 'admin', 'staff']);

let seeded = false;

function normalizeAdminLevel(rawLevel, isAdminFallback = false) {
  const lvl = String(rawLevel || '').trim().toLowerCase();
  if (VALID_ADMIN_LEVELS.has(lvl)) return lvl;
  return isAdminFallback ? 'admin' : 'staff';
}

function mapUserRow(row) {
  if (!row) return null;
  const adminLevel = normalizeAdminLevel(row.admin_level, Boolean(row.is_admin));
  const isSuperAdmin = adminLevel === 'superadmin';
  const isAdmin = isSuperAdmin || adminLevel === 'admin' || Boolean(row.is_admin);
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    adminLevel,
    isSuperAdmin,
    isAdmin,
    tenantId: row.tenant_id || DEFAULT_TENANT_ID,
    provider: row.provider,
    providerSub: row.provider_sub || null,
    active: Boolean(row.active),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Đảm bảo bảng users có cột admin_level và đầy đủ tài khoản SuperAdmin, Admin & Nhân viên phòng ban */
export function ensureUsersSeeded() {
  if (seeded) return;
  seeded = true;
  const db = getDb();

  // 1. Auto-migrate cột admin_level & tenant_id an toàn cho DB hiện có
  const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!cols.includes('admin_level')) {
    db.exec(`ALTER TABLE users ADD COLUMN admin_level TEXT NOT NULL DEFAULT 'staff';`);
    db.exec(`UPDATE users SET admin_level = 'superadmin' WHERE id = 'usr_super_admin' OR lower(email) = 'quangsicmedia@gmail.com';`);
    db.exec(`UPDATE users SET admin_level = 'admin' WHERE is_admin = 1 AND admin_level = 'staff';`);
  }
  if (!cols.includes('tenant_id')) {
    db.exec(`ALTER TABLE users ADD COLUMN tenant_id TEXT NOT NULL DEFAULT '${DEFAULT_TENANT_ID}';`);
  }

  // Đảm bảo tài khoản gốc quangsicmedia@gmail.com luôn có admin_level = 'superadmin'
  db.prepare(
    `UPDATE users SET admin_level = 'superadmin', is_admin = 1, role = 'bgd'
     WHERE lower(email) = 'quangsicmedia@gmail.com'`
  ).run();

  const now = new Date().toISOString();
  const superAdminPass = process.env.ADMIN_DEFAULT_PASSWORD || 'Apero@2026';
  const orgSuperPass = process.env.SUPERADMIN_DEFAULT_PASSWORD || 'SuperAdmin@2026';
  const orgAdminPass = process.env.ADMIN_OPS_PASSWORD || 'Admin@2026';
  const staffPass = process.env.STAFF_DEFAULT_PASSWORD || 'OmniOps@2026';

  const defaultUsers = [
    // === CẤP 1: SUPERADMIN (Toàn quyền hệ thống, AI LAN, Connectors & Quản trị Admin) ===
    {
      id: 'usr_super_admin',
      email: 'quangsicmedia@gmail.com',
      displayName: 'Phạm Phúc Quang (Founder · SuperAdmin)',
      password: superAdminPass,
      role: 'bgd',
      adminLevel: 'superadmin',
      provider: 'local',
    },
    {
      id: 'usr_omni_superadmin',
      email: 'superadmin@omniops.vn',
      displayName: 'Giám đốc Hệ thống (SuperAdmin)',
      password: orgSuperPass,
      role: 'bgd',
      adminLevel: 'superadmin',
      provider: 'local',
    },
    // === CẤP 2: ADMIN (Quản trị vận hành, Playbooks, RAG & quản lý tài khoản Nhân viên) ===
    {
      id: 'usr_omni_admin_ops',
      email: 'admin@omniops.vn',
      displayName: 'Trần Minh Quân (Admin Vận hành)',
      password: orgAdminPass,
      role: 'bgd',
      adminLevel: 'admin',
      provider: 'local',
    },
    {
      id: 'usr_omni_admin_it',
      email: 'admin.ops@omniops.vn',
      displayName: 'Nguyễn Hải Đăng (Admin Điều phối)',
      password: orgAdminPass,
      role: 'product_growth',
      adminLevel: 'admin',
      provider: 'local',
    },
    // === CẤP 3: NHÂN VIÊN 6 PHÒNG BAN CHUẨN SAAS ENTERPRISE (STAFF) ===
    {
      id: 'usr_omni_ketoan',
      email: 'ketoan@omniops.vn',
      displayName: 'Nguyễn Lan Anh (Kế toán trưởng)',
      password: staffPass,
      role: 'ke_toan',
      adminLevel: 'staff',
      provider: 'local',
    },
    {
      id: 'usr_omni_sale_b2b',
      email: 'sale.b2b@omniops.vn',
      displayName: 'Lê Hoàng Nam (Kinh doanh B2B)',
      password: staffPass,
      role: 'sale',
      adminLevel: 'staff',
      provider: 'local',
    },
    {
      id: 'usr_omni_sale_retail',
      email: 'sale.retail@omniops.vn',
      displayName: 'Phạm Thảo Linh (Kinh doanh Đa kênh)',
      password: staffPass,
      role: 'sale',
      adminLevel: 'staff',
      provider: 'local',
    },
    {
      id: 'usr_omni_kho',
      email: 'kho@omniops.vn',
      displayName: 'Vũ Minh Tuấn (Quản lý Tổng kho)',
      password: staffPass,
      role: 'kho',
      adminLevel: 'staff',
      provider: 'local',
    },
    {
      id: 'usr_omni_mkt',
      email: 'marketing@omniops.vn',
      displayName: 'Đỗ Thu Hà (CSKH & Marketing)',
      password: staffPass,
      role: 'marketing',
      adminLevel: 'staff',
      provider: 'local',
    },
    {
      id: 'usr_omni_hcns',
      email: 'hcns@omniops.vn',
      displayName: 'Bùi Ngọc Mai (HCNS & Quản trị SOP)',
      password: staffPass,
      role: 'product_growth',
      adminLevel: 'staff',
      provider: 'local',
    },
    // Giữ tương thích tài khoản test legacy nếu DB mới tinh
    {
      id: 'usr_sale',
      email: 'sale@omniops.local',
      displayName: 'Nhân viên Sale (Demo RBAC)',
      password: staffPass,
      role: 'sale',
      adminLevel: 'staff',
      provider: 'local',
    },
  ];

  const insertStmt = db.prepare(
    `INSERT OR IGNORE INTO users
     (id, email, display_name, password_hash, role, is_admin, admin_level, provider, provider_sub, active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 1, ?, ?)`
  );

  for (const u of defaultUsers) {
    const existingByEmail = db.prepare('SELECT id FROM users WHERE lower(email) = lower(?)').get(u.email);
    if (existingByEmail) continue;
    const isAdminNum = u.adminLevel === 'superadmin' || u.adminLevel === 'admin' ? 1 : 0;
    insertStmt.run(
      u.id,
      u.email,
      u.displayName,
      hashPassword(u.password),
      u.role,
      isAdminNum,
      u.adminLevel,
      u.provider,
      now,
      now
    );
  }
}

export function listUsers(tenantId = null) {
  ensureUsersSeeded();
  const db = getDb();
  const rows = tenantId
    ? db
        .prepare(
          `SELECT * FROM users
           WHERE COALESCE(tenant_id, ?) = ?
           ORDER BY CASE admin_level WHEN 'superadmin' THEN 1 WHEN 'admin' THEN 2 ELSE 3 END ASC, created_at ASC`
        )
        .all(DEFAULT_TENANT_ID, tenantId)
    : db
        .prepare(
          `SELECT * FROM users
           ORDER BY CASE admin_level WHEN 'superadmin' THEN 1 WHEN 'admin' THEN 2 ELSE 3 END ASC, created_at ASC`
        )
        .all();
  return rows.map(mapUserRow);
}

export function findUserByEmail(email) {
  ensureUsersSeeded();
  const db = getDb();
  const row = db.prepare('SELECT * FROM users WHERE lower(email) = lower(?)').get(String(email || '').trim());
  return row ? { ...mapUserRow(row), passwordHash: row.password_hash } : null;
}

export function findUserById(id) {
  ensureUsersSeeded();
  const db = getDb();
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(String(id || ''));
  return mapUserRow(row);
}

/** Xác thực đăng nhập bằng Email + Mật khẩu */
export function authenticateLocalUser(email, password) {
  const user = findUserByEmail(email);
  if (!user || !user.active) return null;
  if (!verifyPassword(password, user.passwordHash)) return null;
  const { passwordHash: _ignored, ...safeUser } = user;
  return safeUser;
}

/** Tự động ánh xạ hoặc tạo người dùng từ Google OAuth2 / Lark SSO */
export function upsertSsoUser({ email, displayName, provider, providerSub, defaultRole = 'sale' }) {
  ensureUsersSeeded();
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('SSO không trả về địa chỉ email hợp lệ.');
  }

  const superAdminWhitelist = String(process.env.SSO_SUPERADMIN_EMAILS || process.env.SSO_ADMIN_EMAILS || 'quangsicmedia@gmail.com')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const db = getDb();
  const existing = db.prepare('SELECT * FROM users WHERE lower(email) = lower(?)').get(cleanEmail);
  const now = new Date().toISOString();

  if (existing) {
    if (!existing.active) throw new Error('Tài khoản của bạn đã bị quản trị viên tạm khóa.');
    const nextLevel = superAdminWhitelist.includes(cleanEmail)
      ? 'superadmin'
      : normalizeAdminLevel(existing.admin_level, Boolean(existing.is_admin));
    const nextAdmin = nextLevel !== 'staff' ? 1 : 0;
    db.prepare(
      `UPDATE users
       SET display_name = ?, provider = ?, provider_sub = ?, is_admin = ?, admin_level = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      displayName || existing.display_name,
      provider,
      providerSub || existing.provider_sub,
      nextAdmin,
      nextLevel,
      now,
      existing.id
    );
    return findUserById(existing.id);
  }

  const adminLevel = superAdminWhitelist.includes(cleanEmail) ? 'superadmin' : 'staff';
  const isAdmin = adminLevel !== 'staff' ? 1 : 0;
  const role = isAdmin ? 'bgd' : VALID_ROLES.has(defaultRole) ? defaultRole : 'sale';
  const id = `usr_${provider}_${crypto.randomBytes(6).toString('hex')}`;

  db.prepare(
    `INSERT INTO users
     (id, email, display_name, password_hash, role, is_admin, admin_level, provider, provider_sub, active, created_at, updated_at)
     VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, 1, ?, ?)`
  ).run(id, cleanEmail, displayName || cleanEmail.split('@')[0], role, isAdmin, adminLevel, provider, providerSub || null, now, now);

  return findUserById(id);
}

/** Tạo tài khoản mới (kiểm soát chống leo thang quyền & cưỡng chế Quota gói cước SaaS của Tenant) */
export function createUser(
  { email, displayName, password, role = 'sale', isAdmin = false, adminLevel, tenantId, provider = 'local' },
  actor = { isSuperAdmin: true }
) {
  ensureUsersSeeded();
  initSaasSchema();
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) throw new Error('Email tài khoản không hợp lệ.');
  if (!VALID_ROLES.has(role)) throw new Error(`Vai trò RBAC không hợp lệ: ${role}`);
  if (findUserByEmail(cleanEmail)) throw new Error(`Email ${cleanEmail} đã tồn tại trong hệ thống.`);
  if (provider === 'local' && String(password || '').length < 6) {
    throw new Error('Mật khẩu tài khoản nội bộ cần tối thiểu 6 ký tự.');
  }

  const targetLevel = normalizeAdminLevel(adminLevel, Boolean(isAdmin));
  if (targetLevel !== 'staff' && !actor?.isSuperAdmin) {
    throw new Error('Từ chối phân quyền: Chỉ SuperAdmin mới có quyền tạo tài khoản cấp Admin hoặc SuperAdmin.');
  }

  const targetTenantId = actor?.isSuperAdmin
    ? String(tenantId || actor?.tenantId || DEFAULT_TENANT_ID).trim()
    : String(actor?.tenantId || DEFAULT_TENANT_ID).trim();

  // Cưỡng chế hạn mức số lượng người dùng theo gói SaaS của doanh nghiệp
  const quotaCheck = checkAndConsumeQuota(targetTenantId, 'users', { consume: false });
  if (!quotaCheck.allowed) {
    const err = new Error(quotaCheck.message);
    err.statusCode = quotaCheck.status || 402;
    throw err;
  }

  const db = getDb();
  const id = `usr_${crypto.randomBytes(6).toString('hex')}`;
  const now = new Date().toISOString();
  const pwHash = password ? hashPassword(password) : null;
  const isAdminNum = targetLevel !== 'staff' ? 1 : 0;

  db.prepare(
    `INSERT INTO users
     (id, email, display_name, password_hash, role, is_admin, admin_level, tenant_id, provider, provider_sub, active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 1, ?, ?)`
  ).run(id, cleanEmail, String(displayName || cleanEmail.split('@')[0]).trim(), pwHash, role, isAdminNum, targetLevel, targetTenantId, provider, now, now);

  return findUserById(id);
}

/** Cập nhật tài khoản (Admin thường chỉ được chỉnh sửa tài khoản Nhân viên STAFF cùng doanh nghiệp) */
export function updateUser(id, patch = {}, actor = { isSuperAdmin: true }) {
  ensureUsersSeeded();
  const existing = findUserById(id);
  if (!existing) throw new Error('Không tìm thấy tài khoản cần cập nhật.');

  if (!actor?.isSuperAdmin && actor?.tenantId && existing.tenantId !== actor.tenantId) {
    throw new Error('Từ chối phân quyền: Không thể chỉnh sửa tài khoản thuộc doanh nghiệp (Tenant) khác.');
  }
  if (existing.adminLevel !== 'staff' && !actor?.isSuperAdmin) {
    throw new Error('Từ chối phân quyền: Admin thường không được phép chỉnh sửa tài khoản Admin hoặc SuperAdmin.');
  }

  const db = getDb();
  const nextRole = patch.role !== undefined ? String(patch.role).toLowerCase() : existing.role;
  if (!VALID_ROLES.has(nextRole)) throw new Error(`Vai trò RBAC không hợp lệ: ${nextRole}`);

  const nextLevel =
    patch.adminLevel !== undefined
      ? normalizeAdminLevel(patch.adminLevel, false)
      : patch.isAdmin !== undefined
        ? patch.isAdmin
          ? existing.adminLevel === 'superadmin'
            ? 'superadmin'
            : 'admin'
          : 'staff'
        : existing.adminLevel;

  if (nextLevel !== existing.adminLevel && !actor?.isSuperAdmin) {
    throw new Error('Từ chối phân quyền: Chỉ SuperAdmin mới được cấp hoặc thu hồi quyền Admin / SuperAdmin.');
  }

  const nextAdmin = nextLevel !== 'staff';
  const nextActive = patch.active !== undefined ? Boolean(patch.active) : existing.active;

  // Bảo vệ tuyệt đối: luôn giữ ít nhất 1 SuperAdmin đang hoạt động
  if (existing.adminLevel === 'superadmin' && (nextLevel !== 'superadmin' || !nextActive)) {
    const activeSuper =
      db.prepare("SELECT COUNT(*) AS c FROM users WHERE admin_level = 'superadmin' AND active = 1").get()?.c || 0;
    if (activeSuper <= 1) {
      throw new Error('Không thể tước quyền hoặc khóa tài khoản SuperAdmin hoạt động cuối cùng.');
    }
  }

  const nextName =
    patch.displayName !== undefined ? String(patch.displayName).trim() || existing.displayName : existing.displayName;
  const now = new Date().toISOString();

  if (patch.password && String(patch.password).length >= 6) {
    db.prepare(
      `UPDATE users SET display_name = ?, role = ?, is_admin = ?, admin_level = ?, active = ?, password_hash = ?, updated_at = ? WHERE id = ?`
    ).run(nextName, nextRole, nextAdmin ? 1 : 0, nextLevel, nextActive ? 1 : 0, hashPassword(patch.password), now, id);
  } else {
    db.prepare(
      `UPDATE users SET display_name = ?, role = ?, is_admin = ?, admin_level = ?, active = ?, updated_at = ? WHERE id = ?`
    ).run(nextName, nextRole, nextAdmin ? 1 : 0, nextLevel, nextActive ? 1 : 0, now, id);
  }

  return findUserById(id);
}

/** Xóa tài khoản (Admin thường chỉ xóa được STAFF; chặn xóa SuperAdmin cuối cùng) */
export function deleteUser(id, actor = { isSuperAdmin: true }) {
  ensureUsersSeeded();
  const existing = findUserById(id);
  if (!existing) throw new Error('Không tìm thấy tài khoản cần xóa.');

  if (!actor?.isSuperAdmin && actor?.tenantId && existing.tenantId !== actor.tenantId) {
    throw new Error('Từ chối phân quyền: Không thể xóa tài khoản thuộc doanh nghiệp (Tenant) khác.');
  }
  if (existing.adminLevel !== 'staff' && !actor?.isSuperAdmin) {
    throw new Error('Từ chối phân quyền: Chỉ SuperAdmin mới có quyền xóa tài khoản cấp Admin hoặc SuperAdmin.');
  }

  const db = getDb();
  if (existing.adminLevel === 'superadmin') {
    const activeSuper =
      db.prepare("SELECT COUNT(*) AS c FROM users WHERE admin_level = 'superadmin' AND active = 1").get()?.c || 0;
    if (activeSuper <= 1) {
      throw new Error('Không thể xóa tài khoản SuperAdmin hoạt động cuối cùng.');
    }
  }
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  return { deletedId: id };
}

/** Thu hồi JWT khi người dùng đăng xuất */
export function revokeTokenJti(jti, expSec) {
  if (!jti) return;
  const db = getDb();
  const nowSec = Math.floor(Date.now() / 1000);
  db.prepare('DELETE FROM revoked_tokens WHERE expires_at < ?').run(nowSec);
  db.prepare('INSERT OR REPLACE INTO revoked_tokens (jti, revoked_at, expires_at) VALUES (?, ?, ?)').run(
    String(jti),
    new Date().toISOString(),
    Number(expSec || nowSec + 43200)
  );
}

export function isTokenRevoked(jti) {
  if (!jti) return false;
  const db = getDb();
  const row = db.prepare('SELECT jti FROM revoked_tokens WHERE jti = ?').get(String(jti));
  return Boolean(row);
}
