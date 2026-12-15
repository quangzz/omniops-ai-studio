import { Activity, Bot, Boxes, Briefcase, Building2, Cpu, LayoutDashboard, Lock, Plug, Settings, ShoppingCart, Sparkles, Workflow } from 'lucide-react';
import type { AuthUser, HealthResponse, NavTab, SaasCurrentResponse, ThemeMode, UserRole } from '../../types/studio';

interface SidebarProps {
  activeTab: NavTab;
  userRole: UserRole;
  authUser: AuthUser | null;
  theme: ThemeMode;
  onSelectTab: (tab: NavTab) => void;
  onOpenAdmin: () => void;
  studioTitle?: string;
  health: HealthResponse | null;
  saasCurrent?: SaasCurrentResponse | null;
  onSwitchTenant?: (tenantId: string) => void;
}

interface NavItemConfig {
  id: NavTab;
  label: string;
  icon: typeof Bot;
  roles: UserRole[];
  secretBadge?: boolean;
  countBadge?: string;
}

const DEPT_ITEMS: NavItemConfig[] = [
  {
    id: 'dept_sales',
    label: 'Kinh doanh & Báo giá',
    icon: Briefcase,
    roles: ['bgd', 'sale'],
  },
  {
    id: 'erp_inventory',
    label: 'Kho vận & Giao lắp',
    icon: Boxes,
    roles: ['bgd', 'kho', 'sale'],
  },
  {
    id: 'dept_procurement',
    label: 'Mua hàng & Phê duyệt',
    icon: ShoppingCart,
    roles: ['bgd', 'kho', 'ke_toan'],
  },
  {
    id: 'erp_finance',
    label: 'Tài chính & Kế toán',
    icon: Lock,
    roles: ['bgd', 'ke_toan'],
    secretBadge: true,
  },
  {
    id: 'dept_cskh',
    label: 'CSKH & Marketing',
    icon: Sparkles,
    roles: ['bgd', 'marketing', 'product_growth', 'sale'],
  },
];

const SYSTEM_ITEMS: NavItemConfig[] = [
  {
    id: 'automation',
    label: 'Luồng Tự động hóa',
    icon: Workflow,
    roles: ['bgd', 'ke_toan', 'product_growth'],
  },
  {
    id: 'integrations',
    label: 'Kết nối Hệ thống',
    icon: Plug,
    roles: ['bgd', 'ke_toan', 'kho'],
  },
  {
    id: 'local_ai',
    label: 'Máy chủ AI Nội bộ',
    icon: Cpu,
    roles: ['bgd', 'product_growth'],
  },
  {
    id: 'analytics',
    label: 'Nhật ký & Kiểm toán',
    icon: Activity,
    roles: ['bgd', 'ke_toan'],
  },
];

