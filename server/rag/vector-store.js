/**
 * Vector Store Adapter đa backend cho Hybrid RAG:
 * - Backend 1: Qdrant REST API (`QDRANT_URL`, VD: http://127.0.0.1:6333) với Pre-Filter Metadata `allowed_depts`
 * - Backend 2: PostgreSQL `pgvector` (khi có `DATABASE_URL` và extension `vector`) với Pre-Filter SQL `allowed_depts`
 * - Backend 3: SQLite WAL Embedded Vector Store (mặc định zero-config, lưu vector trong bảng `knowledge_docs`)
 */

import crypto from 'node:crypto';
import { getDb, isFtsAvailable, withTransaction } from '../storage/db.js';
import { getPostgresStatus, searchPgVectorWithRbac, upsertPgVectorDocs } from '../storage/pg-adapter.js';
import { cosineSimilarity, EMBEDDING_DIM, normalizeVietnamese } from './embedding-service.js';

const QDRANT_COLLECTION = process.env.QDRANT_COLLECTION || 'omniops_knowledge_base';

let qdrantState = {
  configured: false,
  online: false,
  url: '',
  collection: QDRANT_COLLECTION,
  error: null,
};

/** Sinh point UUID deterministic từ doc_id cho Qdrant */
function docIdToUuid(docId) {
  const hex = crypto.createHash('md5').update(String(docId)).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function getQdrantHeaders() {
  const headers = { 'Content-Type': 'application/json' };
  const apiKey = String(process.env.QDRANT_API_KEY || '').trim();
  if (apiKey) headers['api-key'] = apiKey;
  return headers;
}

/** Kiểm tra & khởi tạo Collection Qdrant (kèm payload index cho allowed_depts) */
export async function initQdrantCollection() {
  const qdrantUrl = String(process.env.QDRANT_URL || '').trim().replace(/\/+$/, '');
  if (!qdrantUrl) {
    qdrantState = { configured: false, online: false, url: '', collection: QDRANT_COLLECTION, error: null };
    return qdrantState;
  }

  qdrantState.configured = true;
  qdrantState.url = qdrantUrl;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    const check = await fetch(`${qdrantUrl}/collections/${QDRANT_COLLECTION}`, {
      headers: getQdrantHeaders(),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (check.status === 404) {
      await fetch(`${qdrantUrl}/collections/${QDRANT_COLLECTION}`, {
        method: 'PUT',
        headers: getQdrantHeaders(),
        body: JSON.stringify({
          vectors: { size: EMBEDDING_DIM, distance: 'Cosine' },
        }),
      });
      await fetch(`${qdrantUrl}/collections/${QDRANT_COLLECTION}/index`, {
        method: 'PUT',
        headers: getQdrantHeaders(),
        body: JSON.stringify({
          field_name: 'allowed_depts',
          field_schema: 'keyword',
        }),
      });
    }

    qdrantState.online = check.ok || check.status === 404;
    qdrantState.error = null;
    console.log(`[DEBUG][vector-store] Qdrant sẵn sàng tại ${qdrantUrl}/${QDRANT_COLLECTION}`);
  } catch (err) {
    qdrantState.online = false;
    qdrantState.error = err.message;
    console.warn('[DEBUG][vector-store] Qdrant không phản hồi, chạy SQLite WAL Vector Store:', err.message);
  }

  return qdrantState;
}

/** Lưu vectors & chỉ mục FTS5 vào SQLite WAL + đồng bộ lên Qdrant / pgvector nếu đang bật */
export async function persistIndexedDocs(indexedDocs = []) {
  const now = new Date().toISOString();

  withTransaction((tx) => {
    const updateVec = tx.prepare(
      `UPDATE knowledge_docs
       SET embedding_json = ?, embedding_model = ?, content_hash = ?, updated_at = ?
       WHERE doc_id = ?`
    );

    for (const doc of indexedDocs) {
      updateVec.run(
        JSON.stringify(doc.embedding),
        doc.embeddingModel,
        doc.contentHash,
        now,
        doc.doc_id
      );
    }

    if (isFtsAvailable()) {
      tx.prepare('DELETE FROM knowledge_fts').run();
      const insertFts = tx.prepare(
        `INSERT INTO knowledge_fts (doc_id, title, keywords, content, normalized_text)
         VALUES (?, ?, ?, ?, ?)`
      );
      for (const doc of indexedDocs) {
        const kwText = Array.isArray(doc.keywords) ? doc.keywords.join(' ') : '';
        const normText = normalizeVietnamese(`${doc.doc_id} ${doc.category} ${doc.title} ${kwText} ${doc.content}`);
        insertFts.run(doc.doc_id, doc.title, kwText, doc.content, normText);
      }
    }
  });

  // Đồng bộ sang Qdrant nếu đang online
  if (qdrantState.online && qdrantState.url && indexedDocs.length > 0) {
    try {
      const points = indexedDocs.map((doc) => ({
        id: docIdToUuid(doc.doc_id),
        vector: doc.embedding,
        payload: {
          doc_id: doc.doc_id,
          category: doc.category,
          title: doc.title,
          allowed_depts: doc.allowed_depts,
          keywords: doc.keywords,
          content: doc.content,
        },
      }));
      await fetch(`${qdrantState.url}/collections/${QDRANT_COLLECTION}/points?wait=true`, {
        method: 'PUT',
        headers: getQdrantHeaders(),
        body: JSON.stringify({ points }),
      });
    } catch (err) {
      console.warn('[DEBUG][vector-store] Lỗi upsert Qdrant:', err.message);
    }
  }

  // Đồng bộ sang pgvector nếu Postgres đã bật pgvector
  if (getPostgresStatus().pgvectorReady) {
    await upsertPgVectorDocs(indexedDocs).catch((err) => {
      console.warn('[DEBUG][vector-store] Lỗi upsert pgvector:', err.message);
    });
  }
}

/** Đọc toàn bộ tài liệu kèm vector đã index từ SQLite WAL */
export function loadIndexedDocsFromSqlite() {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT doc_id, category, title, allowed_depts_json, keywords_json, content,
              embedding_json, embedding_model, content_hash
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
    embedding: r.embedding_json ? JSON.parse(r.embedding_json) : null,
    embeddingModel: r.embedding_model || null,
    contentHash: r.content_hash || null,
  }));
}

