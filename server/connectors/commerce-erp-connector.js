/**
 * Live Connectors kéo dữ liệu đơn hàng & chứng từ kế toán / khách sạn:
 * - Shopee Open Platform v2 (ký HMAC-SHA256 chuẩn partner_id + path + timestamp + access_token + shop_id)
 * - TikTok Shop Open API (ký HMAC-SHA256 chuẩn Seller Center)
 * - MISA AMIS / PMS / POS Enterprise API (đồng bộ sổ kế toán MISA & giao dịch PMS/POS khách sạn để đối soát 3 chiều)
 */

import crypto from 'node:crypto';

/** Ký chữ ký Shopee Open Platform v2 */
function signShopeeV2({ partnerId, partnerKey, apiPath, timestamp, accessToken, shopId }) {
  const baseStr = `${partnerId}${apiPath}${timestamp}${accessToken}${shopId}`;
  return crypto.createHmac('sha256', partnerKey).update(baseStr).digest('hex');
}

/** Đồng bộ đơn hàng từ Shopee Seller Open API v2 (LIVE hoặc Sandbox) */
export async function syncShopeeOrders(config = {}, { forceSandbox = false } = {}) {
  const partnerId = String(config.partnerId || process.env.SHOPEE_PARTNER_ID || '').trim();
  const partnerKey = String(config.partnerKey || process.env.SHOPEE_PARTNER_KEY || '').trim();
  const accessToken = String(config.accessToken || process.env.SHOPEE_ACCESS_TOKEN || '').trim();
  const shopId = String(config.shopId || process.env.SHOPEE_SHOP_ID || '').trim();
  const host = String(config.host || process.env.SHOPEE_API_HOST || 'https://partner.shopeemobile.com').replace(/\/+$/, '');

  const canCallLive = !forceSandbox && Boolean(partnerId && partnerKey && accessToken && shopId);
  if (canCallLive) {
    const timestamp = Math.floor(Date.now() / 1000);
    const listPath = '/api/v2/order/get_order_list';
    const sign = signShopeeV2({ partnerId, partnerKey, apiPath: listPath, timestamp, accessToken, shopId });
    const timeFrom = timestamp - 7 * 86400;
    const url = `${host}${listPath}?partner_id=${partnerId}&timestamp=${timestamp}&access_token=${encodeURIComponent(accessToken)}&shop_id=${shopId}&sign=${sign}&time_range_field=create_time&time_from=${timeFrom}&time_to=${timestamp}&page_size=20`;

    const res = await fetch(url);
    const data = await res.json();
    if (!res.ok || data.error) {
      throw new Error(data.message || data.error || `Shopee API lỗi HTTP ${res.status}`);
    }

    const orderList = data?.response?.order_list || [];
    const orders = orderList.map((o) => ({
      order_id: String(o.order_sn),
      san: 'Shopee',
      sku: 'SHOPEE-LIVE-SKU',
      so_luong: 1,
      doanh_thu_don: Number(o.total_amount || 0),
      phi_san: Number(o.platform_fee || 0),
      tien_ve_vi: Number(o.escrow_amount || 0),
      doanh_thu_misa: 0,
      trang_thai_san: String(o.order_status || 'COMPLETED').toUpperCase(),
      kho_da_nhap_hoan: 'NO',
    }));

    return {
      mode: 'LIVE_API',
      sourceLabel: `Shopee Seller LIVE (Shop ${shopId})`,
      orders,
      message: `Đã kéo ${orders.length} đơn hàng trực tiếp từ Shopee Open Platform v2.`,
    };
  }

  const sandboxOrders = [
    {
      order_id: 'SPX-LIVE-261201',
      san: 'Shopee',
      sku: 'AP-PRO-BUNDLE',
      so_luong: 1,
      doanh_thu_don: 1250000,
      phi_san: 112500,
      tien_ve_vi: 1087500, // Lệch -50.000đ phí voucher sàn
      doanh_thu_misa: 1250000,
      trang_thai_san: 'COMPLETED',
      kho_da_nhap_hoan: 'NO',
    },
    {
      order_id: 'SPX-LIVE-261202',
      san: 'Shopee',
      sku: 'CNC-COMBO-A',
      so_luong: 2,
      doanh_thu_don: 1890000,
      phi_san: 0,
      tien_ve_vi: 0,
      doanh_thu_misa: 0,
      trang_thai_san: 'RETURNED',
      kho_da_nhap_hoan: 'NO', // Cảnh báo đơn hoàn chưa nhập kho 24h
    },
  ];

  return {
    mode: 'SANDBOX_SIMULATION',
    sourceLabel: 'Shopee Seller API (Sandbox Sync)',
    orders: sandboxOrders,
    message: `Chưa có Shopee Partner Key -> đã chạy Sandbox Sync nạp ${sandboxOrders.length} đơn Shopee (có 1 đơn lệch ví + 1 đơn hoàn chưa nhập kho).`,
  };
}