/** Thanh điều hướng bên trái tối giản chia 3 nhóm rõ ràng (Tổng quan / Phòng ban / Hệ thống), tự lọc theo Vai trò */
export function Sidebar({
  activeTab,
  userRole,
  authUser,
  theme,
  onSelectTab,
  onOpenAdmin,
  studioTitle = 'OmniOps ERP',
  health,
  saasCurrent,
  onSwitchTenant,
}: SidebarProps) {
  const isDark = theme === 'dark';
  const isFullAccess = userRole === 'bgd' || Boolean(authUser?.isAdmin);
  const visibleDepts = DEPT_ITEMS.filter((item) => isFullAccess || item.roles.includes(userRole));
  const visibleSystems = SYSTEM_ITEMS.filter((item) => isFullAccess || item.roles.includes(userRole));

  const localOnline = (health?.localAi?.onlineNodes || 0) > 0;
  const activePlaybooks = health?.automation?.activePlaybooks ?? 12;
  const connectorsCount = health?.connectorsCount ?? 14;

  const asideCls = isDark
    ? 'border-slate-800/90 bg-[#0d1323] text-slate-200'
    : 'border-slate-200 bg-white text-slate-700';

  const groupTitleCls = isDark
    ? 'text-[10px] font-bold uppercase tracking-widest text-slate-500'
    : 'text-[10px] font-bold uppercase tracking-widest text-slate-400';

  const renderNavBtn = (item: NavItemConfig, badgeText?: string) => {
    const Icon = item.icon;
    const isActive = activeTab === item.id;
    const activeCls = isDark
      ? 'bg-indigo-600/20 text-indigo-200 font-semibold ring-1 ring-indigo-500/40'
      : 'bg-indigo-50 text-indigo-700 font-semibold ring-1 ring-indigo-200/80';
    const idleCls = isDark
      ? 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900';

    return (
      <button
        key={item.id}
        type="button"
        onClick={() => onSelectTab(item.id)}
        className={`flex shrink-0 items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-[13px] transition lg:w-full ${
          isActive ? activeCls : idleCls
        }`}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <Icon
            className={`h-4 w-4 shrink-0 ${
              isActive
                ? isDark
                  ? 'text-indigo-400'
                  : 'text-indigo-600'
                : isDark
                  ? 'text-slate-500'
                  : 'text-slate-400'
            }`}
          />
          <span className="truncate">{item.label}</span>
        </span>
        {badgeText && (
          <span
            className={`hidden rounded-md px-1.5 py-0.5 text-[10px] font-semibold lg:inline-block ${
              isDark ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-600'
            }`}
          >
            {badgeText}
          </span>
        )}
      </button>
    );
  };

  return (
    <aside className={`flex w-full shrink-0 flex-col border-b lg:w-64 lg:border-r lg:border-b-0 ${asideCls}`}>
      {/* Logo & Tên không gian doanh nghiệp gọn gàng */}
      <div className={`flex items-center justify-between border-b px-4 py-3.5 ${isDark ? 'border-slate-800/80' : 'border-slate-100'}`}>
        <button
          type="button"
          onClick={() => onSelectTab('dashboard')}
          className="flex min-w-0 items-center gap-2.5 text-left"
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
            <Bot className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className={`truncate text-sm font-bold tracking-tight ${isDark ? 'text-white' : 'text-slate-900'}`}>
              {studioTitle}
            </div>
            <div className={`truncate text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              SaaS ERP &amp; AI v6.0
            </div>
          </div>
        </button>
      </div>

      {/* Bộ chuyển đổi Không gian Doanh nghiệp Multi-Tenant (Gói 1) */}
      {saasCurrent?.tenant && (
        <div className={`hidden border-b px-3 py-2.5 lg:block ${isDark ? 'border-slate-800/80' : 'border-slate-100'}`}>
          <div className="mb-1 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            <span className="inline-flex items-center gap-1">
              <Building2 className="h-3 w-3" /> Doanh nghiệp
            </span>
            <span className="rounded bg-indigo-600/15 px-1.5 py-0.5 font-bold text-indigo-500">
              {saasCurrent.tenant.planName.split(' ')[0]}
            </span>
          </div>
          {saasCurrent.canSwitchTenants && saasCurrent.availableTenants.length > 1 && onSwitchTenant ? (
            <select
              aria-label="Chọn Không gian Doanh nghiệp"
              value={saasCurrent.tenant.id}
              onChange={(e) => onSwitchTenant(e.target.value)}
              className={`w-full rounded-lg border px-2 py-1 text-xs font-semibold outline-none ${
                isDark ? 'border-slate-800 bg-slate-900 text-slate-200' : 'border-slate-200 bg-slate-50 text-slate-800'
              }`}
            >
              {saasCurrent.availableTenants.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          ) : (
            <div className="flex items-center gap-1.5 truncate text-xs font-semibold">
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: saasCurrent.tenant.brandColor }} />
              <span className="truncate">{saasCurrent.tenant.name}</span>
            </div>
          )}
        </div>
      )}

      {/* Điều hướng 3 tầng (cuộn ngang gọn trên mobile, chia nhóm rõ trên desktop) */}
      <nav aria-label="Điều hướng chính" className="flex gap-1 overflow-x-auto px-3 py-2.5 lg:flex-1 lg:flex-col lg:gap-4 lg:overflow-y-auto lg:p-3">
        {/* Nhóm 1: Tổng quan */}
        <div className="flex shrink-0 gap-1 lg:flex-col lg:gap-1">
          <div className={`hidden px-3 pb-1 lg:block ${groupTitleCls}`}>Tổng quan</div>
          {renderNavBtn({
            id: 'dashboard',
            label: 'Bảng Điều hành',
            icon: LayoutDashboard,
            roles: ['bgd', 'sale', 'kho', 'ke_toan', 'marketing', 'product_growth'],
          })}
        </div>

        {/* Nhóm 2: Không gian Phòng ban */}
        <div className="flex shrink-0 gap-1 lg:flex-col lg:gap-1">
          <div className={`hidden px-3 pb-1 lg:block ${groupTitleCls}`}>Không gian Phòng ban</div>
          {visibleDepts.map((item) => renderNavBtn(item, item.secretBadge ? 'Mật' : undefined))}
        </div>

        {/* Nhóm 3: Tự động hóa & Hạ tầng */}
        {visibleSystems.length > 0 && (
          <div className="flex shrink-0 gap-1 lg:flex-col lg:gap-1">
            <div className={`hidden px-3 pb-1 lg:block ${groupTitleCls}`}>Tự động hóa &amp; Hạ tầng</div>
            {visibleSystems.map((item) => {
              const badge =
                item.id === 'automation'
                  ? String(activePlaybooks)
                  : item.id === 'integrations'
                    ? String(connectorsCount)
                    : item.id === 'local_ai'
                      ? localOnline
                        ? 'LAN'
                        : 'AirGap'
                      : undefined;
              return renderNavBtn(item, badge);
            })}
          </div>
        )}
      </nav>

      {/* Chân Sidebar: Chỉ báo Máy chủ AI Nội bộ & nút Quản trị gọn */}
      <div className={`hidden border-t p-3 lg:block ${isDark ? 'border-slate-800/80' : 'border-slate-100'}`}>
        <div className={`rounded-xl border p-2.5 ${isDark ? 'border-slate-800 bg-slate-900/60' : 'border-slate-200/80 bg-slate-50'}`}>
          <div className="flex items-center justify-between text-xs">
            <span className={`font-medium ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>Máy chủ AI LAN</span>
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <span className={`h-2 w-2 rounded-full ${localOnline ? 'bg-emerald-500' : 'bg-indigo-500'}`} />
              <span className={localOnline ? 'text-emerald-600 dark:text-emerald-400' : isDark ? 'text-indigo-300' : 'text-indigo-600'}>
                {localOnline ? 'LAN Live' : 'Air-Gap Ready'}
              </span>
            </span>
          </div>
          {isFullAccess && (
            <button
              type="button"
              onClick={onOpenAdmin}
              className={`mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                isDark
                  ? 'border-slate-700 bg-slate-800/80 text-slate-200 hover:bg-slate-800'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Settings className="h-3.5 w-3.5" />
              Cài đặt &amp; Phân quyền
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
