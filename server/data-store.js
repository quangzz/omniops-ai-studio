/**
 * Quản lý kho dữ liệu động (Single Source of Truth) tại n8n-lab/data/:
 * - Hỗ trợ parse CSV chuẩn RFC-4180 (có dấu ngoặc kép, phẩy trong text, UTF-8 BOM)
 * - Cho phép upload CSV đơn hàng hoặc App Reviews thật ngay khi demo
 * - Cho phép chuyển 1-click giữa bộ mẫu chuẩn và bộ Stress Test
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const ROOT_DIR = path.resolve(__dirname, '..');
export const DATA_DIR = path.join(ROOT_DIR, 'data');
export const REPORTS_DIR = path.join(ROOT_DIR, 'reports');

const ACTIVE_STATE_PATH = path.join(DATA_DIR, 'active_dataset_state.json');

/** Parse chuỗi CSV chuẩn (hỗ trợ UTF-8 BOM và trường có dấu ngoặc kép chứa dấu phẩy) */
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

export function loadKnowledgeBase() {
  const filePath = path.join(DATA_DIR, 'knowledge_base.json');
  if (!fs.existsSync(filePath)) return [];
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

/** Đọc trạng thái dataset đang kích hoạt (hoặc tự khởi tạo từ file mẫu) */
export function getActiveDataset() {
  if (!fs.existsSync(REPORTS_DIR)) fs.mkdirSync(REPORTS_DIR, { recursive: true });

  if (fs.existsSync(ACTIVE_STATE_PATH)) {
    try {
      const saved = JSON.parse(fs.readFileSync(ACTIVE_STATE_PATH, 'utf8'));
      return {
        ...saved,
        knowledgeBase: loadKnowledgeBase(),
      };
    } catch {
      // Nếu file lỗi thì khởi tạo lại bên dưới
    }
  }

  const initial = {
    presetName: 'default',
    ordersSource: 'sample_shopee_orders.csv',
    reviewsSource: 'sample_app_reviews.csv',
    updatedAt: new Date().toISOString(),
    orders: loadDefaultOrders('default'),
    tasks: loadDefaultTasks(),
    reviews: loadDefaultReviews(),
  };
  fs.writeFileSync(ACTIVE_STATE_PATH, JSON.stringify(initial, null, 2), 'utf8');
  return { ...initial, knowledgeBase: loadKnowledgeBase() };
}

/** Lưu cập nhật dataset đang kích hoạt */
function saveActiveDataset(state) {
  const toSave = {
    presetName: state.presetName,
    ordersSource: state.ordersSource,
    reviewsSource: state.reviewsSource,
    updatedAt: new Date().toISOString(),
    orders: state.orders,
    tasks: state.tasks,
    reviews: state.reviews,
  };
  fs.writeFileSync(ACTIVE_STATE_PATH, JSON.stringify(toSave, null, 2), 'utf8');
  return { ...toSave, knowledgeBase: loadKnowledgeBase() };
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
    ordersSource: safePreset === 'stress_test' ? 'sample_orders_stress_test.csv (12 đơn)' : 'sample_shopee_orders.csv (5 đơn)',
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
