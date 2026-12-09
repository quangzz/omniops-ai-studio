import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Bot, Loader2, Share2 } from 'lucide-react';
import type {
  AdminConfigResponse,
  AgentRunResult,
  AuthUser,
  DatasetSummaryResponse,
  ExecutionMode,
  HealthResponse,
  NavTab,
  StudioMode,
  UserRole,
} from './types/studio';
import { apiClient, consumeSsoHashToken, discoverLiveBackendUrl, resolveApiUrl } from './utils/api-client';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { Sidebar, type UiDensity } from './components/layout/Sidebar';
import { TopHeader } from './components/layout/TopHeader';
import { CommandStudioView } from './components/features/CommandStudioView';
import { EmailReportModal } from './components/features/EmailReportModal';
import { AuthLoginModal } from './components/features/AuthLoginModal';

// Áp dụng Code-Splitting (React.lazy) cho các phân hệ để tốc độ mở link lần đầu cực nhanh
const AmisNoApiBridgeView = lazy(() =>
  import('./components/features/amis/AmisNoApiBridgeView').then((m) => ({ default: m.AmisNoApiBridgeView }))
);
const DataWorkspaceView = lazy(() =>
  import('./components/features/DataWorkspaceView').then((m) => ({ default: m.DataWorkspaceView }))
);
const ErpInventoryView = lazy(() =>
  import('./components/features/erp/ErpInventoryView').then((m) => ({ default: m.ErpInventoryView }))
);
const ErpOperationsView = lazy(() =>
  import('./components/features/erp/ErpOperationsView').then((m) => ({ default: m.ErpOperationsView }))
);
const ErpFinanceView = lazy(() =>
  import('./components/features/erp/ErpFinanceView').then((m) => ({ default: m.ErpFinanceView }))
);
const GrowthStudioView = lazy(() =>
  import('./components/features/GrowthStudioView').then((m) => ({ default: m.GrowthStudioView }))
);
const ConnectorsView = lazy(() =>
  import('./components/features/ConnectorsView').then((m) => ({ default: m.ConnectorsView }))
);
const AnalyticsJobsView = lazy(() =>
  import('./components/features/AnalyticsJobsView').then((m) => ({ default: m.AnalyticsJobsView }))
);
const ArchitectureView = lazy(() =>
  import('./components/features/ArchitectureView').then((m) => ({ default: m.ArchitectureView }))
);
const AdminPanelView = lazy(() =>
  import('./components/features/admin/AdminPanelView').then((m) => ({ default: m.AdminPanelView }))
);

const VALID_TABS: NavTab[] = [
  'amis_bridge',
  'command',
  'erp_inventory',
  'erp_operations',
  'erp_finance',
  'data',
  'growth',
  'connectors',
  'analytics',
  'architecture',
];

const SIMPLE_TABS: NavTab[] = ['amis_bridge', 'command', 'erp_inventory', 'growth'];

function TabLoader() {
  return (
    <div className="flex items-center justify-center gap-2 py-20 text-xs text-slate-400">
      <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
      Đang tải giao diện dùng thử...
    </div>
  );
}

function checkIsAdminPath(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.pathname.toLowerCase().startsWith('/admin');
}

function readInitialTab(): NavTab {
  if (typeof window === 'undefined') return 'amis_bridge';
  const raw = new URLSearchParams(window.location.search).get('tab') as NavTab | null;
  if (raw && VALID_TABS.includes(raw)) return raw;
  return 'amis_bridge';
}

function readInitialDensity(initialTab: NavTab): UiDensity {
  if (typeof window === 'undefined') return 'simple';
  const viewParam = new URLSearchParams(window.location.search).get('view');
  if (viewParam === 'full' || !SIMPLE_TABS.includes(initialTab)) return 'full';
  return 'simple';
}

