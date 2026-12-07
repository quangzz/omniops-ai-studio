/**
 * Lớp Lưu trữ Production-Scale cho OmniOps AI Studio:
 * - Mặc định chạy SQLite chế độ WAL (Write-Ahead Logging) tích hợp sẵn trên Node v22 (`node:sqlite`),
 *   hỗ trợ nhiều reader đọc đồng thời không khóa writer, ACID transaction, busy_timeout 5s và FTS5 BM25.
 * - Sẵn sàng mở rộng sang PostgreSQL + pgvector khi cấu hình biến môi trường `DATABASE_URL`.
 * - Tự động migrate dữ liệu từ các file JSON legacy (`admin_config.json`, `active_dataset_state.json`,
 *   `analytics_events.json`, `knowledge_base.json`) vào DB ở lần chạy đầu tiên.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { getPostgresStatus, initPostgresAdapter } from './pg-adapter.js';
import { initErpSchema } from '../erp/erp-schema.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const ROOT_DIR = path.resolve(__dirname, '../..');
export const DATA_DIR = path.join(ROOT_DIR, 'data');
export const REPORTS_DIR = path.join(ROOT_DIR, 'reports');

export const DB_PATH = process.env.SQLITE_DB_PATH
  ? path.resolve(process.env.SQLITE_DB_PATH)
  : path.join(DATA_DIR, 'omniops.sqlite');

let dbInstance = null;
let ftsAvailable = false;

/** Khởi tạo toàn bộ schema chuẩn quan hệ + FTS5 trong SQLite WAL */
function initializeSchema(db) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    PRAGMA temp_store = MEMORY;
    PRAGMA cache_size = -16000;

    CREATE TABLE IF NOT EXISTS dataset_state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      preset_name TEXT NOT NULL,
      orders_source TEXT NOT NULL,
      reviews_source TEXT NOT NULL,
      orders_json TEXT NOT NULL,
      tasks_json TEXT NOT NULL,
      reviews_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_config (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS knowledge_docs (
      doc_id TEXT PRIMARY KEY,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      allowed_depts_json TEXT NOT NULL,
      keywords_json TEXT NOT NULL,
      content TEXT NOT NULL,
      embedding_json TEXT,
      embedding_model TEXT,
      content_hash TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS analytics_events (
      id TEXT PRIMARY KEY,
      event_name TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_analytics_events_name ON analytics_events (event_name);
    CREATE INDEX IF NOT EXISTS idx_analytics_events_created ON analytics_events (created_at DESC);

    CREATE TABLE IF NOT EXISTS agent_runs (
      job_id TEXT PRIMARY KEY,
      mode TEXT NOT NULL,
      execution_mode TEXT NOT NULL,
      user_role TEXT NOT NULL,
      user_email TEXT,
      engine TEXT NOT NULL,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      rbac_blocked INTEGER NOT NULL DEFAULT 0,
      agents_invoked_json TEXT NOT NULL,
      estimated_tokens INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_agent_runs_created ON agent_runs (created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_agent_runs_role ON agent_runs (user_role);

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      password_hash TEXT,
      role TEXT NOT NULL,
      is_admin INTEGER NOT NULL DEFAULT 0,
      provider TEXT NOT NULL DEFAULT 'local',
      provider_sub TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_users_email ON users (email);

    CREATE TABLE IF NOT EXISTS revoked_tokens (
      jti TEXT PRIMARY KEY,
      revoked_at TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS job_queue (
      job_id TEXT PRIMARY KEY,
      queue_name TEXT NOT NULL DEFAULT 'agent-runs',
      status TEXT NOT NULL,
      priority INTEGER NOT NULL DEFAULT 5,
      payload_json TEXT NOT NULL,
      result_json TEXT,
      error TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 2,
      worker_id TEXT,
      created_at TEXT NOT NULL,
      started_at TEXT,
      finished_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_job_queue_status ON job_queue (status, priority DESC, created_at ASC);

    CREATE TABLE IF NOT EXISTS connector_configs (
      connector_id TEXT PRIMARY KEY,
      connector_type TEXT NOT NULL,
      name TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      config_json TEXT NOT NULL,
      last_sync_at TEXT,
      last_status TEXT,
      last_message TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS connector_sync_logs (
      id TEXT PRIMARY KEY,
      connector_id TEXT NOT NULL,
      direction TEXT NOT NULL,
      mode TEXT NOT NULL,
      status TEXT NOT NULL,
      items_processed INTEGER NOT NULL DEFAULT 0,
      message TEXT NOT NULL,
      detail_json TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_connector_logs_created ON connector_sync_logs (created_at DESC);
  `);

  // Tạo bảng ảo FTS5 cho tìm kiếm BM25 tốc độ cao (nếu build SQLite hỗ trợ FTS5)
  try {
    db.exec(`
      CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_fts USING fts5(
        doc_id UNINDEXED,
        title,
        keywords,
        content,
        normalized_text
      );
    `);
    ftsAvailable = true;
  } catch (err) {
    ftsAvailable = false;
    console.warn('[DEBUG][db] FTS5 không khả dụng trong build SQLite, dùng bộ tính BM25 thuần JS:', err.message);
  }

  // Khởi tạo toàn bộ bảng ERP Phase 1 (Kho, Master SKU, BOM, Sổ cái Tồn kho bất biến)
  initErpSchema(db);
}

/** Lấy singleton DatabaseSync kết nối SQLite WAL */
export function getDb() {
  if (dbInstance) return dbInstance;

  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  fs.mkdirSync(REPORTS_DIR, { recursive: true });

  dbInstance = new DatabaseSync(DB_PATH);
  initializeSchema(dbInstance);

  const walRow = dbInstance.prepare('PRAGMA journal_mode;').get();
  console.log('[DEBUG][db] SQLite WAL sẵn sàng tại:', DB_PATH, '| journal_mode =', walRow?.journal_mode, '| fts5 =', ftsAvailable);
  return dbInstance;
}

/** Thực thi nhóm thao tác ghi trong một ACID Transaction */
export function withTransaction(fn) {
  const db = getDb();
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn(db);
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Bỏ qua lỗi rollback nếu transaction đã tự hủy
    }
    throw err;
  }
}

/** Kiểm tra FTS5 có sẵn sàng hay không */
export function isFtsAvailable() {
  getDb();
  return ftsAvailable;
}

/** Đồng bộ một lần kết nối PostgreSQL nếu có DATABASE_URL */
export async function initStorageEngines() {
  getDb();
  const pg = await initPostgresAdapter();
  return getStorageStatus(pg);
}

/** Báo cáo trạng thái tầng Storage cho /api/health và Tab Kiến trúc */
export function getStorageStatus(pgOverride) {
  const db = getDb();
  const walRow = db.prepare('PRAGMA journal_mode;').get();
  const sizeBytes = fs.existsSync(DB_PATH) ? fs.statSync(DB_PATH).size : 0;
  const pg = pgOverride || getPostgresStatus();

  const counts = {
    knowledgeDocs: db.prepare('SELECT COUNT(*) AS c FROM knowledge_docs').get()?.c || 0,
    users: db.prepare('SELECT COUNT(*) AS c FROM users').get()?.c || 0,
    agentRuns: db.prepare('SELECT COUNT(*) AS c FROM agent_runs').get()?.c || 0,
    analyticsEvents: db.prepare('SELECT COUNT(*) AS c FROM analytics_events').get()?.c || 0,
    connectors: db.prepare('SELECT COUNT(*) AS c FROM connector_configs').get()?.c || 0,
  };

  return {
    engine: pg.connected ? 'postgres_plus_sqlite_wal' : 'sqlite_wal',
    journalMode: String(walRow?.journal_mode || 'wal').toUpperCase(),
    fts5Enabled: ftsAvailable,
    dbFile: path.basename(DB_PATH),
    dbSizeBytes: sizeBytes,
    postgres: pg,
    counts,
  };
}
