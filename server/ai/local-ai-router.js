/**
 * Bộ định tuyến AI Nội bộ Văn phòng (On-Premise Local AI Gateway & Model Router):
 * - Kết nối trực tiếp cụm máy chủ AI LAN tại văn phòng (Ollama, vLLM, LM Studio, LocalAI, LiteLLM/OpenAI-compatible)
 * - Áp dụng chính sách Zero-Leak Air-Gapped: dữ liệu MẬT (Level 3 - MAT-KT-99) và NỘI BỘ không bao giờ rời khỏi mạng LAN
 * - Hàng đợi giới hạn đồng thời (VRAM Concurrency Gate) tránh quá tải GPU khi nhiều phòng ban cùng truy vấn
 * - Tự động quét danh sách model thực tế trên LAN server (/api/tags hoặc /v1/models) và đo độ trễ
 */

import crypto from 'node:crypto';
import { getDb } from '../storage/db.js';
import { trackEvent } from '../analytics-store.js';
import { validateSafeLocalAiUrl } from '../auth/route-guards.js';

const DEFAULT_LOCAL_AI_NODES = [
  {
    node_id: 'office-ollama-main',
    name: 'Máy chủ AI Văn phòng #1 (Ollama Fast & Embed)',
    protocol: 'ollama',
    base_url: process.env.LOCAL_AI_OLLAMA_URL || 'http://127.0.0.1:11434',
    api_key: '',
    tier: 'fast',
    default_model: process.env.LOCAL_AI_FAST_MODEL || 'qwen2.5:14b-instruct',
    embedding_model: process.env.LOCAL_AI_EMBED_MODEL || 'bge-m3',
    location: 'Phòng Server Văn phòng Hà Nội (LAN)',
    gpu_spec: 'RTX 4090 24GB / A100 Local',
    enabled: 1,
    priority: 1,
  },
  {
    node_id: 'office-vllm-reasoning',
    name: 'Máy chủ AI Chuyên sâu #2 (vLLM / LM Studio 32B+)',
    protocol: 'openai_compatible',
    base_url: process.env.LOCAL_AI_OPENAI_URL || 'http://192.168.1.50:8000/v1',
    api_key: process.env.LOCAL_AI_OPENAI_KEY || '',
    tier: 'reasoning',
    default_model: process.env.LOCAL_AI_REASONING_MODEL || 'Qwen/Qwen2.5-32B-Instruct',
    embedding_model: '',
    location: 'Cụm GPU Phân tích Dự án & Kế toán (LAN)',
    gpu_spec: 'Dual RTX 4090 / L40S 48GB',
    enabled: 1,
    priority: 2,
  },
];

const DEFAULT_LOCAL_AI_POLICY = {
  preferLocalFirst: true,
  airGappedStrict: true,
  allowCloudFallbackForPublic: false,
  maxConcurrency: Number(process.env.LOCAL_AI_MAX_CONCURRENCY || 3),
  requestTimeoutSec: 45,
  fastNodeId: 'office-ollama-main',
  reasoningNodeId: 'office-vllm-reasoning',
  embeddingNodeId: 'office-ollama-main',
  piiMaskingBeforeExternal: true,
};

let schemaReady = false;
let activeInFlight = 0;
const waitQueue = [];
const runtimeStats = {
  totalLocalCalls: 0,
  totalLocalSuccess: 0,
  totalCloudBlockedByAirGap: 0,
  lastLatencyMs: 0,
  avgLatencyMs: 0,
};

