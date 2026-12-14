import { useState } from 'react';
import { Check, Cpu, Download, Link2, LogIn, LogOut, Mail, Moon, MoreHorizontal, Settings, ShieldAlert, ShieldCheck, Sparkles, Sun, UserCircle2 } from 'lucide-react';
import type { AuthUser, HealthResponse, NavTab, ThemeMode, UserRole } from '../../types/studio';
import { ROLE_OPTIONS } from '../../utils/api-client';

interface TopHeaderProps {
  activeTab: NavTab;
  userRole: UserRole;
  theme: ThemeMode;
  authUser: AuthUser | null;
  health: HealthResponse | null;
  demoRoleSwitchEnabled?: boolean;
  onToggleTheme: () => void;
  onRoleChange: (role: UserRole) => void;
  onOpenCopilot: () => void;
  onSelectTab: (tab: NavTab) => void;
  onOpenLoginModal: () => void;
  onOpenAdmin: () => void;
  onLogout: () => void;
  onQuickExportCsv: () => void;
  onOpenEmailModal: () => void;
}

const TAB_META: Record<string, { title: string; subtitle: string }> = {
  dashboard: { title: 'Bảng Điều hành', subtitle: 'Tổng quan KPI & tác vụ ưu tiên hôm nay' },
  dept_sales: { title: 'Kinh doanh & Báo giá', subtitle: 'Đơn hàng OMS, khách hàng B2B & giữ chỗ kho' },
  erp_inventory: { title: 'Kho vận & Giao lắp', subtitle: 'Tồn kho đa điểm HN–HCM, tách bộ BOM & phiếu kho' },
  dept_procurement: { title: 'Mua hàng & Phê duyệt', subtitle: 'Đơn mua NCC (PO) & hộp thư duyệt đa cấp' },
  erp_finance: { title: 'Tài chính & Kế toán', subtitle: 'P&L, sổ quỹ, công nợ AR/AP & đối soát MISA (MAT-KT-99)' },
  dept_cskh: { title: 'CSKH & Marketing', subtitle: 'Zalo ZNS bảo hành điện tử & phân tích khách hàng' },
  automation: { title: 'Luồng Tự động hóa', subtitle: '12 Playbooks tự động hóa theo 6 phòng ban & Event Bus' },
  integrations: { title: 'Kết nối Hệ thống', subtitle: 'MISA AMIS No-API/Watch Folder, Zalo, CRM & 14 Connectors' },
  local_ai: { title: 'Máy chủ AI Nội bộ', subtitle: 'Cụm GPU văn phòng (Ollama / vLLM), Air-Gapped & Hybrid RAG' },
  analytics: { title: 'Nhật ký & Kiểm toán', subtitle: 'Lịch sử thực thi AI, Audit Logs & hiệu suất vận hành' },
  command: { title: 'Phòng Điều khiển Multi-Agent', subtitle: 'Phiên điều phối chuyên sâu 4 tác nhân AI' },
};

