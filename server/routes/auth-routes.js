/**
 * Nhóm Route Xác thực SSO (Google OAuth2 / Lark SSO JWT), Local Login & Quản trị Đa Tài Khoản (/api/auth/* & /api/admin/users)
 */

import express from 'express';
import {
  authenticateGoogleIdToken,
  buildGoogleAuthUrl,
  buildLarkAuthUrl,
  exchangeGoogleAuthCode,
  exchangeLarkAuthCode,
  getAuthProvidersInfo,
  isDemoRoleSwitchAllowed,
  issueUserSessionJwt,
  logoutRequestSession,
  requireAdminAuth,
  signRoleToken,
} from '../auth/sso-service.js';
import {
  VALID_ROLES,
  authenticateLocalUser,
  createUser,
  deleteUser,
  listUsers,
  updateUser,
} from '../auth/user-store.js';
import { trackEvent } from '../analytics-store.js';

function getRequestOrigin(req) {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3001').split(',')[0].trim();
  return `${proto}://${host}`;
}

export function createAuthRouter() {
  const router = express.Router();

  /** Danh sách nhà cung cấp đăng nhập hiện hành */
  router.get('/api/auth/providers', (_req, res) => {
    res.json({ ok: true, providers: getAuthProvidersInfo() });
  });

  /** Đăng nhập Local bằng Email + Mật khẩu (băm scrypt trong SQLite WAL) */
  router.post('/api/auth/login', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!email || !password) {
      return res.status(400).json({ ok: false, message: 'Vui lòng nhập đầy đủ Email và Mật khẩu.' });
    }

    const user = authenticateLocalUser(email, password);
    if (!user) {
      return res.status(401).json({ ok: false, message: 'Email hoặc mật khẩu chưa chính xác (hoặc tài khoản đã bị khóa).' });
    }

    const token = issueUserSessionJwt(user);
    trackEvent('auth_login', { provider: 'local', role: user.role, isAdmin: user.isAdmin });
    return res.json({
      ok: true,
      token,
      sessionToken: token,
      adminToken: user.isAdmin ? token : null,
      user,
      message: `Đăng nhập thành công với vai trò ${user.role.toUpperCase()}.`,
    });
  });

  /** Thông tin người dùng hiện đang xác thực qua JWT (gồm 3 cấp SuperAdmin / Admin / Staff) */
  router.get('/api/auth/me', (req, res) => {
    if (!req.auth) {
      return res.json({ ok: true, authenticated: false, user: null });
    }
    const adminLevel = req.auth.adminLevel || (req.auth.isSuperAdmin ? 'superadmin' : req.auth.isAdmin ? 'admin' : 'staff');
    return res.json({
      ok: true,
      authenticated: req.auth.tokenType === 'user_jwt',
      user: {
        id: req.auth.sub,
        email: req.auth.email,
        displayName: req.auth.name,
        role: req.auth.role,
        adminLevel,
        isSuperAdmin: Boolean(req.auth.isSuperAdmin || adminLevel === 'superadmin'),
        isAdmin: Boolean(req.auth.isAdmin || adminLevel !== 'staff'),
        tenantId: req.auth.tenantId || req.tenantId || 'tenant_omniops_hq',
        provider: req.auth.provider,
        tokenType: req.auth.tokenType,
      },
    });
  });

  /** Đăng xuất & thu hồi JTI của JWT hiện tại */
  router.post('/api/auth/logout', (req, res) => {
    logoutRequestSession(req);
    trackEvent('auth_logout', {});
    res.json({ ok: true, message: 'Đã đăng xuất và thu hồi phiên JWT an toàn.' });
  });

  /** Cấp mã phiên chuyển vai trò RBAC (cho phép khi là Admin hoặc đang bật chế độ Demo Role Switch) */
  router.post('/api/auth/session', (req, res) => {
    const requestedRole = String(req.body?.userRole || 'sale').toLowerCase();
    const isAdminUser = Boolean(req.auth?.isAdmin);

    if (!isAdminUser && !isDemoRoleSwitchAllowed()) {
      return res.status(403).json({
        ok: false,
        message: 'Chế độ tự chuyển vai trò Demo đã tắt trong Production. Vui lòng đăng nhập SSO theo đúng tài khoản.',
      });
    }

    const role = VALID_ROLES.has(requestedRole) ? requestedRole : 'sale';
    const sessionToken = signRoleToken(role);
    trackEvent('role_switch', { userRole: role, signed: true });
    return res.json({ ok: true, userRole: role, sessionToken });
  });

  /** Google OAuth2: sinh URL điều hướng đăng nhập */
  router.get('/api/auth/google/url', (req, res) => {
    try {
      const redirectTo = String(req.query.redirectTo || process.env.FRONTEND_URL || 'http://localhost:5173');
      const callbackUrl = process.env.GOOGLE_CALLBACK_URL || `${getRequestOrigin(req)}/api/auth/google/callback`;
      const result = buildGoogleAuthUrl({ callbackUrl, redirectTo });
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  });

  /** Google OAuth2 Callback -> đổi code -> verify RS256 JWKS -> redirect kèm hash token về Frontend */
  router.get('/api/auth/google/callback', async (req, res) => {
    try {
      const { code, state } = req.query;
      const callbackUrl = process.env.GOOGLE_CALLBACK_URL || `${getRequestOrigin(req)}/api/auth/google/callback`;
      const { token, user, redirectTo } = await exchangeGoogleAuthCode({
        code: String(code || ''),
        state: String(state || ''),
        callbackUrl,
      });
      trackEvent('auth_login', { provider: 'google', role: user.role, isAdmin: user.isAdmin });
      const target = `${String(redirectTo).split('#')[0]}#sso_token=${encodeURIComponent(token)}&provider=google`;
      return res.redirect(302, target);
    } catch (err) {
      return res.status(400).send(`Đăng nhập Google SSO thất bại: ${err.message}`);
    }
  });

  /** Xác thực trực tiếp Google ID Token (Google Identity Services) */
  router.post('/api/auth/google/verify', async (req, res) => {
    try {
      const { idToken } = req.body || {};
      const { user, token } = await authenticateGoogleIdToken(idToken);
      trackEvent('auth_login', { provider: 'google_id_token', role: user.role, isAdmin: user.isAdmin });
      res.json({ ok: true, token, sessionToken: token, adminToken: user.isAdmin ? token : null, user });
    } catch (err) {
      res.status(401).json({ ok: false, message: err.message });
    }
  });

  /** Lark / Feishu SSO: sinh URL điều hướng đăng nhập */
  router.get('/api/auth/lark/url', (req, res) => {
    try {
      const redirectTo = String(req.query.redirectTo || process.env.FRONTEND_URL || 'http://localhost:5173');
      const callbackUrl = process.env.LARK_CALLBACK_URL || `${getRequestOrigin(req)}/api/auth/lark/callback`;
      const result = buildLarkAuthUrl({ callbackUrl, redirectTo });
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  });

  /** Lark / Feishu OAuth2 Callback */
  router.get('/api/auth/lark/callback', async (req, res) => {
    try {
      const { code, state } = req.query;
      const { token, user, redirectTo } = await exchangeLarkAuthCode({
        code: String(code || ''),
        state: String(state || ''),
      });
      trackEvent('auth_login', { provider: 'lark', role: user.role, isAdmin: user.isAdmin });
      const target = `${String(redirectTo).split('#')[0]}#sso_token=${encodeURIComponent(token)}&provider=lark`;
      return res.redirect(302, target);
    } catch (err) {
      return res.status(400).send(`Đăng nhập Lark SSO thất bại: ${err.message}`);
    }
  });

  /** Quản trị Đa Tài Khoản (/api/admin/users) — SuperAdmin xem toàn bộ/lọc theo Tenant; Admin chỉ quản lý STAFF cùng Tenant */
  router.get('/api/admin/users', requireAdminAuth, (req, res) => {
    const scopeTenant = req.auth?.isSuperAdmin
      ? String(req.query?.tenantId || '').trim() || null
      : req.auth?.tenantId || req.tenantId || 'tenant_omniops_hq';
    res.json({
      ok: true,
      actorLevel: req.auth?.adminLevel || 'admin',
      actorIsSuperAdmin: Boolean(req.auth?.isSuperAdmin),
      tenantId: scopeTenant,
      users: listUsers(scopeTenant),
    });
  });

  router.post('/api/admin/users', requireAdminAuth, (req, res) => {
    try {
      const payload = { ...(req.body || {}) };
      if (!payload.tenantId && req.tenantId) payload.tenantId = req.tenantId;
      const created = createUser(payload, req.auth);
      trackEvent('admin_create_user', { role: created.role, adminLevel: created.adminLevel, tenantId: created.tenantId, by: req.auth?.email });
      res.status(201).json({
        ok: true,
        user: created,
        message: `Đã tạo tài khoản ${created.email} (${created.adminLevel.toUpperCase()} · ${created.role}) thành công!`,
      });
    } catch (err) {
      const status = err.statusCode || (String(err.message || '').startsWith('Từ chối phân quyền') ? 403 : 400);
      res.status(status).json({ ok: false, message: err.message });
    }
  });

  router.put('/api/admin/users/:id', requireAdminAuth, (req, res) => {
    try {
      const updated = updateUser(req.params.id, req.body || {}, req.auth);
      trackEvent('admin_update_user', { userId: updated.id, role: updated.role, adminLevel: updated.adminLevel, by: req.auth?.email });
      res.json({
        ok: true,
        user: updated,
        message: `Đã cập nhật phân quyền cho ${updated.email} (${updated.adminLevel.toUpperCase()})!`,
      });
    } catch (err) {
      const status = String(err.message || '').startsWith('Từ chối phân quyền') ? 403 : 400;
      res.status(status).json({ ok: false, message: err.message });
    }
  });

  router.delete('/api/admin/users/:id', requireAdminAuth, (req, res) => {
    try {
      const deleted = deleteUser(req.params.id, req.auth);
      trackEvent('admin_delete_user', { userId: deleted.deletedId, by: req.auth?.email });
      res.json({ ok: true, ...deleted, message: 'Đã xóa tài khoản khỏi hệ thống.' });
    } catch (err) {
      const status = String(err.message || '').startsWith('Từ chối phân quyền') ? 403 : 400;
      res.status(status).json({ ok: false, message: err.message });
    }
  });

  return router;
}