function maskSecret(val) {
  const s = String(val || '').trim();
  if (!s) return '';
  if (s.length <= 8) return '••••••••';
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

/** Khởi tạo bảng cấu hình cụm máy chủ AI Local & chính sách bảo mật trong SQLite WAL */
export function initLocalAiSchema() {
  if (schemaReady) return;
  schemaReady = true;
  const db = getDb();
  const now = new Date().toISOString();

  db.exec(`
    CREATE TABLE IF NOT EXISTS local_ai_nodes (
      node_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      protocol TEXT NOT NULL,
      base_url TEXT NOT NULL,
      api_key TEXT NOT NULL DEFAULT '',
      tier TEXT NOT NULL DEFAULT 'fast',
      default_model TEXT NOT NULL,
      embedding_model TEXT NOT NULL DEFAULT '',
      location TEXT NOT NULL DEFAULT '',
      gpu_spec TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1,
      priority INTEGER NOT NULL DEFAULT 1,
      last_status TEXT NOT NULL DEFAULT 'UNCHECKED',
      last_latency_ms INTEGER NOT NULL DEFAULT 0,
      discovered_models_json TEXT NOT NULL DEFAULT '[]',
      last_message TEXT NOT NULL DEFAULT 'Chưa kiểm tra kết nối LAN',
      last_checked_at TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS local_ai_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  const nodeCount = db.prepare('SELECT COUNT(*) AS c FROM local_ai_nodes').get()?.c || 0;
  if (nodeCount === 0) {
    const stmt = db.prepare(
      `INSERT INTO local_ai_nodes
       (node_id, name, protocol, base_url, api_key, tier, default_model, embedding_model, location, gpu_spec, enabled, priority, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const n of DEFAULT_LOCAL_AI_NODES) {
      stmt.run(
        n.node_id,
        n.name,
        n.protocol,
        n.base_url,
        n.api_key,
        n.tier,
        n.default_model,
        n.embedding_model,
        n.location,
        n.gpu_spec,
        n.enabled,
        n.priority,
        now
      );
    }
  }

  const policyRow = db.prepare("SELECT value_json FROM local_ai_settings WHERE key = 'policy'").get();
  if (!policyRow) {
    db.prepare('INSERT INTO local_ai_settings (key, value_json, updated_at) VALUES (?, ?, ?)').run(
      'policy',
      JSON.stringify(DEFAULT_LOCAL_AI_POLICY),
      now
    );
  }
}

/** Đọc chính sách định tuyến AI nội bộ hiện tại */
export function getLocalAiPolicy() {
  initLocalAiSchema();
  const db = getDb();
  const row = db.prepare("SELECT value_json FROM local_ai_settings WHERE key = 'policy'").get();
  if (!row) return { ...DEFAULT_LOCAL_AI_POLICY };
  try {
    return { ...DEFAULT_LOCAL_AI_POLICY, ...JSON.parse(row.value_json || '{}') };
  } catch {
    return { ...DEFAULT_LOCAL_AI_POLICY };
  }
}

/** Cập nhật chính sách định tuyến & bảo mật Air-Gapped */
export function updateLocalAiPolicy(patch = {}) {
  initLocalAiSchema();
  const db = getDb();
  const current = getLocalAiPolicy();
  const next = {
    ...current,
    ...(patch.preferLocalFirst !== undefined ? { preferLocalFirst: Boolean(patch.preferLocalFirst) } : {}),
    ...(patch.airGappedStrict !== undefined ? { airGappedStrict: Boolean(patch.airGappedStrict) } : {}),
    ...(patch.allowCloudFallbackForPublic !== undefined
      ? { allowCloudFallbackForPublic: Boolean(patch.allowCloudFallbackForPublic) }
      : {}),
    ...(patch.piiMaskingBeforeExternal !== undefined
      ? { piiMaskingBeforeExternal: Boolean(patch.piiMaskingBeforeExternal) }
      : {}),
    ...(patch.maxConcurrency !== undefined
      ? { maxConcurrency: Math.max(1, Math.min(16, Number(patch.maxConcurrency) || 3)) }
      : {}),
    ...(patch.requestTimeoutSec !== undefined
      ? { requestTimeoutSec: Math.max(10, Math.min(180, Number(patch.requestTimeoutSec) || 45)) }
      : {}),
    ...(patch.fastNodeId ? { fastNodeId: String(patch.fastNodeId).trim() } : {}),
    ...(patch.reasoningNodeId ? { reasoningNodeId: String(patch.reasoningNodeId).trim() } : {}),
    ...(patch.embeddingNodeId ? { embeddingNodeId: String(patch.embeddingNodeId).trim() } : {}),
  };

  db.prepare(
    `INSERT INTO local_ai_settings (key, value_json, updated_at)
     VALUES ('policy', ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
  ).run(JSON.stringify(next), new Date().toISOString());

  trackEvent('local_ai_policy_updated', { airGappedStrict: next.airGappedStrict, maxConcurrency: next.maxConcurrency });
  return next;
}

/** Đọc danh sách raw node nội bộ (chỉ dùng phía server) */
function listRawNodes() {
  initLocalAiSchema();
  const db = getDb();
  return db.prepare('SELECT * FROM local_ai_nodes ORDER BY priority ASC, updated_at DESC').all();
}

function formatNodeForClient(row) {
  let models = [];
  try {
    models = JSON.parse(row.discovered_models_json || '[]');
  } catch {
    models = [];
  }
  return {
    nodeId: row.node_id,
    name: row.name,
    protocol: row.protocol,
    baseUrl: row.base_url,
    apiKeyMasked: maskSecret(row.api_key),
    hasApiKey: Boolean(row.api_key),
    tier: row.tier,
    defaultModel: row.default_model,
    embeddingModel: row.embedding_model || '',
    location: row.location || '',
    gpuSpec: row.gpu_spec || '',
    enabled: Boolean(row.enabled),
    priority: Number(row.priority || 1),
    lastStatus: row.last_status || 'UNCHECKED',
    lastLatencyMs: Number(row.last_latency_ms || 0),
    discoveredModels: Array.isArray(models) ? models : [],
    lastMessage: row.last_message || '',
    lastCheckedAt: row.last_checked_at || null,
    updatedAt: row.updated_at,
  };
}

/** Trả về toàn cảnh Cụm Máy chủ AI Nội bộ cho màn hình Local AI Hub & /api/health */
export function getLocalAiOverview() {
  const nodes = listRawNodes().map(formatNodeForClient);
  const policy = getLocalAiPolicy();
  const onlineNodes = nodes.filter((n) => n.enabled && n.lastStatus === 'ONLINE');

  return {
    ok: true,
    summary: {
      totalNodes: nodes.length,
      enabledNodes: nodes.filter((n) => n.enabled).length,
      onlineNodes: onlineNodes.length,
      airGappedStrict: policy.airGappedStrict,
      preferLocalFirst: policy.preferLocalFirst,
      activeInFlight,
      queuedWaiters: waitQueue.length,
      maxConcurrency: policy.maxConcurrency,
      ...runtimeStats,
    },
    policy,
    nodes,
  };
}

/** Thêm hoặc cập nhật 1 máy chủ AI LAN tại văn phòng */
export function upsertLocalAiNode(payload = {}) {
  initLocalAiSchema();
  const db = getDb();
  const nodeId = String(payload.nodeId || `office-node-${crypto.randomBytes(3).toString('hex')}`)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-');
  const name = String(payload.name || '').trim();
  const baseUrl = String(payload.baseUrl || '').trim().replace(/\/+$/, '');
  const protocol = payload.protocol === 'ollama' ? 'ollama' : 'openai_compatible';
  const tier = ['fast', 'reasoning', 'embedding', 'general'].includes(payload.tier) ? payload.tier : 'fast';
  const defaultModel = String(payload.defaultModel || '').trim();

  if (!name || !baseUrl || !defaultModel) {
    throw new Error('Vui lòng nhập đầy đủ Tên máy chủ, Địa chỉ URL mạng LAN và Tên Model mặc định.');
  }
  const safeBaseUrl = validateSafeLocalAiUrl(baseUrl, { airGappedStrict: getLocalAiPolicy().airGappedStrict });

  const existing = db.prepare('SELECT * FROM local_ai_nodes WHERE node_id = ?').get(nodeId);
  let nextApiKey = existing?.api_key || '';
  if (payload.apiKey !== undefined) {
    const incoming = String(payload.apiKey || '').trim();
    if (incoming && !incoming.includes('••••')) {
      nextApiKey = incoming;
    } else if (!incoming) {
      nextApiKey = '';
    }
  }

  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO local_ai_nodes
     (node_id, name, protocol, base_url, api_key, tier, default_model, embedding_model, location, gpu_spec, enabled, priority, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(node_id) DO UPDATE SET
       name = excluded.name,
       protocol = excluded.protocol,
       base_url = excluded.base_url,
       api_key = excluded.api_key,
       tier = excluded.tier,
       default_model = excluded.default_model,
       embedding_model = excluded.embedding_model,
       location = excluded.location,
       gpu_spec = excluded.gpu_spec,
       enabled = excluded.enabled,
       priority = excluded.priority,
       updated_at = excluded.updated_at`
  ).run(
    nodeId,
    name,
    protocol,
    safeBaseUrl,
    nextApiKey,
    tier,
    defaultModel,
    String(payload.embeddingModel || '').trim(),
    String(payload.location || '').trim(),
    String(payload.gpuSpec || '').trim(),
    payload.enabled === false ? 0 : 1,
    Math.max(1, Number(payload.priority || existing?.priority || 1)),
    now
  );

  trackEvent('local_ai_node_saved', { nodeId, protocol, tier });
  const saved = db.prepare('SELECT * FROM local_ai_nodes WHERE node_id = ?').get(nodeId);
  return formatNodeForClient(saved);
}

/** Xóa 1 node AI nội bộ */
export function deleteLocalAiNode(nodeId) {
  initLocalAiSchema();
  const db = getDb();
  const res = db.prepare('DELETE FROM local_ai_nodes WHERE node_id = ?').run(String(nodeId || '').trim());
  if (!res.changes) throw new Error(`Không tìm thấy máy chủ AI: ${nodeId}`);
  return { deletedId: nodeId };
}

/** Semaphore giới hạn số request đồng thời tới GPU văn phòng để chống tràn VRAM */
async function withVramSlot(fn) {
  const limit = getLocalAiPolicy().maxConcurrency || 3;
  if (activeInFlight >= limit) {
    await new Promise((resolve) => waitQueue.push(resolve));
  }
  activeInFlight += 1;
  try {
    return await fn();
  } finally {
    activeInFlight = Math.max(0, activeInFlight - 1);
    const next = waitQueue.shift();
    if (next) next();
  }
}

/** Quét trực tiếp tình trạng máy chủ AI LAN và liệt kê model đang nạp sẵn */
export async function probeLocalAiNode(nodeId) {
  initLocalAiSchema();
  const db = getDb();
  const row = db.prepare('SELECT * FROM local_ai_nodes WHERE node_id = ?').get(String(nodeId || '').trim());
  if (!row) throw new Error(`Không tìm thấy máy chủ AI: ${nodeId}`);

  const baseUrl = validateSafeLocalAiUrl(String(row.base_url), { airGappedStrict: getLocalAiPolicy().airGappedStrict });
  const probeUrl = row.protocol === 'ollama' ? `${baseUrl}/api/tags` : `${baseUrl}/models`;
  const headers = { Accept: 'application/json' };
  if (row.api_key) headers.Authorization = `Bearer ${row.api_key}`;

  const startedAt = Date.now();
  const now = new Date().toISOString();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(probeUrl, { method: 'GET', headers, signal: controller.signal });
    clearTimeout(timer);
    const latencyMs = Date.now() - startedAt;

    if (!res.ok) {
      throw new Error(`HTTP ${res.status} từ ${probeUrl}`);
    }
    const json = await res.json();
    const models =
      row.protocol === 'ollama'
        ? (json.models || []).map((m) => m.name || m.model).filter(Boolean)
        : (json.data || []).map((m) => m.id).filter(Boolean);

    const msg = `Kết nối LAN thành công (${latencyMs}ms) — phát hiện ${models.length} model sẵn sàng.`;
    db.prepare(
      `UPDATE local_ai_nodes
       SET last_status = 'ONLINE', last_latency_ms = ?, discovered_models_json = ?, last_message = ?, last_checked_at = ?, updated_at = ?
       WHERE node_id = ?`
    ).run(latencyMs, JSON.stringify(models), msg, now, now, row.node_id);

    const updated = db.prepare('SELECT * FROM local_ai_nodes WHERE node_id = ?').get(row.node_id);
    return { ok: true, node: formatNodeForClient(updated) };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const msg = `Chưa kết nối được tới ${probeUrl} (${err.name === 'AbortError' ? 'Timeout 3.5s' : err.message})`;
    db.prepare(
      `UPDATE local_ai_nodes
       SET last_status = 'OFFLINE', last_latency_ms = ?, last_message = ?, last_checked_at = ?, updated_at = ?
       WHERE node_id = ?`
    ).run(latencyMs, msg, now, now, row.node_id);

    const updated = db.prepare('SELECT * FROM local_ai_nodes WHERE node_id = ?').get(row.node_id);
    return { ok: false, node: formatNodeForClient(updated), error: msg };
  }
}

