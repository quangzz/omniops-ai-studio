import { lazy, Suspense } from 'react';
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
} from '../../types/studio';
import { WorkspaceDashboardView } from '../features/WorkspaceDashboardView';

const ErpInventoryView = lazy(() => import('../features/erp/ErpInventoryView').then((m) => ({ default: m.ErpInventoryView })));
const ErpOperationsView = lazy(() => import('../features/erp/ErpOperationsView').then((m) => ({ default: m.ErpOperationsView })));
const FinanceDepartmentView = lazy(() => import('../features/DepartmentViews').then((m) => ({ default: m.FinanceDepartmentView })));
const CskhMarketingView = lazy(() => import('../features/DepartmentViews').then((m) => ({ default: m.CskhMarketingView })));
const AutomationHubView = lazy(() => import('../features/AutomationHubView').then((m) => ({ default: m.AutomationHubView })));
const IntegrationHubView = lazy(() => import('../features/IntegrationHubView').then((m) => ({ default: m.IntegrationHubView })));
const LocalAiHubView = lazy(() => import('../features/LocalAiHubView').then((m) => ({ default: m.LocalAiHubView })));
const AnalyticsJobsView = lazy(() => import('../features/AnalyticsJobsView').then((m) => ({ default: m.AnalyticsJobsView })));
const CommandStudioView = lazy(() => import('../features/CommandStudioView').then((m) => ({ default: m.CommandStudioView })));

interface WorkspaceMainViewProps {
  activeTab: NavTab;
  userRole: UserRole;
  mode: StudioMode;
  executionMode: ExecutionMode;
  health: HealthResponse | null;
  dataset: DatasetSummaryResponse | null;
  adminConfig: AdminConfigResponse | null;
  lastResult: AgentRunResult | null;
  isRunning: boolean;
  errorMsg: string;
  onSelectTab: (tab: NavTab) => void;
  onOpenCopilot: () => void;
  onExecutionModeChange: (next: ExecutionMode) => void;
  onDatasetUpdated: () => Promise<void>;
  onRunAgent: (prompt: string, overrideMode?: StudioMode, overrideRole?: UserRole, openDrawer?: boolean) => void;
  onOpenEmailModal: () => void;
}

function TabLoader() {
  return (
    <div className="flex items-center justify-center gap-2 py-20 text-xs text-slate-400">
      <Loader2 className="h-4 w-4 animate-spin text-indigo-500" />
      Đang tải không gian làm việc...
    </div>
  );
}

/** Bộ điều phối hiển thị màn hình chính gọn sạch theo từng phân hệ phòng ban & hạ tầng */
export function WorkspaceMainView({
  activeTab,
  userRole,
  mode,
  executionMode,
  health,
  dataset,
  adminConfig,
  lastResult,
  isRunning,
  errorMsg,
  onSelectTab,
  onOpenCopilot,
  onExecutionModeChange,
  onDatasetUpdated,
  onRunAgent,
  onOpenEmailModal,
}: WorkspaceMainViewProps) {
  return (
    <main className="omni-content-surface mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6">
      {activeTab === 'dashboard' && (
        <WorkspaceDashboardView
          userRole={userRole}
          health={health}
          dataset={dataset}
          onSelectTab={onSelectTab}
          onOpenCopilot={onOpenCopilot}
          onDatasetUpdated={onDatasetUpdated}
        />
      )}

      <Suspense fallback={<TabLoader />}>
        {activeTab === 'dept_sales' && (
          <ErpOperationsView userRole={userRole} focusArea="sales" onDatasetUpdated={onDatasetUpdated} />
        )}
        {activeTab === 'erp_inventory' && (
          <ErpInventoryView userRole={userRole} onDatasetUpdated={onDatasetUpdated} />
        )}
        {activeTab === 'dept_procurement' && (
          <ErpOperationsView userRole={userRole} focusArea="procurement" onDatasetUpdated={onDatasetUpdated} />
        )}
        {activeTab === 'erp_finance' && (
          <FinanceDepartmentView userRole={userRole} dataset={dataset} onDatasetUpdated={onDatasetUpdated} />
        )}
        {activeTab === 'dept_cskh' && (
          <CskhMarketingView
            dataset={dataset}
            isRunning={isRunning}
            onDatasetUpdated={onDatasetUpdated}
            onTriggerGrowthAgent={(p) => onRunAgent(p, 'growth', 'product_growth', true)}
          />
        )}
        {activeTab === 'automation' && <AutomationHubView userRole={userRole} onUpdated={onDatasetUpdated} />}
        {activeTab === 'integrations' && <IntegrationHubView onDatasetUpdated={onDatasetUpdated} />}
        {activeTab === 'local_ai' && <LocalAiHubView userRole={userRole} onUpdated={onDatasetUpdated} />}
        {activeTab === 'analytics' && <AnalyticsJobsView />}
        {activeTab === 'command' && (
          <CommandStudioView
            mode={mode}
            executionMode={executionMode}
            onExecutionModeChange={onExecutionModeChange}
            userRole={userRole}
            scenarios={adminConfig?.scenarios}
            dataset={dataset}
            lastResult={lastResult}
            isRunning={isRunning}
            errorMsg={errorMsg}
            onRunAgent={(p, m, r) => onRunAgent(p, m, r, false)}
            onOpenEmailModal={onOpenEmailModal}
          />
        )}
      </Suspense>
    </main>
  );
}
