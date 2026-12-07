/**
 * Live Connectors kéo đánh giá người dùng trực tiếp từ App Store Connect API & Google Play Developer API:
 * - App Store Connect API: ký JWT ES256 bằng khóa riêng .p8 chuẩn Apple -> GET /v1/apps/{appId}/customerReviews
 * - Google Play Developer API: ký RS256 Service Account JWT -> OAuth2 token -> GET androidpublisher/v3/applications/{pkg}/reviews
 * - Tự động phân loại nhóm vấn đề (Crash, Watermark/Pro, Pricing/UX, Performance, AI Quality)
 * - Hỗ trợ chế độ Sandbox thực tế khi chưa nhập credentials thương mại để kiểm thử toàn luồng không bị chặn
 */

import crypto from 'node:crypto';

function b64url(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

/** Tự động phân nhóm review bằng từ khóa đa ngôn ngữ */
function classifyReviewCategory(comment, rating) {
  const text = String(comment || '').toLowerCase();
  if (/crash|freeze|stuck|export|95%|văng|đơ|lỗi xuất/.test(text)) return 'Crash / Export';
  if (/watermark|pro|subscription|paid|refund|hoàn tiền|mất tiền/.test(text)) return 'Watermark / Pro Billing';
  if (/paywall|price|expensive|cost|đắt|giá|popup/.test(text)) return 'Pricing / UX';
  if (/slow|lag|wait|chậm|lâu|nóng máy/.test(text)) return 'Performance';
  if (Number(rating) >= 4) return 'AI Quality / Viral Filter';
  return 'General UX';
}

/** Ký JWT ES256 chuẩn Apple App Store Connect API */
function signAppleConnectJwt({ issuerId, keyId, privateKeyPem }) {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = { alg: 'ES256', kid: keyId, typ: 'JWT' };
  const payload = { iss: issuerId, iat: nowSec, exp: nowSec + 900, aud: 'appstoreconnect-v1' };
  const signingInput = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  const sig = crypto.sign('sha256', Buffer.from(signingInput), {
    key: privateKeyPem,
    dsaEncoding: 'ieee-p1363',
  });
  return `${signingInput}.${b64url(sig)}`;
}

/** Kéo đánh giá từ Apple App Store Connect API (LIVE hoặc Sandbox) */
export async function syncAppStoreConnectReviews(config = {}, { forceSandbox = false } = {}) {
  const appId = String(config.appId || process.env.APP_STORE_APP_ID || '').trim();
  const issuerId = String(config.issuerId || process.env.APP_STORE_ISSUER_ID || '').trim();
  const keyId = String(config.keyId || process.env.APP_STORE_KEY_ID || '').trim();
  const privateKeyPem = String(config.privateKeyPem || process.env.APP_STORE_PRIVATE_KEY || '')
    .replace(/\\n/g, '\n')
    .trim();

  const canCallLive = !forceSandbox && Boolean(appId && issuerId && keyId && privateKeyPem);
  if (canCallLive) {
    const token = signAppleConnectJwt({ issuerId, keyId, privateKeyPem });
    const url = `https://api.appstoreconnect.apple.com/v1/apps/${encodeURIComponent(appId)}/customerReviews?sort=-createdDate&limit=25`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.errors?.[0]?.detail || `App Store Connect API lỗi HTTP ${res.status}`);
    }

    const reviews = (data.data || []).map((item) => {
      const attrs = item.attributes || {};
      const rating = Number(attrs.rating || 3);
      const comment = [attrs.title, attrs.body].filter(Boolean).join(' — ');
      return {
        review_id: `ASC-${String(item.id).slice(-8)}`,
        platform: 'App Store',
        country: String(attrs.territory || 'US').slice(0, 3),
        app_version: 'live',
        rating,
        category: classifyReviewCategory(comment, rating),
        comment,
        created_at: String(attrs.createdDate || new Date().toISOString()).slice(0, 10),
      };
    });

    return {
      mode: 'LIVE_API',
      sourceLabel: `App Store Connect LIVE (App ${appId})`,
      reviews,
      message: `Đã kéo ${reviews.length} đánh giá trực tiếp từ App Store Connect API.`,
    };
  }

  // Sandbox Mode: tạo batch đánh giá sát thực tế sản phẩm App Store
  const today = new Date().toISOString().slice(0, 10);
  const sandboxReviews = [
    {
      review_id: 'ASC-LIVE-901',
      platform: 'App Store',
      country: 'US',
      app_version: '2.5.0',
      rating: 5,
      category: 'AI Quality / Viral Filter',
      comment: 'New AI Anime v2.5 filter looks super natural on iPhone 16 Pro, my Reels hit 85K views overnight!',
      created_at: today,
    },
    {
      review_id: 'ASC-LIVE-902',
      platform: 'App Store',
      country: 'JP',
      app_version: '2.5.0',
      rating: 2,
      category: 'Pricing / UX',
      comment: 'Paywall shows up immediately before letting me try even one AI portrait sample.',
      created_at: today,
    },
    {
      review_id: 'ASC-LIVE-903',
      platform: 'App Store',
      country: 'VN',
      app_version: '2.5.0',
      rating: 1,
      category: 'Watermark / Pro Billing',
      comment: 'Đã thanh toán gói Pro theo năm trên Apple ID nhưng xuất ảnh vẫn còn watermark góc phải.',
      created_at: today,
    },
  ];

  return {
    mode: 'SANDBOX_SIMULATION',
    sourceLabel: 'App Store Connect (Sandbox Sync)',
    reviews: sandboxReviews,
    message: `Chưa có khóa .p8 App Store Connect -> đã chạy Sandbox Sync nạp ${sandboxReviews.length} review chuẩn schema Apple API.`,
  };
}