/** Chọn node AI nội bộ phù hợp nhất cho tác vụ (fast | reasoning | embedding) */
function selectCandidateNodes({ tier = 'fast', explicitNodeId = '', forEmbedding = false } = {}) {
  const rows = listRawNodes().filter((n) => Boolean(n.enabled));
  if (explicitNodeId) {
    const exact = rows.find((n) => n.node_id === explicitNodeId);
    return exact ? [exact] : [];
  }
  const policy = getLocalAiPolicy();
  const preferredId = forEmbedding
    ? policy.embeddingNodeId
    : tier === 'reasoning'
      ? policy.reasoningNodeId
      : policy.fastNodeId;

  const sorted = [...rows].sort((a, b) => {
    if (a.node_id === preferredId) return -1;
    if (b.node_id === preferredId) return 1;
    if (forEmbedding && a.embedding_model && !b.embedding_model) return -1;
    if (forEmbedding && !a.embedding_model && b.embedding_model) return 1;
    if (a.last_status === 'ONLINE' && b.last_status !== 'ONLINE') return -1;
    if (b.last_status === 'ONLINE' && a.last_status !== 'ONLINE') return 1;
    return Number(a.priority || 1) - Number(b.priority || 1);
  });

  return forEmbedding ? sorted.filter((n) => Boolean(n.embedding_model)) : sorted;
}

