import type { ReactNode } from 'react';

interface KpiCardProps {
  label: string;
  value: string | number;
  subtext?: string;
  icon?: ReactNode;
  accent?: 'default' | 'emerald' | 'rose' | 'amber' | 'indigo';
  actionHint?: string;
  onClick?: () => void;
}

const ACCENT_MAP = {
  default: 'text-slate-100',
  emerald: 'text-emerald-400',
  rose: 'text-rose-400',
  amber: 'text-amber-400',
  indigo: 'text-indigo-400',
};

/** Thẻ chỉ số KPI gọn sạch, hỗ trợ nhấn trực tiếp để mở màn hình xử lý khi có cảnh báo */
export function KpiCard({ label, value, subtext, icon, accent = 'default', actionHint, onClick }: KpiCardProps) {
  const baseCls = `w-full rounded-2xl border border-slate-800/90 bg-slate-900/75 p-4 text-left transition hover:border-indigo-500/50 ${
    onClick ? 'cursor-pointer' : ''
  }`;

  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold tracking-wide text-slate-400 uppercase">{label}</span>
        {icon && <div className="text-slate-400">{icon}</div>}
      </div>
      <div className={`mt-2 text-2xl font-bold tracking-tight ${ACCENT_MAP[accent]}`}>{value}</div>
      {(subtext || actionHint) && (
        <div className="mt-1 flex items-center justify-between gap-2 text-xs">
          <span className="text-slate-400">{subtext}</span>
          {actionHint && <span className="shrink-0 font-semibold text-indigo-400">{actionHint}</span>}
        </div>
      )}
    </>
  );

  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={baseCls}>
        {body}
      </button>
    );
  }
  return <div className={baseCls}>{body}</div>;
}