/** Tìm kiếm Dense Vector có PRE-FILTER RBAC (`allowed_depts`) trước bước tính khoảng cách */
export async function searchDenseWithPreFilter({ queryVector, userRole, accessibleDocs, topK = 10 }) {
  const role = String(userRole || 'sale').toLowerCase();

  // Ưu tiên 1: Qdrant với Payload Filter Pre-Filtering
  if (qdrantState.online && qdrantState.url) {
    try {
      const res = await fetch(`${qdrantState.url}/collections/${QDRANT_COLLECTION}/points/search`, {
        method: 'POST',
        headers: getQdrantHeaders(),
        body: JSON.stringify({
          vector: queryVector,
          limit: topK,
          with_payload: true,
          filter: {
            should: [
              { key: 'allowed_depts', match: { value: 'all' } },
              { key: 'allowed_depts', match: { value: role } },
            ],
          },
        }),
      });
      if (res.ok) {
        const data = await res.json();
        const hits = (data.result || []).map((p) => ({
          doc_id: p.payload.doc_id,
          denseScore: Number(p.score || 0),
        }));
        return { backend: 'qdrant_prefiltered', hits };
      }
    } catch (err) {
      console.warn('[DEBUG][vector-store] Qdrant search lỗi, chuyển fallback nội bộ:', err.message);
    }
  }

  // Ưu tiên 2: PostgreSQL pgvector với WHERE allowed_depts && ARRAY['all', role]
  if (getPostgresStatus().pgvectorReady) {
    try {
      const pgHits = await searchPgVectorWithRbac(queryVector, role, topK);
      if (Array.isArray(pgHits) && pgHits.length > 0) {
        return {
          backend: 'pgvector_prefiltered',
          hits: pgHits.map((h) => ({ doc_id: h.doc_id, denseScore: h.denseScore })),
        };
      }
    } catch (err) {
      console.warn('[DEBUG][vector-store] pgvector search lỗi, chuyển fallback SQLite:', err.message);
    }
  }

  // Ưu tiên 3 (Mặc định zero-config): SQLite WAL Pre-Filtered Dense Cosine Search
  const hits = accessibleDocs
    .map((doc) => ({
      doc_id: doc.doc_id,
      denseScore: Array.isArray(doc.embedding) ? cosineSimilarity(queryVector, doc.embedding) : 0,
    }))
    .sort((a, b) => b.denseScore - a.denseScore)
    .slice(0, topK);

  return { backend: 'sqlite_wal_hybrid_vector', hits };
}

/** Trả trạng thái Vector Store cho /api/rag/status và /api/health */
export function getVectorStoreStatus() {
  const docs = loadIndexedDocsFromSqlite();
  const indexedCount = docs.filter((d) => Array.isArray(d.embedding) && d.embedding.length === EMBEDDING_DIM).length;
  const pg = getPostgresStatus();

  let activeBackend = 'sqlite_wal_hybrid_vector';
  if (qdrantState.online) activeBackend = 'qdrant_prefiltered';
  else if (pg.pgvectorReady) activeBackend = 'pgvector_prefiltered';

  return {
    activeBackend,
    embeddingDim: EMBEDDING_DIM,
    embeddingModel: docs[0]?.embeddingModel || 'local-semantic-vietnamese-384d',
    totalDocs: docs.length,
    indexedDocs: indexedCount,
    fts5Enabled: isFtsAvailable(),
    qdrant: { ...qdrantState },
    pgvectorReady: pg.pgvectorReady,
  };
}