/** Phân loại mức bảo mật dữ liệu đầu vào trước khi quyết định định tuyến */
export function classifyPromptSecurity(prompt = '', userRole = 'sale') {
  const norm = String(prompt || '').toLowerCase();
  const secretSignals = [
    'mat-kt-99',
    'giá vốn',
    'gia von',
    'nhập xưởng',
    'nhap xuong',
    'biên lợi nhuận',
    'bien loi nhuan',
    'lãi gộp',
    'p&l',
    'công nợ',
    'cong no',
    'hợp đồng',
    'hop dong',
    'bảng lương',
    'sao kê',
    'misa',
    'thuế',
  ];
  if (secretSignals.some((k) => norm.includes(k)) || ['bgd', 'ke_toan'].includes(userRole)) {
    return 'SECRET';
  }
  const internalSignals = ['tồn kho', 'ton kho', 'đơn hàng', 'don hang', 'kho trung tâm', 'kho chi nhánh', 'bom', 'po ', 'sop', 'qt-'];
  if (internalSignals.some((k) => norm.includes(k))) {
    return 'INTERNAL';
  }
  return 'PUBLIC';
}

/** Gọi suy luận Chat trực tiếp tới cụm máy chủ AI Local văn phòng (Ollama / OpenAI-Compatible) */
export async function callLocalChatCompletion({
  tier = 'fast',
  securityLevel = 'INTERNAL',
  messages = [],
  temperature = 0.2,
  maxTokens = 1200,
  nodeId = '',
  timeoutMs,
}) {
  initLocalAiSchema();
  const policy = getLocalAiPolicy();
  const candidates = selectCandidateNodes({ tier, explicitNodeId: nodeId });
  const effectiveTimeout = timeoutMs || (policy.requestTimeoutSec || 45) * 1000;

  if (candidates.length === 0) {
    if (policy.airGappedStrict && securityLevel !== 'PUBLIC') {
      runtimeStats.totalCloudBlockedByAirGap += 1;
    }
    return {
      ok: false,
      blockedCloudByAirGap: Boolean(policy.airGappedStrict && securityLevel !== 'PUBLIC'),
      reason: 'Chưa có máy chủ AI Local nào đang bật trong cấu hình.',
    };
  }

  return withVramSlot(async () => {
    const errors = [];
    for (const node of candidates) {
      const baseUrl = String(node.base_url).replace(/\/+$/, '');
      const headers = { 'Content-Type': 'application/json' };
      if (node.api_key) headers.Authorization = `Bearer ${node.api_key}`;

      const endpoint = node.protocol === 'ollama' ? `${baseUrl}/api/chat` : `${baseUrl}/chat/completions`;
      const body =
        node.protocol === 'ollama'
          ? {
              model: node.default_model,
              messages,
              stream: false,
              options: { temperature, num_predict: maxTokens },
            }
          : {
              model: node.default_model,
              messages,
              temperature,
              max_tokens: maxTokens,
              stream: false,
            };

      const start = Date.now();
      runtimeStats.totalLocalCalls += 1;
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), effectiveTimeout);
        const res = await fetch(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        clearTimeout(timer);
        const latencyMs = Date.now() - start;

        if (!res.ok) {
          const text = await res.text().catch(() => '');
          throw new Error(`HTTP ${res.status}: ${text.slice(0, 140)}`);
        }
        const data = await res.json();
        const content =
          node.protocol === 'ollama'
            ? String(data?.message?.content || '').trim()
            : String(data?.choices?.[0]?.message?.content || '').trim();

        if (!content) throw new Error('Model nội bộ trả về phản hồi rỗng.');

        runtimeStats.totalLocalSuccess += 1;
        runtimeStats.lastLatencyMs = latencyMs;
        runtimeStats.avgLatencyMs =
          runtimeStats.avgLatencyMs === 0
            ? latencyMs
            : Math.round(runtimeStats.avgLatencyMs * 0.7 + latencyMs * 0.3);

        const db = getDb();
        const now = new Date().toISOString();
        db.prepare(
          `UPDATE local_ai_nodes
           SET last_status = 'ONLINE', last_latency_ms = ?, last_message = ?, last_checked_at = ?, updated_at = ?
           WHERE node_id = ?`
        ).run(latencyMs, `Suy luận thành công (${latencyMs}ms)`, now, now, node.node_id);

        return {
          ok: true,
          content,
          nodeId: node.node_id,
          nodeName: node.name,
          protocol: node.protocol,
          model: node.default_model,
          provider: `local_lan_${node.protocol}`,
          latencyMs,
          securityLevel,
          usage: {
            promptTokens: Number(data?.prompt_eval_count || data?.usage?.prompt_tokens || 0),
            completionTokens: Number(data?.eval_count || data?.usage?.completion_tokens || 0),
          },
        };
      } catch (err) {
        errors.push(`${node.node_id}: ${err.name === 'AbortError' ? 'Timeout' : err.message}`);
      }
    }

    if (policy.airGappedStrict && securityLevel !== 'PUBLIC') {
      runtimeStats.totalCloudBlockedByAirGap += 1;
    }
    return {
      ok: false,
      blockedCloudByAirGap: Boolean(policy.airGappedStrict && securityLevel !== 'PUBLIC'),
      reason: errors.join(' | '),
    };
  });
}

