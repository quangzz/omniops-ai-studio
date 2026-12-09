import { useState } from 'react';
import {
  Check,
  Download,
  Link2,
  LogIn,
  LogOut,
  Mail,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserCircle2,
} from 'lucide-react';
import type { AuthUser, NavTab, StudioMode, UserRole } from '../../types/studio';
import { ROLE_OPTIONS } from '../../utils/api-client';
import type { UiDensity } from './Sidebar';

interface TopHeaderProps {
  activeTab: NavTab;
  uiDensity: UiDensity;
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

/** Thanh công cụ phía trên thân thiện cho người dùng thử qua link: không ép đăng nhập, đổi vai trò dễ hiểu và sao chép link nhanh */
export function TopHeader({
  activeTab,
  uiDensity,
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
  const [linkCopied, setLinkCopied] = useState(false);
  const currentRoleMeta = ROLE_OPTIONS.find((r) => r.id === userRole) || ROLE_OPTIONS[0];
  const roleSwitchLocked = Boolean(authUser && !authUser.isAdmin && !demoRoleSwitchEnabled);

  function handleCopyShareLink() {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    url.searchParams.set('tab', activeTab);
    if (uiDensity === 'full') {
      url.searchParams.set('view', 'full');
    } else {
      url.searchParams.delete('view');
    }
    navigator.clipboard.writeText(url.toString());
    setLinkCopied(true);
    setTimeout(() => setLinkCopied(false), 2200);
  }

  return (
    <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/90 bg-slate-950/90 px-3.5 py-2 backdrop-blur-md lg:gap-3 lg:px-5 lg:py-3">
      {/* Cột trái: Trạng thái dùng thử trực tiếp không cần đăng nhập + Bộ chuyển kịch bản khi ở tab Đội AI */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-950/50 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 sm:px-3 sm:text-xs">
          <Sparkles className="h-3 w-3 shrink-0 text-emerald-400 sm:h-3.5 sm:w-3.5" />
          <span className="sm:hidden">Dùng thử · Không cần đăng nhập</span>
          <span className="hidden sm:inline">Bản Dùng Thử Trực Tiếp · Không cần đăng nhập</span>
        </span>

        {activeTab === 'command' && (
          <div className="flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-900 p-1">
            <button
              type="button"
              onClick={() => onModeChange('ops')}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                mode === 'ops' ? 'bg-indigo-600 text-white shadow' : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Đối soát Đơn &amp; Vận hành
            </button>
            <button
              type="button"
              onClick={() => onModeChange('growth')}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                mode === 'growth' ? 'bg-violet-600 text-white shadow' : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Phân tích Khách &amp; Ads AI
            </button>
          </div>
        )}
      </div>

      {/* Cột phải: Đổi vai trò thử phân quyền + Sao chép Link Dùng thử + Xuất file / Gửi Mail */}
      <div className="flex flex-wrap items-center gap-2">
        <div
          title="Đổi vai trò để kiểm thử tính năng tự động chặn nhân viên xem Giá vốn & Biên lợi nhuận mật"
          className="flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-2.5 py-1 sm:gap-2 sm:px-3 sm:py-1.5"
        >
          {currentRoleMeta.canViewSecret ? (
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400 sm:h-4 sm:w-4" />
          ) : (
            <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-400 sm:h-4 sm:w-4" />
          )}
          <label htmlFor="rbac-role-select" className="hidden whitespace-nowrap text-xs font-medium text-slate-400 sm:inline">
            Đang đóng vai:
          </label>
          <select
            id="rbac-role-select"
            value={userRole}
            disabled={roleSwitchLocked}
            onChange={(e) => onRoleChange(e.target.value as UserRole)}
            className="max-w-[165px] truncate bg-transparent text-[11px] font-semibold text-white outline-none disabled:opacity-60 sm:max-w-none sm:text-xs"
          >
            {ROLE_OPTIONS.map((role) => (
              <option key={role.id} value={role.id} className="bg-slate-900 text-slate-100">
                {role.label} ({role.canViewSecret ? 'Xem đủ dữ liệu' : 'Chặn giá vốn mật'})
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={handleCopyShareLink}
          className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-200 transition hover:border-indigo-500 hover:text-white sm:gap-1.5 sm:px-3 sm:py-1.5 sm:text-xs"
        >
          {linkCopied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Link2 className="h-3.5 w-3.5 text-indigo-400" />}
          <span>{linkCopied ? 'Đã chép!' : 'Chép link'}</span>
        </button>

        {authUser ? (
          <div className="flex items-center gap-1.5 rounded-xl border border-indigo-500/35 bg-indigo-950/40 px-2.5 py-1.5 text-xs">
            <UserCircle2 className="h-4 w-4 text-indigo-300" />
            <span className="max-w-[130px] truncate font-semibold text-indigo-100" title={authUser.email}>
              {authUser.displayName}
            </span>
            <button
              type="button"
              onClick={onLogout}
              aria-label="Đăng xuất"
              title="Đăng xuất"
              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          uiDensity === 'full' && (
            <button
              type="button"
              onClick={onOpenLoginModal}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/40 bg-indigo-950/40 px-3 py-1.5 text-xs font-semibold text-indigo-200 transition hover:bg-indigo-900/50"
            >
              <LogIn className="h-3.5 w-3.5" />
              Đăng nhập SSO
            </button>
          )
        )}

        <button
          type="button"
          onClick={onQuickExportCsv}
          className="hidden items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-600/20 px-3 py-1.5 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-600/35 md:inline-flex"
        >
          <Download className="h-3.5 w-3.5" />
          Xuất Excel (CSV)
        </button>

        <button
          type="button"
          onClick={onOpenEmailModal}
          className="hidden items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-500 md:inline-flex"
        >
          <Mail className="h-3.5 w-3.5" />
          Gửi Mail
        </button>
      </div>
    </header>
  );
}
