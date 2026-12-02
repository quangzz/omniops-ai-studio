import { Download, Mail, ShieldCheck, ShieldAlert } from 'lucide-react';
import type { StudioMode, UserRole } from '../../types/studio';
import { ROLE_OPTIONS } from '../../utils/api-client';

interface TopHeaderProps {
  mode: StudioMode;
  onModeChange: (mode: StudioMode) => void;
  userRole: UserRole;
  onRoleChange: (role: UserRole) => void;
  onQuickExportCsv: () => void;
  onOpenEmailModal: () => void;
}

/** Thanh công cụ phía trên: chuyển chế độ Ops/Growth, chuyển vai trò RBAC và nút Xuất CSV / Gửi Mail */
export function TopHeader({
  mode,
  onModeChange,
  userRole,
  onRoleChange,
  onQuickExportCsv,
  onOpenEmailModal,
}: TopHeaderProps) {
  const currentRoleMeta = ROLE_OPTIONS.find((r) => r.id === userRole) || ROLE_OPTIONS[0];

  return (
    <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/90 bg-slate-950/90 px-5 py-3.5 backdrop-blur-md">
      {/* Bộ chuyển 2 kịch bản lõi: Vận hành TMĐT vs Growth/User Insight */}
      <div className="flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 p-1">
        <button
          type="button"
          onClick={() => onModeChange('ops')}
          className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
            mode === 'ops'
              ? 'bg-indigo-600 text-white shadow'
              : 'text-slate-400 hover:text-slate-100'
          }`}
        >
          Vận hành & Đối soát TMĐT
        </button>
        <button
          type="button"
          onClick={() => onModeChange('growth')}
          className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
            mode === 'growth'
              ? 'bg-violet-600 text-white shadow'
              : 'text-slate-400 hover:text-slate-100'
          }`}
        >
          App Review Insight & Ads AI
        </button>
      </div>

      {/* Role Switcher RBAC cưỡng chế từ Server + Nút hành động nhanh */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900 px-3 py-1.5">
          {currentRoleMeta.canViewSecret ? (
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
          ) : (
            <ShieldAlert className="h-4 w-4 text-amber-400" />
          )}
          <label htmlFor="rbac-role-select" className="text-xs font-medium text-slate-400">
            Vai trò RBAC:
          </label>
          <select
            id="rbac-role-select"
            value={userRole}
            onChange={(e) => onRoleChange(e.target.value as UserRole)}
            className="bg-transparent text-xs font-semibold text-white outline-none"
          >
            {ROLE_OPTIONS.map((role) => (
              <option key={role.id} value={role.id} className="bg-slate-900 text-slate-100">
                {role.label} — {role.badge}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={onQuickExportCsv}
          className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-600/20 px-3.5 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-600/35"
        >
          <Download className="h-3.5 w-3.5" />
          Xuất CSV Excel
        </button>

        <button
          type="button"
          onClick={onOpenEmailModal}
          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-500"
        >
          <Mail className="h-3.5 w-3.5" />
          Gửi Mail CSV
        </button>
      </div>
    </header>
  );
}