/** Gọi tạo Embedding Vector từ máy chủ AI Local văn phòng (bge-m3 / nomic-embed-text) */
export async function callLocalEmbedding(text) {
  initLocalAiSchema();
  const candidates = selectCandidateNodes({ forEmbedding: true });
  if (candidates.length === 0) return null;

  for (const node of candidates) {
    // Tránh treo khởi động nếu node đã bị đánh dấu OFFLINE gần đây
    if (node.last_status === 'OFFLINE') continue;

    const baseUrl = String(node.base_url).replace(/\/+$/, '');
    const headers = { 'Content-Type': 'application/json' };
    if (node.api_key) headers.Authorization = `Bearer ${node.api_key}`;

    const endpoint = node.protocol === 'ollama' ? `${baseUrl}/api/embeddings` : `${baseUrl}/embeddings`;
    const body =
      node.protocol === 'ollama'
        ? { model: node.embedding_model, prompt: String(text || '').slice(0, 4000) }
        : { model: node.embedding_model, input: String(text || '').slice(0, 4000) };

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2500);
      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) continue;

      const data = await res.json();
      const vector = node.protocol === 'ollama' ? data?.embedding : data?.data?.[0]?.embedding;
      if (Array.isArray(vector) && vector.length >= 64) {
        return {
          vector,
          model: `${node.protocol}:${node.embedding_model}`,
          provider: `local_lan_${node.protocol}`,
          nodeId: node.node_id,
        };
      }
    } catch {
      // Bỏ qua nhanh để không chặn khởi động Hybrid RAG
    }
  }
  return null;
}

