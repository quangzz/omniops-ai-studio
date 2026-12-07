import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BookOpen,
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  FilePlus2,
  Lock,
  RefreshCw,
} from 'lucide-react';
import type { ErpInventoryOverview, UserRole } from '../../../types/studio';
import { apiClient, formatVnd } from '../../../utils/api-client';
import { KpiCard } from '../../ui/KpiCard';
import { Badge } from '../../ui/Badge';
import { ErpProductsBomTab } from './ErpProductsBomTab';
import { ErpVouchersTab } from './ErpVouchersTab';
import { ErpLedgerTab } from './ErpLedgerTab';
import { ErpVoucherModal } from './ErpVoucherModal';

interface ErpInventoryViewProps {
  userRole: UserRole;
  onDatasetUpdated: () => Promise<void>;
}

type ErpSubTab = 'products' | 'vouchers' | 'ledger';

/** Màn hình ERP Kho vận (WMS), Master SKU / BOM Combo, Sổ cái bất biến & Field-Level RBAC */
export function ErpInventoryView({ userRole, onDatasetUpdated }: ErpInventoryViewProps) {
  const [overview, setOverview] = useState<ErpInventoryOverview | null>(null);
  const [subTab, setSubTab] = useState<ErpSubTab>('products');
  const [modalOpen, setModalOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  const canPostStock = userRole === 'bgd' || userRole === 'kho';

  const loadOverview = useCallback(async () => {
    try {
      const res = await apiClient.getErpOverview();
      setOverview(res);
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setNotice({ tone: 'err', text: err instanceof Error ? err.message : 'Không thể tải dữ liệu ERP Kho vận.' });
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview, userRole]);

  async function handleSyncOrders(action: 'return_inbound' | 'outbound_completed') {
    setBusy(true);
    setNotice(null);
    try {
      const res = await apiClient.syncOrdersToErpVouchers(action);
      await Promise.all([loadOverview(), onDatasetUpdated()]);
      setNotice({ tone: 'ok', text: res.message });
    } catch (err) {
      setNotice({ tone: 'err', text: err instanceof Error ? err.message : 'Không thể đồng bộ chứng từ kho.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleDispatchLowStockAlert() {
    setBusy(true);
    setNotice(null);
    try {
      const res = await apiClient.dispatchErpLowStockAlert();
      setNotice({
        tone: 'ok',
        text: `Đã gửi cảnh báo ${res.alertsCount} SKU tồn thấp tới ${res.deliveries.length} kênh (Lark / Slack / Telegram)!`,
      });
    } catch (err) {
      setNotice({ tone: 'err', text: err instanceof Error ? err.message : 'Không thể bắn cảnh báo tồn thấp.' });
    } finally {
      setBusy(false);
    }
  }

  const kpis = overview?.kpis;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Boxes className="h-5 w-5 text-indigo-400" />
            <h2 className="text-base font-bold text-white">OmniOps ERP — Kho vận (WMS), Master SKU & Tách BOM Combo</h2>
            <Badge tone={overview?.canViewCost ? 'success' : 'warning'}>
              {overview?.canViewCost ? 'Full Cost Access (BGĐ/KT)' : 'Giá vốn ẩn theo MAT-KT-99'}
            </Badge>
          </div>
          <p className="mt-0.5 text-xs text-slate-400">
            Sổ cái Tồn kho bất biến trên SQLite WAL · Tự động bung Combo DM-SKU-03 · Chặn xuất âm kho · Khớp 1-click đơn hoàn QT-KHO-01.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!canPostStock || busy}
            onClick={() => void handleDispatchLowStockAlert()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-950/30 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-900/40 disabled:opacity-40"
          >
            <Bell className="h-3.5 w-3.5" />
            Cảnh báo tồn thấp (ChatOps)
          </button>
          <button
            type="button"
            disabled={!canPostStock}
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow hover:bg-indigo-500 disabled:opacity-40"
          >
            <FilePlus2 className="h-3.5 w-3.5" />
            Lập Phiếu Kho
          </button>
          <button
            type="button"
            onClick={() => void loadOverview()}
            className="rounded-xl border border-slate-700 bg-slate-900 p-2 text-slate-300 hover:bg-slate-800"
            title="Tải lại tồn kho ERP"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>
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

      {/* 4 Thẻ KPI lõi ERP Kho vận */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Tổng Tồn kho (Đa kho)"
          value={kpis?.totalUnitsOnHand ?? 0}
          subtext={`${kpis?.totalMasterSkus ?? 0} Master SKU · ${kpis?.totalComboSkus ?? 0} Combo · ${kpis?.totalWarehouses ?? 3} Kho`}
          accent="indigo"
        />
        <KpiCard
          label="Cảnh báo Sắp hết hàng"
          value={kpis?.lowStockCount ?? 0}
          subtext="SKU khả dụng ≤ định mức tối thiểu"
          icon={<AlertTriangle className="h-4 w-4 text-rose-400" />}
          accent={kpis && kpis.lowStockCount > 0 ? 'rose' : 'emerald'}
        />
        <KpiCard
          label="Đơn Hoàn chờ Nhập kho"
          value={kpis?.pendingReturnOrdersCount ?? 0}
          subtext={`Đơn COMPLETED chờ xuất BOM: ${kpis?.pendingOutboundOrdersCount ?? 0}`}
          accent={kpis && kpis.pendingReturnOrdersCount > 0 ? 'amber' : 'emerald'}
        />
        <KpiCard
          label="Tổng Giá trị Tồn kho (Giá vốn)"
          value={
            overview?.canViewCost && kpis?.totalInventoryValueVnd !== null && kpis?.totalInventoryValueVnd !== undefined
              ? formatVnd(kpis.totalInventoryValueVnd)
              : 'Ẩn bởi RBAC'
          }
          subtext={overview?.canViewCost ? 'Tính theo giá vốn bình quân gia quyền' : 'Chỉ BGĐ & Kế toán được xem (MAT-KT-99)'}
          icon={!overview?.canViewCost ? <Lock className="h-4 w-4 text-amber-400" /> : undefined}
          accent={overview?.canViewCost ? 'emerald' : 'amber'}
        />
      </div>

      {/* Sub-navigation 3 phân hệ con */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['products', 'Master SKU & Định mức BOM', Boxes],
            ['vouchers', `Chứng từ Kho & Đồng bộ Đơn (${overview?.recentVouchers?.length ?? 0})`, ClipboardCheck],
            ['ledger', 'Sổ cái Thẻ kho bất biến', BookOpen],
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

      {subTab === 'products' && overview && (
        <ErpProductsBomTab
          products={overview.products}
          canViewCost={overview.canViewCost}
          userRole={userRole}
          onChanged={loadOverview}
          onNotice={setNotice}
        />
      )}

      {subTab === 'vouchers' && overview && (
        <ErpVouchersTab
          vouchers={overview.recentVouchers}
          orderSync={overview.orderSync}
          canPostStock={canPostStock}
          busy={busy}
          onSyncOrders={handleSyncOrders}
        />
      )}

      {subTab === 'ledger' && overview && (
        <ErpLedgerTab products={overview.products} warehouses={overview.warehouses} refreshKey={refreshKey} />
      )}

      {overview && (
        <ErpVoucherModal
          isOpen={modalOpen}
          onClose={() => setModalOpen(false)}
          warehouses={overview.warehouses}
          products={overview.products}
          canViewCost={overview.canViewCost}
          onPosted={async (msg) => {
            setNotice({ tone: 'ok', text: msg });
            await loadOverview();
          }}
        />
      )}
    </div>
  );
}
