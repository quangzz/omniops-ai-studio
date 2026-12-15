/**
 * Quản lý kho dữ liệu động (Single Source of Truth) lưu trữ trên SQLite WAL (`data/omniops.sqlite`):
 * - Tự động migrate dữ liệu từ các file CSV/JSON mẫu ở lần chạy đầu tiên
 * - Hỗ trợ parse CSV chuẩn RFC-4180 (có dấu ngoặc kép, phẩy trong text, UTF-8 BOM)
 * - Hỗ trợ upload CSV thật, chuyển Preset 1-click và nạp dữ liệu từ Live Connectors (Shopee/TikTok/MISA/App Stores)
 */

import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, REPORTS_DIR, ROOT_DIR, getDb, withTransaction } from './storage/db.js';

export { DATA_DIR, REPORTS_DIR, ROOT_DIR };

const LEGACY_STATE_PATH = path.join(DATA_DIR, 'active_dataset_state.json');
const KNOWLEDGE_JSON_PATH = path.join(DATA_DIR, 'knowledge_base.json');

/** Parse chuỗi CSV chuẩn RFC-4180 (hỗ trợ UTF-8 BOM và trường có dấu ngoặc kép chứa dấu phẩy) */
export function parseCsvText(rawText) {
  const clean = String(rawText || '').replace(/^\uFEFF/, '').trim();
  if (!clean) return [];

  const rows = [];
  let currentRow = [];
  let currentVal = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    const next = clean[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentVal += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentVal += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentVal.trim());
      currentVal = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentVal.trim());
      rows.push(currentRow);
      currentRow = [];
      currentVal = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentVal.trim());
      rows.push(currentRow);
      currentRow = [];
      currentVal = '';
    } else {
      currentVal += ch;
    }
  }
  if (currentVal.length > 0 || currentRow.length > 0) {
    currentRow.push(currentVal.trim());
    rows.push(currentRow);
  }

  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim());

  return rows
    .slice(1)
    .filter((r) => r.some((cell) => cell !== ''))
    .map((r) => {
      const obj = {};
      headers.forEach((h, idx) => {
        obj[h] = r[idx] !== undefined ? r[idx] : '';
      });
      return obj;
    });
}

function loadDefaultOrders(preset = 'default') {
  const fileName = preset === 'stress_test' ? 'sample_orders_stress_test.csv' : 'sample_shopee_orders.csv';
  const filePath = path.join(DATA_DIR, fileName);
  if (!fs.existsSync(filePath)) return [];
  return parseCsvText(fs.readFileSync(filePath, 'utf8'));
}

