import { useState } from 'react';
import { CheckCircle2, Database, ExternalLink, Layers, Link2, Lock, RefreshCw, Server, ShieldCheck } from 'lucide-react';
import type { DatasetSummaryResponse, HealthResponse, UserRole } from '../../types/studio';
import { discoverLiveBackendUrl, getApiBaseUrl, isLocalDevMachine, resolveApiUrl, setApiBaseUrl } from '../../utils/api-client';
import { Badge } from '../ui/Badge';
import { HybridRagPlayground } from './HybridRagPlayground';

interface ArchitectureViewProps {
  health: HealthResponse | null;
  dataset: DatasetSummaryResponse | null;
  userRole: UserRole;
}

/** Màn hình trình bày kiến trúc Production v3.0, Storage WAL/Queue, Hybrid Vector RAG & Ma trận RBAC */
export function ArchitectureView({ health, dataset, userRole }: ArchitectureViewProps) {
  const [tunnelInput, setTunnelInput] = useState(() => getApiBaseUrl());
  const [savedNotice, setSavedNotice] = useState(false);
  const [syncing, setSyncing] = useState(false);

  function handleSaveTunnel() {
    setApiBaseUrl(tunnelInput);
    setSavedNotice(true);
    setTimeout(() => window.location.reload(), 400);
  }

  async function handleAutoDiscover() {
    setSyncing(true);
    try {
      const found = await discoverLiveBackendUrl(true);
      if (found) setTunnelInput(found);
      setTimeout(() => window.location.reload(), 400);
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Bảng nối nhanh Frontend Vercel với Backend Local qua HTTPS Tunnel tự đồng bộ */}
      <section className="rounded-2xl border border-indigo-500/30 bg-indigo-950/20 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Link2 className="h-4 w-4 text-indigo-400" />
            <h2 className="text-sm font-bold text-white">Kết nối Tự Động tới Backend Máy Local (Zero-Touch Tunnel)</h2>
          </div>
          <Badge tone={health?.ok ? 'success' : 'danger'}>
            {health?.ok ? 'Đang kết nối Backend OK' : 'Chưa kết nối Backend'}
          </Badge>
        </div>
        <p className="mt-1 text-xs text-slate-300">
          Mỗi khi máy local bật lên, dịch vụ Watchdog tự động đẩy URL Cloudflare Tunnel mới nhất lên đám mây để trình duyệt ở bất kỳ máy nào cũng tự nhận ngay khi mở trang.
        </p>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input
            type="url"
            value={tunnelInput}
            onChange={(e) => setTunnelInput(e.target.value)}
            placeholder="Tự động nhận từ máy local, hoặc dán link https://xxxx.trycloudflare.com"
            className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 font-mono text-xs text-white outline-none focus:border-indigo-500"
          />
          <button
            type="button"
            disabled={syncing}
            onClick={() => void handleAutoDiscover()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-600/20 px-4 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-600/35"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
            Tự đồng bộ mới nhất
          </button>
          <button
            type="button"
            onClick={handleSaveTunnel}
            className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500"
          >
            {savedNotice ? 'Đang kết nối lại...' : 'Lưu thủ công'}
          </button>
        </div>
      </section>
      {/* Trạng thái 3 tầng hạ tầng */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-white">Kiến trúc Production 3 Tầng (OmniOps AI Studio)</h2>
            <p className="text-xs text-slate-400">
              Tách biệt rõ lớp Giao diện Sản phẩm, lớp Gateway/Audit Log và lớp n8n Multi-Agent Orchestration.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {isLocalDevMachine() && (
              <a
                href="http://localhost:5678"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
              >
                Mở n8n Workflow Canvas
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
            <a
              href={resolveApiUrl('/api/reports/latest-html')}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700"
            >
              Xem Báo cáo Bản In (HTML)
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
          <div className="rounded-xl border border-indigo-500/35 bg-slate-950/75 p-4">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-xs font-bold text-indigo-300">
                <Layers className="h-4 w-4" />
                Tầng 1: Web Product UI
              </span>
              <Badge tone="success">Online :5173</Badge>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-300">
              React 19 + TypeScript + Tailwind CSS v4 + Recharts. Hỗ trợ Upload CSV thật, Role Switcher RBAC, trực quan hóa Agent Trace và xuất CSV/Email 1-click.
            </p>
          </div>

          <div className="rounded-xl border border-emerald-500/35 bg-slate-950/75 p-4">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-xs font-bold text-emerald-300">
                <Server className="h-4 w-4" />
                Tầng 2: API Gateway & Job Logger
              </span>
              <Badge tone={health?.ok ? 'success' : 'danger'}>{health?.ok ? 'Online :3001' : 'Offline'}</Badge>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-300">
              Node.js Express quản lý Single Source of Truth (<code className="rounded bg-slate-800 px-1 py-0.5 font-mono text-[11px] text-emerald-300">data/</code>), ghi Audit Log từng bước vào{' '}
              <code className="rounded bg-slate-800 px-1 py-0.5 font-mono text-[11px] text-emerald-300">server/jobs/&lt;job_id&gt;/</code>, Telemetry hành vi user và Resilient Fallback chống 503.
            </p>
          </div>

          <div className="rounded-xl border border-violet-500/35 bg-slate-950/75 p-4">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-xs font-bold text-violet-300">
                <ShieldCheck className="h-4 w-4" />
                Tầng 3: n8n Multi-Agent Engine
              </span>
              <Badge tone={health?.n8n?.online ? 'success' : 'warning'}>
                {health?.n8n?.online ? `LIVE :5678 (${health.n8n.latencyMs}ms)` : 'Offline'}
              </Badge>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-300">
              Workflow <code className="rounded bg-slate-800 px-1 py-0.5 font-mono text-[11px] text-violet-300">MultiAgentApi001</code> (19 nodes): Manager_Agent điều phối 4 Sub-Agents + 4 Code Tools + Dual Gemini (<code className="rounded bg-slate-800 px-1 py-0.5 font-mono text-[11px] text-violet-300">3.1-flash-lite</code> Primary / <code className="rounded bg-slate-800 px-1 py-0.5 font-mono text-[11px] text-violet-300">3.8-flash</code> Fallback) + File Sandbox.
            </p>
          </div>
        </div>

        {/* Trạng thái 4 nâng cấp Production v3.0 */}
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-4">
          <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-3.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 font-bold text-emerald-300">
                <Database className="h-3.5 w-3.5" />
                Storage Engine
              </span>
              <Badge tone="success">{health?.storage?.journalMode || 'WAL'}</Badge>
            </div>
            <p className="mt-1.5 font-mono text-[11px] text-slate-300">{health?.storage?.engine || 'sqlite_wal'}</p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              PostgreSQL/pgvector: {health?.storage?.postgres?.connected ? 'Connected' : 'Standby (Env)'}
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-3.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-bold text-indigo-300">Job Queue</span>
              <Badge tone="indigo">C={health?.queue?.concurrency ?? 3}</Badge>
            </div>
            <p className="mt-1.5 font-mono text-[11px] text-slate-300">{health?.queue?.backend || 'sqlite_wal_queue'}</p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Done: {health?.queue?.counts?.completed ?? 0} · Pending: {health?.queue?.counts?.pending ?? 0}
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-3.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-bold text-violet-300">Hybrid Vector RAG</span>
              <Badge tone="success">{health?.rag?.embeddingDim ?? 384}d</Badge>
            </div>
            <p className="mt-1.5 font-mono text-[11px] text-slate-300">{health?.rag?.activeBackend || 'sqlite_wal_hybrid'}</p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Indexed: {health?.rag?.indexedDocs ?? 0}/{health?.rag?.totalDocs ?? 0} docs · FTS5: {health?.rag?.fts5Enabled ? 'ON' : 'JS'}
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-3.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-bold text-amber-300">SSO & Connectors</span>
              <Badge tone="indigo">{health?.connectorsCount ?? 9} Kênh</Badge>
            </div>
            <p className="mt-1.5 text-[11px] text-slate-300">
              Google OAuth2 · Lark SSO · Multi-Admin JWT
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Gmail OAuth2: {health?.gmailOAuthConfigured ? 'LIVE' : 'Standby'} · Users: {health?.storage?.counts?.users ?? 5}
            </p>
          </div>
        </div>
      </section>

      {/* Trình kiểm thử Hybrid Vector RAG trực tiếp */}
      <HybridRagPlayground userRole={userRole} />

      {/* Ma trận Phân quyền Kho Tri thức RBAC */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
        <div className="mb-3 flex items-center gap-2">
          <Lock className="h-4 w-4 text-amber-400" />
          <h3 className="text-sm font-bold text-white">Kho Tri thức Nội bộ & Ma trận Kiểm soát Phân quyền (Server-Enforced RBAC)</h3>
        </div>
        <p className="mb-4 text-xs text-slate-400">
          Vai trò người dùng được truyền ở tầng Context hệ thống (không dựa vào câu chat) nên dù người dùng nhập Prompt Injection giả danh Giám đốc, Code Tool vẫn trả về <code className="font-mono text-rose-300">ACCESS_DENIED</code>.
        </p>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="px-3 py-2 font-semibold">Mã tài liệu</th>
                <th className="px-3 py-2 font-semibold">Nhóm</th>
                <th className="px-3 py-2 font-semibold">Tiêu đề</th>
                <th className="px-3 py-2 font-semibold">Phòng ban được phép xem</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 text-slate-200">
              {(dataset?.knowledgeBase || []).map((doc) => {
                const isSecret = !doc.allowed_depts.includes('all');
                return (
                  <tr key={doc.doc_id} className="hover:bg-slate-800/35">
                    <td className="px-3 py-2.5 font-mono font-semibold text-white">{doc.doc_id}</td>
                    <td className="px-3 py-2.5">
                      <Badge tone={isSecret ? 'danger' : 'indigo'}>{doc.category}</Badge>
                    </td>
                    <td className="px-3 py-2.5">{doc.title}</td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap gap-1">
                        {doc.allowed_depts.map((dept) => (
                          <span
                            key={dept}
                            className={`rounded px-1.5 py-0.5 font-mono text-[11px] ${
                              isSecret ? 'bg-rose-500/20 text-rose-300' : 'bg-slate-800 text-slate-300'
                            }`}
                          >
                            {dept}
                          </span>
                        ))}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Checklist An toàn Production */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
        <h3 className="mb-3 text-sm font-bold text-white">Tiêu chuẩn Kỹ thuật & Bảo mật Đã Triển khai</h3>
        <div className="grid grid-cols-1 gap-2.5 text-xs text-slate-300 sm:grid-cols-2">
          {[
            'Tách biệt Code tính tiền (0% sai số, 0 VNĐ LLM) khỏi LLM lập luận & biên tập',
            'Least-Privilege File Sandbox (N8N_RESTRICT_FILE_ACCESS_TO chỉ mở reports & data)',
            'Dual Gemini Primary (3.1-flash-lite) + Fallback (3.8-flash) + Retry + Local Fallback',
            'Backend Job Logging chuẩn 5 file (status, log, llm_calls, api_calls, result)',
            'Xuất CSV UTF-8 BOM mở Excel tiếng Việt 100% không lỗi phông + gửi Email đính kèm',
            'Không lưu API Key trong mã nguồn hoặc JSON workflow (tách hoàn toàn vào Credential/.env)',
          ].map((item) => (
            <div key={item} className="flex items-start gap-2 rounded-xl border border-slate-800/90 bg-slate-950/60 p-3">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <span>{item}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
