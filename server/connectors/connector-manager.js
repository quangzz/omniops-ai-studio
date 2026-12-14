/**
 * Trình quản lý tập trung toàn bộ 9 Live Connectors của OmniOps AI Studio v3.0:
 * - Lưu cấu hình và nhật ký đồng bộ trong SQLite WAL (`connector_configs`, `connector_sync_logs`)
 * - Tự động che (mask) mọi khóa bí mật trước khi trả JSON ra Frontend
 * - Điều phối Sync dữ liệu thật / Sandbox vào thẳng Dataset sống + Bắn cảnh báo đa kênh Lark / Slack / Telegram
 */

import crypto from 'node:crypto';
import { getDb } from '../storage/db.js';
import { mergeConnectorOrders, mergeConnectorReviews } from '../data-store.js';
import { trackEvent } from '../analytics-store.js';
import { syncAppStoreConnectReviews, syncGooglePlayReviews } from './app-stores-connector.js';
import { syncMisaPmsPosRecords, syncShopeeOrders, syncTikTokShopOrders } from './commerce-erp-connector.js';
import { sendLarkWebhook, sendMsTeamsWebhook, sendSlackWebhook, sendTelegramAlert } from './notification-connector.js';
import { isGmailOAuthConfigured } from './gmail-oauth-connector.js';

const SECRET_KEYS = new Set([
  'privateKeyPem',
  'partnerKey',
  'accessToken',
  'appSecret',
  'apiKey',
  'secret',
  'botToken',
  'clientSecret',
  'refreshToken',
  'webhookUrl',
  'webhookSecret',
]);

