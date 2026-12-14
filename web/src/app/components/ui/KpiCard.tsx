import type { ReactNode } from 'react';

interface KpiCardProps {
  label: string;
  value: string | number;
  subtext?: string;
  icon?: ReactNode;
  accent?: 'default' | 'emerald' | 'rose' | 'amber' | 'indigo';
}

const ACCENT_MAP = {
  default: 'text-slate-100',
  emerald: 'text-emerald-400',
  rose: 'text-rose-400',
  amber: 'text-amber-400',
  indigo: 'text-indigo-400',
};

/** Thẻ chỉ số KPI gọn sạch, đồng bộ cho mọi trang báo cáo ở cả chế độ Sáng và Tối */
export function KpiCard({ label, value, subtext, icon, accent = 'default' }: KpiCardProps) {
  return (
    <div className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-4 transition hover:border-indigo-500/40">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold tracking-wide text-slate-400 uppercase">{label}</span>
        {icon && <div className="text-slate-400">{icon}</div>}
      </div>
      <div className={`mt-2 text-2xl font-bold tracking-tight ${ACCENT_MAP[accent]}`}>{value}</div>
      {subtext && <p className="mt-1 text-xs text-slate-400">{subtext}</p>}
    </div>
  );
}
