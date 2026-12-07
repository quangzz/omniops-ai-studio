/**
 * Quản lý Tài khoản Đa Người dùng & Phân quyền Admin trong SQLite WAL (`users`, `revoked_tokens`):
 * - Tự động seed tài khoản Super Admin & tài khoản mẫu các phòng ban ở lần khởi chạy đầu tiên
 * - Hỗ trợ đăng nhập Local (Email + Password băm scrypt), Google OAuth2 và Lark SSO
 * - Hỗ trợ CRUD tài khoản từ trang /admin (tạo, phân quyền role, cấp/thu hồi quyền Admin, khóa tài khoản)
 */

import crypto from 'node:crypto';
import { getDb } from '../storage/db.js';
import { hashPassword, verifyPassword } from './jwt-utils.js';

export const VALID_ROLES = new Set(['bgd', 'product_growth', 'ke_toan', 'marketing', 'sale', 'kho']);

let seeded = false;

function mapUserRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    isAdmin: Boolean(row.is_admin),
    provider: row.provider,
    providerSub: row.provider_sub || null,
    active: Boolean(row.active),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Đảm bảo bảng users có sẵn Super Admin và nhóm tài khoản mẫu cho các phòng ban */
export function ensureUsersSeeded() {
  if (seeded) return;
  seeded = true;
  const db = getDb();
  const count = db.prepare('SELECT COUNT(*) AS c FROM users').get()?.c || 0;
  if (count > 0) return;

  const now = new Date().toISOString();
  const adminPassword = process.env.ADMIN_DEFAULT_PASSWORD || 'Apero@2026';
  const defaultUsers = [
    {
      id: 'usr_super_admin',
      email: 'quangsicmedia@gmail.com',
      displayName: 'Phạm Phúc Quang (BGĐ / Admin)',
      password: adminPassword,
      role: 'bgd',
      isAdmin: 1,
      provider: 'local',
    },
    {
      id: 'usr_growth_lead',
      email: 'growth@omniops.local',
      displayName: 'Product & Growth Lead',
      password: process.env.DEMO_USER_PASSWORD || 'OmniOps@2026',
      role: 'product_growth',
      isAdmin: 0,
      provider: 'local',
    },
    {
      id: 'usr_ketoan',
      email: 'ketoan@omniops.local',
      displayName: 'Kế toán trưởng',
      password: process.env.DEMO_USER_PASSWORD || 'OmniOps@2026',
      role: 'ke_toan',
      isAdmin: 0,
      provider: 'local',
    },
    {
      id: 'usr_sale',
      email: 'sale@omniops.local',
      displayName: 'Nhân viên Sale (Demo RBAC)',
      password: process.env.DEMO_USER_PASSWORD || 'OmniOps@2026',
      role: 'sale',
      isAdmin: 0,
      provider: 'local',
    },
    {
      id: 'usr_kho',
      email: 'kho@omniops.local',
      displayName: 'Quản lý Kho Vận hành',
      password: process.env.DEMO_USER_PASSWORD || 'OmniOps@2026',
      role: 'kho',
      isAdmin: 0,
      provider: 'local',
    },
  ];

  const stmt = db.prepare(
    `INSERT OR IGNORE INTO users
     (id, email, display_name, password_hash, role, is_admin, provider, provider_sub, active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 1, ?, ?)`
  );

  for (const u of defaultUsers) {
    stmt.run(u.id, u.email, u.displayName, hashPassword(u.password), u.role, u.isAdmin, u.provider, now, now);
  }
}

