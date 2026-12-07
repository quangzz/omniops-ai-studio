/**
 * Gmail OAuth2 REST API Connector:
 * - Đổi `refresh_token` sang `access_token` qua Google OAuth2 Token Endpoint
 * - Gửi trực tiếp bản tin MIME RFC-2822 (đính kèm sẵn file CSV UTF-8 BOM) bằng Base64URL
 *   tới `POST https://gmail.googleapis.com/gmail/v1/users/me/messages/send`
 */

function toBase64Url(buffer) {
  return Buffer.from(buffer).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Kiểm tra cấu hình Gmail OAuth2 đã đầy đủ hay chưa */
export function isGmailOAuthConfigured(config = {}) {
  const clientId = String(config.clientId || process.env.GMAIL_OAUTH_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = String(config.clientSecret || process.env.GMAIL_OAUTH_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET || '').trim();
  const refreshToken = String(config.refreshToken || process.env.GMAIL_OAUTH_REFRESH_TOKEN || '').trim();
  return Boolean(clientId && clientSecret && refreshToken);
}

/** Đổi Refresh Token sang Gmail OAuth2 Access Token */
async function fetchGmailAccessToken({ clientId, clientSecret, refreshToken }) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || 'Không thể làm mới Gmail OAuth2 access_token.');
  }
  return data.access_token;
}

/** Gửi bản tin RFC-2822 đã biên dịch qua Gmail REST API (OAuth2) */
export async function sendRawEmailViaGmailOAuth2({ rawMimeBuffer, config = {} }) {
  const clientId = String(config.clientId || process.env.GMAIL_OAUTH_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = String(config.clientSecret || process.env.GMAIL_OAUTH_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET || '').trim();
  const refreshToken = String(config.refreshToken || process.env.GMAIL_OAUTH_REFRESH_TOKEN || '').trim();

  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error('Chưa đủ thông tin Gmail OAuth2 (clientId, clientSecret, refreshToken).');
  }

  const accessToken = await fetchGmailAccessToken({ clientId, clientSecret, refreshToken });
  const rawEncoded = toBase64Url(rawMimeBuffer);

  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw: rawEncoded }),
  });
  const data = await res.json();
  if (!res.ok || !data.id) {
    throw new Error(data?.error?.message || `Gmail API lỗi HTTP ${res.status}`);
  }

  return {
    messageId: data.id,
    threadId: data.threadId || null,
  };
}
