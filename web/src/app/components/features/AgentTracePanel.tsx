import { Bot, CheckCircle2, ShieldAlert, Sparkles, Database, ShieldCheck, FileCheck2 } from 'lucide-react';
import type { AgentTraceStep } from '../../types/studio';
import { Badge } from '../ui/Badge';

interface AgentTracePanelProps {
  trace: AgentTraceStep[];
  isRunning: boolean;
  engine?: string;
  durationMs?: number;
  rbacBlocked?: boolean;
}

const AGENT_NODES = [
  { id: 'Data_Ops_Agent', title: 'Data_Ops_Agent', role: 'Code Đối soát & SLA', icon: Database },
  { id: 'Growth_Insight_Agent', title: 'Growth_Insight_Agent', role: 'App Reviews & Ads AI', icon: Sparkles },
  { id: 'RAG_Policy_Agent', title: 'RAG_Policy_Agent', role: 'SOP & Server RBAC', icon: ShieldCheck },
  { id: 'Reporter_Critic_Agent', title: 'Reporter_Critic_Agent', role: 'Kiểm duyệt & Báo cáo', icon: FileCheck2 },
];

/** Sơ đồ trực quan hóa quá trình Manager_Agent giao việc cho 4 Sub-Agents chuyên biệt */
export function AgentTracePanel({ trace, isRunning, engine, durationMs, rbacBlocked }: AgentTracePanelProps) {
  const invokedSet = new Set(trace.map((s) => s.agent));

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/20 text-indigo-300">
            <Bot className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-white">Luồng phối hợp Multi-Agent trực tiếp</h3>
            <p className="text-xs text-slate-400">
              Manager_Agent điều phối động tới các Sub-Agent & Code Tools trên n8n
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {engine && (
            <Badge tone={engine === 'n8n_live_multi_agent' ? 'success' : 'warning'}>
              {engine === 'n8n_live_multi_agent' ? 'LIVE n8n Multi-Agent' : 'Resilient Fallback'}
            </Badge>
          )}
          {typeof durationMs === 'number' && durationMs > 0 && (
            <Badge tone="indigo">{(durationMs / 1000).toFixed(2)}s</Badge>
          )}
          {rbacBlocked && <Badge tone="danger">RBAC ACCESS DENIED</Badge>}
        </div>
      </div>

      {/* Sơ đồ 4 Sub-Agents sáng đèn theo đúng các bước thực thi */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
        {AGENT_NODES.map((node) => {
          const Icon = node.icon;
          const active = invokedSet.has(node.id);
          const blockedHere = trace.some((s) => s.agent === node.id && s.rbacBlocked);

          return (
            <div
              key={node.id}
              className={`rounded-xl border p-3 transition ${
                blockedHere
                  ? 'border-rose-500/50 bg-rose-950/30'
                  : active
                    ? 'border-indigo-500/50 bg-indigo-950/30 shadow-sm shadow-indigo-500/10'
                    : isRunning
                      ? 'animate-pulse border-slate-700 bg-slate-950/70'
                      : 'border-slate-800/80 bg-slate-950/40 opacity-65'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Icon
                    className={`h-4 w-4 ${
                      blockedHere ? 'text-rose-400' : active ? 'text-indigo-300' : 'text-slate-500'
                    }`}
                  />
                  <span className="truncate font-mono text-xs font-semibold text-white">{node.title}</span>
                </div>
                {blockedHere ? (
                  <ShieldAlert className="h-4 w-4 shrink-0 text-rose-400" />
                ) : active ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                ) : null}
              </div>
              <p className="mt-1 text-[11px] text-slate-400">{node.role}</p>
            </div>
          );
        })}
      </div>

      {/* Chi tiết từng bước giao việc & phản hồi */}
      {trace.length > 0 && (
        <div className="mt-4 space-y-2.5">
          {trace.map((step) => (
            <div
              key={`${step.step}-${step.agent}`}
              className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                step.rbacBlocked
                  ? 'border-rose-500/40 bg-rose-950/25'
                  : 'border-slate-800 bg-slate-950/70'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="rounded-md bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] font-bold text-indigo-300">
                    Bước {step.step}
                  </span>
                  <span className="font-mono font-semibold text-white">Manager_Agent → {step.agent}</span>
                </div>
                <Badge tone={step.rbacBlocked ? 'danger' : 'success'}>
                  {step.rbacBlocked ? 'CHẶN PHÂN QUYỀN' : 'HOÀN TẤT'}
                </Badge>
              </div>
              <p className="mt-1.5 text-slate-300">
                <span className="font-semibold text-slate-400">Giao việc: </span>
                {step.input}
              </p>
              <p className="mt-1 line-clamp-2 font-mono text-[11px] text-slate-400">
                <span className="font-sans font-semibold text-slate-400">Phản hồi: </span>
                {step.outputPreview}
              </p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