/** Thành phần gốc điều phối toàn bộ giao diện Dùng thử Trực quan & Chuyên sâu OmniOps AI Studio */
export function App() {
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() => checkIsAdminPath());
  const [activeTab, setActiveTab] = useState<NavTab>(() => readInitialTab());
  const [uiDensity, setUiDensity] = useState<UiDensity>(() => readInitialDensity(readInitialTab()));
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
        if (cfg.settings?.defaultExecutionMode) {
          setExecutionMode(cfg.settings.defaultExecutionMode);
        }
      }
      setErrorMsg('');
    } catch (err) {
      console.error('[DEBUG][App] Lỗi tải trạng thái hệ thống:', err);
      setErrorMsg('Đang kết nối tới máy chủ Demo. Vui lòng đợi vài giây rồi tải lại trang.');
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

  const handleAuthenticated = useCallback((user: AuthUser) => {
    setAuthUser(user);
    setUserRole(user.role);
  }, []);

  const handleLogout = useCallback(async () => {
    await apiClient.logout();
    setAuthUser(null);
    await apiClient.issueRoleSession('bgd').catch(() => {});
    setUserRole('bgd');
  }, []);

  const handleRoleChange = useCallback(async (nextRole: UserRole) => {
    try {
      await apiClient.issueRoleSession(nextRole);
    } catch (err) {
      console.error('[DEBUG][App] Không thể cấp token phiên RBAC:', err);
    }
    setUserRole(nextRole);
  }, []);

  const syncUrlTab = useCallback((nextTab: NavTab, nextDensity: UiDensity) => {
    if (typeof window === 'undefined' || checkIsAdminPath()) return;
    const url = new URL(window.location.href);
    url.searchParams.set('tab', nextTab);
    if (nextDensity === 'full') url.searchParams.set('view', 'full');
    else url.searchParams.delete('view');
    window.history.replaceState({}, '', url.toString());
  }, []);

  const handleTabChange = useCallback(
    (nextTab: NavTab) => {
      const nextDensity: UiDensity = !SIMPLE_TABS.includes(nextTab) ? 'full' : uiDensity;
      if (nextDensity !== uiDensity) setUiDensity(nextDensity);
      setActiveTab(nextTab);
      syncUrlTab(nextTab, nextDensity);
      void apiClient.trackEvent('tab_switch', { tab: nextTab });
    },
    [uiDensity, syncUrlTab]
  );

  const handleToggleDensity = useCallback(
    (nextDensity: UiDensity) => {
      setUiDensity(nextDensity);
      const fallbackTab = nextDensity === 'simple' && !SIMPLE_TABS.includes(activeTab) ? 'amis_bridge' : activeTab;
      if (fallbackTab !== activeTab) setActiveTab(fallbackTab);
      syncUrlTab(fallbackTab, nextDensity);
    },
    [activeTab, syncUrlTab]
  );

  const handleRunAgent = useCallback(
    async (prompt: string, overrideMode?: StudioMode, overrideRole?: UserRole) => {
      const effectiveMode = overrideMode || mode;
      const effectiveRole = overrideRole || userRole;
      if (overrideMode) setMode(overrideMode);
      if (overrideRole) {
        setUserRole(overrideRole);
        await apiClient.issueRoleSession(overrideRole).catch(() => {});
      }

      handleTabChange('command');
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
        setErrorMsg(err instanceof Error ? err.message : 'Lỗi chạy Multi-Agent.');
      } finally {
        setIsRunning(false);
      }
    },
    [mode, executionMode, userRole, loadWorkspaceData, handleTabChange]
  );

  const handleQuickExportCsv = () => {
    const rawPath = lastResult?.csvDownloadApiUrl || `/api/reports/latest.csv?mode=${mode}`;
    window.open(resolveApiUrl(rawPath), '_blank');
  };

  if (isAdminRoute) {
    return (
      <ErrorBoundary>
        <Suspense fallback={<TabLoader />}>
          <AdminPanelView
            config={adminConfig}
            dataset={dataset}
            authUser={authUser}
            onAuthenticated={handleAuthenticated}
            onExitAdmin={() => {
              navigateRoute(false);
              void loadWorkspaceData();
            }}
            onConfigSaved={loadWorkspaceData}
          />
        </Suspense>
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <div className="flex min-h-screen flex-col bg-[#090e1a] text-slate-100 lg:flex-row">
        <Sidebar
          activeTab={activeTab}
          uiDensity={uiDensity}
          onToggleDensity={handleToggleDensity}
          onSelectTab={handleTabChange}
          onOpenAdmin={() => navigateRoute(true)}
          studioTitle={adminConfig?.settings?.studioTitle}
          studioSubtitle={adminConfig?.settings?.studioSubtitle}
          health={health}
        />

        <div className="flex min-w-0 flex-1 flex-col">
          <TopHeader
            activeTab={activeTab}
            uiDensity={uiDensity}
            mode={mode}
            onModeChange={setMode}
            userRole={userRole}
            onRoleChange={(r) => void handleRoleChange(r)}
            authUser={authUser}
            demoRoleSwitchEnabled={health?.authProviders?.demoRoleSwitcherEnabled ?? true}
            onOpenLoginModal={() => setLoginModalOpen(true)}
            onLogout={() => void handleLogout()}
            onQuickExportCsv={handleQuickExportCsv}
            onOpenEmailModal={() => setEmailModalOpen(true)}
          />

          <main className="mx-auto w-full max-w-7xl flex-1 p-3 sm:p-5">
            {/* Thanh chọn nhanh 2 bài toán Demo chủ lực trên Desktop/Tablet (trên Mobile đã có sẵn thanh 4 tab ngang ngay trên) */}
            <div className="mb-4 hidden flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-800/90 bg-slate-900/70 px-4 py-2.5 sm:flex">
              <span className="text-xs font-medium text-slate-300">
                Chọn nhanh bài toán bạn muốn dùng thử trực tiếp:
              </span>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => handleTabChange('amis_bridge')}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                    activeTab === 'amis_bridge'
                      ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/25'
                      : 'border border-slate-700 bg-slate-950 text-slate-300 hover:border-indigo-500 hover:text-white'
                  }`}
                >
                  <Share2 className="h-3.5 w-3.5" />
                  1. Tự động hóa MISA AMIS → Khách hàng
                </button>
                <button
                  type="button"
                  onClick={() => handleTabChange('command')}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                    activeTab === 'command'
                      ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/25'
                      : 'border border-slate-700 bg-slate-950 text-slate-300 hover:border-indigo-500 hover:text-white'
                  }`}
                >
                  <Bot className="h-3.5 w-3.5" />
                  2. Đội 4 Trợ lý AI Đối soát &amp; Nhắc việc
                </button>
              </div>
            </div>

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
                onRunAgent={(p, m, r) => void handleRunAgent(p, m, r)}
                onOpenEmailModal={() => setEmailModalOpen(true)}
              />
            )}

            <Suspense fallback={<TabLoader />}>
              {activeTab === 'amis_bridge' && <AmisNoApiBridgeView onDatasetUpdated={loadWorkspaceData} />}
              {activeTab === 'erp_inventory' && (
                <ErpInventoryView userRole={userRole} onDatasetUpdated={loadWorkspaceData} />
              )}
              {activeTab === 'erp_operations' && (
                <ErpOperationsView userRole={userRole} onDatasetUpdated={loadWorkspaceData} />
              )}
              {activeTab === 'erp_finance' && <ErpFinanceView userRole={userRole} />}
              {activeTab === 'data' && <DataWorkspaceView dataset={dataset} onDatasetUpdated={loadWorkspaceData} />}
              {activeTab === 'growth' && (
                <GrowthStudioView
                  dataset={dataset}
                  isRunning={isRunning}
                  onTriggerGrowthAgent={(prompt) => void handleRunAgent(prompt, 'growth', 'product_growth')}
                />
              )}
              {activeTab === 'connectors' && <ConnectorsView onDatasetUpdated={loadWorkspaceData} />}
              {activeTab === 'analytics' && <AnalyticsJobsView />}
              {activeTab === 'architecture' && (
                <ArchitectureView health={health} dataset={dataset} userRole={userRole} />
              )}
            </Suspense>
          </main>
        </div>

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
          onAuthenticated={handleAuthenticated}
        />
      </div>
    </ErrorBoundary>
  );
}
