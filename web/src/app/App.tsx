import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type {
  AdminConfigResponse,
  AgentRunResult,
  DatasetSummaryResponse,
  ExecutionMode,
  HealthResponse,
  NavTab,
  StudioMode,
  UserRole,
} from './types/studio';
import { apiClient, discoverLiveBackendUrl, resolveApiUrl } from './utils/api-client';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { Sidebar } from './components/layout/Sidebar';
import { TopHeader } from './components/layout/TopHeader';
import { CommandStudioView } from './components/features/CommandStudioView';
import { EmailReportModal } from './components/features/EmailReportModal';

// Áp dụng Code-Splitting (React.lazy) cho các tab nặng biểu đồ & trang /admin
const DataWorkspaceView = lazy(() =>
  import('./components/features/DataWorkspaceView').then((m) => ({ default: m.DataWorkspaceView }))
);
const GrowthStudioView = lazy(() =>
  import('./components/features/GrowthStudioView').then((m) => ({ default: m.GrowthStudioView }))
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

function TabLoader() {
  return (
    <div className="flex items-center justify-center gap-2 py-20 text-xs text-slate-400">
      <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
      Đang tải mô-đun giao diện...
    </div>
  );
}

function checkIsAdminPath(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.pathname.toLowerCase().startsWith('/admin');
}

/** Thành phần gốc điều phối toàn bộ giao diện OmniOps AI Studio & tuyến đường /admin */
export function App() {
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() => checkIsAdminPath());
  const [activeTab, setActiveTab] = useState<NavTab>('command');
  const [mode, setMode] = useState<StudioMode>('ops');
  const [executionMode, setExecutionMode] = useState<ExecutionMode>('fast');
  const [userRole, setUserRole] = useState<UserRole>('bgd');
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [dataset, setDataset] = useState<DatasetSummaryResponse | null>(null);
  const [adminConfig, setAdminConfig] = useState<AdminConfigResponse | null>(null);
  const [lastResult, setLastResult] = useState<AgentRunResult | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [emailModalOpen, setEmailModalOpen] = useState(false);

  const navigateRoute = useCallback((toAdmin: boolean) => {
    const nextPath = toAdmin ? '/admin' : '/';
    if (typeof window !== 'undefined' && window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setIsAdminRoute(toAdmin);
  }, []);

  useEffect(() => {
    const onPopState = () => setIsAdminRoute(checkIsAdminPath());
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
      setErrorMsg('Không kết nối được máy chủ Backend local. Hãy đảm bảo máy chủ ở nhà đang mở và bấm đồng bộ lại ở Tab Kiến trúc.');
    }
  }, []);

  useEffect(() => {
    let active = true;
    async function bootstrap() {
      await discoverLiveBackendUrl();
      if (!active) return;
      await loadWorkspaceData();
      await apiClient.issueRoleSession('bgd').catch(() => {});
    }
    void bootstrap();
    return () => {
      active = false;
    };
  }, [loadWorkspaceData]);

  const handleRoleChange = useCallback(async (nextRole: UserRole) => {
    setUserRole(nextRole);
    try {
      await apiClient.issueRoleSession(nextRole);
    } catch (err) {
      console.error('[DEBUG][App] Không thể cấp token phiên RBAC:', err);
    }
  }, []);

  const handleRunAgent = useCallback(
    async (prompt: string, overrideMode?: StudioMode, overrideRole?: UserRole) => {
      const effectiveMode = overrideMode || mode;
      const effectiveRole = overrideRole || userRole;
      if (overrideMode) setMode(overrideMode);
      if (overrideRole) {
        setUserRole(overrideRole);
        await apiClient.issueRoleSession(overrideRole).catch(() => {});
      }

      setActiveTab('command');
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
    [mode, executionMode, userRole, loadWorkspaceData]
  );

  const handleQuickExportCsv = () => {
    const rawPath = lastResult?.csvDownloadApiUrl || `/api/reports/latest.csv?mode=${mode}`;
    window.open(resolveApiUrl(rawPath), '_blank');
  };

  const handleTabChange = (nextTab: NavTab) => {
    setActiveTab(nextTab);
    void apiClient.trackEvent('tab_switch', { tab: nextTab });
  };

  if (isAdminRoute) {
    return (
      <ErrorBoundary>
        <Suspense fallback={<TabLoader />}>
          <AdminPanelView
            config={adminConfig}
            dataset={dataset}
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
          onSelectTab={handleTabChange}
          onOpenAdmin={() => navigateRoute(true)}
          studioTitle={adminConfig?.settings?.studioTitle}
          studioSubtitle={adminConfig?.settings?.studioSubtitle}
          health={health}
        />

        <div className="flex min-w-0 flex-1 flex-col">
          <TopHeader
            mode={mode}
            onModeChange={setMode}
            userRole={userRole}
            onRoleChange={(r) => void handleRoleChange(r)}
            onQuickExportCsv={handleQuickExportCsv}
            onOpenEmailModal={() => setEmailModalOpen(true)}
          />

          <main className="mx-auto w-full max-w-7xl flex-1 p-5">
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
              {activeTab === 'data' && (
                <DataWorkspaceView dataset={dataset} onDatasetUpdated={loadWorkspaceData} />
              )}

              {activeTab === 'growth' && (
                <GrowthStudioView
                  dataset={dataset}
                  isRunning={isRunning}
                  onTriggerGrowthAgent={(prompt) => void handleRunAgent(prompt, 'growth', 'product_growth')}
                />
              )}

              {activeTab === 'analytics' && <AnalyticsJobsView />}

              {activeTab === 'architecture' && <ArchitectureView health={health} dataset={dataset} />}
            </Suspense>
          </main>
        </div>

        <EmailReportModal
          isOpen={emailModalOpen}
          onClose={() => setEmailModalOpen(false)}
          jobId={lastResult?.jobId}
          mode={mode}
        />
      </div>
    </ErrorBoundary>
  );
}