/** Đổi Service Account JSON (RS256) lấy OAuth2 Access Token cho Google Play Developer API */
async function getGoogleServiceAccountAccessToken({ clientEmail, privateKeyPem, scope }) {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', typ: 'JWT' };
  const claimSet = {
    iss: clientEmail,
    scope,
    aud: 'https://oauth2.googleapis.com/token',
    iat: nowSec,
    exp: nowSec + 3600,
  };
  const signingInput = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(claimSet))}`;
  const signature = crypto.sign('RSA-SHA256', Buffer.from(signingInput), privateKeyPem);
  const assertion = `${signingInput}.${b64url(signature)}`;

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || 'Không lấy được Google Play OAuth2 access_token.');
  }
  return data.access_token;
}

/** Kéo đánh giá từ Google Play Developer API (LIVE hoặc Sandbox) */
export async function syncGooglePlayReviews(config = {}, { forceSandbox = false } = {}) {
  const packageName = String(config.packageName || process.env.GOOGLE_PLAY_PACKAGE_NAME || '').trim();
  const clientEmail = String(config.clientEmail || process.env.GOOGLE_PLAY_CLIENT_EMAIL || '').trim();
  const privateKeyPem = String(config.privateKeyPem || process.env.GOOGLE_PLAY_PRIVATE_KEY || '')
    .replace(/\\n/g, '\n')
    .trim();

  const canCallLive = !forceSandbox && Boolean(packageName && clientEmail && privateKeyPem);
  if (canCallLive) {
    const accessToken = await getGoogleServiceAccountAccessToken({
      clientEmail,
      privateKeyPem,
      scope: 'https://www.googleapis.com/auth/androidpublisher',
    });
    const url = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(packageName)}/reviews?maxResults=30`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.error?.message || `Google Play Developer API lỗi HTTP ${res.status}`);
    }

    const reviews = (data.reviews || []).map((item) => {
      const userComment = item.comments?.[0]?.userComment || {};
      const rating = Number(userComment.starRating || 3);
      const comment = String(userComment.text || '').trim();
      const tsSec = Number(userComment.lastModified?.seconds || Date.now() / 1000);
      return {
        review_id: `GPLAY-${String(item.reviewId).slice(-8)}`,
        platform: 'Google Play',
        country: String(userComment.reviewerLanguage || 'en').slice(0, 2).toUpperCase(),
        app_version: String(userComment.appVersionName || 'live'),
        rating,
        category: classifyReviewCategory(comment, rating),
        comment,
        created_at: new Date(tsSec * 1000).toISOString().slice(0, 10),
      };
    });

    return {
      mode: 'LIVE_API',
      sourceLabel: `Google Play LIVE (${packageName})`,
      reviews,
      message: `Đã kéo ${reviews.length} đánh giá trực tiếp từ Google Play Developer API.`,
    };
  }

  const today = new Date().toISOString().slice(0, 10);
  const sandboxReviews = [
    {
      review_id: 'GPLAY-LIVE-801',
      platform: 'Google Play',
      country: 'VN',
      app_version: '2.5.0',
      rating: 1,
      category: 'Crash / Export',
      comment: 'Xuất video 4K trên Samsung Galaxy S24 Android 15 bị văng app đúng mốc 95%.',
      created_at: today,
    },
    {
      review_id: 'GPLAY-LIVE-802',
      platform: 'Google Play',
      country: 'ID',
      app_version: '2.5.0',
      rating: 5,
      category: 'AI Quality / Viral Filter',
      comment: 'AI Studio Lighting giúp ảnh sản phẩm shop mình sáng nét cực nhanh, tiết kiệm rất nhiều thời gian.',
      created_at: today,
    },
    {
      review_id: 'GPLAY-LIVE-803',
      platform: 'Google Play',
      country: 'BR',
      app_version: '2.5.0',
      rating: 2,
      category: 'Performance',
      comment: 'Rendering HD preview takes nearly 3 minutes on mid-range Android devices.',
      created_at: today,
    },
  ];

  return {
    mode: 'SANDBOX_SIMULATION',
    sourceLabel: 'Google Play Developer (Sandbox Sync)',
    reviews: sandboxReviews,
    message: `Chưa có Service Account Google Play -> đã chạy Sandbox Sync nạp ${sandboxReviews.length} review chuẩn Google Play API.`,
  };
}
