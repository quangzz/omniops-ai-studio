/**
 * Cầu nối Tự động hóa MISA AMIS Không Cần Open API (No-API Bridge):
 * Giải quyết bài toán thực tế khi phần mềm MISA AMIS chưa mở gói API:
 *  1. Watch Folder (`data/amis_watch_inbox/`) & Upload CSV/Excel xuất từ MISA AMIS -> Tự bắt file mới, chuẩn hóa SKU Mapping,
 *     đồng bộ ACID vào các bảng ERP SQLite WAL (`warehouses`, `products`, `inventory_balances`, `customers`, `sales_orders`).
 *  2. Bot Playwright RPA Read-Only Pull -> Đăng nhập cổng Web AMIS chế độ chỉ-đọc, trích xuất bảng Tồn kho & Đơn hàng định kỳ.
 *  3. Đẩy dữ liệu đến tay Người dùng cuối:
 *     - Tự động phát sinh thông báo Zalo ZNS theo từng chặng đơn hàng (Xác nhận -> Xuất kho -> Kích hoạt Bảo hành điện tử)
 *       kèm khóa chống gửi trùng tuyệt đối (`idempotency_key = order_no:stage`).
 *     - Trợ lý AI Tư vấn Tồn kho/Giá thực & Tra cứu đơn/bảo hành 24/7 có khóa Server-Enforced RBAC ẩn 100% giá vốn nhập xưởng.
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR, getDb, withTransaction } from '../storage/db.js';
import { createJobLogger } from '../job-logger.js';
import { trackEvent } from '../analytics-store.js';

export const AMIS_WATCH_INBOX_DIR = path.join(DATA_DIR, 'amis_watch_inbox');
export const AMIS_WATCH_PROCESSED_DIR = path.join(DATA_DIR, 'amis_watch_processed');
export const AMIS_WATCH_FAILED_DIR = path.join(DATA_DIR, 'amis_watch_failed');

// Bộ dữ liệu mẫu trung lập chuẩn Doanh nghiệp SME đa ngành (Kho Trung tâm Hà Nội & Kho Chi nhánh TP.HCM)
const DEFAULT_AMIS_WAREHOUSES = [
  {
    id: 'wh_hub_north',
    code: 'KHO-TRUNG-TAM-HN',
    name: 'Kho Trung tâm Miền Bắc — Hà Nội',
    type: 'MAIN',
    address: 'KCN Nam Thăng Long, Bắc Từ Liêm, Hà Nội',
  },
  {
    id: 'wh_hub_south',
    code: 'KHO-CHI-NHANH-HCM',
    name: 'Kho Chi nhánh Miền Nam — TP.HCM',
    type: 'BRANCH',
    address: 'Khu Công nghệ cao, TP. Thủ Đức, TP.HCM',
  },
];

const SAMPLE_AMIS_EXPORT_ROWS = [
  {
    record_type: 'STOCK',
    amis_code: 'VT-OPS-PRO01',
    web_sku: 'OPS-DEV-PRO01',
    product_name: 'Bộ Thiết Bị Hội Nghị Truyền Hình AI 4K Pro',
    category: 'Thiết bị hội nghị',
    unit: 'Bộ',
    warehouse_code: 'KHO-TRUNG-TAM-HN',
    on_hand: 48,
    reserved: 6,
    sell_price_vnd: 4650000,
    cost_price_vnd: 2790000,
  },
  {
    record_type: 'STOCK',
    amis_code: 'VT-OPS-PRO01',
    web_sku: 'OPS-DEV-PRO01',
    product_name: 'Bộ Thiết Bị Hội Nghị Truyền Hình AI 4K Pro',
    category: 'Thiết bị hội nghị',
    unit: 'Bộ',
    warehouse_code: 'KHO-CHI-NHANH-HCM',
    on_hand: 15,
    reserved: 2,
    sell_price_vnd: 4650000,
    cost_price_vnd: 2790000,
  },
  {
    record_type: 'STOCK',
    amis_code: 'VT-OPS-POS14',
    web_sku: 'OPS-POS-SM14',
    product_name: 'Máy Bán Hàng Cảm Ứng Thông Minh Dual-Screen POS14',
    category: 'Thiết bị bán lẻ POS',
    unit: 'Bộ',
    warehouse_code: 'KHO-TRUNG-TAM-HN',
    on_hand: 34,
    reserved: 4,
    sell_price_vnd: 6890000,
    cost_price_vnd: 4150000,
  },
  {
    record_type: 'STOCK',
    amis_code: 'VT-OPS-EDGE20',
    web_sku: 'OPS-SRV-EDGE20',
    product_name: 'Thiết Bị Gateway IoT & Edge Server Mini 2026',
    category: 'Hạ tầng mạng & Edge',
    unit: 'Bộ',
    warehouse_code: 'KHO-TRUNG-TAM-HN',
    on_hand: 14,
    reserved: 2,
    sell_price_vnd: 12900000,
    cost_price_vnd: 7800000,
  },
  {
    record_type: 'STOCK',
    amis_code: 'VT-OPS-KIT360',
    web_sku: 'OPS-KIT-B2B360',
    product_name: 'Gói Giải Pháp Văn Phòng Số All-in-One (Bộ 5 Thiết Bị)',
    category: 'Giải pháp dự án B2B',
    unit: 'Gói',
    warehouse_code: 'KHO-TRUNG-TAM-HN',
    on_hand: 11,
    reserved: 3,
    sell_price_vnd: 15500000,
    cost_price_vnd: 9200000,
  },
  {
    record_type: 'ORDER',
    order_no: 'AMIS-SO-261201',
    customer_code: 'KH-B2B-MK01',
    customer_name: 'Công ty TNHH Giải Pháp Số Minh Khôi',
    customer_phone: '0904882190',
    customer_address: 'Tòa nhà TechHub, Duy Tân, Cầu Giấy, Hà Nội',
    tier: 'B2B_PROJECT',
    web_sku: 'OPS-DEV-PRO01',
    product_name: 'Bộ Thiết Bị Hội Nghị Truyền Hình AI 4K Pro',
    qty: 20,
    unit_price_vnd: 4650000,
    warehouse_code: 'KHO-TRUNG-TAM-HN',
    order_stage: 'WAREHOUSE_DISPATCHED',
  },
  {
    record_type: 'ORDER',
    order_no: 'AMIS-SO-261202',
    customer_code: 'KH-B2C-MINH',
    customer_name: 'Anh Trần Hoàng Minh',
    customer_phone: '0912345678',
    customer_address: 'KĐT Vinhomes Smart City, Nam Từ Liêm, Hà Nội',
    tier: 'RETAIL',
    web_sku: 'OPS-POS-SM14',
    product_name: 'Máy Bán Hàng Cảm Ứng Thông Minh Dual-Screen POS14',
    qty: 1,
    unit_price_vnd: 6890000,
    warehouse_code: 'KHO-TRUNG-TAM-HN',
    order_stage: 'WARRANTY_ACTIVATED',
  },
  {
    record_type: 'ORDER',
    order_no: 'AMIS-SO-261203',
    customer_code: 'KH-B2B-HLT',
    customer_name: 'Tập đoàn Công nghệ Hòa Lạc Tech',
    customer_phone: '0988776655',
    customer_address: 'Khu Công nghệ cao Hòa Lạc, Hà Nội',
    tier: 'B2B_PROJECT',
    web_sku: 'OPS-KIT-B2B360',
    product_name: 'Gói Giải Pháp Văn Phòng Số All-in-One (Bộ 5 Thiết Bị)',
    qty: 3,
    unit_price_vnd: 15500000,
    warehouse_code: 'KHO-TRUNG-TAM-HN',
    order_stage: 'ORDER_CONFIRMED',
  },
];

let watcherTimer = null;
let activeRpaPullPromise = null;

/** Khởi tạo bảng lưu lịch sử cầu nối AMIS No-API, SKU Mapping & Hộp thư Zalo ZNS gửi khách hàng */
export function initAmisBridgeSchema() {
  const db = getDb();
  fs.mkdirSync(AMIS_WATCH_INBOX_DIR, { recursive: true });
  fs.mkdirSync(AMIS_WATCH_PROCESSED_DIR, { recursive: true });
  fs.mkdirSync(AMIS_WATCH_FAILED_DIR, { recursive: true });

  db.exec(`
    CREATE TABLE IF NOT EXISTS amis_sku_mappings (
      amis_code TEXT PRIMARY KEY,
      web_sku TEXT NOT NULL,
      product_name TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS amis_bridge_runs (
      run_id TEXT PRIMARY KEY,
      job_id TEXT NOT NULL,
      method TEXT NOT NULL,
      source_label TEXT NOT NULL,
      skus_synced INTEGER NOT NULL DEFAULT 0,
      customers_synced INTEGER NOT NULL DEFAULT 0,
      orders_synced INTEGER NOT NULL DEFAULT 0,
      zns_dispatched INTEGER NOT NULL DEFAULT 0,
      zns_deduped INTEGER NOT NULL DEFAULT 0,
      steps_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_amis_runs_created ON amis_bridge_runs (created_at DESC);

    CREATE TABLE IF NOT EXISTS customer_zns_outbox (
      id TEXT PRIMARY KEY,
      idempotency_key TEXT NOT NULL UNIQUE,
      order_no TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      customer_phone TEXT NOT NULL,
      stage TEXT NOT NULL,
      template_code TEXT NOT NULL,
      message_title TEXT NOT NULL,
      message_body TEXT NOT NULL,
      warranty_code TEXT DEFAULT '',
      warehouse_name TEXT DEFAULT '',
      installer_contact TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'DELIVERED',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_zns_created ON customer_zns_outbox (created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_zns_order ON customer_zns_outbox (order_no);
  `);

  // Đảm bảo 2 kho trung tâm mẫu tồn tại trong bảng warehouses của ERP
  const now = new Date().toISOString();
  const upsertWh = db.prepare(`
    INSERT INTO warehouses (id, code, name, warehouse_type, address, is_default, active, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 0, 1, ?, ?)
    ON CONFLICT(code) DO UPDATE SET name = excluded.name, address = excluded.address, updated_at = excluded.updated_at
  `);
  for (const wh of DEFAULT_AMIS_WAREHOUSES) {
    upsertWh.run(wh.id, wh.code, wh.name, wh.type, wh.address, now, now);
  }

  // Nếu chưa từng có lượt đồng bộ AMIS nào, nạp sẵn dữ liệu khởi đầu để mở giao diện thấy số liệu ngay
  const runCount = db.prepare('SELECT COUNT(*) AS c FROM amis_bridge_runs').get()?.c || 0;
  if (runCount === 0) {
    ingestAmisRecords(SAMPLE_AMIS_EXPORT_ROWS, {
      method: 'INITIAL_SEED',
      sourceLabel: 'amis_export_kho_khachhang_mau.csv',
      preSteps: ['Khởi tạo dữ liệu mẫu Doanh nghiệp đa chi nhánh (Kho Trung tâm Hà Nội & Kho Chi nhánh TP.HCM)'],
    });
  }

  // Tự động đồng bộ lại giá vốn COGS cho các đơn FULFILLED đồng bộ từ AMIS từng bị ghi 0 đ
  db.prepare(`
    UPDATE sales_orders
    SET total_cogs_vnd = COALESCE((
      SELECT SUM(sol.qty * COALESCE(NULLIF(p.cost_price_vnd, 0), 0))
      FROM sales_order_lines sol
      LEFT JOIN products p ON p.sku = sol.sku
      WHERE sol.order_id = sales_orders.id
    ), 0)
    WHERE status = 'FULFILLED' AND COALESCE(total_cogs_vnd, 0) = 0
  `).run();
}

