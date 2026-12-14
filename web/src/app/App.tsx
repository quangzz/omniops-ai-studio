import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type {
  AdminConfigResponse,
  AgentRunResult,
  AuthUser,
  DatasetSummaryResponse,
  ExecutionMode,
  HealthResponse,
  NavTab,
  StudioMode,
  ThemeMode,
  UserRole,
} from './types/studio';
import { apiClient, consumeSsoHashToken, discoverLiveBackendUrl, resolveApiUrl } from './utils/api-client';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { Sidebar } from './components/layout/Sidebar';
import { TopHeader } from './components/layout/TopHeader';
import { WorkspaceDashboardView } from './components/features/WorkspaceDashboardView';
import { AiCopilotDrawer } from './components/features/AiCopilotDrawer';
import { EmailReportModal } from './components/features/EmailReportModal';
import { AuthLoginModal } from './components/features/AuthLoginModal';

// Code-Splitting cho từng phân hệ phòng ban & hạ tầng giúp mở trang cực nhanh
const ErpInventoryView = lazy(() =>
  import('./components/features/erp/ErpInventoryView').then((m) => ({ default: m.ErpInventoryView }))
);
const ErpOperationsView = lazy(() =>
  import('./components/features/erp/ErpOperationsView').then((m) => ({ default: m.ErpOperationsView }))
);
const FinanceDepartmentView = lazy(() =>
  import('./components/features/DepartmentViews').then((m) => ({ default: m.FinanceDepartmentView }))
);
const CskhMarketingView = lazy(() =>
  import('./components/features/DepartmentViews').then((m) => ({ default: m.CskhMarketingView }))
);
const AutomationHubView = lazy(() =>
  import('./components/features/AutomationHubView').then((m) => ({ default: m.AutomationHubView }))
);
const IntegrationHubView = lazy(() =>
  import('./components/features/IntegrationHubView').then((m) => ({ default: m.IntegrationHubView }))
);
const LocalAiHubView = lazy(() =>
  import('./components/features/LocalAiHubView').then((m) => ({ default: m.LocalAiHubView }))
);
const AnalyticsJobsView = lazy(() =>
  import('./components/features/AnalyticsJobsView').then((m) => ({ default: m.AnalyticsJobsView }))
);
const CommandStudioView = lazy(() =>
  import('./components/features/CommandStudioView').then((m) => ({ default: m.CommandStudioView }))
);
const AdminPanelView = lazy(() =>
  import('./components/features/admin/AdminPanelView').then((m) => ({ default: m.AdminPanelView }))
);

const LEGACY_TAB_MAP: Record<string, NavTab> = {
  amis_bridge: 'integrations',
  connectors: 'integrations',
  architecture: 'local_ai',
  erp_operations: 'dept_sales',
  growth: 'dept_cskh',
  data: 'erp_finance',
};

const CANONICAL_TABS: NavTab[] = [
  'dashboard',
  'dept_sales',
  'erp_inventory',
  'dept_procurement',
  'erp_finance',
  'dept_cskh',
  'automation',
  'integrations',
  'local_ai',
  'analytics',
  'command',
];

function TabLoader() {
  return (
    <div className="flex items-center justify-center gap-2 py-20 text-xs text-slate-400">
      <Loader2 className="h-4 w-4 animate-spin text-indigo-500" />
      Đang tải không gian làm việc...
    </div>
  );
}

function checkIsAdminPath(): boolean {
  return typeof window !== 'undefined' && window.location.pathname.toLowerCase().startsWith('/admin');
}

function readInitialTab(): NavTab {
  if (typeof window === 'undefined') return 'dashboard';
  const raw = new URLSearchParams(window.location.search).get('tab') || '';
  if (LEGACY_TAB_MAP[raw]) return LEGACY_TAB_MAP[raw];
  if (CANONICAL_TABS.includes(raw as NavTab)) return raw as NavTab;
  return 'dashboard';
}

function readInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  const saved = window.localStorage.getItem('omniops_theme');
  return saved === 'dark' ? 'dark' : 'light';
}