function loadDefaultTasks() {
  const filePath = path.join(DATA_DIR, 'sample_tasks_5_phong.json');
  if (!fs.existsSync(filePath)) return [];
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function loadDefaultReviews() {
  const filePath = path.join(DATA_DIR, 'sample_app_reviews.csv');
  if (!fs.existsSync(filePath)) return [];
  return parseCsvText(fs.readFileSync(filePath, 'utf8'));
}

/** Seed Kho Tri thức vào bảng knowledge_docs nếu bảng đang trống */
function ensureKnowledgeSeeded() {
  const db = getDb();
  const count = db.prepare('SELECT COUNT(*) AS c FROM knowledge_docs').get()?.c || 0;
  if (count > 0) return;

  if (!fs.existsSync(KNOWLEDGE_JSON_PATH)) return;
  const seedDocs = JSON.parse(fs.readFileSync(KNOWLEDGE_JSON_PATH, 'utf8'));
  const now = new Date().toISOString();

  withTransaction((tx) => {
    const stmt = tx.prepare(
      `INSERT OR REPLACE INTO knowledge_docs
       (doc_id, category, title, allowed_depts_json, keywords_json, content, sort_order, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    seedDocs.forEach((d, idx) => {
      stmt.run(
        String(d.doc_id || `DOC-${idx + 1}`),
        String(d.category || 'Quy định nội bộ'),
        String(d.title || ''),
        JSON.stringify(Array.isArray(d.allowed_depts) ? d.allowed_depts : ['bgd']),
        JSON.stringify(Array.isArray(d.keywords) ? d.keywords : []),
        String(d.content || ''),
        idx,
        now
      );
    });
  });
}

/** Đọc toàn bộ Kho Tri thức & RBAC từ SQLite WAL */
export function loadKnowledgeBase() {
  ensureKnowledgeSeeded();
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT doc_id, category, title, allowed_depts_json, keywords_json, content
       FROM knowledge_docs
       ORDER BY sort_order ASC, doc_id ASC`
    )
    .all();

  return rows.map((r) => ({
    doc_id: r.doc_id,
    category: r.category,
    title: r.title,
    allowed_depts: JSON.parse(r.allowed_depts_json || '["bgd"]'),
    keywords: JSON.parse(r.keywords_json || '[]'),
    content: r.content,
  }));
}

/** Khởi tạo bản ghi dataset_state trong SQLite WAL (migrate từ file JSON cũ nếu có) */
function ensureDatasetSeeded() {
  const db = getDb();
  const existing = db.prepare('SELECT id, tasks_json FROM dataset_state WHERE id = 1').get();
  if (existing) {
    // Tự nâng cấp bộ đầu việc mẫu cũ sang bộ đầu việc trung lập OmniOps Enterprise nếu chưa chỉnh tay
    const rawTasksStr = String(existing.tasks_json || '');
    if (rawTasksStr.includes('Doi soat vi Shopee thang 11 voi MISA') || rawTasksStr.includes('"GV-001"')) {
      const cleanTasks = loadDefaultTasks();
      db.prepare('UPDATE dataset_state SET tasks_json = ?, updated_at = ? WHERE id = 1').run(
        JSON.stringify(cleanTasks),
        new Date().toISOString()
      );
    }
    return;
  }

  let seed = null;
  if (fs.existsSync(LEGACY_STATE_PATH)) {
    try {
      const legacy = JSON.parse(fs.readFileSync(LEGACY_STATE_PATH, 'utf8'));
      if (Array.isArray(legacy.orders) && Array.isArray(legacy.reviews)) {
        seed = {
          presetName: legacy.presetName || 'default',
          ordersSource: legacy.ordersSource || 'sample_shopee_orders.csv',
          reviewsSource: legacy.reviewsSource || 'sample_app_reviews.csv',
          updatedAt: legacy.updatedAt || new Date().toISOString(),
          orders: legacy.orders,
          tasks: Array.isArray(legacy.tasks) ? legacy.tasks : loadDefaultTasks(),
          reviews: legacy.reviews,
        };
      }
    } catch {
      seed = null;
    }
  }

  if (!seed) {
    seed = {
      presetName: 'default',
      ordersSource: 'sample_shopee_orders.csv (5 đơn)',
      reviewsSource: 'sample_app_reviews.csv (18 reviews)',
      updatedAt: new Date().toISOString(),
      orders: loadDefaultOrders('default'),
      tasks: loadDefaultTasks(),
      reviews: loadDefaultReviews(),
    };
  }

  db.prepare(
    `INSERT INTO dataset_state
     (id, preset_name, orders_source, reviews_source, orders_json, tasks_json, reviews_json, updated_at)
     VALUES (1, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    seed.presetName,
    seed.ordersSource,
    seed.reviewsSource,
    JSON.stringify(seed.orders),
    JSON.stringify(seed.tasks),
    JSON.stringify(seed.reviews),
    seed.updatedAt
  );
}

/** Đọc trạng thái dataset đang kích hoạt từ SQLite WAL */
export function getActiveDataset() {
  ensureDatasetSeeded();
  const db = getDb();
  const row = db.prepare('SELECT * FROM dataset_state WHERE id = 1').get();

  return {
    presetName: row.preset_name,
    ordersSource: row.orders_source,
    reviewsSource: row.reviews_source,
    updatedAt: row.updated_at,
    orders: JSON.parse(row.orders_json || '[]'),
    tasks: JSON.parse(row.tasks_json || '[]'),
    reviews: JSON.parse(row.reviews_json || '[]'),
    knowledgeBase: loadKnowledgeBase(),
  };
}

/** Lưu cập nhật dataset đang kích hoạt vào SQLite WAL (ACID atomic write) */
export function saveActiveDataset(state) {
  const db = getDb();
  const updatedAt = new Date().toISOString();

  db.prepare(
    `INSERT OR REPLACE INTO dataset_state
     (id, preset_name, orders_source, reviews_source, orders_json, tasks_json, reviews_json, updated_at)
     VALUES (1, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    state.presetName,
    state.ordersSource,
    state.reviewsSource,
    JSON.stringify(state.orders || []),
    JSON.stringify(state.tasks || []),
    JSON.stringify(state.reviews || []),
    updatedAt
  );

  return {
    presetName: state.presetName,
    ordersSource: state.ordersSource,
    reviewsSource: state.reviewsSource,
    updatedAt,
    orders: state.orders || [],
    tasks: state.tasks || [],
    reviews: state.reviews || [],
    knowledgeBase: loadKnowledgeBase(),
  };
}

/** Chuyển nhanh bộ dữ liệu mẫu (default | stress_test) */
export function switchPreset(presetName) {
  const current = getActiveDataset();
  const safePreset = presetName === 'stress_test' ? 'stress_test' : 'default';
  const nextOrders = loadDefaultOrders(safePreset);
  const nextReviews = loadDefaultReviews();
  const nextTasks = loadDefaultTasks();

  return saveActiveDataset({
    ...current,
    presetName: safePreset,
    ordersSource:
      safePreset === 'stress_test' ? 'sample_orders_stress_test.csv (12 đơn)' : 'sample_shopee_orders.csv (5 đơn)',
    reviewsSource: 'sample_app_reviews.csv (18 reviews)',
    orders: nextOrders,
    tasks: nextTasks,
    reviews: nextReviews,
  });
}

/** Nạp file CSV thực tế do người dùng upload (orders hoặc reviews) */
export function uploadCsvDataset(type, csvText, fileName = 'uploaded.csv') {
  const rows = parseCsvText(csvText);
  if (rows.length === 0) {
    throw new Error('File CSV rỗng hoặc không đúng định dạng có dòng tiêu đề.');
  }

  const current = getActiveDataset();
  if (type === 'orders') {
    const first = rows[0];
    if (!('order_id' in first) || !('doanh_thu_don' in first)) {
      throw new Error('File CSV đơn hàng cần tối thiểu cột `order_id` và `doanh_thu_don`.');
    }
    return saveActiveDataset({
      ...current,
      presetName: 'custom_upload',
      ordersSource: `${fileName} (${rows.length} đơn upload)`,
      orders: rows,
    });
  }

  if (type === 'reviews') {
    const first = rows[0];
    if (!('rating' in first) || !('comment' in first)) {
      throw new Error('File CSV App Reviews cần tối thiểu cột `rating` và `comment`.');
    }
    const normalized = rows.map((r, idx) => ({
      review_id: r.review_id || `RV-UP-${String(idx + 1).padStart(3, '0')}`,
      platform: r.platform || 'App Store',
      country: r.country || 'VN',
      app_version: r.app_version || '2.4.1',
      rating: Number(r.rating || 3),
      category: r.category || 'General',
      comment: r.comment || '',
      created_at: r.created_at || new Date().toISOString().slice(0, 10),
    }));
    return saveActiveDataset({
      ...current,
      presetName: 'custom_upload',
      reviewsSource: `${fileName} (${normalized.length} reviews upload)`,
      reviews: normalized,
    });
  }

  throw new Error(`Loại dataset không hỗ trợ: ${type}`);
}

/** Hợp nhất đơn hàng mới đồng bộ từ Live Connector (Shopee / TikTok / MISA / PMS-POS) */
export function mergeConnectorOrders(incomingOrders = [], sourceLabel = 'Live Connector') {
  const current = getActiveDataset();
  const byId = new Map(current.orders.map((o) => [String(o.order_id), o]));

  let inserted = 0;
  let updated = 0;
  for (const order of incomingOrders) {
    const key = String(order.order_id || '').trim();
    if (!key) continue;
    if (byId.has(key)) {
      byId.set(key, { ...byId.get(key), ...order });
      updated += 1;
    } else {
      byId.set(key, order);
      inserted += 1;
    }
  }

  const merged = Array.from(byId.values());
  const next = saveActiveDataset({
    ...current,
    presetName: 'live_connector',
    ordersSource: `${sourceLabel} (${merged.length} đơn tổng)`,
    orders: merged,
  });

  return { dataset: next, inserted, updated, total: merged.length };
}

/** Hợp nhất đánh giá App Store / Google Play mới kéo từ Live Connector */
export function mergeConnectorReviews(incomingReviews = [], sourceLabel = 'Live Connector') {
  const current = getActiveDataset();
  const byId = new Map(current.reviews.map((r) => [String(r.review_id), r]));

  let inserted = 0;
  let updated = 0;
  for (const rev of incomingReviews) {
    const key = String(rev.review_id || '').trim();
    if (!key) continue;
    if (byId.has(key)) {
      byId.set(key, { ...byId.get(key), ...rev });
      updated += 1;
    } else {
      byId.set(key, rev);
      inserted += 1;
    }
  }

  const merged = Array.from(byId.values());
  const next = saveActiveDataset({
    ...current,
    presetName: 'live_connector',
    reviewsSource: `${sourceLabel} (${merged.length} reviews tổng)`,
    reviews: merged,
  });

  return { dataset: next, inserted, updated, total: merged.length };
}

/** Xử lý / chỉnh sửa 1 đơn hàng đối soát (tự khớp theo SOP hoặc cập nhật số liệu thủ công từ Kế toán/Kho) */
export function resolveReconciliationOrder(orderId, payload = {}) {
  const targetId = String(orderId || '').trim();
  if (!targetId) throw new Error('Thiếu mã đơn hàng cần xử lý.');

  const current = getActiveDataset();
  let found = false;
  const nextOrders = current.orders.map((order) => {
    if (String(order.order_id || '').trim() !== targetId) return order;
    found = true;

    const doanhThu = Number(order.doanh_thu_don || 0);
    const phiSan = Number(order.phi_san || 0);
    const trangThai = String(order.trang_thai_san || 'COMPLETED').toUpperCase();

    if (payload.action === 'manual_edit') {
      return {
        ...order,
        ...(payload.tien_ve_vi !== undefined ? { tien_ve_vi: Number(payload.tien_ve_vi) } : {}),
        ...(payload.doanh_thu_misa !== undefined ? { doanh_thu_misa: Number(payload.doanh_thu_misa) } : {}),
        ...(payload.kho_da_nhap_hoan !== undefined
          ? { kho_da_nhap_hoan: String(payload.kho_da_nhap_hoan).toUpperCase() === 'YES' ? 'YES' : 'NO' }
          : {}),
      };
    }

    // Chế độ auto_fix 1-click chuẩn SOP QT-KHO-01 & QT-KT-02
    if (trangThai === 'RETURNED') {
      return {
        ...order,
        kho_da_nhap_hoan: 'YES',
      };
    }
    return {
      ...order,
      tien_ve_vi: doanhThu - phiSan,
      doanh_thu_misa: doanhThu > 0 ? doanhThu : Number(order.doanh_thu_misa || 0),
    };
  });

  if (!found) throw new Error(`Không tìm thấy đơn hàng ${targetId} trong dữ liệu đối soát.`);
  return saveActiveDataset({ ...current, orders: nextOrders });
}

/** Chốt xử lý toàn bộ các đơn lỗi đang tồn đọng về trạng thái KHOP_100% / HOAN_DA_NHAP_KHO */
export function resolveAllErrorOrders() {
  const current = getActiveDataset();
  let resolvedCount = 0;
  const nextOrders = current.orders.map((order) => {
    const doanhThu = Number(order.doanh_thu_don || 0);
    const phiSan = Number(order.phi_san || 0);
    const tienVeVi = Number(order.tien_ve_vi || 0);
    const misa = Number(order.doanh_thu_misa || 0);
    const trangThai = String(order.trang_thai_san || 'COMPLETED').toUpperCase();
    const nhapHoan = String(order.kho_da_nhap_hoan || 'NO').toUpperCase();

    if (trangThai === 'RETURNED') {
      if (nhapHoan !== 'YES') {
        resolvedCount += 1;
        return { ...order, kho_da_nhap_hoan: 'YES' };
      }
      return order;
    }

    const lech = tienVeVi + phiSan - doanhThu;
    if (misa === 0 || lech !== 0) {
      resolvedCount += 1;
      return {
        ...order,
        tien_ve_vi: doanhThu - phiSan,
        doanh_thu_misa: doanhThu,
      };
    }
    return order;
  });

  const updated = saveActiveDataset({ ...current, orders: nextOrders });
  return { dataset: updated, resolvedCount };
}

/** Cập nhật trạng thái hoặc gia hạn hạn chót cho 1 đầu việc phòng ban */
export function updateDepartmentTask(taskId, patch = {}) {
  const targetId = String(taskId || '').trim();
  if (!targetId) throw new Error('Thiếu mã đầu việc cần cập nhật.');

  const current = getActiveDataset();
  let found = false;
  const nextTasks = current.tasks.map((t) => {
    if (String(t.task_id || '').trim() !== targetId) return t;
    found = true;
    return {
      ...t,
      ...(patch.trang_thai ? { trang_thai: String(patch.trang_thai).trim().toUpperCase() } : {}),
      ...(patch.han_chot ? { han_chot: String(patch.han_chot).trim() } : {}),
      ...(patch.ten_viec ? { ten_viec: String(patch.ten_viec).trim() } : {}),
    };
  });

  if (!found) throw new Error(`Không tìm thấy đầu việc ${targetId}.`);
  return saveActiveDataset({ ...current, tasks: nextTasks });
}