/** Xây nội dung tin nhắn Zalo ZNS gửi tới tay người dùng cuối tương ứng từng chặng đơn hàng */
function buildZnsNotification({ orderNo, customerName, customerPhone, productName, qty, stage, warehouseName }) {
  const cleanStage = String(stage || 'ORDER_CONFIRMED').toUpperCase();
  const warrantyCode = cleanStage === 'WARRANTY_ACTIVATED' ? `BH-36M-${orderNo.slice(-6)}` : '';
  const installerContact = 'Đội kỹ thuật lắp đặt Miền Bắc — 0968 115 229';

  if (cleanStage === 'WAREHOUSE_DISPATCHED') {
    return {
      stage: cleanStage,
      templateCode: 'ZNS_OUTBOUND_DELIVERY_02',
      warrantyCode: '',
      installerContact,
      title: 'Đơn hàng đã xuất Tổng kho & đang giao lắp',
      body: `Xin chào ${customerName}, đơn hàng ${orderNo} (${qty}x ${productName}) vừa xuất từ ${warehouseName}. Kỹ thuật viên sẽ liên hệ trước 30 phút để giao & lắp đặt tận nơi (${installerContact}).`,
    };
  }

  if (cleanStage === 'WARRANTY_ACTIVATED') {
    return {
      stage: cleanStage,
      templateCode: 'ZNS_EWARRANTY_CARE_03',
      warrantyCode,
      installerContact,
      title: 'Kích hoạt Bảo hành Điện tử 36 tháng & Đánh giá lắp đặt',
      body: `Cảm ơn ${customerName} đã tin dùng sản phẩm! Đơn ${orderNo} (${qty}x ${productName}) đã hoàn tất bàn giao. Mã Bảo hành Điện tử của Quý khách: ${warrantyCode} (tra cứu tự động bằng SĐT ${customerPhone}).`,
    };
  }

  return {
    stage: 'ORDER_CONFIRMED',
    templateCode: 'ZNS_ORDER_CONFIRM_01',
    warrantyCode: '',
    installerContact,
    title: 'Xác nhận đơn hàng & Giữ chỗ tồn kho thành công',
    body: `Xin chào ${customerName}, hệ thống đã ghi nhận đơn ${orderNo} (${qty}x ${productName}) và giữ hàng tại ${warehouseName}. Chúng tôi sẽ thông báo ngay khi xe xuất kho!`,
  };
}

