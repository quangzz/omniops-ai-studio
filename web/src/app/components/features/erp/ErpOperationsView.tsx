import { useCallback, useEffect, useState } from 'react';
import { Briefcase, CheckCircle2, Factory, RefreshCw, ShieldCheck, ShoppingCart } from 'lucide-react';
import type { ErpOperationsOverview, UserRole } from '../../../types/studio';
import { apiClient, formatVnd } from '../../../utils/api-client';
import { KpiCard } from '../../ui/KpiCard';
import { Badge } from '../../ui/Badge';
import { ErpSalesOmsTab } from './ErpSalesOmsTab';
import { ErpPurchasingTab } from './ErpPurchasingTab';
import { ErpApprovalsTab } from './ErpApprovalsTab';

interface ErpOperationsViewProps {
  userRole: UserRole;
  onDatasetUpdated: () => Promise<void>;
}

type OpsSubTab = 'oms' | 'purchasing' | 'approvals';

/** Màn hình ERP Phase 2: OMS Đơn hàng & Khách hàng CRM, Mua hàng NCC (PO / Auto-PO) & Trung tâm Phê duyệt */
export function ErpOperationsView({ userRole, onDatasetUpdated }: ErpOperationsViewProps) {
  const [data, setData] = useState<ErpOperationsOverview | null>(null);
  const [subTab, setSubTab] = useState<OpsSubTab>('oms');
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  const loadOverview = useCallback(async () => {
    try {
      const res = await apiClient.getErpOperationsOverview();
      setData(res);
    } catch (err) {
      setNotice({ tone: 'err', text: err instanceof Error ? err.message : 'Không tải được dữ liệu ERP Phase 2.' });
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview, userRole]);

  async function handleDataChanged() {
    await Promise.all([loadOverview(), onDatasetUpdated()]);
  }

  const kpis = data?.kpis;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Briefcase className="h-5 w-5 text-violet-400" />
            <h2 className="text-base font-bold text-white">OmniOps ERP — OMS Bán hàng, Mua hàng PO & Phê duyệt Đa cấp</h2>
            <Badge tone="indigo">Phase 2 · v4.1</Badge>
          </div>
          <p className="mt-0.5 text-xs text-slate-400">
            Giữ chỗ tồn kho (Reserved) khi xác nhận đơn · Auto-PO từ SKU sắp hết · Phê duyệt BGĐ/Kế toán cưỡng chế JWT & tự nhập kho.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadOverview()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Làm mới
        </button>
      </div>

      {notice && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-medium ${
            notice.tone === 'ok'
              ? 'border-emerald-500/40 bg-emerald-950/35 text-emerald-200'
              : 'border-rose-500/40 bg-rose-950/35 text-rose-200'
          }`}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {notice.text}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Đơn bán OMS / Giữ chỗ tồn"
          value={`${kpis?.totalSalesOrders ?? 0} đơn`}
          subtext={`Đang giữ tồn (Reserved): ${kpis?.activeReservedOrders ?? 0} · KH CRM: ${kpis?.totalCustomers ?? 0}`}
          accent="indigo"
        />
        <KpiCard
          label="Doanh thu OMS đã xuất giao"
          value={formatVnd(kpis?.fulfilledRevenueVnd ?? 0)}
          subtext="Khớp tự động với Sổ cái Kho & COGS"
          accent="emerald"
        />
        <KpiCard
          label="Đơn mua hàng NCC (PO)"
          value={`${kpis?.pendingPos ?? 0} chờ duyệt`}
          subtext={`Đã duyệt chờ nhập kho: ${kpis?.approvedPosWaitingReceive ?? 0} · ${kpis?.totalSuppliers ?? 0} NCC`}
          accent="amber"
        />
        <KpiCard
          label="Đề xuất chờ Phê duyệt"
          value={kpis?.pendingApprovals ?? 0}
          subtext="Cưỡng chế thẩm quyền BGĐ / Kế toán qua JWT"
          accent={kpis && kpis.pendingApprovals > 0 ? 'rose' : 'emerald'}
        />
      </div>

      <div className="flex flex-wrap gap-2">
        {(
          [
            ['oms', `Đơn bán OMS & CRM (${data?.salesOrders?.length ?? 0})`, ShoppingCart],
            ['purchasing', `Mua hàng PO & NCC (${data?.purchaseOrders?.length ?? 0})`, Factory],
            ['approvals', `Trung tâm Phê duyệt (${kpis?.pendingApprovals ?? 0})`, ShieldCheck],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-bold transition ${
              subTab === id
                ? 'border-indigo-500 bg-indigo-600/25 text-white'
                : 'border-slate-800 bg-slate-900/75 text-slate-400 hover:border-slate-700 hover:text-slate-100'
            }`}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>

      {subTab === 'oms' && data && (
        <ErpSalesOmsTab
          salesOrders={data.salesOrders}
          customers={data.customers}
          products={data.products}
          warehouses={data.warehouses}
          userRole={userRole}
          onChanged={handleDataChanged}
          onNotice={setNotice}
        />
      )}

      {subTab === 'purchasing' && data && (
        <ErpPurchasingTab
          purchaseOrders={data.purchaseOrders}
          suppliers={data.suppliers}
          products={data.products}
          warehouses={data.warehouses}
          userRole={userRole}
          canViewCost={data.canViewCost}
          onChanged={handleDataChanged}
          onNotice={setNotice}
        />
      )}

      {subTab === 'approvals' && data && (
        <ErpApprovalsTab
          approvals={data.approvals}
          userRole={userRole}
          onChanged={handleDataChanged}
          onNotice={setNotice}
        />
      )}
    </div>
  );
}
