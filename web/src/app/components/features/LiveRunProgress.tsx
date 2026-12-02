import { useEffect, useState } from 'react';
import { CheckCircle2, Clock, Loader2 } from 'lucide-react';
import type { ExecutionMode, StudioMode } from '../../types/studio';

interface LiveRunProgressProps {
  mode: StudioMode;
  executionMode: ExecutionMode;
}

/** Đồng hồ đếm thời gian thực & thanh tiến trình 4 bước giúp người xem thấy rõ tiến độ Multi-Agent */
export function LiveRunProgress({ mode, executionMode }: LiveRunProgressProps) {
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    const start = Date.now();
    const timer = window.setInterval(() => {
      setElapsedMs(Date.now() - start);
    }, 100);
    return () => window.clearInterval(timer);
  }, []);

  const sec = elapsedMs / 1000;
  const stages = [
    { label: 'Xác thực phiên HMAC RBAC & Nạp dữ liệu sống', threshold: 0.4 },
    {
      label:
        mode === 'growth'
          ? 'Manager_Agent giao việc → Growth_Insight_Agent (Code đếm sao & Pain Points)'
          : 'Manager_Agent giao việc → Data_Ops_Agent (Code đối soát 0% sai số)',
      threshold: 2.0,
    },
    {
      label:
        executionMode === 'strict'
          ? 'RAG_Policy_Agent đối chiếu SOP → Reporter_Critic_Agent kiểm duyệt chéo'
          : 'RAG_Policy_Agent kiểm tra RBAC/SOP & Manager_Agent tổng hợp nhanh',
      threshold: 6.5,
    },
    { label: 'Xuất file CSV UTF-8 BOM, HTML Portal & lưu Audit Log jobs/', threshold: 12.0 },
  ];

  return (
    <div className="rounded-xl border border-indigo-500/35 bg-slate-950/75 p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <Loader2 className="h-5 w-5 animate-spin text-indigo-400" />
          <div>
            <div className="text-sm font-bold text-white">
              Đội Multi-Agent trên n8n đang phối hợp xử lý...
            </div>
            <div className="text-xs text-slate-400">
              {executionMode === 'fast'
                ? 'Chế độ Nhanh (FAST_DIRECT — tối ưu tốc độ ~8–15s)'
                : 'Chế độ Kiểm duyệt Chéo 4-Agent (STRICT_4_AGENT)'}
            </div>
          </div>
        </div>
        <div className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/40 bg-indigo-950/60 px-3 py-1.5 font-mono text-sm font-bold text-indigo-300">
          <Clock className="h-4 w-4" />
          {sec.toFixed(1)}s
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {stages.map((st, idx) => {
          const nextThreshold = stages[idx + 1]?.threshold ?? 999;
          const done = sec >= nextThreshold;
          const active = !done && sec >= st.threshold;
          return (
            <div
              key={st.label}
              className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-xs transition ${
                done
                  ? 'border-emerald-500/35 bg-emerald-950/25 text-emerald-200'
                  : active
                    ? 'border-indigo-500/50 bg-indigo-950/40 text-white'
                    : 'border-slate-800 bg-slate-900/50 text-slate-500'
              }`}
            >
              {done ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              ) : active ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-indigo-400" />
              ) : (
                <span className="h-2 w-2 shrink-0 rounded-full bg-slate-600" />
              )}
              <span className="leading-snug">{st.label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