/** Ký chữ ký HMAC-SHA256 chuẩn TikTok Shop Open API */
function signTikTokShop({ appSecret, apiPath, params, bodyStr = '' }) {
  const sortedKeys = Object.keys(params)
    .filter((k) => k !== 'sign' && k !== 'access_token')
    .sort();
  const paramStr = sortedKeys.map((k) => `${k}${params[k]}`).join('');
  const raw = `${appSecret}${apiPath}${paramStr}${bodyStr}${appSecret}`;
  return crypto.createHmac('sha256', appSecret).update(raw).digest('hex');
}

/** Đồng bộ đơn hàng từ TikTok Shop Seller API (LIVE hoặc Sandbox) */
export async function syncTikTokShopOrders(config = {}, { forceSandbox = false } = {}) {
  const appKey = String(config.appKey || process.env.TIKTOK_SHOP_APP_KEY || '').trim();
  const appSecret = String(config.appSecret || process.env.TIKTOK_SHOP_APP_SECRET || '').trim();
  const accessToken = String(config.accessToken || process.env.TIKTOK_SHOP_ACCESS_TOKEN || '').trim();
  const shopCipher = String(config.shopCipher || process.env.TIKTOK_SHOP_CIPHER || '').trim();
  const host = String(config.host || process.env.TIKTOK_SHOP_HOST || 'https://open-api.tiktokglobalshop.com').replace(/\/+$/, '');

  const canCallLive = !forceSandbox && Boolean(appKey && appSecret && accessToken && shopCipher);
  if (canCallLive) {
    const apiPath = '/order/202309/orders/search';
    const timestamp = String(Math.floor(Date.now() / 1000));
    const params = { app_key: appKey, shop_cipher: shopCipher, timestamp, page_size: '20' };
    const bodyObj = { create_time_ge: Number(timestamp) - 7 * 86400 };
    const bodyStr = JSON.stringify(bodyObj);
    const sign = signTikTokShop({ appSecret, apiPath, params, bodyStr });

    const qs = new URLSearchParams({ ...params, sign }).toString();
    const res = await fetch(`${host}${apiPath}?${qs}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-tts-access-token': accessToken,
      },
      body: bodyStr,
    });
    const data = await res.json();
    if (!res.ok || Number(data.code || 0) !== 0) {
      throw new Error(data.message || `TikTok Shop API lỗi HTTP ${res.status}`);
    }

    const orders = (data?.data?.orders || []).map((o) => {
      const revenue = Number(o.payment?.total_amount || 0);
      const fee = Number(o.payment?.platform_discount || 0);
      return {
        order_id: String(o.id),
        san: 'TikTok Shop',
        sku: String(o.line_items?.[0]?.seller_sku || 'TTS-LIVE-SKU'),
        so_luong: Number(o.line_items?.length || 1),
        doanh_thu_don: revenue,
        phi_san: fee,
        tien_ve_vi: Math.max(0, revenue - fee),
        doanh_thu_misa: 0,
        trang_thai_san: String(o.status || 'COMPLETED').toUpperCase(),
        kho_da_nhap_hoan: 'NO',
      };
    });

    return {
      mode: 'LIVE_API',
      sourceLabel: 'TikTok Shop Seller LIVE',
      orders,
      message: `Đã kéo ${orders.length} đơn hàng trực tiếp từ TikTok Shop Open API.`,
    };
  }

  const sandboxOrders = [
    {
      order_id: 'TTS-LIVE-8801',
      san: 'TikTok Shop',
      sku: 'AP-COMBO-X',
      so_luong: 1,
      doanh_thu_don: 980000,
      phi_san: 78400,
      tien_ve_vi: 901600,
      doanh_thu_misa: 0, // Chưa lên sổ kế toán MISA
      trang_thai_san: 'COMPLETED',
      kho_da_nhap_hoan: 'NO',
    },
    {
      order_id: 'TTS-LIVE-8802',
      san: 'TikTok Shop',
      sku: 'AP-STUDIO-PRO',
      so_luong: 1,
      doanh_thu_don: 650000,
      phi_san: 52000,
      tien_ve_vi: 598000,
      doanh_thu_misa: 650000,
      trang_thai_san: 'COMPLETED',
      kho_da_nhap_hoan: 'NO',
    },
  ];

  return {
    mode: 'SANDBOX_SIMULATION',
    sourceLabel: 'TikTok Shop API (Sandbox Sync)',
    orders: sandboxOrders,
    message: `Chưa có TikTok Shop App Secret -> đã chạy Sandbox Sync nạp ${sandboxOrders.length} đơn TikTok Shop (gồm 1 đơn thiếu chứng từ MISA).`,
  };
}

/** Đồng bộ sổ Kế toán MISA AMIS / PMS Khách sạn / POS Bán lẻ (LIVE REST API hoặc Sandbox) */
export async function syncMisaPmsPosRecords(config = {}, { forceSandbox = false } = {}) {
  const endpointUrl = String(config.endpointUrl || process.env.MISA_PMS_API_URL || '').trim();
  const apiKey = String(config.apiKey || process.env.MISA_PMS_API_KEY || '').trim();
  const systemType = String(config.systemType || 'MISA_AMIS').toUpperCase();

  const canCallLive = !forceSandbox && Boolean(endpointUrl && apiKey);
  if (canCallLive) {
    const res = await fetch(endpointUrl, {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'x-api-key': apiKey,
        Accept: 'application/json',
      },
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.message || `API ${systemType} lỗi HTTP ${res.status}`);
    }

    const rawItems = Array.isArray(data) ? data : data.data || data.items || data.vouchers || [];
    const orders = rawItems.map((item, idx) => ({
      order_id: String(item.order_id || item.ref_no || item.booking_id || `${systemType}-${idx + 1}`),
      san: String(item.channel || item.san || systemType),
      sku: String(item.sku || item.room_type || item.service_code || 'ERP-ITEM'),
      so_luong: Number(item.qty || item.so_luong || 1),
      doanh_thu_don: Number(item.amount || item.doanh_thu_don || 0),
      phi_san: Number(item.ota_fee || item.phi_san || 0),
      tien_ve_vi: Number(item.net_received || item.tien_ve_vi || item.amount || 0),
      doanh_thu_misa: Number(item.misa_recorded ?? item.doanh_thu_misa ?? item.amount ?? 0),
      trang_thai_san: String(item.status || 'COMPLETED').toUpperCase(),
      kho_da_nhap_hoan: String(item.kho_da_nhap_hoan || 'NO').toUpperCase(),
    }));

    return {
      mode: 'LIVE_API',
      sourceLabel: `${systemType} LIVE API`,
      orders,
      message: `Đã đồng bộ ${orders.length} chứng từ từ ${systemType}.`,
    };
  }

  // Sandbox: mô phỏng giao dịch PMS Khách sạn (OTA Booking/Agoda) & POS đối chiếu MISA AMIS
  const sandboxOrders = [
    {
      order_id: 'PMS-HTL-2601',
      san: 'PMS / Booking.com',
      sku: 'DELUXE-SEA-2N',
      so_luong: 2,
      doanh_thu_don: 4800000,
      phi_san: 720000,
      tien_ve_vi: 3980000, // Lệch -100.000đ phí thanh toán thẻ OTA
      doanh_thu_misa: 4800000,
      trang_thai_san: 'COMPLETED',
      kho_da_nhap_hoan: 'NO',
    },
    {
      order_id: 'POS-FNB-2602',
      san: 'POS / MISA AMIS',
      sku: 'BANQUET-SET-A',
      so_luong: 1,
      doanh_thu_don: 3200000,
      phi_san: 0,
      tien_ve_vi: 3200000,
      doanh_thu_misa: 0, // Bill POS đã thu tiền nhưng chưa xuất hóa đơn/lên sổ MISA
      trang_thai_san: 'COMPLETED',
      kho_da_nhap_hoan: 'NO',
    },
  ];

  return {
    mode: 'SANDBOX_SIMULATION',
    sourceLabel: `${systemType} / PMS-POS (Sandbox Sync)`,
    orders: sandboxOrders,
    message: `Chưa cấu hình MISA/PMS endpoint -> đã chạy Sandbox Sync nạp ${sandboxOrders.length} giao dịch PMS/POS đối chiếu MISA AMIS.`,
  };
}
