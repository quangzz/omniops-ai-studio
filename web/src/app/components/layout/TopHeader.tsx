import { Download, LogIn, LogOut, Mail, ShieldAlert, ShieldCheck, UserCircle2 } from 'lucide-react';
import type { AuthUser, StudioMode, UserRole } from '../../types/studio';
import { ROLE_OPTIONS } from '../../utils/api-client';

interface TopHeaderProps {
  mode: StudioMode;
  onModeChange: (mode: StudioMode) => void;
  userRole: UserRole;
  onRoleChange: (role: UserRole) => void;
  authUser: AuthUser | null;
  demoRoleSwitchEnabled?: boolean;
  onOpenLoginModal: () => void;
  onLogout: () => void;
  onQuickExportCsv: () => void;
  onOpenEmailModal: () => void;
}

/** Thanh công cụ phía trên: chuyển chế độ Ops/Growth, Đăng nhập SSO / vai trò RBAC và nút Xuất CSV / Gửi Mail */
export function TopHeader({
  mode,
  onModeChange,
  userRole,
  onRoleChange,
  authUser,
  demoRoleSwitchEnabled = true,
  onOpenLoginModal,
  onLogout,
  onQuickExportCsv,
  onOpenEmailModal,
}: TopHeaderProps) {
  const currentRoleMeta = ROLE_OPTIONS.find((r) => r.id === userRole) || ROLE_OPTIONS[0];
  const roleSwitchLocked = Boolean(authUser && !authUser.isAdmin && !demoRoleSwitchEnabled);

  return (
    <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/90 bg-slate-950/90 px-5 py-3.5 backdrop-blur-md">
      {/* Bộ chuyển 2 kịch bản lõi: Vận hành TMĐT vs Growth/User Insight */}
      <div className="flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 p-1">
        <button
          type="button"
          onClick={() => onModeChange('ops')}
          className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
            mode === 'ops' ? 'bg-indigo-600 text-white shadow' : 'text-slate-400 hover:text-slate-100'
          }`}
        >
          Vận hành & Đối soát TMĐT
        </button>
        <button
          type="button"
          onClick={() => onModeChange('growth')}
          className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
            mode === 'growth' ? 'bg-violet-600 text-white shadow' : 'text-slate-400 hover:text-slate-100'
          }`}
        >
          App Review Insight & Ads AI
        </button>
      </div>

      {/* Role Switcher RBAC + Đăng nhập SSO JWT + Nút hành động nhanh */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900 px-3 py-1.5">
          {currentRoleMeta.canViewSecret ? (
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
          ) : (
            <ShieldAlert className="h-4 w-4 text-amber-400" />
          )}
          <label htmlFor="rbac-role-select" className="text-xs font-medium text-slate-400">
            RBAC:
          </label>
          <select
            id="rbac-role-select"
            value={userRole}
            disabled={roleSwitchLocked}
            onChange={(e) => onRoleChange(e.target.value as UserRole)}
            className="bg-transparent text-xs font-semibold text-white outline-none disabled:opacity-60"
          >
            {ROLE_OPTIONS.map((role) => (
              <option key={role.id} value={role.id} className="bg-slate-900 text-slate-100">
                {role.label} — {role.badge}
              </option>
            ))}
          </select>
        </div>

        {authUser ? (
          <div className="flex items-center gap-1.5 rounded-xl border border-indigo-500/35 bg-indigo-950/40 px-2.5 py-1.5 text-xs">
            <UserCircle2 className="h-4 w-4 text-indigo-300" />
            <span className="max-w-[130px] truncate font-semibold text-indigo-100" title={authUser.email}>
              {authUser.displayName}
            </span>
            {authUser.isAdmin && (
              <span className="rounded bg-indigo-600/40 px-1.5 py-0.5 font-mono text-[10px] font-bold text-indigo-200">
                ADMIN
              </span>
            )}
            <button
              type="button"
              onClick={onLogout}
              title="Đăng xuất phiên JWT"
              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onOpenLoginModal}
            className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/40 bg-indigo-950/40 px-3 py-2 text-xs font-semibold text-indigo-200 transition hover:bg-indigo-900/50"
          >
            <LogIn className="h-3.5 w-3.5" />
            Đăng nhập SSO
          </button>
        )}

        <button
          type="button"
          onClick={onQuickExportCsv}
          className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-600/20 px-3 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-600/35"
        >
          <Download className="h-3.5 w-3.5" />
          Xuất CSV
        </button>

        <button
          type="button"
          onClick={onOpenEmailModal}
          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-500"
        >
          <Mail className="h-3.5 w-3.5" />
          Gửi Mail
        </button>
      </div>
    </header>
  );
}
