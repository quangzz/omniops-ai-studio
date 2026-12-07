import { useState, type FormEvent } from 'react';
import { Search, ShieldAlert, Sparkles } from 'lucide-react';
import type { RagSearchResponse, UserRole } from '../../types/studio';
import { apiClient } from '../../utils/api-client';
import { Badge } from '../ui/Badge';

interface HybridRagPlaygroundProps {
  userRole: UserRole;
}

/** Bảng kiểm thử trực tiếp Hybrid Vector RAG (Dense 384-dim + Okapi BM25 + RRF + Pre-Filter RBAC) */
export function HybridRagPlayground({ userRole }: HybridRagPlaygroundProps) {
  const [query, setQuery] = useState('Khách boom hàng không thấy quay về kho thì xử lý thế nào?');
  const [result, setResult] = useState<RagSearchResponse | null>(null);
  const [searching, setSearching] = useState(false);

  async function handleSearch(e: FormEvent) {
    e.preventDefault();
    if (!query.trim()) return;
    setSearching(true);
    try {
      const res = await apiClient.searchHybridRag(query, userRole, 4);
      setResult(res);
    } finally {
      setSearching(false);
    }
  }

  return (
    <section className="rounded-2xl border border-violet-500/30 bg-slate-900/75 p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-violet-400" />
          <h3 className="text-sm font-bold text-white">Kiểm thử Hybrid Vector RAG (Dense 384d + Okapi BM25 + RRF + Pre-Filter RBAC)</h3>
        </div>
        <Badge tone="indigo">Vai trò hiện tại: {userRole.toUpperCase()}</Badge>
      </div>

      <form onSubmit={handleSearch} className="flex flex-col gap-2 sm:flex-row">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Nhập câu hỏi tự nhiên hoặc thử truy vấn tài liệu mật MAT-KT-99..."
          className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs text-white outline-none focus:border-violet-500"
        />
        <button
          type="submit"
          disabled={searching}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
        >
          <Search className="h-3.5 w-3.5" />
          {searching ? 'Đang tìm...' : 'Truy vấn Hybrid RAG'}
        </button>
      </form>

      <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
        {[
          'Khách boom hàng thất lạc không thấy nhập kho xử lý sao?',
          'Giá vốn nhập xưởng và ngân sách UA MAT-KT-99 là bao nhiêu?',
          'Quy định từ cấm quảng cáo TikTok Brand Safety',
        ].map((sample) => (
          <button
            key={sample}
            type="button"
            onClick={() => setQuery(sample)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-slate-300 hover:border-violet-500"
          >
            {sample}
          </button>
        ))}
      </div>

      {result && (
        <div className="mt-4 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
            <Badge tone={result.status === 'OK' ? 'success' : result.status === 'ACCESS_DENIED' ? 'danger' : 'warning'}>
              {result.status}
            </Badge>
            <span>Backend: <code className="text-violet-300">{result.vectorBackend}</code></span>
            <span>• Pre-filtered: <strong className="text-white">{result.preFilteredDocsCount}/{result.totalIndexedDocs}</strong> docs</span>
            <span>• Độ trễ: <strong className="text-emerald-300">{result.latencyMs}ms</strong></span>
          </div>

          {result.status === 'ACCESS_DENIED' && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-950/35 p-3 text-xs text-rose-200">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span>{result.message}</span>
            </div>
          )}

          {result.results.map((hit) => (
            <div key={hit.doc_id} className="rounded-xl border border-slate-800 bg-slate-950/75 p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono font-bold text-white">{hit.doc_id} — {hit.title}</span>
                <div className="flex flex-wrap gap-1.5 font-mono text-[10px]">
                  <span className="rounded bg-indigo-950 px-1.5 py-0.5 text-indigo-300">Dense: {hit.denseScore}</span>
                  <span className="rounded bg-emerald-950 px-1.5 py-0.5 text-emerald-300">BM25: {hit.bm25Score}</span>
                  <span className="rounded bg-violet-950 px-1.5 py-0.5 text-violet-300">RRF: {hit.rrfScore}</span>
                </div>
              </div>
              <p className="mt-1.5 leading-relaxed text-slate-300">{hit.content}</p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
