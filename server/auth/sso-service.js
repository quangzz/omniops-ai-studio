/**
 * Dịch vụ Xác thực SSO (Google OAuth2 / Lark SSO JWT) & Express Auth Middleware:
 * - Cấp & xác thực OmniOps JWT chuẩn HS256 ở tầng Express Middleware (không tin vào body từ client)
 * - Hỗ trợ Google OAuth2 (Authorization Code + RS256 JWKS Verify) và Lark Open Platform SSO
 * - Duy trì tương thích ngược 100% với Legacy Admin PIN & Demo Role Switcher (tắt được qua biến môi trường khi lên Production)
 */

import crypto from 'node:crypto';
import { signJwt, verifyGoogleIdToken, verifyJwt } from './jwt-utils.js';
import {
  VALID_ROLES,
  ensureUsersSeeded,
  findUserById,
  isTokenRevoked,
  revokeTokenJti,
  upsertSsoUser,
} from './user-store.js';

const AUTH_JWT_SECRET =
  process.env.AUTH_JWT_SECRET || process.env.SESSION_HMAC_SECRET || crypto.randomBytes(24).toString('hex');
const ADMIN_PIN = process.env.ADMIN_PIN || 'apero2026';
const JWT_TTL_SEC = Number(process.env.AUTH_JWT_TTL_SEC || 43200); // 12 giờ

export function isDemoRoleSwitchAllowed() {
  return String(process.env.ALLOW_DEMO_ROLE_SWITCH ?? 'true').toLowerCase() !== 'false';
}

export function isLegacyPinAllowed() {
  return String(process.env.ALLOW_LEGACY_ADMIN_PIN ?? 'true').toLowerCase() !== 'false';
}

/** Cấp JWT chuẩn cho tài khoản đã xác thực (SSO / Email+Password) kèm 3 cấp phân quyền SuperAdmin/Admin/Staff */
export function issueUserSessionJwt(user) {
  const adminLevel = user.adminLevel || (user.isSuperAdmin ? 'superadmin' : user.isAdmin ? 'admin' : 'staff');
  const isSuperAdmin = adminLevel === 'superadmin';
  const isAdmin = isSuperAdmin || adminLevel === 'admin' || Boolean(user.isAdmin);
  return signJwt(
    {
      sub: user.id,
      email: user.email,
      name: user.displayName,
      role: user.role,
      adminLevel,
      isSuperAdmin,
      isAdmin,
      tenantId: user.tenantId || 'tenant_omniops_hq',
      provider: user.provider || 'local',
      tokenType: 'user_jwt',
    },
    AUTH_JWT_SECRET,
    JWT_TTL_SEC
  );
}

/** Ký mã phiên vai trò RBAC (dùng JWT HS256 có tokenType='demo_role' — tương thích mọi header x-omniops-session) */
export function signRoleToken(role) {
  const safeRole = VALID_ROLES.has(role) ? role : 'sale';
  return signJwt(
    {
      sub: `demo_${safeRole}`,
      email: `${safeRole}@demo.omniops`,
      name: `Demo Role (${safeRole})`,
      role: safeRole,
      adminLevel: 'staff',
      isSuperAdmin: false,
      isAdmin: false,
      provider: 'demo_role',
      tokenType: 'demo_role',
    },
    AUTH_JWT_SECRET,
    JWT_TTL_SEC
  );
}

/** Ký legacy Admin PIN token (cấp quyền SuperAdmin cho chủ hệ thống mở khóa nhanh) */
export function signLegacyAdminToken() {
  return signJwt(
    {
      sub: 'pin_admin',
      email: 'pin-admin@omniops.local',
      name: 'PIN SuperAdmin',
      role: 'bgd',
      adminLevel: 'superadmin',
      isSuperAdmin: true,
      isAdmin: true,
      provider: 'pin_legacy',
      tokenType: 'admin_pin',
    },
    AUTH_JWT_SECRET,
    JWT_TTL_SEC
  );
}