export function listUsers() {
  ensureUsersSeeded();
  const db = getDb();
  const rows = db.prepare('SELECT * FROM users ORDER BY is_admin DESC, created_at ASC').all();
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

  const adminWhitelist = String(process.env.SSO_ADMIN_EMAILS || 'quangsicmedia@gmail.com')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const db = getDb();
  const existing = db.prepare('SELECT * FROM users WHERE lower(email) = lower(?)').get(cleanEmail);
  const now = new Date().toISOString();

  if (existing) {
    if (!existing.active) {
      throw new Error('Tài khoản của bạn đã bị quản trị viên tạm khóa.');
    }
    const nextAdmin = existing.is_admin || (adminWhitelist.includes(cleanEmail) ? 1 : 0);
    db.prepare(
      `UPDATE users
       SET display_name = ?, provider = ?, provider_sub = ?, is_admin = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      displayName || existing.display_name,
      provider,
      providerSub || existing.provider_sub,
      nextAdmin,
      now,
      existing.id
    );
    return findUserById(existing.id);
  }

  const isAdmin = adminWhitelist.includes(cleanEmail) ? 1 : 0;
  const role = isAdmin ? 'bgd' : VALID_ROLES.has(defaultRole) ? defaultRole : 'sale';
  const id = `usr_${provider}_${crypto.randomBytes(6).toString('hex')}`;

  db.prepare(
    `INSERT INTO users
     (id, email, display_name, password_hash, role, is_admin, provider, provider_sub, active, created_at, updated_at)
     VALUES (?, ?, ?, NULL, ?, ?, ?, ?, 1, ?, ?)`
  ).run(id, cleanEmail, displayName || cleanEmail.split('@')[0], role, isAdmin, provider, providerSub || null, now, now);

  return findUserById(id);
}

/** Admin tạo tài khoản mới */
export function createUser({ email, displayName, password, role = 'sale', isAdmin = false, provider = 'local' }) {
  ensureUsersSeeded();
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Email tài khoản không hợp lệ.');
  }
  if (!VALID_ROLES.has(role)) {
    throw new Error(`Vai trò RBAC không hợp lệ: ${role}`);
  }
  if (findUserByEmail(cleanEmail)) {
    throw new Error(`Email ${cleanEmail} đã tồn tại trong hệ thống.`);
  }
  if (provider === 'local' && String(password || '').length < 6) {
    throw new Error('Mật khẩu tài khoản nội bộ cần tối thiểu 6 ký tự.');
  }

  const db = getDb();
  const id = `usr_${crypto.randomBytes(6).toString('hex')}`;
  const now = new Date().toISOString();
  const pwHash = password ? hashPassword(password) : null;

  db.prepare(
    `INSERT INTO users
     (id, email, display_name, password_hash, role, is_admin, provider, provider_sub, active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 1, ?, ?)`
  ).run(id, cleanEmail, String(displayName || cleanEmail.split('@')[0]).trim(), pwHash, role, isAdmin ? 1 : 0, provider, now, now);

  return findUserById(id);
}

/** Admin cập nhật vai trò, quyền Admin, mật khẩu hoặc trạng thái hoạt động */
export function updateUser(id, patch = {}) {
  ensureUsersSeeded();
  const existing = findUserById(id);
  if (!existing) throw new Error('Không tìm thấy tài khoản cần cập nhật.');

  const db = getDb();
  const nextRole = patch.role !== undefined ? String(patch.role).toLowerCase() : existing.role;
  if (!VALID_ROLES.has(nextRole)) throw new Error(`Vai trò RBAC không hợp lệ: ${nextRole}`);

  const nextAdmin = patch.isAdmin !== undefined ? Boolean(patch.isAdmin) : existing.isAdmin;
  const nextActive = patch.active !== undefined ? Boolean(patch.active) : existing.active;

  // Bảo vệ: luôn giữ ít nhất 1 tài khoản Admin đang hoạt động
  if (existing.isAdmin && (!nextAdmin || !nextActive)) {
    const activeAdmins = db.prepare('SELECT COUNT(*) AS c FROM users WHERE is_admin = 1 AND active = 1').get()?.c || 0;
    if (activeAdmins <= 1) {
      throw new Error('Không thể tước quyền hoặc khóa tài khoản Admin hoạt động cuối cùng.');
    }
  }

  const nextName = patch.displayName !== undefined ? String(patch.displayName).trim() || existing.displayName : existing.displayName;
  const now = new Date().toISOString();

  if (patch.password && String(patch.password).length >= 6) {
    db.prepare(
      `UPDATE users SET display_name = ?, role = ?, is_admin = ?, active = ?, password_hash = ?, updated_at = ? WHERE id = ?`
    ).run(nextName, nextRole, nextAdmin ? 1 : 0, nextActive ? 1 : 0, hashPassword(patch.password), now, id);
  } else {
    db.prepare(
      `UPDATE users SET display_name = ?, role = ?, is_admin = ?, active = ?, updated_at = ? WHERE id = ?`
    ).run(nextName, nextRole, nextAdmin ? 1 : 0, nextActive ? 1 : 0, now, id);
  }

  return findUserById(id);
}

/** Admin xóa tài khoản (chặn xóa Admin cuối cùng) */
export function deleteUser(id) {
  ensureUsersSeeded();
  const existing = findUserById(id);
  if (!existing) throw new Error('Không tìm thấy tài khoản cần xóa.');

  const db = getDb();
  if (existing.isAdmin) {
    const activeAdmins = db.prepare('SELECT COUNT(*) AS c FROM users WHERE is_admin = 1 AND active = 1').get()?.c || 0;
    if (activeAdmins <= 1) {
      throw new Error('Không thể xóa tài khoản Admin hoạt động cuối cùng.');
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