/** Thành phần gốc OmniOps v5.0: Giao diện 3 tầng gọn sạch theo Phòng ban + Light/Dark Mode + AI Copilot Drawer */
export function App() {
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() => checkIsAdminPath());
  const [activeTab, setActiveTab] = useState<NavTab>(() => readInitialTab());
  const [theme, setTheme] = useState<ThemeMode>(() => readInitialTheme());
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [mode, setMode] = useState<StudioMode>('ops');
  const [executionMode, setExecutionMode] = useState<ExecutionMode>('fast');
  const [userRole, setUserRole] = useState<UserRole>('bgd');
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [dataset, setDataset] = useState<DatasetSummaryResponse | null>(null);
  const [adminConfig, setAdminConfig] = useState<AdminConfigResponse | null>(null);
  const [lastResult, setLastResult] = useState<AgentRunResult | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const [loginModalOpen, setLoginModalOpen] = useState(false);

  // Áp dụng thuộc tính data-theme lên <html> và lưu lựa chọn Sáng/Tối
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    window.localStorage.setItem('omniops_theme', theme);
  }, [theme]);

  const navigateRoute = useCallback((toAdmin: boolean) => {
    const nextPath = toAdmin ? '/admin' : '/';
    if (typeof window !== 'undefined' && window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setIsAdminRoute(toAdmin);
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setIsAdminRoute(checkIsAdminPath());
      setActiveTab(readInitialTab());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const loadWorkspaceData = useCallback(async () => {
    try {
      const [h, d, cfg] = await Promise.all([
        apiClient.getHealth(),
        apiClient.getDatasetSummary(),
        apiClient.getPublicConfig().catch(() => null),
      ]);
      setHealth(h);
      setDataset(d);
      if (cfg) {
        setAdminConfig(cfg);
        if (cfg.settings?.defaultExecutionMode) setExecutionMode(cfg.settings.defaultExecutionMode);
      }
      setErrorMsg('');
    } catch (err) {
      console.error('[DEBUG][App] Lỗi tải trạng thái hệ thống:', err);
      setErrorMsg('Đang kết nối tới máy chủ hệ thống. Vui lòng thử tải lại sau giây lát.');
    }
  }, []);

  useEffect(() => {
    let active = true;
    async function bootstrap() {
      consumeSsoHashToken();
      await discoverLiveBackendUrl();
      if (!active) return;
      await loadWorkspaceData();
      const me = await apiClient.getCurrentUser().catch(() => null);
      if (!active) return;
      if (me?.authenticated && me.user) {
        setAuthUser(me.user);
        setUserRole(me.user.role);
      } else {
        await apiClient.issueRoleSession('bgd').catch(() => {});
      }
    }
    void bootstrap();
    return () => {
      active = false;
    };
  }, [loadWorkspaceData]);

  const handleTabChange = useCallback((nextTab: NavTab) => {
    setActiveTab(nextTab);
    if (typeof window !== 'undefined' && !checkIsAdminPath()) {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', nextTab);
      url.searchParams.delete('view');
      window.history.replaceState({}, '', url.toString());
    }
    void apiClient.trackEvent('tab_switch', { tab: nextTab });
  }, []);

  const handleRoleChange = useCallback(async (nextRole: UserRole) => {
    try {
      await apiClient.issueRoleSession(nextRole);
    } catch (err) {
      console.error('[DEBUG][App] Không thể cấp token phiên RBAC:', err);
    }
    setUserRole(nextRole);
  }, []);

  const handleLogout = useCallback(async () => {
    await apiClient.logout();
    setAuthUser(null);
    await apiClient.issueRoleSession('bgd').catch(() => {});
    setUserRole('bgd');
  }, []);

  const handleRunAgent = useCallback(
    async (prompt: string, overrideMode?: StudioMode, overrideRole?: UserRole, openDrawer = true) => {
      const effectiveMode = overrideMode || mode;
      const effectiveRole = overrideRole || userRole;
      if (overrideMode) setMode(overrideMode);
      if (overrideRole) {
        await apiClient.issueRoleSession(overrideRole).catch(() => {});
        setUserRole(overrideRole);
      }
      if (openDrawer && activeTab !== 'command') setCopilotOpen(true);

      setErrorMsg('');
      setIsRunning(true);
      try {
        const res = await apiClient.runMultiAgent({
          prompt,
          mode: effectiveMode,
          executionMode,
          userRole: effectiveRole,
        });
        setLastResult(res);
        void loadWorkspaceData();
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Lỗi chạy Trợ lý AI.');
      } finally {
        setIsRunning(false);
      }
    },
    [mode, executionMode, userRole, activeTab, loadWorkspaceData]
  );

  const handleQuickExportCsv = () => {
    const rawPath = lastResult?.csvDownloadApiUrl || `/api/reports/latest.csv?mode=${mode}`;
    window.open(resolveApiUrl(rawPath), '_blank');
  };

  if (isAdminRoute) {
    return (
      <ErrorBoundary>
        <Suspense fallback={<TabLoader />}>
          <div className="omni-content-surface min-h-screen">
            <AdminPanelView
              config={adminConfig}
              dataset={dataset}
              authUser={authUser}
              onAuthenticated={(u) => {
                setAuthUser(u);
                setUserRole(u.role);
              }}
              onExitAdmin={() => {
                navigateRoute(false);
                void loadWorkspaceData();
              }}
              onConfigSaved={loadWorkspaceData}
            />
          </div>
        </Suspense>
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <div className={`flex min-h-screen flex-col lg:flex-row ${theme === 'dark' ? 'bg-[#090e1a] text-slate-100' : 'bg-[#f8fafc] text-slate-900'}`}>
        <Sidebar
          activeTab={activeTab}
          userRole={userRole}
          authUser={authUser}
          theme={theme}
          onSelectTab={handleTabChange}
          onOpenAdmin={() => navigateRoute(true)}
          studioTitle={adminConfig?.settings?.studioTitle || 'OmniOps ERP'}
          health={health}
        />

        <div className="flex min-w-0 flex-1 flex-col">
          <TopHeader
            activeTab={activeTab}
            userRole={userRole}
            theme={theme}
            authUser={authUser}
            health={health}
            demoRoleSwitchEnabled={health?.authProviders?.demoRoleSwitcherEnabled ?? true}
            onToggleTheme={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
            onRoleChange={(r) => void handleRoleChange(r)}
            onOpenCopilot={() => setCopilotOpen(true)}
            onSelectTab={handleTabChange}
            onOpenLoginModal={() => setLoginModalOpen(true)}
            onOpenAdmin={() => navigateRoute(true)}
            onLogout={() => void handleLogout()}
            onQuickExportCsv={handleQuickExportCsv}
            onOpenEmailModal={() => setEmailModalOpen(true)}
          />

          <main className="omni-content-surface mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6">
            {activeTab === 'dashboard' && (
              <WorkspaceDashboardView
                userRole={userRole}
                health={health}
                dataset={dataset}
                onSelectTab={handleTabChange}
                onOpenCopilot={() => setCopilotOpen(true)}
              />
            )}

            <Suspense fallback={<TabLoader />}>
              {activeTab === 'dept_sales' && (
                <ErpOperationsView userRole={userRole} focusArea="sales" onDatasetUpdated={loadWorkspaceData} />
              )}
              {activeTab === 'erp_inventory' && (
                <ErpInventoryView userRole={userRole} onDatasetUpdated={loadWorkspaceData} />
              )}
              {activeTab === 'dept_procurement' && (
                <ErpOperationsView userRole={userRole} focusArea="procurement" onDatasetUpdated={loadWorkspaceData} />
              )}
              {activeTab === 'erp_finance' && (
                <FinanceDepartmentView userRole={userRole} dataset={dataset} onDatasetUpdated={loadWorkspaceData} />
              )}
              {activeTab === 'dept_cskh' && (
                <CskhMarketingView
                  dataset={dataset}
                  isRunning={isRunning}
                  onDatasetUpdated={loadWorkspaceData}
                  onTriggerGrowthAgent={(p) => void handleRunAgent(p, 'growth', 'product_growth', true)}
                />
              )}
              {activeTab === 'automation' && (
                <AutomationHubView userRole={userRole} onUpdated={loadWorkspaceData} />
              )}
              {activeTab === 'integrations' && <IntegrationHubView onDatasetUpdated={loadWorkspaceData} />}
              {activeTab === 'local_ai' && <LocalAiHubView userRole={userRole} onUpdated={loadWorkspaceData} />}
              {activeTab === 'analytics' && <AnalyticsJobsView />}
              {activeTab === 'command' && (
                <CommandStudioView
                  mode={mode}
                  executionMode={executionMode}
                  onExecutionModeChange={setExecutionMode}
                  userRole={userRole}
                  scenarios={adminConfig?.scenarios}
                  dataset={dataset}
                  lastResult={lastResult}
                  isRunning={isRunning}
                  errorMsg={errorMsg}
                  onRunAgent={(p, m, r) => void handleRunAgent(p, m, r, false)}
                  onOpenEmailModal={() => setEmailModalOpen(true)}
                />
              )}
            </Suspense>
          </main>
        </div>

        <AiCopilotDrawer
          isOpen={copilotOpen}
          activeTab={activeTab}
          userRole={userRole}
          theme={theme}
          executionMode={executionMode}
          isRunning={isRunning}
          lastResult={lastResult}
          errorMsg={errorMsg}
          onClose={() => setCopilotOpen(false)}
          onExecutionModeChange={setExecutionMode}
          onRunAgent={(p, m) => void handleRunAgent(p, m, undefined, true)}
          onOpenFullCommand={() => handleTabChange('command')}
          onOpenEmailModal={() => setEmailModalOpen(true)}
        />

        <EmailReportModal
          isOpen={emailModalOpen}
          onClose={() => setEmailModalOpen(false)}
          jobId={lastResult?.jobId}
          mode={mode}
        />

        <AuthLoginModal
          isOpen={loginModalOpen}
          onClose={() => setLoginModalOpen(false)}
          providers={health?.authProviders || null}
          onAuthenticated={(u) => {
            setAuthUser(u);
            setUserRole(u.role);
          }}
        />
      </div>
    </ErrorBoundary>
  );
}