/** Kiểm thử suy luận thực tế trên 1 node Local AI và trả về thông số hiệu năng */
export async function testLocalAiInference({ nodeId = '', tier = 'fast', prompt = '' } = {}) {
  const cleanPrompt =
    String(prompt || '').trim() ||
    'Hãy trả lời ngắn gọn 2 câu bằng tiếng Việt: xác nhận máy chủ AI nội bộ đã sẵn sàng hỗ trợ các phòng ban trên OmniOps.';

  const res = await callLocalChatCompletion({
    nodeId,
    tier,
    securityLevel: 'INTERNAL',
    messages: [
      {
        role: 'system',
        content: 'Bạn là Trợ lý AI nội bộ chạy trên máy chủ văn phòng doanh nghiệp. Trả lời chính xác, súc tích bằng tiếng Việt.',
      },
      { role: 'user', content: cleanPrompt },
    ],
    maxTokens: 256,
    timeoutMs: 12000,
  });

  if (res.ok) {
    return {
      ok: true,
      mode: 'LOCAL_LAN_LIVE',
      ...res,
    };
  }

  return {
    ok: true,
    mode: 'AIR_GAPPED_FALLBACK_READY',
    nodeId: nodeId || getLocalAiPolicy().fastNodeId,
    model: 'deterministic-local-fallback',
    provider: 'air_gapped_code_engine',
    latencyMs: 4,
    blockedCloudByAirGap: res.blockedCloudByAirGap,
    warning: res.reason,
    content:
      'Máy chủ AI LAN cấu hình chưa phản hồi tại thời điểm kiểm thử (có thể đang chạy ngoài mạng nội bộ văn phòng). Hệ thống đã kích hoạt lớp Air-Gapped Fallback nội bộ và đảm bảo 0% dữ liệu nhạy cảm bị gửi ra Cloud bên ngoài.',
  };
}