/** Thanh đầu trang tối giản: 1 hàng gọn gồm Tên trang, Góc nhìn phòng ban, Trạng thái AI Local, Sáng/Tối, Trợ lý AI và Menu phụ */
export function TopHeader({
  activeTab,
  userRole,
  theme,
  authUser,
  health,
  demoRoleSwitchEnabled = true,
  onToggleTheme,
  onRoleChange,
  onOpenCopilot,
  onSelectTab,
  onOpenLoginModal,
  onOpenAdmin,
  onLogout,
  onQuickExportCsv,
  onOpenEmailModal,
}: TopHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);

  const isDark = theme === 'dark';
  const meta = TAB_META[activeTab] || TAB_META.dashboard;
  const currentRoleMeta = ROLE_OPTIONS.find((r) => r.id === userRole) || ROLE_OPTIONS[0];
  // Khi đã đăng nhập bằng tài khoản Nhân viên (STAFF), khóa đúng phòng ban của nhân viên đó
  const roleSwitchLocked = Boolean((authUser && !authUser.isAdmin) || (!authUser && !demoRoleSwitchEnabled));
  const authBadgeText =
    authUser?.isSuperAdmin || authUser?.adminLevel === 'superadmin'
      ? 'SuperAdmin'
      : authUser?.isAdmin || authUser?.adminLevel === 'admin'
        ? 'Admin'
        : 'Nhân viên';
  const localOnline = (health?.localAi?.onlineNodes || 0) > 0;

  function handleCopyShareLink() {
    if (typeof window === 'undefined') return;
    navigator.clipboard.writeText(window.location.href);
    setLinkCopied(true);
    setTimeout(() => setLinkCopied(false), 2000);
    setMenuOpen(false);
  }

  return (
    <header
      className={`sticky top-0 z-20 flex items-center justify-between gap-3 border-b px-4 py-2.5 backdrop-blur-md lg:px-6 ${
        isDark ? 'border-slate-800/90 bg-[#090e1a]/90 text-slate-100' : 'border-slate-200 bg-white/95 text-slate-900'
      }`}
    >
      {/* Trái: Tiêu đề trang hiện tại thật sạch, không chồng chéo */}
      <div className="min-w-0">
        <h1 className="truncate text-sm font-bold tracking-tight sm:text-base">{meta.title}</h1>
        <p className={`hidden truncate text-xs sm:block ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>{meta.subtitle}</p>
      </div>

      {/* Phải: 4 cụm điều khiển gọn gàng */}
      <div className="flex shrink-0 items-center gap-2">
        {/* 1. Chuyển Góc nhìn Phòng ban / RBAC */}
        <div
          title="Chuyển góc nhìn phòng ban để kiểm tra phân quyền dữ liệu (MAT-KT-99)"
          className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 ${
            isDark ? 'border-slate-800 bg-slate-900' : 'border-slate-200 bg-slate-50'
          }`}
        >
          {currentRoleMeta.canViewSecret ? (
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
          ) : (
            <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-500" />
          )}
          <select
            id="rbac-role-select"
            aria-label="Chọn phòng ban hoặc vai trò"
            value={userRole}
            disabled={roleSwitchLocked}
            onChange={(e) => onRoleChange(e.target.value as UserRole)}
            className={`max-w-[140px] cursor-pointer truncate bg-transparent text-xs font-semibold outline-none disabled:opacity-60 sm:max-w-[190px] ${
              isDark ? 'text-slate-100' : 'text-slate-800'
            }`}
          >
            {ROLE_OPTIONS.map((role) => (
              <option key={role.id} value={role.id} className={isDark ? 'bg-slate-900 text-slate-100' : 'bg-white text-slate-900'}>
                {role.label}
              </option>
            ))}
          </select>
        </div>

        {/* 2. Chỉ báo Máy chủ AI Nội bộ */}
        <button
          type="button"
          onClick={() => onSelectTab('local_ai')}
          title="Mở cấu hình Cụm Máy chủ AI Local tại văn phòng"
          className={`hidden items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition md:inline-flex ${
            isDark
              ? 'border-slate-800 bg-slate-900 text-slate-200 hover:border-indigo-500/50'
              : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/50'
          }`}
        >
          <Cpu className={`h-3.5 w-3.5 ${localOnline ? 'text-emerald-500' : 'text-indigo-500'}`} />
          <span>{localOnline ? 'AI LAN: Online' : 'AI Nội bộ'}</span>
        </button>

        {/* 3. Đổi giao diện Sáng / Tối */}
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={isDark ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối'}
          title={isDark ? 'Chuyển sang giao diện Sáng (văn phòng)' : 'Chuyển sang giao diện Tối'}
          className={`inline-flex h-8 w-8 items-center justify-center rounded-xl border transition ${
            isDark
              ? 'border-slate-800 bg-slate-900 text-amber-300 hover:bg-slate-800'
              : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
          }`}
        >
          {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>

        {/* 4. Nút mở Trợ lý AI Ngữ cảnh dạng Drawer */}
        <button
          type="button"
          onClick={onOpenCopilot}
          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-500"
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Trợ lý AI</span>
        </button>

        {/* 5. Huy hiệu tài khoản đang đăng nhập (hiện rõ SuperAdmin / Admin / Nhân viên) & Menu hành động */}
        <div className="relative flex items-center gap-1.5">
          {authUser && (
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              title={`${authUser.displayName} (${authUser.email})`}
              className={`hidden items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition sm:inline-flex ${
                authUser.isSuperAdmin
                  ? isDark ? 'border-amber-500/40 bg-amber-950/35 text-amber-300' : 'border-amber-300 bg-amber-50 text-amber-800'
                  : authUser.isAdmin
                    ? isDark ? 'border-indigo-500/40 bg-indigo-950/35 text-indigo-300' : 'border-indigo-300 bg-indigo-50 text-indigo-700'
                    : isDark ? 'border-slate-700 bg-slate-900 text-slate-200' : 'border-slate-200 bg-slate-50 text-slate-700'
              }`}
            >
              <UserCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span className="max-w-[96px] truncate">{authUser.displayName.split('(')[0].trim()}</span>
              <span className="rounded px-1 py-0.5 text-[10px] font-bold opacity-90">{authBadgeText}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label="Mở thêm tác vụ"
            className={`inline-flex h-8 w-8 items-center justify-center rounded-xl border transition ${
              isDark
                ? 'border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
                : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
            }`}
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>

          {menuOpen && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setMenuOpen(false)} />
              <div
                className={`absolute top-full right-0 z-40 mt-2 w-56 rounded-2xl border p-1.5 shadow-xl ${
                  isDark ? 'border-slate-800 bg-slate-900 text-slate-200' : 'border-slate-200 bg-white text-slate-700'
                }`}
              >
                {authUser ? (
                  <div className={`mb-1 flex items-center justify-between rounded-xl px-2.5 py-2 text-xs ${isDark ? 'bg-slate-800/70' : 'bg-slate-50'}`}>
                    <span className="flex min-w-0 items-center gap-1.5 font-semibold">
                      <UserCircle2 className="h-4 w-4 shrink-0 text-indigo-500" />
                      <span className="truncate">{authUser.displayName}</span>
                      <span className="shrink-0 rounded bg-indigo-600/15 px-1.5 py-0.5 text-[10px] font-bold text-indigo-600 dark:text-indigo-300">
                        {authBadgeText}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onLogout();
                      }}
                      title="Đăng xuất"
                      className="rounded p-1 text-slate-400 hover:text-rose-500"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => { setMenuOpen(false); onOpenLoginModal(); }}
                    className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium ${isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'}`}
                  >
                    <LogIn className="h-3.5 w-3.5 text-indigo-500" />
                    Đăng nhập SSO / Nhân viên
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => { setMenuOpen(false); onQuickExportCsv(); }}
                  className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium ${isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'}`}
                >
                  <Download className="h-3.5 w-3.5 text-emerald-500" />
                  Xuất báo cáo Excel (CSV)
                </button>

                <button
                  type="button"
                  onClick={() => { setMenuOpen(false); onOpenEmailModal(); }}
                  className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium ${isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'}`}
                >
                  <Mail className="h-3.5 w-3.5 text-indigo-500" />
                  Gửi báo cáo qua Email
                </button>

                <button
                  type="button"
                  onClick={handleCopyShareLink}
                  className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium ${isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'}`}
                >
                  {linkCopied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Link2 className="h-3.5 w-3.5 text-slate-400" />}
                  {linkCopied ? 'Đã sao chép liên kết!' : 'Sao chép link màn hình này'}
                </button>

                <div className={`my-1 border-t ${isDark ? 'border-slate-800' : 'border-slate-100'}`} />

                <button
                  type="button"
                  onClick={() => { setMenuOpen(false); onOpenAdmin(); }}
                  className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium ${isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'}`}
                >
                  <Settings className="h-3.5 w-3.5 text-slate-400" />
                  Quản trị hệ thống (/admin)
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
