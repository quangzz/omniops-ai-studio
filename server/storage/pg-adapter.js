/**
 * Adapter kết nối PostgreSQL + pgvector (chế độ Production Scale khi cấu hình DATABASE_URL).
 * - Quản lý Connection Pool (pg.Pool) có timeout & health check
 * - Tự động khởi tạo schema quan hệ & bảng vector (nếu PostgreSQL có extension pgvector)
 * - Cho phép hệ thống nâng cấp liền mạch từ SQLite WAL local lên PostgreSQL cluster mà không đổi API
 */

import pg from 'pg';

const { Pool } = pg;

let pgPool = null;
let pgStatus = {
  configured: false,
  connected: false,
  pgvectorReady: false,
  error: null,
};

/** Khởi tạo kết nối PostgreSQL nếu có biến môi trường DATABASE_URL */
export async function initPostgresAdapter() {
  const connStr = String(process.env.DATABASE_URL || '').trim();
  if (!connStr) {
    pgStatus = { configured: false, connected: false, pgvectorReady: false, error: null };
    return pgStatus;
  }

  pgStatus.configured = true;
  try {
    pgPool = new Pool({
      connectionString: connStr,
      max: Number(process.env.PG_POOL_MAX || 12),
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 4000,
    });

    const client = await pgPool.connect();
    try {
      await client.query('SELECT 1');
      pgStatus.connected = true;
      pgStatus.error = null;

      // Tạo bảng cốt lõi trên PostgreSQL
      await client.query(`
        CREATE TABLE IF NOT EXISTS omniops_kv (
          key TEXT PRIMARY KEY,
          value_json JSONB NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE TABLE IF NOT EXISTS omniops_agent_runs (
          job_id TEXT PRIMARY KEY,
          mode TEXT NOT NULL,
          execution_mode TEXT NOT NULL,
          user_role TEXT NOT NULL,
          user_email TEXT,
          engine TEXT NOT NULL,
          duration_ms INTEGER NOT NULL DEFAULT 0,
          rbac_blocked BOOLEAN NOT NULL DEFAULT FALSE,
          agents_invoked JSONB NOT NULL DEFAULT '[]'::jsonb,
          estimated_tokens INTEGER NOT NULL DEFAULT 0,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE TABLE IF NOT EXISTS omniops_analytics_events (
          id TEXT PRIMARY KEY,
          event_name TEXT NOT NULL,
          payload JSONB NOT NULL DEFAULT '{}'::jsonb,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      // Kiểm tra & kích hoạt pgvector cho Hybrid Vector Search (nếu Postgres hỗ trợ)
      try {
        await client.query('CREATE EXTENSION IF NOT EXISTS vector;');
        await client.query(`
          CREATE TABLE IF NOT EXISTS omniops_kb_vectors (
            doc_id TEXT PRIMARY KEY,
            category TEXT NOT NULL,
            title TEXT NOT NULL,
            allowed_depts TEXT[] NOT NULL,
            keywords TEXT[] NOT NULL,
            content TEXT NOT NULL,
            embedding vector(384),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE INDEX IF NOT EXISTS idx_kb_allowed_depts ON omniops_kb_vectors USING GIN (allowed_depts);
        `);
        pgStatus.pgvectorReady = true;
      } catch (vecErr) {
        pgStatus.pgvectorReady = false;
        console.warn('[DEBUG][pg-adapter] Extension pgvector chưa sẵn sàng trên Postgres:', vecErr.message);
      }
    } finally {
      client.release();
    }

    console.log('[DEBUG][pg-adapter] Kết nối PostgreSQL thành công | pgvector =', pgStatus.pgvectorReady);
  } catch (err) {
    pgStatus.connected = false;
    pgStatus.error = err.message;
    console.warn('[DEBUG][pg-adapter] Không thể kết nối PostgreSQL, tiếp tục chạy bằng SQLite WAL:', err.message);
  }

  return pgStatus;
}

/** Kiểm tra pool hiện tại */
export function getPostgresPool() {
  return pgStatus.connected ? pgPool : null;
}

/** Trả trạng thái kết nối PostgreSQL & pgvector */
export function getPostgresStatus() {
  return { ...pgStatus };
}

/** Upsert danh sách vector tài liệu lên pgvector (Pre-Filter RBAC bằng cột TEXT[] allowed_depts) */
export async function upsertPgVectorDocs(docsWithVectors = []) {
  const pool = getPostgresPool();
  if (!pool || !pgStatus.pgvectorReady) return { synced: 0, skipped: true };

  let synced = 0;
  for (const doc of docsWithVectors) {
    if (!Array.isArray(doc.embedding) || doc.embedding.length === 0) continue;
    const vecLiteral = `[${doc.embedding.join(',')}]`;
    await pool.query(
      `INSERT INTO omniops_kb_vectors (doc_id, category, title, allowed_depts, keywords, content, embedding, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7::vector, NOW())
       ON CONFLICT (doc_id) DO UPDATE SET
         category = EXCLUDED.category,
         title = EXCLUDED.title,
         allowed_depts = EXCLUDED.allowed_depts,
         keywords = EXCLUDED.keywords,
         content = EXCLUDED.content,
         embedding = EXCLUDED.embedding,
         updated_at = NOW()`,
      [
        doc.doc_id,
        doc.category || 'Quy định nội bộ',
        doc.title || '',
        doc.allowed_depts || ['bgd'],
        doc.keywords || [],
        doc.content || '',
        vecLiteral,
      ]
    );
    synced += 1;
  }
  return { synced, skipped: false };
}

/** Tìm kiếm Dense Vector trên pgvector có Pre-Filter RBAC (allowed_depts) trước bước so khớp cosine */
export async function searchPgVectorWithRbac(queryVector, userRole, topK = 5) {
  const pool = getPostgresPool();
  if (!pool || !pgStatus.pgvectorReady || !Array.isArray(queryVector)) return null;

  const vecLiteral = `[${queryVector.join(',')}]`;
  const role = String(userRole || 'sale').toLowerCase();

  // Pre-Filter bắt buộc theo allowed_depts trước khi xếp hạng khoảng cách cosine
  const { rows } = await pool.query(
    `SELECT doc_id, category, title, allowed_depts, keywords, content,
            1 - (embedding <=> $1::vector) AS cosine_score
     FROM omniops_kb_vectors
     WHERE allowed_depts && ARRAY['all', $2]::text[]
     ORDER BY embedding <=> $1::vector
     LIMIT $3`,
    [vecLiteral, role, topK]
  );

  return rows.map((r) => ({
    doc_id: r.doc_id,
    category: r.category,
    title: r.title,
    allowed_depts: r.allowed_depts,
    keywords: r.keywords,
    content: r.content,
    denseScore: Number(r.cosine_score || 0),
  }));
}
