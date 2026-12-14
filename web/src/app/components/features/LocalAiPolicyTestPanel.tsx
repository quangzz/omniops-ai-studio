import { Play } from 'lucide-react';
import type { LocalAiPolicy, LocalAiTestResponse } from '../../types/studio';

interface LocalAiPolicyTestPanelProps {
  policy: LocalAiPolicy | undefined;
  busyId: string;
  testPrompt: string;
  testResult: LocalAiTestResponse | null;
  onChangePrompt: (val: string) => void;
  onTogglePolicy: (field: 'airGappedStrict' | 'preferLocalFirst' | 'allowCloudFallbackForPublic') => void;
  onRunTest: () => void;
}

const POLICY_ITEMS = [
  {
    key: 'preferLocalFirst' as const,
    title: 'Ưu tiên 100% Máy chủ AI LAN văn phòng',
    desc: 'Mọi phòng ban luôn gọi GPU nội bộ trước khi xét phương án dự phòng.',
  },
  {
    key: 'airGappedStrict' as const,
    title: 'Khóa cứng Air-Gapped cho dữ liệu MẬT',
    desc: 'Giá vốn, P&L, Công nợ, Hợp đồng B2B tuyệt đối không gửi ra Internet.',
  },
  {
    key: 'allowCloudFallbackForPublic' as const,
    title: 'Cho phép dự phòng Cloud với dữ liệu Public',
    desc: 'Chỉ áp dụng cho sáng tạo content công khai sau khi che PII.',
  },
];

/** Bảng bật/tắt Chính sách Bảo mật Air-Gapped & Hộp kiểm thử suy luận LAN cho Máy chủ AI Nội bộ */
export function LocalAiPolicyTestPanel({
  policy,
  busyId,
  testPrompt,
  testResult,
  onChangePrompt,
  onTogglePolicy,
  onRunTest,
}: LocalAiPolicyTestPanelProps) {
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/75 p-4 lg:col-span-5">
        <h3 className="text-sm font-bold text-white">Chính sách Định tuyến &amp; Bảo mật</h3>
        {POLICY_ITEMS.map((item) => {
          const active = Boolean(policy?.[item.key]);
          return (
            <div
              key={item.key}
              className="flex items-start justify-between gap-3 rounded-xl border border-slate-800/80 bg-slate-950/60 p-3"
            >
              <div>
                <div className="text-xs font-semibold text-slate-100">{item.title}</div>
                <div className="mt-0.5 text-[11px] text-slate-400">{item.desc}</div>
              </div>
              <button
                type="button"
                disabled={busyId === `policy:${item.key}`}
                onClick={() => onTogglePolicy(item.key)}
                className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-bold transition ${
                  active ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-400'
                }`}
              >
                {active ? 'ĐANG BẬT' : 'ĐANG TẮT'}
              </button>
            </div>
          );
        })}
      </div>

      <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/75 p-4 lg:col-span-7">
        <h3 className="text-sm font-bold text-white">Kiểm thử Suy luận AI Nội bộ (Test LAN)</h3>
        <div className="flex gap-2">
          <input
            value={testPrompt}
            onChange={(e) => onChangePrompt(e.target.value)}
            className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 outline-none focus:border-indigo-500"
          />
          <button
            type="button"
            disabled={busyId === 'test'}
            onClick={onRunTest}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            {busyId === 'test' ? 'Đang chạy...' : 'Chạy thử'}
          </button>
        </div>

        {testResult && (
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-indigo-300">
              <span>
                Chế độ: {testResult.mode} · Model: {testResult.model}
              </span>
              <span>Độ trễ: {testResult.latencyMs}ms</span>
            </div>
            <p className="mt-2 whitespace-pre-wrap leading-relaxed text-slate-200">{testResult.content}</p>
          </div>
        )}
      </div>
    </div>
  );
}
