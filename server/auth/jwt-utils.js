/**
 * Tiện ích mật mã chuẩn RFC 7519 & OWASP cho hệ thống xác thực OmniOps v3.0:
 * - Ký & xác thực JWT HS256 (chống timing attack bằng crypto.timingSafeEqual)
 * - Xác thực Google OpenID Connect ID Token bằng chữ ký RS256 qua Google JWKS công khai
 * - Băm & đối chiếu mật khẩu bằng scrypt + salt ngẫu nhiên 16 byte
 */

import crypto from 'node:crypto';

const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
let jwksCache = { keys: [], fetchedAt: 0 };

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function base64UrlDecodeToBuffer(str) {
  const norm = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (norm.length % 4)) % 4;
  return Buffer.from(norm + '='.repeat(padLen), 'base64');
}

/** Ký JWT chuẩn HS256 */
export function signJwt(payload, secret, ttlSec = 43200) {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = { alg: 'HS256', typ: 'JWT' };
  const fullPayload = {
    jti: crypto.randomUUID(),
    iat: nowSec,
    exp: nowSec + ttlSec,
    iss: 'omniops-ai-studio',
    ...payload,
  };

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(fullPayload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const signature = base64UrlEncode(crypto.createHmac('sha256', secret).update(signingInput).digest());
  return `${signingInput}.${signature}`;
}

/** Xác thực JWT HS256 và kiểm tra hạn sử dụng exp */
export function verifyJwt(token, secret) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [encodedHeader, encodedPayload, encodedSig] = parts;
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const expectedSig = base64UrlEncode(crypto.createHmac('sha256', secret).update(signingInput).digest());

  const sigBuf = Buffer.from(encodedSig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const header = JSON.parse(base64UrlDecodeToBuffer(encodedHeader).toString('utf8'));
    if (header.alg !== 'HS256') return null;
    const payload = JSON.parse(base64UrlDecodeToBuffer(encodedPayload).toString('utf8'));
    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.exp && Number(payload.exp) < nowSec) return null;
    return payload;
  } catch {
    return null;
  }
}

/** Tải & cache khóa công khai Google JWKS trong 1 giờ để xác thực chữ ký RS256 thật */
async function fetchGoogleJwks(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && jwksCache.keys.length > 0 && now - jwksCache.fetchedAt < 3600_000) {
    return jwksCache.keys;
  }
  const res = await fetch(GOOGLE_JWKS_URL);
  if (!res.ok) {
    throw new Error(`Không thể tải Google JWKS (HTTP ${res.status}).`);
  }
  const data = await res.json();
  jwksCache = { keys: Array.isArray(data.keys) ? data.keys : [], fetchedAt: now };
  return jwksCache.keys;
}

/** Xác thực Google OIDC ID Token bằng RS256 JWKS (kiểm tra chữ ký, iss, aud, exp) */
export async function verifyGoogleIdToken(idToken, expectedClientId) {
  if (!idToken || typeof idToken !== 'string') {
    throw new Error('Thiếu Google ID Token.');
  }
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Google ID Token không đúng định dạng JWT.');
  }

  const [encodedHeader, encodedPayload, encodedSig] = parts;
  const header = JSON.parse(base64UrlDecodeToBuffer(encodedHeader).toString('utf8'));
  const payload = JSON.parse(base64UrlDecodeToBuffer(encodedPayload).toString('utf8'));

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Thuật toán hoặc kid của Google ID Token không hợp lệ.');
  }

  let keys = await fetchGoogleJwks(false);
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    keys = await fetchGoogleJwks(true);
    jwk = keys.find((k) => k.kid === header.kid);
  }
  if (!jwk) {
    throw new Error('Không tìm thấy khóa công khai Google phù hợp với kid của token.');
  }

  const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${encodedHeader}.${encodedPayload}`);
  verifier.end();

  const isSignatureValid = verifier.verify(publicKey, base64UrlDecodeToBuffer(encodedSig));
  if (!isSignatureValid) {
    throw new Error('Chữ ký RS256 của Google ID Token không hợp lệ.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.exp || Number(payload.exp) < nowSec) {
    throw new Error('Google ID Token đã hết hạn.');
  }
  if (!['https://accounts.google.com', 'accounts.google.com'].includes(payload.iss)) {
    throw new Error('Issuer của Google ID Token không hợp lệ.');
  }
  if (expectedClientId && payload.aud !== expectedClientId) {
    throw new Error('Audience (aud) của Google ID Token không khớp GOOGLE_CLIENT_ID.');
  }
  if (!payload.email) {
    throw new Error('Google ID Token không chứa thông tin email.');
  }

  return {
    sub: String(payload.sub || ''),
    email: String(payload.email).toLowerCase(),
    emailVerified: Boolean(payload.email_verified),
    name: String(payload.name || payload.email.split('@')[0]),
    picture: payload.picture || '',
  };
}

/** Băm mật khẩu bằng scrypt + salt ngẫu nhiên 16 byte */
export function hashPassword(plainPassword) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(plainPassword), salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

/** Kiểm tra mật khẩu bằng timingSafeEqual */
export function verifyPassword(plainPassword, storedHash) {
  if (!storedHash || !String(storedHash).startsWith('scrypt$')) return false;
  const [, salt, hexHash] = String(storedHash).split('$');
  if (!salt || !hexHash) return false;
  const candidate = crypto.scryptSync(String(plainPassword), salt, 64);
  const expected = Buffer.from(hexHash, 'hex');
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}