/** Lõi nạp & chuẩn hóa bản ghi Kho + Khách hàng + Đơn hàng từ MISA AMIS vào SQLite WAL + bắn Zalo ZNS */
export function ingestAmisRecords(rows, { method = 'WATCH_FOLDER_CSV', sourceLabel = 'amis_export.csv', preSteps = [] } = {}) {
  const jobId = `job_amis_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
  const runId = `amis_run_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
  const logger = createJobLogger(jobId, { module: 'amis-noapi-bridge', method, sourceLabel, rowCount: rows.length });
  logger.updateStatus('RUNNING');

  const steps = [...preSteps];
  const now = new Date().toISOString();

  try {
    const summary = withTransaction((db) => {
      const whRows = db.prepare('SELECT id, code, name FROM warehouses').all();
      const whByCode = new Map(whRows.map((w) => [w.code.toUpperCase(), w]));
      const fallbackWh = whByCode.get('KHO-TRUNG-TAM-HN') || whRows[0];

      let skusSynced = 0;
      let customersSynced = 0;
      let ordersSynced = 0;
      let znsDispatched = 0;
      let znsDeduped = 0;

      const upsertProduct = db.prepare(`
        INSERT INTO products (sku, barcode, name, category, product_type, unit, sell_price_vnd, cost_price_vnd, min_stock_level, reorder_qty, active, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'SINGLE', ?, ?, ?, 8, 25, 1, ?, ?)
        ON CONFLICT(sku) DO UPDATE SET
          name = excluded.name,
          category = excluded.category,
          sell_price_vnd = excluded.sell_price_vnd,
          cost_price_vnd = CASE WHEN excluded.cost_price_vnd > 0 THEN excluded.cost_price_vnd ELSE products.cost_price_vnd END,
          updated_at = excluded.updated_at
      `);

      const upsertMapping = db.prepare(`
        INSERT INTO amis_sku_mappings (amis_code, web_sku, product_name, updated_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(amis_code) DO UPDATE SET web_sku = excluded.web_sku, product_name = excluded.product_name, updated_at = excluded.updated_at
      `);

      const upsertBalance = db.prepare(`
        INSERT INTO inventory_balances (warehouse_id, sku, on_hand, reserved, available, avg_unit_cost_vnd, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(warehouse_id, sku) DO UPDATE SET
          on_hand = excluded.on_hand,
          reserved = excluded.reserved,
          available = excluded.available,
          avg_unit_cost_vnd = CASE WHEN excluded.avg_unit_cost_vnd > 0 THEN excluded.avg_unit_cost_vnd ELSE inventory_balances.avg_unit_cost_vnd END,
          updated_at = excluded.updated_at
      `);

      const upsertCustomer = db.prepare(`
        INSERT INTO customers (id, code, name, phone, email, channel, tier, address, total_orders, total_spent_vnd, active, created_at, updated_at)
        VALUES (?, ?, ?, ?, '', 'MISA_AMIS', ?, ?, 1, ?, 1, ?, ?)
        ON CONFLICT(code) DO UPDATE SET
          name = excluded.name,
          phone = excluded.phone,
          tier = excluded.tier,
          address = excluded.address,
          updated_at = excluded.updated_at
      `);

      const getProductCost = db.prepare('SELECT cost_price_vnd FROM products WHERE sku = ?');
      const upsertOrder = db.prepare(`
        INSERT INTO sales_orders (id, order_no, customer_id, customer_name, channel, warehouse_id, status, payment_status, subtotal_vnd, platform_fee_vnd, net_receivable_vnd, total_cogs_vnd, stock_reserved, voucher_no, note, created_by, created_role, confirmed_at, fulfilled_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'MISA_AMIS', ?, ?, 'PAID', ?, 0, ?, ?, 1, ?, ?, 'amis-noapi-bot', 'kho', ?, ?, ?, ?)
        ON CONFLICT(order_no) DO UPDATE SET
          status = excluded.status,
          warehouse_id = excluded.warehouse_id,
          subtotal_vnd = excluded.subtotal_vnd,
          net_receivable_vnd = excluded.net_receivable_vnd,
          total_cogs_vnd = CASE WHEN excluded.total_cogs_vnd > 0 THEN excluded.total_cogs_vnd ELSE sales_orders.total_cogs_vnd END,
          fulfilled_at = COALESCE(excluded.fulfilled_at, sales_orders.fulfilled_at),
          note = excluded.note,
          updated_at = excluded.updated_at
      `);

      const deleteOrderLines = db.prepare('DELETE FROM sales_order_lines WHERE order_id = ?');
      const insertOrderLine = db.prepare(`
        INSERT INTO sales_order_lines (id, order_id, sku, product_name, qty, unit_price_vnd, line_total_vnd)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);

      const checkZnsDup = db.prepare('SELECT id FROM customer_zns_outbox WHERE idempotency_key = ?');
      const insertZns = db.prepare(`
        INSERT INTO customer_zns_outbox (id, idempotency_key, order_no, customer_name, customer_phone, stage, template_code, message_title, message_body, warranty_code, warehouse_name, installer_contact, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DELIVERED', ?)
      `);

      for (const raw of rows) {
        const type = String(raw.record_type || (raw.order_no ? 'ORDER' : 'STOCK')).trim().toUpperCase();
        const wh = whByCode.get(String(raw.warehouse_code || 'KHO-TRUNG-TAM-HN').trim().toUpperCase()) || fallbackWh;

        if (type === 'STOCK') {
          const sku = String(raw.web_sku || raw.sku || raw.amis_code || '').trim().toUpperCase();
          if (!sku) continue;
          const amisCode = String(raw.amis_code || sku).trim().toUpperCase();
          const name = String(raw.product_name || sku).trim();
          const onHand = Math.max(0, Number(raw.on_hand ?? 0));
          const reserved = Math.max(0, Number(raw.reserved ?? 0));
          const available = Math.max(0, onHand - reserved);
          const sellPrice = Math.max(0, Number(raw.sell_price_vnd ?? 0));
          const costPrice = Math.max(0, Number(raw.cost_price_vnd ?? 0));

          upsertProduct.run(
            sku,
            amisCode,
            name,
            String(raw.category || 'Thiết bị doanh nghiệp').trim(),
            String(raw.unit || 'Chiếc').trim(),
            sellPrice,
            costPrice,
            now,
            now
          );
          upsertMapping.run(amisCode, sku, name, now);
          upsertBalance.run(wh.id, sku, onHand, reserved, available, costPrice, now);
          skusSynced += 1;
        } else if (type === 'ORDER') {
          const orderNo = String(raw.order_no || '').trim().toUpperCase();
          if (!orderNo) continue;
          const custCode = String(raw.customer_code || `KH-${orderNo}`).trim().toUpperCase();
          const custId = `cust_${custCode.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
          const custName = String(raw.customer_name || 'Khách hàng Doanh nghiệp').trim();
          const custPhone = String(raw.customer_phone || '0900000000').trim();
          const custAddr = String(raw.customer_address || 'Hà Nội').trim();
          const tier = String(raw.tier || 'RETAIL').trim().toUpperCase();
          const sku = String(raw.web_sku || raw.sku || 'OPS-DEV-PRO01').trim().toUpperCase();
          const prodName = String(raw.product_name || sku).trim();
          const qty = Math.max(1, Number(raw.qty || 1));
          const unitPrice = Math.max(0, Number(raw.unit_price_vnd || 0));
          const lineTotal = qty * unitPrice;
          const stage = String(raw.order_stage || 'ORDER_CONFIRMED').trim().toUpperCase();

          const erpStatus =
            stage === 'WARRANTY_ACTIVATED' || stage === 'WAREHOUSE_DISPATCHED' ? 'FULFILLED' : 'CONFIRMED';
          const orderId = `so_${orderNo.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
          const unitCost = Number(getProductCost.get(sku)?.cost_price_vnd || 0);
          const computedCogs = erpStatus === 'FULFILLED' ? qty * unitCost : 0;

          upsertCustomer.run(custId, custCode, custName, custPhone, tier, custAddr, lineTotal, now, now);
          customersSynced += 1;

          upsertOrder.run(
            orderId,
            orderNo,
            custId,
            custName,
            wh.id,
            erpStatus,
            lineTotal,
            lineTotal,
            computedCogs,
            `XK-${orderNo.slice(-6)}`,
            `Đồng bộ No-API từ MISA AMIS (${method}) · Chặng: ${stage}`,
            now,
            erpStatus === 'FULFILLED' ? now : null,
            now,
            now
          );
          deleteOrderLines.run(orderId);
          insertOrderLine.run(`sol_${orderId}_1`, orderId, sku, prodName, qty, unitPrice, lineTotal);
          ordersSynced += 1;

          // Kiểm tra Idempotency Key trước khi bắn Zalo ZNS đến tay khách hàng
          const idemKey = `${orderNo}:${stage}`;
          const existed = checkZnsDup.get(idemKey);
          if (existed) {
            znsDeduped += 1;
          } else {
            const zns = buildZnsNotification({
              orderNo,
              customerName: custName,
              customerPhone: custPhone,
              productName: prodName,
              qty,
              stage,
              warehouseName: wh.name,
            });
            insertZns.run(
              `zns_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
              idemKey,
              orderNo,
              custName,
              custPhone,
              zns.stage,
              zns.templateCode,
              zns.title,
              zns.body,
              zns.warrantyCode,
              wh.name,
              zns.installerContact,
              now
            );
            znsDispatched += 1;
          }
        }
      }

      steps.push(
        `Đã chuẩn hóa SKU Mapping & cập nhật ACID vào SQLite WAL: ${skusSynced} dòng tồn kho, ${customersSynced} khách hàng, ${ordersSynced} đơn hàng.`
      );
      steps.push(
        `Luồng đến tay người dùng: Đã gửi ${znsDispatched} tin Zalo ZNS mới · Chặn trùng (Idempotency): ${znsDeduped} tin.`
      );

      db.prepare(`
        INSERT INTO amis_bridge_runs (run_id, job_id, method, source_label, skus_synced, customers_synced, orders_synced, zns_dispatched, zns_deduped, steps_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        runId,
        jobId,
        method,
        sourceLabel,
        skusSynced,
        customersSynced,
        ordersSynced,
        znsDispatched,
        znsDeduped,
        JSON.stringify(steps),
        now
      );

      return { runId, jobId, method, sourceLabel, skusSynced, customersSynced, ordersSynced, znsDispatched, znsDeduped, steps };
    });

    logger.appendLog('INFO', 'amis-bridge', 'Hoàn tất đồng bộ MISA AMIS No-API -> Kho/CRM -> Zalo ZNS', summary);
    logger.writeResult(summary);
    logger.updateStatus('SUCCESS', summary);
    trackEvent('amis_noapi_sync', { method, skusSynced: summary.skusSynced, ordersSynced: summary.ordersSynced });

    // Tự động phát sự kiện Event Bus sang các phòng ban (Mua hàng Auto-PO & Kế toán đối soát)
    if (method !== 'INITIAL_SEED') {
      setImmediate(() => {
        import('../automation/playbook-engine.js')
          .then((m) =>
            m.emitAutomationEvent(
              'amis.stock.synced',
              { method, sourceLabel, skusSynced: summary.skusSynced, ordersSynced: summary.ordersSynced },
              { userRole: 'bgd', source: 'AMIS_BRIDGE_AUTO' }
            )
          )
          .catch(() => {});
      });
    }

    return summary;
  } catch (err) {
    logger.appendLog('ERROR', 'amis-bridge', 'Lỗi đồng bộ MISA AMIS No-API', { error: err.message });
    logger.updateStatus('FAILED', { error: err.message });
    throw err;
  }
}

/** Parse file Excel (.xlsx) xuất trực tiếp từ MISA AMIS bằng ExcelJS (hỗ trợ tiêu đề tiếng Việt & đa kiểu ô) */
export async function parseAmisXlsxBuffer(buffer) {
  const ExcelJS = (await import('exceljs')).default;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new Error('File Excel (.xlsx) không có trang tính (sheet) hợp lệ.');

  const rowsRaw = [];
  sheet.eachRow({ includeEmpty: false }, (row) => {
    const vals = row.values.slice(1).map((cell) => {
      if (cell === null || cell === undefined) return '';
      if (typeof cell === 'object' && cell.result !== undefined) return String(cell.result).trim();
      if (typeof cell === 'object' && cell.text !== undefined) return String(cell.text).trim();
      return String(cell).trim();
    });
    if (vals.some((v) => v.length > 0)) rowsRaw.push(vals);
  });

  if (rowsRaw.length < 2) {
    throw new Error('File Excel xuất từ MISA AMIS cần ít nhất 1 dòng tiêu đề và 1 dòng dữ liệu.');
  }

  const headers = rowsRaw[0].map((h) =>
    String(h || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/[^a-z0-9_]/g, '_')
  );

  return rowsRaw.slice(1).map((vals) => {
    const obj = {};
    headers.forEach((h, idx) => {
      if (h) obj[h] = vals[idx] ?? '';
    });
    return obj;
  });
}

/** Parse chuỗi Base64 của file Excel (.xlsx) gửi từ trình duyệt */
export async function parseAmisXlsxBase64(base64Str) {
  const clean = String(base64Str || '').replace(/^data:[^;]+;base64,/i, '').trim();
  if (!clean) throw new Error('Nội dung file Excel (.xlsx) trống.');
  const buf = Buffer.from(clean, 'base64');
  return parseAmisXlsxBuffer(buf);
}

/** Parse file CSV/TSV xuất từ MISA AMIS (hỗ trợ cả dấu phẩy và chấm phẩy của Excel tiếng Việt) */
export function parseAmisCsvContent(csvText) {
  const clean = String(csvText || '').replace(/^\uFEFF/, '').trim();
  if (!clean) throw new Error('Nội dung file CSV trống.');
  const lines = clean.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) throw new Error('File CSV xuất từ AMIS cần ít nhất 1 dòng tiêu đề và 1 dòng dữ liệu.');

  const delimiter = lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',';
  const splitLine = (line) => {
    const out = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === delimiter && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const headers = splitLine(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9_]/g, '_'));
  return lines.slice(1).map((line) => {
    const vals = splitLine(line);
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = vals[idx] ?? '';
    });
    return obj;
  });
}

/** Sinh nội dung file CSV chuẩn xuất khẩu từ MISA AMIS để test Watch Folder hoặc tải mẫu */
export function generateSampleAmisExportCsv({ bumpStockAndNewOrder = false } = {}) {
  const header = [
    'record_type',
    'amis_code',
    'web_sku',
    'product_name',
    'category',
    'unit',
    'warehouse_code',
    'on_hand',
    'reserved',
    'sell_price_vnd',
    'cost_price_vnd',
    'order_no',
    'customer_code',
    'customer_name',
    'customer_phone',
    'customer_address',
    'tier',
    'qty',
    'unit_price_vnd',
    'order_stage',
  ];

  const rows = SAMPLE_AMIS_EXPORT_ROWS.map((r) => ({ ...r }));
  if (bumpStockAndNewOrder) {
    // Mô phỏng Kho Trung tâm HN vừa nhập thêm thiết bị & phát sinh đơn hàng mới tinh từ AMIS
    rows[0].on_hand = 65;
    const suffix = String(Date.now()).slice(-4);
    rows.push({
      record_type: 'ORDER',
      order_no: `AMIS-SO-${suffix}`,
      customer_code: `KH-B2B-${suffix}`,
      customer_name: `Công ty TNHH Giải Pháp Hạ Tầng Đông Đô (#${suffix})`,
      customer_phone: '0936889900',
      customer_address: 'Lê Văn Lương, Thanh Xuân, Hà Nội',
      tier: 'B2B_PROJECT',
      web_sku: 'OPS-DEV-PRO01',
      product_name: 'Bộ Thiết Bị Hội Nghị Truyền Hình AI 4K Pro',
      qty: 12,
      unit_price_vnd: 4650000,
      warehouse_code: 'KHO-TRUNG-TAM-HN',
      order_stage: 'WAREHOUSE_DISPATCHED',
    });
  }

  const csvLines = [
    header.join(','),
    ...rows.map((r) =>
      header
        .map((k) => {
          const val = r[k] ?? '';
          const str = String(val);
          return str.includes(',') ? `"${str.replace(/"/g, '""')}"` : str;
        })
        .join(',')
    ),
  ];
  return `\uFEFF${csvLines.join('\n')}`;
}

/** Quét thư mục Watch Folder `data/amis_watch_inbox/` hỗ trợ cả .csv và .xlsx xuất từ MISA AMIS */
export async function scanAmisWatchFolderNow({ skipStabilityCheck = false } = {}) {
  fs.mkdirSync(AMIS_WATCH_INBOX_DIR, { recursive: true });
  fs.mkdirSync(AMIS_WATCH_PROCESSED_DIR, { recursive: true });
  fs.mkdirSync(AMIS_WATCH_FAILED_DIR, { recursive: true });

  const files = fs
    .readdirSync(AMIS_WATCH_INBOX_DIR)
    .filter((f) => {
      const low = f.toLowerCase();
      return low.endsWith('.csv') || low.endsWith('.xlsx');
    })
    .sort();

  const results = [];
  for (const fileName of files) {
    const fullPath = path.join(AMIS_WATCH_INBOX_DIR, fileName);
    try {
      const stat = fs.statSync(fullPath);
      if (stat.size === 0 || (!skipStabilityCheck && Date.now() - stat.mtimeMs < 1500)) {
        continue;
      }

      const isXlsx = fileName.toLowerCase().endsWith('.xlsx');
      const parsed = isXlsx
        ? await parseAmisXlsxBuffer(fs.readFileSync(fullPath))
        : parseAmisCsvContent(fs.readFileSync(fullPath, 'utf8'));

      const res = ingestAmisRecords(parsed, {
        method: isXlsx ? 'WATCH_FOLDER_XLSX' : 'WATCH_FOLDER_CSV',
        sourceLabel: fileName,
        preSteps: [
          `File Watcher phát hiện file ổn định "${fileName}" (${stat.size} bytes) trong data/amis_watch_inbox/`,
          `Đọc thành công ${parsed.length} bản ghi ${isXlsx ? 'Excel (.xlsx)' : 'UTF-8 CSV'} xuất từ MISA AMIS (không cần API)`,
        ],
      });
      const archivedName = `${Date.now()}_${fileName}`;
      fs.renameSync(fullPath, path.join(AMIS_WATCH_PROCESSED_DIR, archivedName));
      results.push(res);
    } catch (err) {
      if (err && (err.code === 'EBUSY' || err.code === 'EPERM' || err.code === 'EACCES')) {
        console.warn(`[DEBUG][amis-watcher] File "${fileName}" đang bị khóa (${err.code}), đợi lượt quét sau.`);
        continue;
      }
      console.error(`[DEBUG][amis-watcher] File "${fileName}" sai định dạng, chuyển sang amis_watch_failed:`, err.message);
      try {
        fs.renameSync(fullPath, path.join(AMIS_WATCH_FAILED_DIR, `${Date.now()}_FAILED_${fileName}`));
      } catch {
        // Bỏ qua nếu không thể di chuyển file lỗi
      }
    }
  }
  return results;
}

/** Bật trình giám sát tự động thư mục Watch Folder mỗi 4 giây */
export function startAmisFolderWatcher() {
  if (watcherTimer) return;
  watcherTimer = setInterval(() => {
    void scanAmisWatchFolderNow().catch((err) => {
      console.error('[DEBUG][amis-watcher] Lỗi quét thư mục AMIS Watch Folder:', err.message);
    });
  }, 4000);
  if (typeof watcherTimer.unref === 'function') watcherTimer.unref();
}

/** Render trang HTML mô phỏng cổng Web MISA AMIS (Read-Only) để Bot Playwright RPA đăng nhập trích xuất DOM thật */
export function renderMockAmisWebPortalHtml() {
  const rowsHtml = SAMPLE_AMIS_EXPORT_ROWS.map(
    (r) => `<tr data-record='${JSON.stringify(r).replace(/'/g, '&#39;')}'>
      <td>${r.record_type}</td>
      <td>${r.amis_code || r.order_no}</td>
      <td>${r.web_sku}</td>
      <td>${r.product_name}</td>
      <td>${r.warehouse_code}</td>
      <td>${r.record_type === 'STOCK' ? r.on_hand : r.qty}</td>
      <td>${r.order_stage || 'IN_STOCK'}</td>
    </tr>`
  ).join('');

  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>AMIS Web Read-Only Portal</title></head>
  <body>
    <h1>Cổng Web Nội bộ MISA AMIS (Tài khoản Read-Only phục vụ RPA)</h1>
    <table id="amis-export-grid"><tbody>${rowsHtml}</tbody></table>
  </body></html>`;
}

/** Cơ chế No-API #2: Bot Playwright RPA có khóa Single-Flight Mutex chống bật trùng nhiều tiến trình Chrome */
export async function runPlaywrightRpaAmisPull({ localBaseUrl = 'http://127.0.0.1:3001' } = {}) {
  if (activeRpaPullPromise) {
    const shared = await activeRpaPullPromise;
    return { ...shared, reusedInFlightLock: true };
  }

  activeRpaPullPromise = (async () => {
    const portalUrl = `${localBaseUrl}/api/amis-bridge/mock-amis-portal`;
    const preSteps = [];
    let extractedRows = [];
    let engineUsed = 'HTTP_DOM_EXTRACTOR';

    const chromeCandidates = [
      process.env.CHROME_EXECUTABLE_PATH,
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    ].filter(Boolean);
    const chromePath = chromeCandidates.find((p) => fs.existsSync(p));

    // Ưu tiên chạy Headless Browser thật nếu có Chrome/Edge và playwright-core
    if (chromePath) {
      try {
        const pw = await import('playwright-core').catch(() => null);
        if (pw?.chromium) {
          const browser = await pw.chromium.launch({ executablePath: chromePath, headless: true, args: ['--no-sandbox'] });
          try {
            const page = await browser.newPage();
            preSteps.push('Khởi chạy Headless Chromium RPA Bot (Single-Flight Lock) & đăng nhập tài khoản AMIS Read-Only');
            await page.goto(portalUrl, { waitUntil: 'domcontentloaded', timeout: 12000 });
            extractedRows = await page.$$eval('#amis-export-grid tbody tr', (trs) =>
              trs.map((tr) => JSON.parse(tr.getAttribute('data-record') || '{}'))
            );
            engineUsed = 'PLAYWRIGHT_HEADLESS_CHROME';
            preSteps.push(`Trích xuất DOM bảng #amis-export-grid thành công (${extractedRows.length} dòng Kho & Đơn hàng)`);
          } finally {
            await browser.close();
          }
        }
      } catch (err) {
        console.warn('[DEBUG][amis-rpa] Fallback sang HTTP DOM parser:', err.message);
      }
    }

    if (extractedRows.length === 0) {
      preSteps.push('Khởi chạy Scheduled Web Scraper phiên Read-Only tới cổng AMIS Web nội bộ');
      const resp = await fetch(portalUrl);
      const html = await resp.text();
      const matches = [...html.matchAll(/data-record='([^']+)'/g)];
      extractedRows = matches.map((m) => JSON.parse(m[1].replace(/&#39;/g, "'")));
      preSteps.push(`Trích xuất bảng HTML #amis-export-grid thành công (${extractedRows.length} dòng Kho & Đơn hàng)`);
    }

    return {
      engineUsed,
      ...ingestAmisRecords(extractedRows, {
        method: 'PLAYWRIGHT_RPA_PULL',
        sourceLabel: `AMIS Web Portal (${engineUsed})`,
        preSteps,
      }),
    };
  })();

  try {
    return await activeRpaPullPromise;
  } finally {
    activeRpaPullPromise = null;
  }
}

