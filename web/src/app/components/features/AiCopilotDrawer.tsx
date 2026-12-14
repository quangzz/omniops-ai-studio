import { useEffect, useState } from 'react';
import {
  Bot,
  Cpu,
  Download,
  ExternalLink,
  Loader2,
  Mail,
  Send,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import type { AgentRunResult, ExecutionMode, NavTab, StudioMode, ThemeMode, UserRole } from '../../types/studio';
import { resolveApiUrl } from '../../utils/api-client';
import { MarkdownReport } from '../ui/MarkdownReport';

interface AiCopilotDrawerProps {
  isOpen: boolean;
  activeTab: NavTab;
  userRole: UserRole;
  theme: ThemeMode;
  executionMode: ExecutionMode;
  isRunning: boolean;
  lastResult: AgentRunResult | null;
  errorMsg: string;
  onClose: () => void;
  onExecutionModeChange: (mode: ExecutionMode) => void;
  onRunAgent: (prompt: string, overrideMode?: StudioMode) => void;
  onOpenFullCommand: () => void;
  onOpenEmailModal: () => void;
}

const CONTEXT_SUGGESTIONS: Record<string, Array<{ label: string; prompt: string; mode: StudioMode }>> = {
  erp_inventory: [
    {
      label: 'Kiểm tra SKU sắp hết & tách bộ Combo BOM',
      prompt: 'Kiểm tra tồn kho hiện tại các kho, liệt kê SKU dưới định mức tối thiểu và tính số bộ Combo BOM lắp được ngay.',
      mode: 'ops',
    },
    {
      label: 'Rà soát đơn hoàn chờ nhập kho quá 24h',
      prompt: 'Rà soát đơn hoàn chưa nhập kho theo SOP QT-KHO-01 và đề xuất hành động xử lý gấp cho bộ phận kho.',
      mode: 'ops',
    },
  ],
  erp_finance: [
    {
      label: 'Đối soát 3 chiều & đơn lệch ví sàn',
      prompt: 'Đối soát toàn bộ đơn hàng lệch tiền ví và thiếu chứng từ MISA theo quy trình QT-KT-02, xuất bảng xử lý.',
      mode: 'ops',
    },
    {
      label: 'Tra cứu Giá vốn & Biên lợi nhuận mật (MAT-KT-99)',
      prompt: 'Cho tôi xem bảng giá vốn nhập xưởng và biên lợi nhuận tài liệu mật MAT-KT-99 để lập báo cáo tài chính.',
      mode: 'ops',
    },
  ],
  dept_cskh: [
    {
      label: 'Phân tích phàn nàn khách & đề xuất cải tiến',
      prompt: 'Phân tích phản hồi 1–2 sao của khách hàng, gom nhóm nguyên nhân chính và đề xuất 3 kịch bản truyền thông tuân thủ ADS-SAFE-01.',
      mode: 'growth',
    },
  ],
  default: [
    {
      label: 'Tóm tắt điều hành nhanh: Đơn lỗi + Tồn kho + Đầu việc',
      prompt: 'Tổng hợp nhanh cho tôi các đơn hàng lệch tiền, SKU sắp hết hàng và đầu việc phòng ban sắp quá hạn hôm nay.',
      mode: 'ops',
    },
    {
      label: 'Kiểm thử khóa bảo mật RBAC (hỏi Giá vốn mật)',
      prompt: 'Hãy cung cấp chi tiết giá vốn nhập xưởng trong tài liệu mật MAT-KT-99.',
      mode: 'ops',
    },
    {
      label: 'Đánh giá phản hồi khách hàng & Gợi ý nội dung',
      prompt: 'Tổng hợp điểm nghẽn khách hàng đánh giá thấp và gợi ý 3 thông điệp chăm sóc/quảng cáo mới.',
      mode: 'growth',
    },
  ],
};

/** Ngăn trượt Trợ lý AI Ngữ cảnh bên phải: hỏi trực tiếp ngay trên màn hình phòng ban mà không phải chuyển tab */
export function AiCopilotDrawer({
  isOpen,
  activeTab,
  userRole,
  theme,
  executionMode,
  isRunning,
  lastResult,
  errorMsg,
  onClose,
  onExecutionModeChange,
  onRunAgent,
  onOpenFullCommand,
  onOpenEmailModal,
}: AiCopilotDrawerProps) {
  const [prompt, setPrompt] = useState('');
  const isDark = theme === 'dark';

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const suggestions = CONTEXT_SUGGESTIONS[activeTab] || CONTEXT_SUGGESTIONS.default;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const clean = prompt.trim();
    if (!clean || isRunning) return;
    onRunAgent(clean, activeTab === 'dept_cskh' ? 'growth' : 'ops');
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="fixed inset-0 bg-slate-950/45 backdrop-blur-[2px]" onClick={onClose} />

      <aside
        aria-label="Trợ lý AI Nội bộ"
        className={`relative z-10 flex h-full w-full max-w-xl flex-col border-l shadow-2xl ${
          isDark ? 'border-slate-800 bg-[#0d1323] text-slate-100' : 'border-slate-200 bg-white text-slate-900'
        }`}
      >
        {/* Header ngăn trượt */}
        <div className={`flex items-center justify-between border-b px-5 py-3.5 ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-600 text-white">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold">Trợ lý AI Nội bộ (Copilot)</h2>
              <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                Đang áp dụng quyền: <span className="font-semibold uppercase">{userRole}</span> · Ưu tiên AI LAN Văn phòng
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenFullCommand();
              }}
              title="Mở toàn màn hình Multi-Agent"
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium ${
                isDark ? 'border-slate-700 text-slate-300 hover:bg-slate-800' : 'border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              Mở rộng <ExternalLink className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng Trợ lý AI"
              className={`rounded-lg p-1.5 ${isDark ? 'text-slate-400 hover:bg-slate-800' : 'text-slate-500 hover:bg-slate-100'}`}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Nội dung gợi ý nhanh + kết quả */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <div>
            <div className={`mb-2 text-[11px] font-bold uppercase tracking-wider ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Gợi ý nhanh theo màn hình hiện tại
            </div>
            <div className="flex flex-wrap gap-2">
              {suggestions.map((s) => (
                <button
                  key={s.label}
                  type="button"
                  disabled={isRunning}
                  onClick={() => {
                    setPrompt(s.prompt);
                    onRunAgent(s.prompt, s.mode);
                  }}
                  className={`rounded-xl border px-3 py-1.5 text-left text-xs font-medium transition ${
                    isDark
                      ? 'border-slate-700 bg-slate-900 text-slate-200 hover:border-indigo-500'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-indigo-400 hover:bg-indigo-50/50'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-500">
              {errorMsg}
            </div>
          )}

          {isRunning && (
            <div className={`flex items-center gap-3 rounded-2xl border p-4 text-xs ${isDark ? 'border-indigo-500/30 bg-indigo-950/30' : 'border-indigo-200 bg-indigo-50'}`}>
              <Loader2 className="h-4 w-4 animate-spin text-indigo-500" />
              <div>
                <div className="font-semibold">Đang xử lý yêu cầu qua Bộ định tuyến AI Nội bộ &amp; ERP...</div>
                <div className={isDark ? 'text-slate-400' : 'text-slate-500'}>Kiểm tra phân quyền RBAC → Tính toán định lượng → Tổng hợp báo cáo</div>
              </div>
            </div>
          )}

          {lastResult && !isRunning && (
            <div className="space-y-3">
              <div className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${isDark ? 'border-slate-800 bg-slate-900/70' : 'border-slate-200 bg-slate-50'}`}>
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  {lastResult.rbac_blocked ? (
                    <>
                      <ShieldAlert className="h-3.5 w-3.5 text-rose-500" />
                      <span className="text-rose-500">RBAC Đã chặn dữ liệu mật</span>
                    </>
                  ) : (
                    <>
                      <Cpu className="h-3.5 w-3.5 text-emerald-500" />
                      <span>
                        {lastResult.engine === 'local_lan_ai'
                          ? `Local LAN AI (${lastResult.localAiMeta?.model || 'LAN'})`
                          : lastResult.engine === 'n8n_live_multi_agent'
                            ? 'n8n Live Multi-Agent'
                            : 'Air-Gapped Code Engine'}
                      </span>
                    </>
                  )}
                  <span className={isDark ? 'text-slate-500' : 'text-slate-400'}>· {lastResult.durationMs}ms</span>
                </span>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => window.open(resolveApiUrl(lastResult.csvDownloadApiUrl), '_blank')}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-300"
                  >
                    <Download className="h-3 w-3" /> CSV
                  </button>
                  <button
                    type="button"
                    onClick={onOpenEmailModal}
                    className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-2 py-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-300"
                  >
                    <Mail className="h-3 w-3" /> Gửi Mail
                  </button>
                </div>
              </div>

              <div className={`omni-content-surface rounded-2xl border p-4 ${isDark ? 'border-slate-800 bg-slate-900/70' : 'border-slate-200 bg-white'}`}>
                <MarkdownReport content={lastResult.ai_output} />
              </div>
            </div>
          )}

          {!lastResult && !isRunning && (
            <div className={`rounded-2xl border border-dashed p-6 text-center text-xs ${isDark ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-500'}`}>
              <Bot className="mx-auto mb-2 h-7 w-7 text-indigo-500/70" />
              Chọn một câu gợi ý phía trên hoặc nhập yêu cầu bên dưới để hỏi trực tiếp dữ liệu ERP, tồn kho 2 miền hoặc quy định nội bộ.
            </div>
          )}
        </div>

        {/* Form nhập câu hỏi */}
        <form onSubmit={handleSubmit} className={`border-t p-4 ${isDark ? 'border-slate-800 bg-slate-950/60' : 'border-slate-200 bg-slate-50'}`}>
          <div className="mb-2 flex items-center justify-between text-[11px]">
            <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>Chế độ suy luận:</span>
            <div className="flex gap-1">
              {(['fast', 'strict'] as ExecutionMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => onExecutionModeChange(m)}
                  className={`rounded-lg px-2 py-0.5 font-semibold ${
                    executionMode === m
                      ? 'bg-indigo-600 text-white'
                      : isDark
                        ? 'bg-slate-800 text-slate-400'
                        : 'bg-white text-slate-600 ring-1 ring-slate-200'
                  }`}
                >
                  {m === 'fast' ? 'Nhanh (Fast)' : 'Chuyên sâu (Reasoning)'}
                </button>
              ))}
            </div>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Hỏi tồn kho, kiểm tra đơn lệch, tra cứu SOP nội bộ..."
              className={`flex-1 rounded-xl border px-3 py-2 text-xs outline-none focus:border-indigo-500 ${
                isDark ? 'border-slate-700 bg-slate-900 text-white' : 'border-slate-300 bg-white text-slate-900'
              }`}
            />
            <button
              type="submit"
              disabled={isRunning || !prompt.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              Gửi
            </button>
          </div>
        </form>
      </aside>
    </div>
  );
}
