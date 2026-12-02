import { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Gauge,
  Loader2,
  Mail,
  Play,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import type {
  AdminScenarioItem,
  AgentRunResult,
  DatasetSummaryResponse,
  ExecutionMode,
  StudioMode,
  UserRole,
} from '../../types/studio';
import { formatVnd, resolveApiUrl } from '../../utils/api-client';
import { DEMO_SCENARIOS } from '../../utils/demo-scenarios';
import { Badge } from '../ui/Badge';
import { KpiCard } from '../ui/KpiCard';
import { MarkdownReport } from '../ui/MarkdownReport';
import { AgentTracePanel } from './AgentTracePanel';
import { LiveRunProgress } from './LiveRunProgress';

interface CommandStudioViewProps {
  mode: StudioMode;
  executionMode: ExecutionMode;
  onExecutionModeChange: (next: ExecutionMode) => void;
  userRole: UserRole;
  scenarios?: AdminScenarioItem[];
  dataset: DatasetSummaryResponse | null;
  lastResult: AgentRunResult | null;
  isRunning: boolean;
  errorMsg: string;
  onRunAgent: (prompt: string, overrideMode?: StudioMode, overrideRole?: UserRole) => void;
  onOpenEmailModal: () => void;
}

/** Màn hình điều phối Multi-Agent trung tâm (nhận danh sách kịch bản động từ /admin) */
export function CommandStudioView({
  mode,
  executionMode,
  onExecutionModeChange,
  userRole,
  scenarios,
  dataset,
  lastResult,
  isRunning,
  errorMsg,
  onRunAgent,
  onOpenEmailModal,
}: CommandStudioViewProps) {
  const activeScenarios = scenarios && scenarios.length > 0 ? scenarios : DEMO_SCENARIOS;
  const [prompt, setPrompt] = useState(activeScenarios[0].prompt);
  const [copied, setCopied] = useState(false);

  function handleSelectScenario(scenario: AdminScenarioItem) {
    setPrompt(scenario.prompt);
    onRunAgent(scenario.prompt, scenario.mode, scenario.recommendedRole);
  }

  function handleCopyOutput() {
    if (!lastResult?.ai_output) return;
    navigator.clipboard.writeText(lastResult.ai_output);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="space-y-5">
      {/* KPI tức thời */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Đơn hàng đang nạp"
          value={dataset ? `${dataset.ordersSummary.errorOrders} lỗi / ${dataset.ordersSummary.totalOrders} đơn` : '...'}
          subtext={dataset ? `Nguồn: ${dataset.ordersSource}` : 'Đang đồng bộ...'}
          accent={dataset && dataset.ordersSummary.errorOrders > 0 ? 'rose' : 'emerald'}
        />
        <KpiCard
          label="Chênh lệch ví sàn"
          value={dataset ? formatVnd(dataset.ordersSummary.totalDiffVnd) : '...'}
          subtext="Tính toán 100% bằng Code (0% sai số)"
          accent={dataset && dataset.ordersSummary.totalDiffVnd !== 0 ? 'rose' : 'emerald'}
        />
        <KpiCard
          label="Đánh giá App User"
          value={dataset ? `${dataset.reviewAnalytics.avgRating} ★ (${dataset.reviewAnalytics.total} reviews)` : '...'}
          subtext={dataset ? `${dataset.reviewAnalytics.negativeCount} review 1–2★ cần xử lý` : ''}
          accent="indigo"
        />
        <KpiCard
          label="Đầu việc cần nhắc gấp"
          value={dataset ? `${dataset.tasksSummary.urgentTasks} / ${dataset.tasksSummary.totalTasks} việc` : '...'}
          subtext="Theo dõi SLA liên phòng ban tự động"
          accent="amber"
        />
      </div>

      {/* Khu vực Kịch bản Demo 1-Click + Chọn Chế độ Tốc độ */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Zap className="h-4 w-4 text-amber-400" />
            <h2 className="text-sm font-bold text-white">Kịch bản Demo nhanh 1-Click (trình bày trực tiếp)</h2>
          </div>

          <div className="flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-950 p-1">
            <button
              type="button"
              onClick={() => onExecutionModeChange('fast')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                executionMode === 'fast' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Gauge className="h-3 w-3" />
              Nhanh (~10s)
            </button>
            <button
              type="button"
              onClick={() => onExecutionModeChange('strict')}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                executionMode === 'strict' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Kiểm duyệt Chéo (4-Agent)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-4">
          {activeScenarios.map((sc) => (
            <button
              key={sc.id}
              type="button"
              disabled={isRunning}
              onClick={() => handleSelectScenario(sc)}
              className="group rounded-xl border border-slate-800 bg-slate-950/75 p-3.5 text-left transition hover:border-indigo-500/60 hover:bg-slate-900 disabled:opacity-50"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-indigo-400">{sc.tag}</span>
                {sc.id === 'rbac-block' ? (
                  <ShieldAlert className="h-3.5 w-3.5 text-rose-400" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-slate-500 transition group-hover:text-indigo-400" />
                )}
              </div>
              <div className="mt-1.5 text-xs font-bold text-white">{sc.title}</div>
              <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-slate-400">{sc.prompt}</p>
            </button>
          ))}
        </div>

        <div className="mt-4 flex flex-col gap-3 sm:flex-row">
          <textarea
            rows={2}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Nhập yêu cầu giao việc cho Manager_Agent..."
            className="flex-1 rounded-xl border border-slate-700/90 bg-slate-950 px-4 py-3 text-sm text-white outline-none placeholder:text-slate-500 focus:border-indigo-500"
          />
          <button
            type="button"
            disabled={isRunning || !prompt.trim()}
            onClick={() => onRunAgent(prompt)}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-6 py-3 text-sm font-bold text-white shadow-lg shadow-indigo-600/25 transition hover:from-indigo-500 hover:to-violet-500 disabled:opacity-50"
          >
            {isRunning ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            {isRunning ? 'Đang chạy Multi-Agent...' : 'Giao việc cho Đội Agent'}
          </button>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
          <span>
            Chế độ: <strong className="text-slate-200">{mode === 'growth' ? 'App Review Insight & Ads AI' : 'Vận hành & Đối soát TMĐT'}</strong>
          </span>
          <span>•</span>
          <span>
            Vai trò RBAC (HMAC-SHA256): <strong className="font-mono text-indigo-300">{userRole.toUpperCase()}</strong>
          </span>
        </div>

        {errorMsg && (
          <div className="mt-3 rounded-xl border border-rose-500/40 bg-rose-950/40 px-4 py-2.5 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}
      </section>

      {/* Sơ đồ trực quan luồng cộng tác của 4 Sub-Agents */}
      <AgentTracePanel
        trace={lastResult?.agent_trace || []}
        isRunning={isRunning}
        engine={lastResult?.engine}
        durationMs={lastResult?.durationMs}
        rbacBlocked={lastResult?.rbac_blocked}
      />

      {/* Kết quả Báo cáo Điều hành + Nút Xuất CSV & Gửi Mail */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3.5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-bold text-white">Báo cáo Tổng hợp & Kế hoạch Hành động</h3>
              {lastResult?.jobId && <Badge tone="neutral">Job: {lastResult.jobId}</Badge>}
              {lastResult?.rbacVerifiedByHmac && (
                <Badge tone="success">
                  <ShieldCheck className="h-3 w-3" />
                  HMAC Session
                </Badge>
              )}
              {lastResult?.rbac_blocked && <Badge tone="danger">ĐÃ CHẶN TRUY CẬP MẬT</Badge>}
            </div>
            <p className="mt-0.5 text-xs text-slate-400">
              {lastResult
                ? `Hoàn tất lúc ${lastResult.vn_time} · File CSV: ${lastResult.csv_file_name}`
                : 'Chọn 1 kịch bản Demo nhanh phía trên hoặc nhập lệnh để đội Multi-Agent xử lý trực tiếp.'}
            </p>
          </div>

          {lastResult && (
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={resolveApiUrl(lastResult.csvDownloadApiUrl)}
                download={lastResult.csv_file_name}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500"
              >
                <Download className="h-3.5 w-3.5" />
                Tải file CSV (Excel)
              </a>
              <button
                type="button"
                onClick={onOpenEmailModal}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500"
              >
                <Mail className="h-3.5 w-3.5" />
                Gửi Email kèm CSV
              </button>
              <button
                type="button"
                onClick={handleCopyOutput}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-700"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Đã copy' : 'Copy báo cáo'}
              </button>
              <a
                href="http://localhost:5678/webhook/xem-bao-cao"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-xl border border-slate-700 px-3 py-2 text-xs font-semibold text-slate-300 transition hover:border-indigo-500/60 hover:text-white"
              >
                n8n Portal
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          )}
        </div>

        {isRunning ? (
          <LiveRunProgress mode={mode} executionMode={executionMode} />
        ) : lastResult ? (
          <MarkdownReport content={lastResult.ai_output} />
        ) : (
          <div className="rounded-xl border border-dashed border-slate-700/80 bg-slate-950/40 px-6 py-10 text-center">
            <p className="text-sm font-semibold text-slate-300">Hệ thống đã sẵn sàng trình diễn!</p>
            <p className="mt-1 text-xs text-slate-400">
              Bấm vào một trong 4 thẻ <strong>Kịch bản Demo nhanh 1-Click</strong> phía trên để xem đội 4 Agent cộng tác thực tế.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
