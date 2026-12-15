import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Boxes, Briefcase, Check, CheckCircle2, Cpu, Landmark, Play, Plug, ShoppingCart, Sparkles, Workflow, Wrench } from 'lucide-react';
import type { AutomationOverview, DatasetSummaryResponse, ErpInventoryOverview, HealthResponse, NavTab, UserRole } from '../../types/studio';
import { apiClient, ROLE_OPTIONS } from '../../utils/api-client';
import { KpiCard } from '../ui/KpiCard';
import { SlaResolutionModal } from './SlaResolutionModal';

interface WorkspaceDashboardViewProps {
  userRole: UserRole;
  health: HealthResponse | null;
  dataset: DatasetSummaryResponse | null;
  onSelectTab: (tab: NavTab) => void;
  onOpenCopilot: () => void;
  onDatasetUpdated: () => Promise<void>;
}

interface DeptShortcut {
  id: NavTab;
  title: string;
  desc: string;
  stat: string;
  icon: typeof Briefcase;
  visible: boolean;
}

/** Bảng Điều hành sạch theo Phòng ban: 4 KPI cốt lõi (bấm sửa lỗi ngay), Lối tắt Phòng ban & Hoàn thành việc 1 chạm */
export function WorkspaceDashboardView({
  userRole,
  health,
  dataset,
  onSelectTab,
  onOpenCopilot,
  onDatasetUpdated,
}: WorkspaceDashboardViewProps) {
  const [erp, setErp] = useState<ErpInventoryOverview | null>(null);
  const [autoData, setAutoData] = useState<AutomationOverview | null>(null);
  const [resolutionOpen, setResolutionOpen] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [quickMsg, setQuickMsg] = useState('');

  const loadSummary = useCallback(async () => {
    const [inv, auto] = await Promise.all([
      apiClient.getErpOverview().catch(() => null),
      apiClient.getAutomationOverview(8).catch(() => null),
    ]);
    if (inv) setErp(inv);
    if (auto) setAutoData(auto);
  }, []);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary, userRole]);

  async function handleQuickRun(playbookId: string) {
    setBusyId(`pb:${playbookId}`);
    setQuickMsg('');
    try {
      const res = await apiClient.runPlaybook(playbookId, userRole);
      setAutoData(res.overview);
      setQuickMsg(res.summary || res.message);
    } catch (err) {
      setQuickMsg(err instanceof Error ? err.message : 'Không thể chạy luồng tự động hóa.');
    } finally {
      setBusyId('');
    }
  }

  async function handleQuickCompleteTask(taskId: string) {
    setBusyId(`task:${taskId}`);
    try {
      await apiClient.updateDepartmentTask(taskId, { trang_thai: 'HOAN_THANH' });
      await onDatasetUpdated();
    } finally {
      setBusyId('');
    }
  }

  const roleMeta = ROLE_OPTIONS.find((r) => r.id === userRole) || ROLE_OPTIONS[0];
  const isSecretAllowed = userRole === 'bgd' || userRole === 'ke_toan';
  const errorOrdersCount = dataset?.ordersSummary.errorOrders ?? 0;
  const urgentTasksCount = dataset?.tasksSummary.urgentTasks ?? 0;
  const hasAnyError = errorOrdersCount > 0 || urgentTasksCount > 0;
  const urgentTasks = (dataset?.tasks || []).filter((t) => t.can_nhac).slice(0, 4);
  const localOnline = (health?.localAi?.onlineNodes || 0) > 0;

  const allDeptCards: DeptShortcut[] = [
    { id: 'dept_sales', title: 'Kinh doanh & Báo giá', desc: 'Đơn bán OMS, khách B2B & giữ chỗ tồn kho 2 miền', stat: `${dataset?.ordersSummary.totalOrders ?? 0} đơn đối soát`, icon: Briefcase, visible: userRole === 'bgd' || userRole === 'sale' },
    { id: 'erp_inventory', title: 'Kho vận & Giao lắp', desc: 'Tồn kho đa chi nhánh HN / TP.HCM, tách bộ BOM & phiếu kho', stat: `${erp?.kpis.totalUnitsOnHand ?? 0} đơn vị · ${erp?.kpis.lowStockCount ?? 0} sắp hết`, icon: Boxes, visible: userRole === 'bgd' || userRole === 'kho' || userRole === 'sale' },
    { id: 'dept_procurement', title: 'Mua hàng & Phê duyệt', desc: 'Tạo nháp PO tự động khi dưới định mức & duyệt tờ trình', stat: `${erp?.kpis.lowStockCount ?? 0} gợi ý nhập hàng`, icon: ShoppingCart, visible: userRole === 'bgd' || userRole === 'kho' || userRole === 'ke_toan' },
    { id: 'erp_finance', title: 'Tài chính & Kế toán', desc: 'P&L, Sổ quỹ, Công nợ AR/AP & Xuất MISA AMIS (Khóa MAT-KT-99)', stat: errorOrdersCount > 0 ? `${errorOrdersCount} đơn cần đối soát` : 'Đã khớp sổ 100%', icon: Landmark, visible: isSecretAllowed },
    { id: 'dept_cskh', title: 'CSKH & Marketing', desc: 'Zalo ZNS bảo hành điện tử & phân tích phản hồi khách hàng', stat: `${dataset?.reviewAnalytics.avgRating ?? 0} ★ (${dataset?.reviewAnalytics.total ?? 0} đánh giá)`, icon: Sparkles, visible: userRole === 'bgd' || userRole === 'marketing' || userRole === 'product_growth' || userRole === 'sale' },
  ];

  const departmentCards = allDeptCards.filter((c) => c.visible);
  const quickPlaybooks = (autoData?.playbooks || [])
    .filter((p) => (isSecretAllowed ? true : p.securityLevel !== 'SECRET'))
    .slice(0, 3);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
        <div>
          <div className="text-xs font-semibold text-indigo-400">Không gian làm việc: {roleMeta.label}</div>
          <h2 className="mt-1 text-lg font-bold text-white">Tổng quan Vận hành &amp; Tự động hóa hôm nay</h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Đồng bộ dữ liệu thời gian thực · Ưu tiên xử lý 100% nội bộ trên Cụm Máy chủ AI văn phòng.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {hasAnyError && (
            <button
              type="button"
              onClick={() => setResolutionOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-rose-500"
            >
              <Wrench className="h-3.5 w-3.5" />
              Xử lý lỗi ({errorOrdersCount + urgentTasksCount})
            </button>
          )}
          <button
            type="button"
            onClick={onOpenCopilot}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-500"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Hỏi Trợ lý AI ngay
          </button>
          <button
            type="button"
            onClick={() => onSelectTab('automation')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:border-indigo-500/50"
          >
            <Workflow className="h-3.5 w-3.5 text-indigo-400" />
            12 Luồng Tự động
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Tồn kho thực tế"
          value={erp?.kpis.totalUnitsOnHand ?? 0}
          subtext={`${erp?.kpis.totalMasterSkus ?? 0} SKU lẻ · ${erp?.kpis.lowStockCount ?? 0} mã sắp hết`}
          icon={<Boxes className="h-4 w-4 text-indigo-400" />}
          accent={erp && erp.kpis.lowStockCount > 0 ? 'amber' : 'emerald'}
          onClick={() => onSelectTab('erp_inventory')}
        />
        <KpiCard
          label="Đơn cần đối soát / SLA"
          value={`${errorOrdersCount} / ${dataset?.ordersSummary.totalOrders ?? 0}`}
          subtext={`Đầu việc gấp: ${urgentTasksCount}/${dataset?.tasksSummary.totalTasks ?? 0} việc`}
          actionHint={hasAnyError ? 'Sửa ngay →' : 'Sạch lỗi ✓'}
          icon={<CheckCircle2 className={`h-4 w-4 ${hasAnyError ? 'text-rose-400' : 'text-emerald-400'}`} />}
          accent={errorOrdersCount > 0 ? 'rose' : urgentTasksCount > 0 ? 'amber' : 'emerald'}
          onClick={() => setResolutionOpen(true)}
        />
        <KpiCard
          label="Tự động hóa 6 Phòng ban"
          value={`${autoData?.summary.activePlaybooks ?? 12} / ${autoData?.summary.totalPlaybooks ?? 12}`}
          subtext={`Đã chạy ${autoData?.summary.totalRuns ?? 0} lượt · ${autoData?.summary.secretAirGappedCount ?? 3} luồng Air-Gap`}
          icon={<Workflow className="h-4 w-4 text-emerald-400" />}
          accent="emerald"
          onClick={() => onSelectTab('automation')}
        />
        <KpiCard
          label="AI Nội bộ & Kết nối"
          value={localOnline ? 'LAN Online' : 'Air-Gap Ready'}
          subtext={`${health?.connectorsCount ?? 14} đầu nối doanh nghiệp · ${health?.localAi?.totalNodes ?? 2} node AI`}
          icon={<Cpu className="h-4 w-4 text-indigo-400" />}
          accent="indigo"
          onClick={() => onSelectTab('local_ai')}
        />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <section className="space-y-3 lg:col-span-7">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white">Không gian Phòng ban</h3>
            <button type="button" onClick={() => onSelectTab('integrations')} className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-400 hover:underline">
              <Plug className="h-3.5 w-3.5" /> Kết nối MISA AMIS &amp; Hệ thống
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {departmentCards.map((card) => {
              const Icon = card.icon;
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => onSelectTab(card.id)}
                  className="group flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/75 p-4 text-left transition hover:border-indigo-500/50"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-950/50 text-indigo-300">
                        <Icon className="h-4 w-4" />
                      </span>
                      <ArrowRight className="h-4 w-4 text-slate-500 transition group-hover:translate-x-0.5 group-hover:text-indigo-400" />
                    </div>
                    <div className="mt-3 text-sm font-bold text-white">{card.title}</div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-400">{card.desc}</p>
                  </div>
                  <div className="mt-3 border-t border-slate-800 pt-2.5 text-[11px] font-semibold text-indigo-300">{card.stat}</div>
                </button>
              );
            })}
          </div>
        </section>

        <section className="space-y-4 lg:col-span-5">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">Việc cần xử lý hôm nay</h3>
              <button
                type="button"
                onClick={() => setResolutionOpen(true)}
                className="text-xs font-semibold text-amber-400 hover:underline"
              >
                {urgentTasks.length > 0 ? `${urgentTasks.length} đầu việc gấp` : 'Sạch việc ✓'}
              </button>
            </div>
            <div className="mt-3 space-y-2">
              {urgentTasks.length === 0 ? (
                <p className="py-4 text-center text-xs font-medium text-emerald-400">
                  ✓ Toàn bộ đầu việc phòng ban đã hoàn thành hoặc trong hạn!
                </p>
              ) : (
                urgentTasks.map((t) => (
                  <div key={t.task_id} className="flex items-start justify-between gap-2 rounded-xl border border-slate-800/80 bg-slate-950/60 px-3 py-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-100">{t.ten_viec}</div>
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        {t.phong_ban} · {t.nguoi_phu_trach} · <span className="text-amber-400">{t.tinh_trang_han}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busyId === `task:${t.task_id}`}
                      onClick={() => void handleQuickCompleteTask(t.task_id)}
                      title="Đánh dấu hoàn thành đầu việc này"
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                    >
                      <Check className="h-3 w-3" /> Xong
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">Chạy nhanh Luồng Tự động</h3>
              <button type="button" onClick={() => onSelectTab('automation')} className="text-xs font-semibold text-indigo-400 hover:underline">
                Tất cả →
              </button>
            </div>
            {quickMsg && (
              <div className="mt-2.5 rounded-xl border border-emerald-500/35 bg-emerald-950/35 px-3 py-2 text-xs text-emerald-200">{quickMsg}</div>
            )}
            <div className="mt-3 space-y-2">
              {quickPlaybooks.map((pb) => (
                <div key={pb.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-800/80 bg-slate-950/60 px-3 py-2">
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-slate-100">[{pb.code}] {pb.name}</div>
                    <div className="truncate text-[11px] text-slate-400">{pb.departmentLabel}</div>
                  </div>
                  <button
                    type="button"
                    disabled={busyId === `pb:${pb.id}`}
                    onClick={() => void handleQuickRun(pb.id)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                  >
                    <Play className="h-3 w-3" />
                    {busyId === `pb:${pb.id}` ? '...' : 'Chạy'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      <SlaResolutionModal
        isOpen={resolutionOpen}
        dataset={dataset}
        userRole={userRole}
        onClose={() => setResolutionOpen(false)}
        onResolved={async () => {
          await Promise.all([onDatasetUpdated(), loadSummary()]);
        }}
      />
    </div>
  );
}