/** Xác thực mật mã PIN legacy */
export function verifyAdminPin(pin) {
  if (!isLegacyPinAllowed()) return false;
  const a = Buffer.from(String(pin || '').trim());
  const b = Buffer.from(String(ADMIN_PIN));
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/** Giải mã & kiểm tra chữ ký token từ Bearer / x-omniops-session / x-omniops-admin */
export function verifySessionToken(rawToken) {
  if (!rawToken || typeof rawToken !== 'string') return null;
  const cleaned = rawToken.replace(/^Bearer\s+/i, '').trim();
  if (!cleaned) return null;

  const payload = verifyJwt(cleaned, AUTH_JWT_SECRET);
  if (!payload) return null;
  if (payload.jti && isTokenRevoked(payload.jti)) return null;
  if (!VALID_ROLES.has(String(payload.role || ''))) return null;

  // Nếu là tài khoản thật trong DB, kiểm tra trạng thái active & cấp quyền mới nhất
  if (payload.tokenType === 'user_jwt' && payload.sub) {
    const liveUser = findUserById(payload.sub);
    if (!liveUser || !liveUser.active) return null;
    return {
      ...payload,
      role: liveUser.role,
      adminLevel: liveUser.adminLevel,
      isSuperAdmin: liveUser.isSuperAdmin,
      isAdmin: liveUser.isAdmin,
      tenantId: liveUser.tenantId || 'tenant_omniops_hq',
      name: liveUser.displayName,
      email: liveUser.email,
      provider: liveUser.provider,
      verifiedBy: 'JWT_USER_ACCOUNT',
    };
  }

  return {
    ...payload,
    adminLevel: payload.adminLevel || (payload.isSuperAdmin ? 'superadmin' : payload.isAdmin ? 'admin' : 'staff'),
    isSuperAdmin: Boolean(payload.isSuperAdmin || payload.adminLevel === 'superadmin'),
    verifiedBy: payload.tokenType === 'admin_pin' ? 'JWT_ADMIN_PIN' : 'JWT_DEMO_ROLE',
  };
}

/** Express Middleware gắn thông tin người dùng đã xác thực vào req.auth */
export function attachAuthContext(req, _res, next) {
  ensureUsersSeeded();
  const bearer = req.headers.authorization;
  const sessionHeader = req.headers['x-omniops-session'];
  const adminHeader = req.headers['x-omniops-admin'];

  // Ưu tiên Bearer JWT tài khoản thật -> x-omniops-session -> x-omniops-admin
  const verified =
    verifySessionToken(bearer) || verifySessionToken(sessionHeader) || verifySessionToken(adminHeader) || null;

  req.auth = verified;
  next();
}

/** Express Middleware bảo vệ các endpoint quản trị /api/admin/* (chấp nhận SuperAdmin & Admin vận hành) */
export function requireAdminAuth(req, res, next) {
  const candidates = [req.headers.authorization, req.headers['x-omniops-admin'], req.headers['x-omniops-session']];
  for (const token of candidates) {
    const verified = verifySessionToken(token);
    if (verified && verified.isAdmin) {
      req.auth = verified;
      return next();
    }
  }
  return res.status(401).json({
    ok: false,
    message: 'Cần đăng nhập tài khoản Quản trị (SuperAdmin / Admin) hoặc mở khóa Admin PIN để thực hiện thao tác này.',
  });
}

/** Express Middleware tối cao chỉ dành cho SUPERADMIN (chặn Admin thường 403 Forbidden) */
export function requireSuperAdminAuth(req, res, next) {
  const candidates = [req.headers.authorization, req.headers['x-omniops-admin'], req.headers['x-omniops-session']];
  let foundLowerAdmin = false;
  for (const token of candidates) {
    const verified = verifySessionToken(token);
    if (verified && (verified.isSuperAdmin || verified.adminLevel === 'superadmin')) {
      req.auth = verified;
      return next();
    }
    if (verified && verified.isAdmin) {
      foundLowerAdmin = true;
    }
  }
  if (foundLowerAdmin) {
    return res.status(403).json({
      ok: false,
      rbacBlocked: true,
      message: 'Từ chối phân quyền: Thao tác hạ tầng/bảo mật tối cao này chỉ dành cho SuperAdmin (tài khoản Admin thường không có quyền).',
    });
  }
  return res.status(401).json({
    ok: false,
    message: 'Cần đăng nhập tài khoản SuperAdmin để thực hiện thao tác này.',
  });
}

/** Thu hồi token hiện tại khi người dùng Logout */
export function logoutRequestSession(req) {
  const candidates = [req.headers.authorization, req.headers['x-omniops-session'], req.headers['x-omniops-admin']];
  for (const raw of candidates) {
    const verified = verifySessionToken(raw);
    if (verified?.jti) {
      revokeTokenJti(verified.jti, verified.exp);
    }
  }
}

/** Trả trạng thái cấu hình các nhà cung cấp SSO cho Frontend */
export function getAuthProvidersInfo() {
  const googleClientId = String(process.env.GOOGLE_CLIENT_ID || '').trim();
  const googleClientSecret = String(process.env.GOOGLE_CLIENT_SECRET || '').trim();
  const larkAppId = String(process.env.LARK_APP_ID || '').trim();
  const larkAppSecret = String(process.env.LARK_APP_SECRET || '').trim();

  return {
    google: {
      enabled: Boolean(googleClientId),
      oauthCodeReady: Boolean(googleClientId && googleClientSecret),
      clientId: googleClientId || null,
    },
    lark: {
      enabled: Boolean(larkAppId && larkAppSecret),
      appId: larkAppId || null,
    },
    localPassword: true,
    legacyPinEnabled: isLegacyPinAllowed(),
    demoRoleSwitcherEnabled: isDemoRoleSwitchAllowed(),
  };
}

/** Sinh state chống CSRF ký HMAC cho luồng OAuth2 redirect */
function createOAuthState(provider, redirectTo = '/') {
  return signJwt({ provider, redirectTo, tokenType: 'oauth_state' }, AUTH_JWT_SECRET, 600);
}

function verifyOAuthState(stateToken, expectedProvider) {
  const payload = verifyJwt(stateToken, AUTH_JWT_SECRET);
  if (!payload || payload.tokenType !== 'oauth_state' || payload.provider !== expectedProvider) {
    throw new Error('Tham số OAuth state không hợp lệ hoặc đã hết hạn.');
  }
  return payload;
}

/** Tạo URL đăng nhập Google OAuth2 Authorization Code */
export function buildGoogleAuthUrl({ callbackUrl, redirectTo = '/' }) {
  const clientId = String(process.env.GOOGLE_CLIENT_ID || '').trim();
  if (!clientId) {
    throw new Error('Chưa cấu hình GOOGLE_CLIENT_ID trong server/.env.');
  }
  const state = createOAuthState('google', redirectTo);
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: callbackUrl,
    response_type: 'code',
    scope: 'openid email profile',
    access_type: 'online',
    prompt: 'select_account',
    state,
  });
  return { url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`, state };
}

/** Đổi Authorization Code từ Google sang ID Token -> verify RS256 JWKS -> cấp OmniOps JWT */
export async function exchangeGoogleAuthCode({ code, state, callbackUrl }) {
  const statePayload = verifyOAuthState(state, 'google');
  const clientId = String(process.env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = String(process.env.GOOGLE_CLIENT_SECRET || '').trim();
  if (!clientId || !clientSecret) {
    throw new Error('Thiếu GOOGLE_CLIENT_ID hoặc GOOGLE_CLIENT_SECRET trong server/.env.');
  }

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code: String(code || ''),
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: callbackUrl,
      grant_type: 'authorization_code',
    }),
  });
  const tokenData = await tokenRes.json();
  if (!tokenRes.ok || !tokenData.id_token) {
    throw new Error(tokenData.error_description || 'Không đổi được mã Google OAuth2 sang ID Token.');
  }

  const profile = await verifyGoogleIdToken(tokenData.id_token, clientId);
  const user = upsertSsoUser({
    email: profile.email,
    displayName: profile.name,
    provider: 'google',
    providerSub: profile.sub,
  });
  return { user, token: issueUserSessionJwt(user), redirectTo: statePayload.redirectTo || '/' };
}

/** Xác thực trực tiếp Google ID Token gửi từ Google Identity Services (GIS) trên Frontend */
export async function authenticateGoogleIdToken(idToken) {
  const clientId = String(process.env.GOOGLE_CLIENT_ID || '').trim();
  const profile = await verifyGoogleIdToken(idToken, clientId || undefined);
  const user = upsertSsoUser({
    email: profile.email,
    displayName: profile.name,
    provider: 'google',
    providerSub: profile.sub,
  });
  return { user, token: issueUserSessionJwt(user) };
}

/** Tạo URL đăng nhập Lark / Feishu OAuth2 */
export function buildLarkAuthUrl({ callbackUrl, redirectTo = '/' }) {
  const appId = String(process.env.LARK_APP_ID || '').trim();
  if (!appId) {
    throw new Error('Chưa cấu hình LARK_APP_ID trong server/.env.');
  }
  const state = createOAuthState('lark', redirectTo);
  const baseDomain = process.env.LARK_BASE_URL || 'https://open.larksuite.com';
  const params = new URLSearchParams({
    app_id: appId,
    redirect_uri: callbackUrl,
    state,
  });
  return { url: `${baseDomain}/open-apis/authen/v1/authorize?${params.toString()}`, state };
}

/** Đổi Lark OAuth Code -> app_access_token -> user_access_token -> user_info -> cấp OmniOps JWT */
export async function exchangeLarkAuthCode({ code, state }) {
  const statePayload = verifyOAuthState(state, 'lark');
  const appId = String(process.env.LARK_APP_ID || '').trim();
  const appSecret = String(process.env.LARK_APP_SECRET || '').trim();
  const baseDomain = process.env.LARK_BASE_URL || 'https://open.larksuite.com';
  if (!appId || !appSecret) {
    throw new Error('Thiếu LARK_APP_ID hoặc LARK_APP_SECRET trong server/.env.');
  }

  // Bước 1: Lấy app_access_token nội bộ
  const appTokRes = await fetch(`${baseDomain}/open-apis/auth/v3/app_access_token/internal`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ app_id: appId, app_secret: appSecret }),
  });
  const appTokData = await appTokRes.json();
  if (!appTokRes.ok || !appTokData.app_access_token) {
    throw new Error(appTokData.msg || 'Không lấy được Lark app_access_token.');
  }

  // Bước 2: Đổi authorization code sang user_access_token
  const oidcRes = await fetch(`${baseDomain}/open-apis/authen/v1/oidc/access_token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${appTokData.app_access_token}`,
    },
    body: JSON.stringify({ grant_type: 'authorization_code', code: String(code || '') }),
  });
  const oidcData = await oidcRes.json();
  const userAccessToken = oidcData?.data?.access_token;
  if (!oidcRes.ok || !userAccessToken) {
    throw new Error(oidcData.msg || 'Không đổi được Lark authorization code.');
  }

  // Bước 3: Lấy thông tin hồ sơ nhân viên từ Lark
  const infoRes = await fetch(`${baseDomain}/open-apis/authen/v1/user_info`, {
    headers: { Authorization: `Bearer ${userAccessToken}` },
  });
  const infoData = await infoRes.json();
  const profile = infoData?.data || {};
  const email = profile.email || profile.enterprise_email || `${profile.open_id || 'lark'}@lark.local`;

  const user = upsertSsoUser({
    email,
    displayName: profile.name || profile.en_name || email,
    provider: 'lark',
    providerSub: profile.open_id || profile.union_id || '',
  });

  return { user, token: issueUserSessionJwt(user), redirectTo: statePayload.redirectTo || '/' };
}
