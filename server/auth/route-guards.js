/**
 * Bộ Middleware & Hàm Bảo vệ Tuyến API Chuẩn Production (OmniOps v5.1 Hardening):
 * 1. requireInternalOnly: khóa chặt /api/internal/* chỉ cho localhost (n8n nội bộ) hoặc đúng x-internal-secret
 * 2. requireRoleAccess: kiểm tra phân quyền JWT từ server (ngăn Sale/Kho/Khách gọi API cấu hình hạ tầng)
 * 3. validateSafeLocalAiUrl: chống SSRF (chặn Cloud Metadata 169.254.169.254 và chặn host ngoài Internet khi Air-Gapped)
 * 4. verifyInboundWebhook: xác thực x-webhook-secret hoặc chữ ký HMAC-SHA256 (timingSafeEqual) cho Inbound Webhook
 */

import crypto from 'node:crypto';
import { isDemoRoleSwitchAllowed } from './sso-service.js';

const LOOPBACK_IPS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1', 'localhost']);

function isPrivateLanHost(hostname) {
  const h = String(hostname || '').toLowerCase().trim();
  if (!h) return false;
  if (h === 'localhost' || h === '::1' || h === '127.0.0.1') return true;
  if (h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.lan')) return true;
  // Tên service nội bộ trong Docker network (không có dấu chấm, vd: ollama, vllm, local-ai)
  if (/^[a-z0-9][a-z0-9-]{1,40}$/.test(h)) return true;

  // Dải IPv4 LAN nội bộ RFC-1918
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  if (a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 127) return true;
  return false;
}

function isBlockedMetadataHost(hostname) {
  const h = String(hostname || '').toLowerCase().trim();
  if (!h) return true;
  if (h === '0.0.0.0' || h === '169.254.169.254' || h.startsWith('169.254.')) return true;
  if (h === 'metadata.google.internal' || h === 'metadata.goog' || h === '100.100.100.200') return true;
  return false;
}

/** Chống SSRF & bảo vệ Air-Gapped cho địa chỉ Cụm Máy chủ AI Nội bộ */
export function validateSafeLocalAiUrl(rawUrl, { airGappedStrict = true } = {}) {
  const clean = String(rawUrl || '').trim();
  let parsed;
  try {
    parsed = new URL(clean);
  } catch {
    throw new Error('Địa chỉ URL máy chủ AI không đúng định dạng.');
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('Chỉ chấp nhận giao thức http:// hoặc https:// cho máy chủ AI nội bộ.');
  }

  const host = parsed.hostname.toLowerCase();
  if (isBlockedMetadataHost(host)) {
    throw new Error('Từ chối bảo mật (SSRF Guard): không cho phép trỏ tới địa chỉ Metadata hệ thống hoặc 0.0.0.0.');
  }

  if (airGappedStrict && !isPrivateLanHost(host)) {
    throw new Error(
      `Chặn bởi Air-Gapped Strict: host "${host}" nằm ngoài mạng LAN văn phòng. Vui lòng dùng IP nội bộ (192.168.x.x / 10.x.x.x / localhost) hoặc tắt chế độ Air-Gapped trước.`
    );
  }

  return clean.replace(/\/+$/, '');
}

/** Chỉ cho phép gọi các route /api/internal/* từ localhost nội bộ (n8n) hoặc kèm x-internal-secret hợp lệ */
export function requireInternalOnly(req, res, next) {
  const secretEnv = String(process.env.INTERNAL_API_SECRET || '').trim();
  const providedSecret = String(req.headers['x-internal-secret'] || '').trim();

  if (secretEnv && providedSecret && providedSecret.length === secretEnv.length) {
    try {
      if (crypto.timingSafeEqual(Buffer.from(providedSecret), Buffer.from(secretEnv))) {
        return next();
      }
    } catch {
      // rơi sang kiểm tra loopback
    }
  }

  const remoteIp = String(req.socket?.remoteAddress || req.ip || '').trim();
  const forwarded = String(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || '').trim();
  const isFromTunnelOrExternal = Boolean(forwarded && !LOOPBACK_IPS.has(forwarded.split(',')[0].trim()));

  if (!isFromTunnelOrExternal && LOOPBACK_IPS.has(remoteIp)) {
    return next();
  }

  return res.status(403).json({
    ok: false,
    message: 'Truy cập bị từ chối: Endpoint nội bộ chỉ dành cho tiến trình cục bộ (n8n) trong mạng LAN.',
  });
}

/** Cưỡng chế kiểm tra vai trò từ JWT đã xác thực trên Server (chống gọi trái phép cấu hình hạ tầng/Playbook) */
export function requireRoleAccess(allowedRoles = ['bgd'], actionLabel = 'thao tác này') {
  const allowedSet = new Set(allowedRoles.map((r) => String(r).toLowerCase()));

  return (req, res, next) => {
    const auth = req.auth;
    if (!auth) {
      return res.status(401).json({
        ok: false,
        message: `Cần xác thực phiên hợp lệ để thực hiện ${actionLabel}.`,
      });
    }

    const demoAllowed = isDemoRoleSwitchAllowed();
    if (!demoAllowed && !auth.isAdmin && auth.tokenType !== 'user_jwt') {
      return res.status(403).json({
        ok: false,
        message: `Chế độ Production yêu cầu đăng nhập tài khoản SSO/Admin để thực hiện ${actionLabel}.`,
      });
    }

    if (auth.isAdmin || allowedSet.has(String(auth.role || '').toLowerCase())) {
      return next();
    }

    return res.status(403).json({
      ok: false,
      rbacBlocked: true,
      message: `Vai trò [${String(auth.role || 'guest').toUpperCase()}] không có quyền thực hiện ${actionLabel}. Yêu cầu quyền: ${Array.from(allowedSet).join(', ').toUpperCase()}.`,
    });
  };
}

/** Chỉ cho phép SuperAdmin (hoặc demo_role bgd khi mở chế độ Demo Switch); chặn tuyệt đối Admin thường & Nhân viên */
export function requireSuperAdminOrDemoBgd(actionLabel = 'cấu hình hạ tầng lõi') {
  return (req, res, next) => {
    const auth = req.auth;
    if (!auth) {
      return res.status(401).json({ ok: false, message: `Cần xác thực SuperAdmin để thực hiện ${actionLabel}.` });
    }
    if (auth.isSuperAdmin || auth.adminLevel === 'superadmin') {
      return next();
    }
    if (isDemoRoleSwitchAllowed() && auth.tokenType === 'demo_role' && auth.role === 'bgd') {
      return next();
    }
    return res.status(403).json({
      ok: false,
      rbacBlocked: true,
      message: `Từ chối phân quyền: Chỉ SuperAdmin mới có quyền thực hiện ${actionLabel} (cấp hiện tại: ${String(auth.adminLevel || 'staff').toUpperCase()}).`,
    });
  };
}

/** Xác thực Inbound Webhook bằng Secret trực tiếp hoặc chữ ký HMAC-SHA256 */
export function verifyInboundWebhook(req, configuredSecret = '') {
  const secret = String(configuredSecret || process.env.WEBHOOK_SIGNING_SECRET || '').trim();
  const strictRequired = String(process.env.REQUIRE_WEBHOOK_SIGNATURE || 'false').toLowerCase() === 'true';

  if (!secret) {
    if (strictRequired) {
      return { ok: false, status: 401, message: 'Server đang bật REQUIRE_WEBHOOK_SIGNATURE nhưng chưa cấu hình WEBHOOK_SIGNING_SECRET.' };
    }
    return { ok: true, verified: false, mode: 'SANDBOX_OPEN' };
  }

  const directHeader = String(req.headers['x-webhook-secret'] || '').trim();
  if (directHeader && directHeader.length === secret.length) {
    try {
      if (crypto.timingSafeEqual(Buffer.from(directHeader), Buffer.from(secret))) {
        return { ok: true, verified: true, mode: 'HEADER_SECRET' };
      }
    } catch {
      // tiếp tục kiểm tra HMAC
    }
  }

  const sigHeader = String(req.headers['x-webhook-signature'] || req.headers['x-hub-signature-256'] || '').trim();
  if (sigHeader) {
    const cleanSig = sigHeader.replace(/^sha256=/i, '');
    const rawPayload = req.rawBody || JSON.stringify(req.body || {});
    const expected = crypto.createHmac('sha256', secret).update(rawPayload).digest('hex');
    if (cleanSig.length === expected.length) {
      try {
        if (crypto.timingSafeEqual(Buffer.from(cleanSig), Buffer.from(expected))) {
          return { ok: true, verified: true, mode: 'HMAC_SHA256' };
        }
      } catch {
        // sai chữ ký
      }
    }
  }

  return {
    ok: false,
    status: 401,
    message: 'Chữ ký Webhook (x-webhook-signature / x-webhook-secret) không hợp lệ hoặc bị thiếu.',
  };
}
