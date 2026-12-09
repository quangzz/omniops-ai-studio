import { useRef, useState } from 'react';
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

/** Màn hình điều phối Đội 4 Trợ lý AI: đánh số tình huống dễ hiểu và tự động cuộn xuống báo cáo khi bấm chạy */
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
  const resultSectionRef = useRef<HTMLElement>(null);

  function scrollToResult() {
    setTimeout(() => {
      resultSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 120);
  }

  function handleSelectScenario(scenario: AdminScenarioItem) {
    setPrompt(scenario.prompt);
    onRunAgent(scenario.prompt, scenario.mode, scenario.recommendedRole);
    scrollToResult();
  }

  function handleManualRun() {
    if (!prompt.trim()) return;
    onRunAgent(prompt);
    scrollToResult();
  }

  function handleCopyOutput() {
    if (!lastResult?.ai_output) return;
    navigator.clipboard.writeText(lastResult.ai_output);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="space-y-5">
      {/* 4 Thẻ chỉ số thực tế dễ đọc */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Đơn hàng đang kiểm tra"
          value={dataset ? `${dataset.ordersSummary.errorOrders} đơn lệch / ${dataset.ordersSummary.totalOrders} đơn` : '...'}
          subtext={dataset ? `Nguồn dữ liệu: ${dataset.ordersSource}` : 'Đang đồng bộ...'}
          accent={dataset && dataset.ordersSummary.errorOrders > 0 ? 'rose' : 'emerald'}
        />
        <KpiCard
          label="Tổng tiền lệch ví sàn"
          value={dataset ? formatVnd(dataset.ordersSummary.totalDiffVnd) : '...'}
          subtext="Đối soát chính xác 100% bằng công thức"
          accent={dataset && dataset.ordersSummary.totalDiffVnd !== 0 ? 'rose' : 'emerald'}
        />
        <KpiCard
          label="Đánh giá từ Khách hàng"
          value={dataset ? `${dataset.reviewAnalytics.avgRating} ★ (${dataset.reviewAnalytics.total} đánh giá)` : '...'}
          subtext={dataset ? `${dataset.reviewAnalytics.negativeCount} phản hồi 1–2★ cần xử lý` : ''}
          accent="indigo"
        />
        <KpiCard
          label="Việc cần nhắc các phòng"
          value={dataset ? `${dataset.tasksSummary.urgentTasks} việc gấp / ${dataset.tasksSummary.totalTasks} việc` : '...'}
          subtext="Tự động gửi thông báo nhắc đúng bộ phận"
          accent="amber"
        />
      </div>

      {/* Khu vực 4 Tình huống Dùng thử 1-Click */}
      <section className="rounded-2xl border border-indigo-500/35 bg-slate-900/80 p-5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Zap className="h-4 w-4 text-amber-400" />
              <h2 className="text-sm font-extrabold text-white sm:text-base">
                Bấm chọn 1 trong 4 tình huống thực tế bên dưới để giao việc cho Đội 4 AI (~10 giây)
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-400">
              Ngay khi bấm chọn, 4 Trợ lý AI sẽ tự phân tích số liệu, kiểm tra chéo và lập bảng hành động bên dưới.
            </p>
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
              Chạy nhanh (~10s)
            </button>
            <button
              type="button"
              onClick={() => onExecutionModeChange('strict')}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                executionMode === 'strict' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Kiểm duyệt kỹ (4 AI)
            </button>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-4">
          {activeScenarios.map((sc, index) => (
            <button
              key={sc.id}
              type="button"
              disabled={isRunning}
              onClick={() => handleSelectScenario(sc)}
              className="group flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-950/80 p-3.5 text-left transition hover:border-indigo-500/70 hover:bg-slate-900 disabled:opacity-50"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-md bg-indigo-500/15 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-indigo-300">
                    Tình huống {index + 1}
                  </span>
                  {sc.id === 'rbac-block' ? (
                    <ShieldAlert className="h-3.5 w-3.5 text-rose-400" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5 text-slate-500 transition group-hover:text-indigo-400" />
                  )}
                </div>
                <div className="mt-2 text-xs font-bold text-white">{sc.title}</div>
                <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-slate-400">{sc.prompt}</p>
              </div>
              <span className="mt-2.5 inline-flex items-center gap-1 text-[11px] font-bold text-emerald-400 group-hover:text-emerald-300">
                <Play className="h-3 w-3 fill-current" />
                Bấm chạy thử ngay
              </span>
            </button>
          ))}
        </div>

        <div className="mt-4 flex flex-col gap-3 sm:flex-row">
          <textarea
            rows={2}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Hoặc tự nhập yêu cầu của bạn để giao việc cho Đội Trợ lý AI..."
            className="flex-1 rounded-xl border border-slate-700/90 bg-slate-950 px-4 py-3 text-sm text-white outline-none placeholder:text-slate-500 focus:border-indigo-500"
          />
          <button
            type="button"
            disabled={isRunning || !prompt.trim()}
            onClick={handleManualRun}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-6 py-3 text-sm font-bold text-white shadow-lg shadow-indigo-600/25 transition hover:from-indigo-500 hover:to-violet-500 disabled:opacity-50"
          >
            {isRunning ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            {isRunning ? 'Đội AI đang xử lý...' : 'Giao việc cho Đội AI'}
          </button>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
          <span>
            Mảng nghiệp vụ:{' '}
            <strong className="text-slate-200">
              {mode === 'growth' ? 'Phân tích Khách hàng & Quảng cáo AI' : 'Đối soát Đơn hàng & Nhắc việc Nội bộ'}
            </strong>
          </span>
          <span>•</span>
          <span>
            Vai trò đang thử: <strong className="font-mono text-indigo-300">{userRole.toUpperCase()}</strong>
          </span>
        </div>

        {errorMsg && (
          <div className="mt-3 rounded-xl border border-rose-500/40 bg-rose-950/40 px-4 py-2.5 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}
      </section>

      {/* Sơ đồ trực quan luồng cộng tác của 4 Trợ lý AI */}
      <AgentTracePanel
        trace={lastResult?.agent_trace || []}
        isRunning={isRunning}
        engine={lastResult?.engine}
        durationMs={lastResult?.durationMs}
        rbacBlocked={lastResult?.rbac_blocked}
      />

      {/* Kết quả Báo cáo Điều hành + Nút Xuất Excel & Gửi Mail */}
      <section ref={resultSectionRef} className="scroll-mt-20 rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3.5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-bold text-white">Báo cáo Kết quả &amp; Đề xuất Hành động</h3>
              {lastResult?.jobId && <Badge tone="neutral">Mã phiên: {lastResult.jobId}</Badge>}
              {lastResult?.rbacVerifiedByHmac && (
                <Badge tone="success">
                  <ShieldCheck className="h-3 w-3" />
                  Đã xác thực quyền
                </Badge>
              )}
              {lastResult?.rbac_blocked && <Badge tone="danger">ĐÃ CHẶN DỮ LIỆU MẬT</Badge>}
            </div>
            <p className="mt-0.5 text-xs text-slate-400">
              {lastResult
                ? `Hoàn tất lúc ${lastResult.vn_time} · Bảng đối soát: ${lastResult.csv_file_name}`
                : 'Bấm chọn 1 trong 4 ô Tình huống phía trên để xem Đội AI xử lý trực tiếp.'}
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
                Tải bảng Excel (CSV)
              </a>
              <button
                type="button"
                onClick={onOpenEmailModal}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500"
              >
                <Mail className="h-3.5 w-3.5" />
                Gửi Báo cáo qua Email
              </button>
              <button
                type="button"
                onClick={handleCopyOutput}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-700"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Đã sao chép' : 'Sao chép nội dung'}
              </button>
              <a
                href={resolveApiUrl('/api/reports/latest-html')}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-xl border border-slate-700 px-3 py-2 text-xs font-semibold text-slate-300 transition hover:border-indigo-500/60 hover:text-white"
              >
                Xem Bản In HTML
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
            <p className="text-sm font-semibold text-slate-200">Đội 4 Trợ lý AI đang sẵn sàng nhận việc!</p>
            <p className="mt-1 text-xs text-slate-400">
              Hãy bấm vào một trong 4 ô <strong>Tình huống 1 → 4</strong> phía trên để xem kết quả phân tích trực tiếp sau ~10 giây.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
