/**
 * Live ChatOps & Alert Connectors:
 * - Lark Bot Webhook: hỗ trợ Interactive Card JSON + ký bảo mật HMAC-SHA256 (Lark Custom Bot Signature)
 * - Slack Incoming Webhook: định dạng Slack Block Kit chuẩn
 * - Telegram Bot API: gửi qua https://api.telegram.org/bot<TOKEN>/sendMessage
 * - Trả về payload đầy đủ ở chế độ SANDBOX_PREVIEW nếu chưa nhập Webhook URL/Token thật
 */

import crypto from 'node:crypto';

/** Tạo chữ ký bảo mật Lark Custom Bot (timestamp + "\n" + secret -> HMAC-SHA256 Base64) */
function signLarkWebhook(timestampSec, secret) {
  const stringToSign = `${timestampSec}\n${secret}`;
  return crypto.createHmac('sha256', stringToSign).update('').digest('base64');
}

/** Gửi cảnh báo dạng Interactive Card lên Lark Bot Webhook */
export async function sendLarkWebhook({ title, message, severity = 'warning', config = {} }) {
  const webhookUrl = String(config.webhookUrl || process.env.LARK_BOT_WEBHOOK_URL || '').trim();
  const secret = String(config.secret || process.env.LARK_BOT_SECRET || '').trim();

  const headerColor = severity === 'danger' ? 'red' : severity === 'success' ? 'green' : 'orange';
  const payload = {
    msg_type: 'interactive',
    card: {
      header: {
        template: headerColor,
        title: { tag: 'plain_text', content: title || '[OmniOps AI Studio] Cảnh báo Vận hành' },
      },
      elements: [
        {
          tag: 'markdown',
          content: String(message || 'Không có nội dung cảnh báo.').slice(0, 3500),
        },
        {
          tag: 'note',
          elements: [{ tag: 'plain_text', content: `OmniOps AI Studio · ${new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}` }],
        },
      ],
    },
  };

  if (secret) {
    const timestamp = String(Math.floor(Date.now() / 1000));
    payload.timestamp = timestamp;
    payload.sign = signLarkWebhook(timestamp, secret);
  }

  if (!webhookUrl) {
    return {
      ok: true,
      channel: 'lark_webhook',
      mode: 'SANDBOX_PREVIEW',
      message: 'Chưa cấu hình LARK_BOT_WEBHOOK_URL — đã dựng sẵn Interactive Card JSON chuẩn Lark để kiểm tra.',
      payloadPreview: payload,
    };
  }

  const res = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || (data.code !== undefined && Number(data.code) !== 0)) {
    throw new Error(data.msg || `Lark Webhook lỗi HTTP ${res.status}`);
  }

  return {
    ok: true,
    channel: 'lark_webhook',
    mode: 'LIVE_API',
    message: 'Đã bắn Interactive Card lên Lark Bot Webhook thành công!',
    providerResponse: data,
  };
}

/** Gửi cảnh báo Slack Block Kit lên Slack Incoming Webhook */
export async function sendSlackWebhook({ title, message, config = {} }) {
  const webhookUrl = String(config.webhookUrl || process.env.SLACK_WEBHOOK_URL || '').trim();
  const payload = {
    text: `${title || '[OmniOps Alert]'}: ${String(message || '').slice(0, 200)}`,
    blocks: [
      {
        type: 'header',
        text: { type: 'plain_text', text: String(title || 'OmniOps AI Studio Alert').slice(0, 140) },
      },
      {
        type: 'section',
        text: { type: 'mrkdwn', text: String(message || '').slice(0, 2900) },
      },
      {
        type: 'context',
        elements: [{ type: 'mrkdwn', text: `Gửi tự động từ *OmniOps AI Studio v3.0* · ${new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}` }],
      },
    ],
  };

  if (!webhookUrl) {
    return {
      ok: true,
      channel: 'slack_webhook',
      mode: 'SANDBOX_PREVIEW',
      message: 'Chưa cấu hình SLACK_WEBHOOK_URL — đã dựng sẵn Slack Block Kit JSON để xem trước.',
      payloadPreview: payload,
    };
  }

  const res = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Slack Webhook lỗi HTTP ${res.status}: ${text.slice(0, 140)}`);
  }

  return {
    ok: true,
    channel: 'slack_webhook',
    mode: 'LIVE_API',
    message: 'Đã gửi Slack Block Kit cảnh báo thành công!',
    providerResponse: text,
  };
}

/** Gửi cảnh báo qua Telegram Bot API */
export async function sendTelegramAlert({ title, message, config = {} }) {
  const botToken = String(config.botToken || process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const chatId = String(config.chatId || process.env.TELEGRAM_CHAT_ID || '').trim();
  const text = `*${String(title || 'OmniOps AI Studio Alert')}*\n\n${String(message || '').slice(0, 3500)}`;

  const payload = {
    chat_id: chatId || '<TELEGRAM_CHAT_ID>',
    text,
    parse_mode: 'Markdown',
    disable_web_page_preview: true,
  };

  if (!botToken || !chatId) {
    return {
      ok: true,
      channel: 'telegram_bot',
      mode: 'SANDBOX_PREVIEW',
      message: 'Chưa cấu hình TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID — đã dựng sẵn Telegram sendMessage payload.',
      payloadPreview: payload,
    };
  }

  const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(botToken)}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(data.description || `Telegram Bot API lỗi HTTP ${res.status}`);
  }

  return {
    ok: true,
    channel: 'telegram_bot',
    mode: 'LIVE_API',
    message: `Đã gửi tin nhắn cảnh báo tới Telegram chat ${chatId} thành công!`,
    providerResponse: { messageId: data.result?.message_id },
  };
}

/** Gửi thẻ cảnh báo Adaptive Card / MessageCard lên Microsoft Teams Incoming Webhook */
export async function sendMsTeamsWebhook({ title, message, severity = 'warning', config = {} }) {
  const webhookUrl = String(config.webhookUrl || process.env.MSTEAMS_WEBHOOK_URL || '').trim();
  const themeColor = severity === 'danger' ? 'DC2626' : severity === 'success' ? '059669' : '4F46E5';
  const payload = {
    '@type': 'MessageCard',
    '@context': 'https://schema.org/extensions',
    themeColor,
    summary: String(title || 'OmniOps Enterprise Alert').slice(0, 120),
    sections: [
      {
        activityTitle: String(title || '[OmniOps Enterprise] Cảnh báo Tự động hóa'),
        activitySubtitle: `OmniOps v5.1 · ${new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}`,
        text: String(message || '').slice(0, 3500),
        markdown: true,
      },
    ],
  };

  if (!webhookUrl) {
    return {
      ok: true,
      channel: 'msteams_office365',
      mode: 'SANDBOX_PREVIEW',
      message: 'Chưa cấu hình MSTEAMS_WEBHOOK_URL — đã dựng sẵn MessageCard JSON chuẩn Microsoft Teams.',
      payloadPreview: payload,
    };
  }

  const res = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Microsoft Teams Webhook lỗi HTTP ${res.status}: ${text.slice(0, 140)}`);
  }

  return {
    ok: true,
    channel: 'msteams_office365',
    mode: 'LIVE_API',
    message: 'Đã gửi thẻ cảnh báo lên Microsoft Teams thành công!',
    providerResponse: text,
  };
}