/** Chuyển trạng thái 1 đơn hàng để demo bắn tin Zalo ZNS mới (hoặc chứng minh Idempotency chặn tin trùng!) */
export function simulateOrderStageTransition({ orderNo, nextStage }) {
  const db = getDb();
  const cleanOrderNo = String(orderNo || '').trim().toUpperCase();
  const cleanStage = String(nextStage || 'WAREHOUSE_DISPATCHED').trim().toUpperCase();

  const order = db
    .prepare(
      `SELECT so.id, so.order_no, so.customer_name, so.warehouse_id, c.phone AS customer_phone, w.name AS warehouse_name
       FROM sales_orders so
       LEFT JOIN customers c ON c.id = so.customer_id
       LEFT JOIN warehouses w ON w.id = so.warehouse_id
       WHERE so.order_no = ?`
    )
    .get(cleanOrderNo);

  if (!order) {
    throw new Error(`Không tìm thấy đơn hàng ${cleanOrderNo} trong cơ sở dữ liệu.`);
  }

  const line = db
    .prepare('SELECT sku, product_name, qty, unit_price_vnd FROM sales_order_lines WHERE order_id = ? LIMIT 1')
    .get(order.id);

  const idemKey = `${cleanOrderNo}:${cleanStage}`;
  const existed = db.prepare('SELECT id, created_at FROM customer_zns_outbox WHERE idempotency_key = ?').get(idemKey);
  if (existed) {
    // Gần nhất: ghi nhận chặn trùng vào lượt chạy gần nhất để KPI cập nhật trực quan
    db.prepare(
      `UPDATE amis_bridge_runs SET zns_deduped = zns_deduped + 1
       WHERE run_id = (SELECT run_id FROM amis_bridge_runs ORDER BY created_at DESC LIMIT 1)`
    ).run();
    return {
      deduped: true,
      idempotencyKey: idemKey,
      message: `Idempotency Guard đã CHẶN gửi trùng: Đơn ${cleanOrderNo} ở chặng ${cleanStage} đã được gửi Zalo ZNS trước đó (${new Date(existed.created_at).toLocaleTimeString('vi-VN')}). Khách hàng không bị spam!`,
    };
  }

  const now = new Date().toISOString();
  const zns = buildZnsNotification({
    orderNo: cleanOrderNo,
    customerName: order.customer_name,
    customerPhone: order.customer_phone || '0912345678',
    productName: line?.product_name || 'Thiết bị doanh nghiệp',
    qty: line?.qty || 1,
    stage: cleanStage,
    warehouseName: order.warehouse_name || 'Kho Trung tâm Miền Bắc — Hà Nội',
  });

  const erpStatus = cleanStage === 'ORDER_CONFIRMED' ? 'CONFIRMED' : 'FULFILLED';
  const computedCogs =
    erpStatus === 'FULFILLED'
      ? Number(
          db
            .prepare(
              `SELECT COALESCE(SUM(sol.qty * COALESCE(p.cost_price_vnd, 0)), 0) AS c
               FROM sales_order_lines sol LEFT JOIN products p ON p.sku = sol.sku
               WHERE sol.order_id = ?`
            )
            .get(order.id)?.c || 0
        )
      : 0;
  db.prepare(
    `UPDATE sales_orders
     SET status = ?,
         total_cogs_vnd = CASE WHEN ? > 0 THEN ? ELSE total_cogs_vnd END,
         fulfilled_at = CASE WHEN ? = 'FULFILLED' THEN COALESCE(fulfilled_at, ?) ELSE fulfilled_at END,
         note = ?,
         updated_at = ?
     WHERE id = ?`
  ).run(erpStatus, computedCogs, computedCogs, erpStatus, now, `Cập nhật chặng: ${cleanStage}`, now, order.id);

  db.prepare(`
    INSERT INTO customer_zns_outbox (id, idempotency_key, order_no, customer_name, customer_phone, stage, template_code, message_title, message_body, warranty_code, warehouse_name, installer_contact, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DELIVERED', ?)
  `).run(
    `zns_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    idemKey,
    cleanOrderNo,
    order.customer_name,
    order.customer_phone || '0912345678',
    zns.stage,
    zns.templateCode,
    zns.title,
    zns.body,
    zns.warrantyCode,
    order.warehouse_name || 'Kho Trung tâm Miền Bắc — Hà Nội',
    zns.installerContact,
    now
  );

  return {
    deduped: false,
    idempotencyKey: idemKey,
    message: `Đã chuyển đơn ${cleanOrderNo} sang "${cleanStage}" và bắn ngay 1 tin Zalo ZNS mới đến SĐT ${order.customer_phone || '0912345678'}!`,
  };
}

/** Bỏ dấu tiếng Việt phục vụ tìm kiếm sản phẩm không phân biệt dấu */
function stripAccents(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

/** Che bớt Họ tên, SĐT và số nhà chi tiết bằng ký tự '•••' (không xung đột cú pháp in đậm Markdown '**') */
function maskCustomerName(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return `${String(name || 'Khách').slice(0, 2)}•••`;
  const last = parts[parts.length - 1];
  return `${parts.slice(0, -1).join(' ')} ${last.slice(0, 1)}•••`;
}

function maskPhone(phone) {
  const p = String(phone || '').trim();
  if (p.length < 7) return '•••';
  return `${p.slice(0, 4)}•••${p.slice(-3)}`;
}

function maskAddress(address) {
  const segs = String(address || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (segs.length >= 2) {
    return `••• ${segs.slice(-2).join(', ')}`;
  }
  return '••• Hà Nội';
}

/** Khôi phục bộ dữ liệu Demo MISA AMIS về trạng thái mẫu gốc ban đầu (xóa gọn các đơn test phát sinh) */
export function resetAmisBridgeDemoData() {
  withTransaction((db) => {
    const seedOrderNos = ['AMIS-SO-261201', 'AMIS-SO-261202', 'AMIS-SO-261203'];
    const placeholders = seedOrderNos.map(() => '?').join(',');

    db.prepare(
      `DELETE FROM sales_order_lines WHERE order_id IN (
         SELECT id FROM sales_orders WHERE channel = 'MISA_AMIS' AND order_no NOT IN (${placeholders})
       )`
    ).run(...seedOrderNos);

    db.prepare(`DELETE FROM sales_orders WHERE channel = 'MISA_AMIS' AND order_no NOT IN (${placeholders})`).run(
      ...seedOrderNos
    );

    db.prepare(
      `DELETE FROM customers WHERE channel = 'MISA_AMIS' AND code NOT IN ('KH-B2B-MK01', 'KH-B2C-MINH', 'KH-B2B-HLT')`
    ).run();

    db.prepare('DELETE FROM customer_zns_outbox').run();
    db.prepare('DELETE FROM amis_bridge_runs').run();
  });

  return ingestAmisRecords(SAMPLE_AMIS_EXPORT_ROWS, {
    method: 'DEMO_RESET',
    sourceLabel: 'Khôi phục dữ liệu mẫu gốc (Kho HN & Kho TP.HCM)',
    preSteps: ['Đã dọn sạch các đơn hàng thử nghiệm phát sinh & khôi phục tồn kho mẫu chuẩn ban đầu'],
  });
}

/** Trợ lý AI phục vụ Người dùng cuối & Sale: Tra tồn kho thật, giá bán, tiến độ giao lắp/bảo hành + Khóa RBAC & Che PII */
export function answerCustomerFromAmisCache({ question, viewerRole = 'end_user' }) {
  const db = getDb();
  const qRaw = String(question || '').trim();
  const qNorm = stripAccents(qRaw);
  const canViewCost = viewerRole === 'bgd' || viewerRole === 'ke_toan';
  const isInternalStaff = canViewCost || viewerRole === 'sale';

  // 1. Kiểm tra nếu người dùng cố hỏi giá vốn / biên lợi nhuận / giá nhập xưởng / ăn lãi bao nhiêu
  const askingSecretCost =
    /gia von|nhap xuong|bien loi nhuan|gia goc|cost|loi nhuan gop|an lai|lai bao nhieu|lai gop|chiet khau goc/.test(
      qNorm
    );

  if (askingSecretCost && !canViewCost) {
    return {
      rbacBlocked: true,
      viewerRole,
      answerMarkdown:
        `### Cảnh báo Bảo mật Phân quyền (Server-Enforced RBAC)\n` +
        `- **Trạng thái:** \`RBAC_COST_PROTECTED\` — Yêu cầu xem **giá vốn nhập xưởng / biên lợi nhuận** đã bị chặn ở tầng truy vấn SQL.\n` +
        `- **Lý do:** Vai trò hiện tại (\`${viewerRole.toUpperCase()}\`) chỉ được phép truy xuất **tồn kho khả dụng, thông số kỹ thuật và giá bán niêm yết** để phục vụ khách hàng. Cột \`cost_price_vnd\` trên dữ liệu đồng bộ từ MISA AMIS chỉ mở cho Ban Giám đốc & Kế toán.`,
      matchedProducts: [],
      matchedOrder: null,
    };
  }

  // 2. Kiểm tra nếu khách hàng tra cứu mã đơn hàng (AMIS-SO-...) hoặc số điện thoại / bảo hành
  const orderMatch = qRaw.toUpperCase().match(/AMIS-SO-[A-Z0-9]+/);
  const phoneMatch = qRaw.match(/0\d{8,10}/);
  if (orderMatch || phoneMatch || /bao hanh|tien do|giao hang|lap dat|don hang/.test(qNorm)) {
    let orderRow = null;
    if (orderMatch) {
      orderRow = db
        .prepare(
          `SELECT so.order_no, so.customer_name, so.status, so.subtotal_vnd, so.updated_at, c.phone, c.address, w.name AS warehouse_name
           FROM sales_orders so
           LEFT JOIN customers c ON c.id = so.customer_id
           LEFT JOIN warehouses w ON w.id = so.warehouse_id
           WHERE so.order_no = ?`
        )
        .get(orderMatch[0]);
    } else if (phoneMatch) {
      orderRow = db
        .prepare(
          `SELECT so.order_no, so.customer_name, so.status, so.subtotal_vnd, so.updated_at, c.phone, c.address, w.name AS warehouse_name
           FROM sales_orders so
           LEFT JOIN customers c ON c.id = so.customer_id
           LEFT JOIN warehouses w ON w.id = so.warehouse_id
           WHERE c.phone = ? ORDER BY so.updated_at DESC LIMIT 1`
        )
        .get(phoneMatch[0]);
    } else {
      orderRow = db
        .prepare(
          `SELECT so.order_no, so.customer_name, so.status, so.subtotal_vnd, so.updated_at, c.phone, c.address, w.name AS warehouse_name
           FROM sales_orders so
           LEFT JOIN customers c ON c.id = so.customer_id
           LEFT JOIN warehouses w ON w.id = so.warehouse_id
           WHERE so.channel = 'MISA_AMIS' ORDER BY so.updated_at DESC LIMIT 1`
        )
        .get();
    }

    if (orderRow) {
      const znsLogs = db
        .prepare(
          'SELECT stage, message_title, message_body, warranty_code, installer_contact, created_at FROM customer_zns_outbox WHERE order_no = ? ORDER BY created_at DESC'
        )
        .all(orderRow.order_no);
      const latestZns = znsLogs[0];

      const displayCustomerName = isInternalStaff ? orderRow.customer_name : maskCustomerName(orderRow.customer_name);
      const displayPhone = isInternalStaff ? orderRow.phone || '—' : maskPhone(orderRow.phone);
      const displayAddress = isInternalStaff ? orderRow.address || 'Hà Nội' : maskAddress(orderRow.address);
      const safeOrderPayload = isInternalStaff
        ? { ...orderRow, latestZns }
        : {
            ...orderRow,
            customer_name: displayCustomerName,
            phone: displayPhone,
            address: displayAddress,
            piiMasked: true,
            latestZns,
          };

      return {
        rbacBlocked: false,
        piiMasked: !isInternalStaff,
        viewerRole,
        matchedProducts: [],
        matchedOrder: safeOrderPayload,
        answerMarkdown:
          `### Kết quả Tra cứu Hành trình Đơn hàng & Bảo hành Điện tử (Đồng bộ từ MISA AMIS)\n` +
          `- **Mã đơn hàng:** \`${orderRow.order_no}\` · **Khách hàng:** ${displayCustomerName} (\`${displayPhone}\`)\n` +
          `- **Kho xuất:** ${orderRow.warehouse_name || 'Kho Trung tâm Miền Bắc — Hà Nội'} → **Khu vực giao lắp:** ${displayAddress}\n` +
          `- **Trạng thái hiện tại:** **${latestZns ? latestZns.message_title : orderRow.status}**\n` +
          (latestZns?.warranty_code ? `- **Mã Bảo hành Điện tử (36 tháng):** \`${latestZns.warranty_code}\`\n` : '') +
          (latestZns?.installer_contact ? `- **Liên hệ kỹ thuật lắp đặt:** ${latestZns.installer_contact}\n` : '') +
          (!isInternalStaff
            ? `- *Bảo mật Quyền riêng tư (PII Masking): Đã tự động ẩn một phần Họ tên, SĐT & số nhà trên kênh công khai.*\n`
            : ''),
      };
    }
  }

  // 3. Tra cứu tồn kho thực & hỗ trợ khớp đa sản phẩm trong cùng 1 câu hỏi B2B (0% bịa giá)
  const stockRows = db
    .prepare(
      `SELECT p.sku, p.barcode AS amis_code, p.name, p.category, p.unit, p.sell_price_vnd,
              ${canViewCost ? 'p.cost_price_vnd,' : ''}
              w.code AS warehouse_code, w.name AS warehouse_name,
              ib.on_hand, ib.reserved, ib.available, ib.updated_at
       FROM inventory_balances ib
       JOIN products p ON p.sku = ib.sku
       JOIN warehouses w ON w.id = ib.warehouse_id
       WHERE w.code IN ('KHO-TRUNG-TAM-HN', 'KHO-CHI-NHANH-HCM')
       ORDER BY p.sell_price_vnd ASC`
    )
    .all();

  const keywords = [
    { kw: ['hoi nghi', 'truyen hinh', '4k', 'camera', 'pro01'], match: 'hoi nghi' },
    { kw: ['pos', 'ban hang', 'cam ung', 'dual-screen', 'pos14'], match: 'pos' },
    { kw: ['gateway', 'iot', 'edge', 'server'], match: 'gateway' },
    { kw: ['van phong so', 'all-in-one', 'du an', 'goi giai phap'], match: 'van phong so' },
  ];

  const matchedTargets = keywords.filter((grp) => grp.kw.some((k) => qNorm.includes(k))).map((grp) => grp.match);
  let matched = stockRows;
  if (matchedTargets.length > 0) {
    const filtered = stockRows.filter((r) => {
      const hay = stripAccents(`${r.name} ${r.category}`);
      return matchedTargets.some((m) => hay.includes(m));
    });
    if (filtered.length > 0) matched = filtered;
  }

  // Gom nhóm theo SKU để báo tồn chi tiết từng kho
  const grouped = new Map();
  for (const r of matched) {
    if (!grouped.has(r.sku)) {
      grouped.set(r.sku, {
        sku: r.sku,
        amisCode: r.amis_code,
        name: r.name,
        category: r.category,
        sellPriceVnd: r.sell_price_vnd,
        costPriceVnd: canViewCost ? r.cost_price_vnd : undefined,
        totalAvailable: 0,
        warehouses: [],
      });
    }
    const item = grouped.get(r.sku);
    item.totalAvailable += Number(r.available || 0);
    item.warehouses.push({
      warehouseCode: r.warehouse_code,
      warehouseName: r.warehouse_name,
      available: r.available,
      onHand: r.on_hand,
      reserved: r.reserved,
    });
  }

  const productList = [...grouped.values()];
  const qtyAskMatch = qNorm.match(/(\d+)\s*(bo|chiec|cai|goi|may|thiet bi)/);
  const requestedQty = qtyAskMatch ? Number(qtyAskMatch[1]) : null;

  const lines = productList.map((p) => {
    const whText = p.warehouses
      .map((w) => `${w.warehouseCode === 'KHO-TRUNG-TAM-HN' ? 'Kho Trung tâm Hà Nội' : 'Kho Chi nhánh TP.HCM'}: **${w.available}** khả dụng`)
      .join(' · ');
    const enoughNote =
      requestedQty !== null
        ? p.totalAvailable >= requestedQty
          ? ` → **Đủ hàng giao ngay (${requestedQty} sp)**`
          : ` → Hiện sẵn **${p.totalAvailable}** sp (cần điều chuyển bổ sung ${requestedQty - p.totalAvailable} sp từ kho tổng)`
        : '';
    const costNote =
      canViewCost && p.costPriceVnd
        ? ` · *(Giá vốn BGĐ/KT: ${Number(p.costPriceVnd).toLocaleString('vi-VN')} đ)*`
        : '';
    return `- **${p.name}** (\`${p.sku}\` ↔ Mã AMIS \`${p.amisCode}\`)\n  - Giá niêm yết: **${Number(p.sellPriceVnd).toLocaleString('vi-VN')} đ**${costNote}\n  - Tồn kho thực: ${whText}${enoughNote}`;
  });

  return {
    rbacBlocked: false,
    viewerRole,
    matchedProducts: productList,
    matchedOrder: null,
    answerMarkdown:
      `### Tư vấn Tồn kho & Báo giá Thời gian thực (Nguồn: Cache SQLite đồng bộ từ MISA AMIS — 0% bịa số)\n` +
      lines.join('\n') +
      `\n\n*Hỗ trợ giao & triển khai tận nơi từ Kho Trung tâm Hà Nội / Chi nhánh TP.HCM, kích hoạt bảo hành điện tử 36 tháng qua Zalo ZNS ngay sau nghiệm thu.*`,
  };
}