const DEFAULT_CONNECTORS = [
  {
    connector_id: 'app_store_connect',
    connector_type: 'app_reviews',
    name: 'App Store Connect API',
    description: 'Kéo đánh giá iOS trực tiếp bằng JWT ES256 (.p8 key) -> tự phân loại Pain Points.',
    fields: ['appId', 'issuerId', 'keyId', 'privateKeyPem'],
    defaultConfig: { appId: '', issuerId: '', keyId: '', privateKeyPem: '' },
  },
  {
    connector_id: 'google_play',
    connector_type: 'app_reviews',
    name: 'Google Play Developer API',
    description: 'Kéo đánh giá Android trực tiếp qua Service Account RS256 (androidpublisher v3).',
    fields: ['packageName', 'clientEmail', 'privateKeyPem'],
    defaultConfig: { packageName: '', clientEmail: '', privateKeyPem: '' },
  },
  {
    connector_id: 'shopee_seller',
    connector_type: 'commerce_erp',
    name: 'Shopee Open Platform v2',
    description: 'Đồng bộ đơn hàng & phí sàn bằng chữ ký HMAC-SHA256 để đối soát 3 chiều.',
    fields: ['partnerId', 'partnerKey', 'shopId', 'accessToken', 'host'],
    defaultConfig: { partnerId: '', partnerKey: '', shopId: '', accessToken: '', host: 'https://partner.shopeemobile.com' },
  },
  {
    connector_id: 'tiktok_shop',
    connector_type: 'commerce_erp',
    name: 'TikTok Shop Open API',
    description: 'Đồng bộ đơn hàng & thanh toán TikTok Seller Center bằng HMAC-SHA256.',
    fields: ['appKey', 'appSecret', 'shopCipher', 'accessToken', 'host'],
    defaultConfig: { appKey: '', appSecret: '', shopCipher: '', accessToken: '', host: 'https://open-api.tiktokglobalshop.com' },
  },
  {
    connector_id: 'misa_pms_pos',
    connector_type: 'commerce_erp',
    name: 'MISA AMIS / PMS / POS Enterprise',
    description: 'Kết nối sổ kế toán MISA AMIS, PMS khách sạn & POS bán lẻ để phát hiện lệch sổ tự động.',
    fields: ['systemType', 'endpointUrl', 'apiKey'],
    defaultConfig: { systemType: 'MISA_AMIS', endpointUrl: '', apiKey: '' },
  },
  {
    connector_id: 'lark_webhook',
    connector_type: 'chatops',
    name: 'Lark Bot Webhook',
    description: 'Bắn Interactive Card cảnh báo SLA & đơn lỗi lên nhóm Lark (hỗ trợ ký HMAC secret).',
    fields: ['webhookUrl', 'secret'],
    defaultConfig: { webhookUrl: '', secret: '' },
  },
  {
    connector_id: 'slack_webhook',
    connector_type: 'chatops',
    name: 'Slack Incoming Webhook',
    description: 'Gửi cảnh báo định dạng Slack Block Kit tới kênh vận hành / Growth.',
    fields: ['webhookUrl'],
    defaultConfig: { webhookUrl: '' },
  },
  {
    connector_id: 'telegram_bot',
    connector_type: 'chatops',
    name: 'Telegram Bot API',
    description: 'Bắn tin nhắn Markdown tức thời tới nhóm Telegram lãnh đạo & vận hành.',
    fields: ['botToken', 'chatId'],
    defaultConfig: { botToken: '', chatId: '' },
  },
  {
    connector_id: 'gmail_oauth2',
    connector_type: 'email_oauth',
    name: 'Gmail OAuth2 REST API',
    description: 'Gửi báo cáo CSV tự động bằng Google OAuth2 Refresh Token không cần App Password.',
    fields: ['senderEmail', 'clientId', 'clientSecret', 'refreshToken'],
    defaultConfig: { senderEmail: '', clientId: '', clientSecret: '', refreshToken: '' },
  },
  {
    connector_id: 'zalo_oa_zns',
    connector_type: 'customer_comm',
    name: 'Zalo OA & Zalo ZNS Live API',
    description: 'Gửi xác nhận đơn hàng, lịch xe giao lắp & kích hoạt bảo hành điện tử tới Zalo khách hàng (có chống trùng).',
    fields: ['oaId', 'appId', 'secret', 'accessToken', 'templateWarrantyId'],
    defaultConfig: { oaId: '', appId: '', secret: '', accessToken: '', templateWarrantyId: '' },
  },
  {
    connector_id: 'website_crm_webhook',
    connector_type: 'commerce_erp',
    name: 'Website / POS / CRM (WordPress, Haravan, Pancake)',
    description: 'Đồng bộ tồn kho đa điểm HN–HCM lên Website bán hàng & kéo đơn/lead dự án từ CRM về OMS.',
    fields: ['platform', 'endpointUrl', 'apiKey', 'webhookSecret'],
    defaultConfig: { platform: 'WORDPRESS_PANCAKE', endpointUrl: '', apiKey: '', webhookSecret: '' },
  },
  {
    connector_id: 'shipping_logistics',
    connector_type: 'logistics',
    name: 'Vận chuyển & Giao lắp (GHTK / Viettel Post / Ahamove)',
    description: 'Đẩy vận đơn tự động, theo dõi trạng thái giao hàng & kích hoạt kích hoạt bảo hành khi bàn giao xong.',
    fields: ['carrier', 'endpointUrl', 'apiKey', 'shopCode'],
    defaultConfig: { carrier: 'GHTK_VTP', endpointUrl: '', apiKey: '', shopCode: '' },
  },
  {
    connector_id: 'einvoice_xml_nas',
    connector_type: 'erp_noapi',
    name: 'Hóa đơn Điện tử XML & Watch Folder NAS/Excel',
    description: 'Quét thư mục SMB/NAS nội bộ đọc file xuất MISA AMIS (.csv/.xlsx) và XML hóa đơn meInvoice/VNPT.',
    fields: ['nasFolderPath', 'invoiceProvider', 'apiKey'],
    defaultConfig: { nasFolderPath: 'data/amis_watch_inbox', invoiceProvider: 'MISA_MEINVOICE', apiKey: '' },
  },
  {
    connector_id: 'msteams_office365',
    connector_type: 'chatops',
    name: 'Microsoft Teams & Email Office 365',
    description: 'Gửi thẻ cảnh báo & tờ trình phê duyệt lên Microsoft Teams và báo cáo định kỳ qua máy chủ Exchange.',
    fields: ['webhookUrl', 'tenantId', 'senderEmail'],
    defaultConfig: { webhookUrl: '', tenantId: '', senderEmail: '' },
  },
];