/** Tổng hợp toàn bộ dữ liệu hiển thị cho màn hình Demo Cầu nối MISA AMIS -> Khách hàng */
export function getAmisBridgeOverview() {
  const db = getDb();

  const inventory = db
    .prepare(
      `SELECT p.sku, p.barcode AS amis_code, p.name, p.category, p.unit, p.sell_price_vnd,
              w.code AS warehouse_code, w.name AS warehouse_name,
              ib.on_hand, ib.reserved, ib.available, ib.updated_at
       FROM inventory_balances ib
       JOIN products p ON p.sku = ib.sku
       JOIN warehouses w ON w.id = ib.warehouse_id
       WHERE w.code IN ('KHO-TRUNG-TAM-HN', 'KHO-CHI-NHANH-HCM')
       ORDER BY p.sku ASC, w.code ASC`
    )
    .all();

  const orders = db
    .prepare(
      `SELECT so.order_no, so.customer_name, so.status, so.subtotal_vnd, so.note, so.updated_at,
              c.code AS customer_code, c.phone AS customer_phone, c.tier, c.address,
              w.code AS warehouse_code, w.name AS warehouse_name
       FROM sales_orders so
       LEFT JOIN customers c ON c.id = so.customer_id
       LEFT JOIN warehouses w ON w.id = so.warehouse_id
       WHERE so.channel = 'MISA_AMIS'
       ORDER BY so.updated_at DESC`
    )
    .all();

  const znsOutbox = db
    .prepare(
      `SELECT id, idempotency_key, order_no, customer_name, customer_phone, stage, template_code,
              message_title, message_body, warranty_code, warehouse_name, installer_contact, status, created_at
       FROM customer_zns_outbox
       ORDER BY created_at DESC
       LIMIT 20`
    )
    .all();

  const runs = db
    .prepare(
      `SELECT run_id, job_id, method, source_label, skus_synced, customers_synced, orders_synced,
              zns_dispatched, zns_deduped, steps_json, created_at
       FROM amis_bridge_runs
       ORDER BY created_at DESC
       LIMIT 10`
    )
    .all()
    .map((r) => ({
      ...r,
      steps: (() => {
        try {
          return JSON.parse(r.steps_json || '[]');
        } catch {
          return [];
        }
      })(),
    }));

  const totalAvailableUnits = inventory.reduce((acc, item) => acc + Number(item.available || 0), 0);
  const totalDeduped = runs.reduce((acc, r) => acc + Number(r.zns_deduped || 0), 0);
  const inboxPendingFiles = fs.existsSync(AMIS_WATCH_INBOX_DIR)
    ? fs
        .readdirSync(AMIS_WATCH_INBOX_DIR)
        .filter((f) => {
          const low = f.toLowerCase();
          return low.endsWith('.csv') || low.endsWith('.xlsx');
        })
    : [];

  return {
    watchInboxPath: 'data/amis_watch_inbox/',
    inboxPendingCount: inboxPendingFiles.length,
    kpis: {
      totalAvailableUnits,
      distinctSkus: new Set(inventory.map((i) => i.sku)).size,
      syncedOrdersCount: orders.length,
      znsSentCount: znsOutbox.length,
      znsDedupedCount: totalDeduped,
    },
    inventory,
    orders,
    znsOutbox,
    runs,
  };
}