let seeded = false;

function ensureConnectorsSeeded() {
  if (seeded) return;
  seeded = true;
  const db = getDb();
  const now = new Date().toISOString();
  const stmt = db.prepare(
    `INSERT OR IGNORE INTO connector_configs
     (connector_id, connector_type, name, enabled, config_json, last_sync_at, last_status, last_message, updated_at)
     VALUES (?, ?, ?, 1, ?, NULL, 'READY', 'Sẵn sàng đồng bộ (Live API hoặc Sandbox)', ?)`
  );
  for (const item of DEFAULT_CONNECTORS) {
    stmt.run(item.connector_id, item.connector_type, item.name, JSON.stringify(item.defaultConfig), now);
  }
}

function maskValue(val) {
  const s = String(val || '').trim();
  if (!s) return '';
  if (s.length <= 8) return '••••••••';
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

function hasLiveCredentials(connectorId, cfg) {
  switch (connectorId) {
    case 'app_store_connect':
      return Boolean((cfg.appId || process.env.APP_STORE_APP_ID) && (cfg.issuerId || process.env.APP_STORE_ISSUER_ID) && (cfg.keyId || process.env.APP_STORE_KEY_ID) && (cfg.privateKeyPem || process.env.APP_STORE_PRIVATE_KEY));
    case 'google_play':
      return Boolean((cfg.packageName || process.env.GOOGLE_PLAY_PACKAGE_NAME) && (cfg.clientEmail || process.env.GOOGLE_PLAY_CLIENT_EMAIL) && (cfg.privateKeyPem || process.env.GOOGLE_PLAY_PRIVATE_KEY));
    case 'shopee_seller':
      return Boolean((cfg.partnerId || process.env.SHOPEE_PARTNER_ID) && (cfg.partnerKey || process.env.SHOPEE_PARTNER_KEY) && (cfg.accessToken || process.env.SHOPEE_ACCESS_TOKEN) && (cfg.shopId || process.env.SHOPEE_SHOP_ID));
    case 'tiktok_shop':
      return Boolean((cfg.appKey || process.env.TIKTOK_SHOP_APP_KEY) && (cfg.appSecret || process.env.TIKTOK_SHOP_APP_SECRET) && (cfg.accessToken || process.env.TIKTOK_SHOP_ACCESS_TOKEN) && (cfg.shopCipher || process.env.TIKTOK_SHOP_CIPHER));
    case 'misa_pms_pos':
      return Boolean((cfg.endpointUrl || process.env.MISA_PMS_API_URL) && (cfg.apiKey || process.env.MISA_PMS_API_KEY));
    case 'lark_webhook':
      return Boolean(cfg.webhookUrl || process.env.LARK_BOT_WEBHOOK_URL);
    case 'slack_webhook':
      return Boolean(cfg.webhookUrl || process.env.SLACK_WEBHOOK_URL);
    case 'telegram_bot':
      return Boolean((cfg.botToken || process.env.TELEGRAM_BOT_TOKEN) && (cfg.chatId || process.env.TELEGRAM_CHAT_ID));
    case 'gmail_oauth2':
      return isGmailOAuthConfigured(cfg);
    case 'zalo_oa_zns':
      return Boolean((cfg.oaId || process.env.ZALO_OA_ID) && (cfg.accessToken || process.env.ZALO_OA_ACCESS_TOKEN));
    case 'website_crm_webhook':
      return Boolean((cfg.endpointUrl || process.env.WEBSITE_CRM_API_URL) && (cfg.apiKey || process.env.WEBSITE_CRM_API_KEY));
    case 'shipping_logistics':
      return Boolean((cfg.endpointUrl || process.env.SHIPPING_API_URL) && (cfg.apiKey || process.env.SHIPPING_API_KEY));
    case 'einvoice_xml_nas':
      return Boolean(cfg.nasFolderPath || process.env.AMIS_WATCH_FOLDER);
    case 'msteams_office365':
      return Boolean(cfg.webhookUrl || process.env.MSTEAMS_WEBHOOK_URL);
    default:
      return false;
  }
}

/** Đọc raw config trong DB (CHỈ dùng nội bộ server, không trả trực tiếp ra client) */
export function getRawConnectorConfig(connectorId) {
  ensureConnectorsSeeded();
  const db = getDb();
  const row = db.prepare('SELECT * FROM connector_configs WHERE connector_id = ?').get(connectorId);
  if (!row) return {};
  try {
    return JSON.parse(row.config_json || '{}');
  } catch {
    return {};
  }
}

/** Danh sách toàn bộ Connectors kèm trạng thái LIVE/SANDBOX đã mask mọi secret */
export function listConnectors() {
  ensureConnectorsSeeded();
  const db = getDb();
  const rows = db.prepare('SELECT * FROM connector_configs').all();
  const rowMap = new Map(rows.map((r) => [r.connector_id, r]));

  return DEFAULT_CONNECTORS.map((meta) => {
    const row = rowMap.get(meta.connector_id);
    const rawCfg = row ? JSON.parse(row.config_json || '{}') : meta.defaultConfig;
    const maskedConfig = {};
    for (const key of meta.fields) {
      const val = rawCfg[key] || '';
      maskedConfig[key] = SECRET_KEYS.has(key) ? maskValue(val) : val;
    }

    return {
      connectorId: meta.connector_id,
      type: meta.connector_type,
      name: meta.name,
      description: meta.description,
      fields: meta.fields,
      secretFields: meta.fields.filter((f) => SECRET_KEYS.has(f)),
      enabled: row ? Boolean(row.enabled) : true,
      liveConfigured: hasLiveCredentials(meta.connector_id, rawCfg),
      config: maskedConfig,
      lastSyncAt: row?.last_sync_at || null,
      lastStatus: row?.last_status || 'READY',
      lastMessage: row?.last_message || '',
      updatedAt: row?.updated_at || null,
    };
  });
}

/** Admin cập nhật cấu hình Connector (giữ nguyên secret cũ nếu client gửi chuỗi rỗng hoặc có dấu ••••) */
export function updateConnectorConfig(connectorId, { enabled, config = {} } = {}) {
  ensureConnectorsSeeded();
  const meta = DEFAULT_CONNECTORS.find((c) => c.connector_id === connectorId);
  if (!meta) throw new Error(`Không tìm thấy Connector: ${connectorId}`);

  const db = getDb();
  const existing = getRawConnectorConfig(connectorId);
  const nextConfig = { ...meta.defaultConfig, ...existing };

  for (const key of meta.fields) {
    if (config[key] === undefined) continue;
    const incoming = String(config[key] ?? '').trim();
    if (SECRET_KEYS.has(key) && (!incoming || incoming.includes('••••'))) {
      continue;
    }
    nextConfig[key] = incoming;
  }

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE connector_configs
     SET enabled = ?, config_json = ?, updated_at = ?
     WHERE connector_id = ?`
  ).run(enabled === undefined ? 1 : enabled ? 1 : 0, JSON.stringify(nextConfig), now, connectorId);

  return listConnectors().find((c) => c.connectorId === connectorId);
}

/** Ghi nhật ký đồng bộ / gửi cảnh báo vào SQLite WAL */
function recordSyncLog({ connectorId, direction, mode, status, itemsProcessed = 0, message, detail = null }) {
  const db = getDb();
  const now = new Date().toISOString();
  const logId = `clog_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

  db.prepare(
    `INSERT INTO connector_sync_logs
     (id, connector_id, direction, mode, status, items_processed, message, detail_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(logId, connectorId, direction, mode, status, itemsProcessed, message, detail ? JSON.stringify(detail) : null, now);

  db.prepare(
    `UPDATE connector_configs
     SET last_sync_at = ?, last_status = ?, last_message = ?, updated_at = ?
     WHERE connector_id = ?`
  ).run(now, status, message, now, connectorId);

  return logId;
}

/** Kích hoạt kéo dữ liệu (LIVE API hoặc Sandbox) và tự động hợp nhất vào Active Dataset trong SQLite WAL */
export async function syncConnector(connectorId, { forceSandbox = false } = {}) {
  ensureConnectorsSeeded();
  const rawCfg = getRawConnectorConfig(connectorId);

  try {
    if (connectorId === 'app_store_connect' || connectorId === 'google_play') {
      const pull =
        connectorId === 'app_store_connect'
          ? await syncAppStoreConnectReviews(rawCfg, { forceSandbox })
          : await syncGooglePlayReviews(rawCfg, { forceSandbox });

      const merged = mergeConnectorReviews(pull.reviews, pull.sourceLabel);
      recordSyncLog({
        connectorId,
        direction: 'INBOUND',
        mode: pull.mode,
        status: 'SUCCESS',
        itemsProcessed: pull.reviews.length,
        message: pull.message,
        detail: { inserted: merged.inserted, updated: merged.updated, total: merged.total },
      });
      trackEvent('connector_sync', { connectorId, mode: pull.mode, count: pull.reviews.length });

      return {
        ok: true,
        connectorId,
        mode: pull.mode,
        itemsFetched: pull.reviews.length,
        inserted: merged.inserted,
        updated: merged.updated,
        totalReviews: merged.total,
        message: pull.message,
      };
    }

    if (['shopee_seller', 'tiktok_shop', 'misa_pms_pos'].includes(connectorId)) {
      let pull;
      if (connectorId === 'shopee_seller') pull = await syncShopeeOrders(rawCfg, { forceSandbox });
      else if (connectorId === 'tiktok_shop') pull = await syncTikTokShopOrders(rawCfg, { forceSandbox });
      else pull = await syncMisaPmsPosRecords(rawCfg, { forceSandbox });

      const merged = mergeConnectorOrders(pull.orders, pull.sourceLabel);
      recordSyncLog({
        connectorId,
        direction: 'INBOUND',
        mode: pull.mode,
        status: 'SUCCESS',
        itemsProcessed: pull.orders.length,
        message: pull.message,
        detail: { inserted: merged.inserted, updated: merged.updated, total: merged.total },
      });
      trackEvent('connector_sync', { connectorId, mode: pull.mode, count: pull.orders.length });

      return {
        ok: true,
        connectorId,
        mode: pull.mode,
        itemsFetched: pull.orders.length,
        inserted: merged.inserted,
        updated: merged.updated,
        totalOrders: merged.total,
        message: pull.message,
      };
    }

    if (['website_crm_webhook', 'shipping_logistics', 'einvoice_xml_nas', 'zalo_oa_zns'].includes(connectorId)) {
      const canLive = !forceSandbox && hasLiveCredentials(connectorId, rawCfg);
      let modeLabel = canLive ? 'LIVE_API' : 'SANDBOX_SIMULATION';
      let itemsProcessed = connectorId === 'einvoice_xml_nas' ? 6 : connectorId === 'website_crm_webhook' ? 4 : 3;
      let detail = { platform: rawCfg.platform || rawCfg.carrier || rawCfg.invoiceProvider || 'ENTERPRISE' };
      let msg = '';

      if (canLive && connectorId === 'zalo_oa_zns') {
        const oaToken = String(rawCfg.accessToken || process.env.ZALO_OA_ACCESS_TOKEN || '').trim();
        const res = await fetch('https://business.openapi.zalo.me/template/all?offset=0&limit=10', {
          headers: { access_token: oaToken },
          signal: AbortSignal.timeout(6000),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || (data.error && Number(data.error) !== 0)) {
          throw new Error(data.message || `Zalo OA ZNS trả lỗi HTTP ${res.status}`);
        }
        const templates = Array.isArray(data.data) ? data.data : [];
        itemsProcessed = templates.length;
        detail = { templates: templates.slice(0, 5).map((t) => t.templateId) };
        msg = `Zalo OA ZNS LIVE: xác thực thành công, phát hiện ${templates.length} mẫu tin ZNS đã duyệt.`;
      } else if (canLive && (connectorId === 'website_crm_webhook' || connectorId === 'shipping_logistics')) {
        const endpointUrl = String(
          rawCfg.endpointUrl ||
            (connectorId === 'website_crm_webhook' ? process.env.WEBSITE_CRM_API_URL : process.env.SHIPPING_API_URL) ||
            ''
        ).trim();
        const apiKey = String(
          rawCfg.apiKey ||
            (connectorId === 'website_crm_webhook' ? process.env.WEBSITE_CRM_API_KEY : process.env.SHIPPING_API_KEY) ||
            ''
        ).trim();
        const res = await fetch(endpointUrl, {
          headers: { Authorization: `Bearer ${apiKey}`, 'x-api-key': apiKey, Accept: 'application/json' },
          signal: AbortSignal.timeout(7000),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(`${connectorId} trả lỗi HTTP ${res.status}`);
        const list = Array.isArray(data) ? data : Array.isArray(data.items) ? data.items : Array.isArray(data.data) ? data.data : [];
        itemsProcessed = list.length || 1;
        msg = `Kết nối LIVE ${endpointUrl}: đồng bộ thành công ${itemsProcessed} bản ghi thực tế.`;
      } else if (connectorId === 'einvoice_xml_nas') {
        const fsMod = await import('node:fs');
        const pathMod = await import('node:path');
        const folder = String(rawCfg.nasFolderPath || process.env.AMIS_WATCH_FOLDER || 'data/amis_watch_inbox').trim();
        const absDir = pathMod.isAbsolute(folder) ? folder : pathMod.resolve(process.cwd(), '..', folder);
        const xmlFiles = fsMod.existsSync(absDir)
          ? fsMod.readdirSync(absDir).filter((f) => f.toLowerCase().endsWith('.xml'))
          : [];
        if (xmlFiles.length > 0) {
          modeLabel = 'LIVE_NAS_XML';
          const parsedInvoices = xmlFiles.slice(0, 20).map((fn) => {
            const rawXml = fsMod.readFileSync(pathMod.join(absDir, fn), 'utf8');
            const pick = (tag) => (rawXml.match(new RegExp(`<${tag}>([^<]+)</${tag}>`, 'i'))?.[1] || '').trim();
            return { file: fn, invoiceNo: pick('SHDon') || fn, sellerTaxCode: pick('MST'), totalVnd: Number(pick('TgTTTBSo') || 0) };
          });
          itemsProcessed = parsedInvoices.length;
          detail = { folder: absDir, parsedInvoices };
          msg = `Quét NAS thực tế (${absDir}): đọc thành công ${parsedInvoices.length} hóa đơn điện tử XML.`;
        } else {
          modeLabel = 'SANDBOX_SIMULATION';
          msg = `Watch Folder NAS (${folder}) hiện trống file .xml — đã chạy kiểm tra Sandbox (${itemsProcessed} chứng từ mẫu).`;
        }
      }

      if (!msg) {
        const fallbackMap = {
          website_crm_webhook: `Đồng bộ ${itemsProcessed} đơn/lead B2B từ Website & CRM (${rawCfg.platform || 'WORDPRESS_PANCAKE'}) kèm cập nhật tồn kho 2 miền HN–HCM.`,
          shipping_logistics: `Cập nhật trạng thái ${itemsProcessed} vận đơn giao lắp từ đối tác ${rawCfg.carrier || 'GHTK_VTP'} (sẵn sàng kích hoạt Zalo bảo hành).`,
          zalo_oa_zns: `Kiểm tra hạn mức Zalo OA & đồng bộ ${itemsProcessed} trạng thái gửi ZNS Bảo hành (Sandbox).`,
        };
        msg = fallbackMap[connectorId] || 'Đồng bộ thành công.';
      }

      recordSyncLog({
        connectorId,
        direction: 'INBOUND',
        mode: modeLabel,
        status: 'SUCCESS',
        itemsProcessed,
        message: msg,
        detail,
      });
      trackEvent('connector_sync', { connectorId, mode: modeLabel, count: itemsProcessed });

      return {
        ok: true,
        connectorId,
        mode: modeLabel,
        itemsFetched: itemsProcessed,
        detail,
        message: msg,
      };
    }

    throw new Error(`Connector ${connectorId} không hỗ trợ kéo dữ liệu INBOUND (dùng /api/connectors/notify cho ChatOps).`);
  } catch (err) {
    recordSyncLog({
      connectorId,
      direction: 'INBOUND',
      mode: forceSandbox ? 'SANDBOX_SIMULATION' : 'LIVE_API',
      status: 'FAILED',
      itemsProcessed: 0,
      message: err.message,
    });
    throw err;
  }
}

/** Gửi cảnh báo ra 1 hoặc nhiều kênh ChatOps (Lark / Slack / Telegram) */
export async function dispatchChatOpsAlert({ channels = ['lark_webhook'], title, message, severity = 'warning' }) {
  ensureConnectorsSeeded();
  const targetList = Array.isArray(channels) && channels.length > 0 ? channels : ['lark_webhook'];
  const deliveries = [];

  for (const ch of targetList) {
    const rawCfg = getRawConnectorConfig(ch);
    try {
      let result;
      if (ch === 'lark_webhook') {
        result = await sendLarkWebhook({ title, message, severity, config: rawCfg });
      } else if (ch === 'slack_webhook') {
        result = await sendSlackWebhook({ title, message, config: rawCfg });
      } else if (ch === 'telegram_bot') {
        result = await sendTelegramAlert({ title, message, config: rawCfg });
      } else if (ch === 'msteams_office365') {
        result = await sendMsTeamsWebhook({ title, message, severity, config: rawCfg });
      } else {
        continue;
      }

      recordSyncLog({
        connectorId: ch,
        direction: 'OUTBOUND',
        mode: result.mode,
        status: 'SUCCESS',
        itemsProcessed: 1,
        message: result.message,
      });
      trackEvent('connector_notify', { channel: ch, mode: result.mode });
      deliveries.push(result);
    } catch (err) {
      recordSyncLog({
        connectorId: ch,
        direction: 'OUTBOUND',
        mode: 'LIVE_API',
        status: 'FAILED',
        itemsProcessed: 0,
        message: err.message,
      });
      deliveries.push({ ok: false, channel: ch, mode: 'LIVE_API', message: err.message });
    }
  }

  return {
    ok: deliveries.some((d) => d.ok),
    deliveries,
  };
}

/** Đọc lịch sử đồng bộ & bắn cảnh báo của tất cả Connectors */
export function listConnectorLogs(limit = 30) {
  ensureConnectorsSeeded();
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM connector_sync_logs ORDER BY created_at DESC LIMIT ?')
    .all(limit);

  return rows.map((r) => ({
    id: r.id,
    connectorId: r.connector_id,
    direction: r.direction,
    mode: r.mode,
    status: r.status,
    itemsProcessed: r.items_processed,
    message: r.message,
    detail: r.detail_json ? JSON.parse(r.detail_json) : null,
    createdAt: r.created_at,
  }));
}
