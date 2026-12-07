import { useState, type FormEvent } from 'react';
import { Factory, Lock, PackageCheck, Plus, Sparkles } from 'lucide-react';
import type { ErpProductItem, ErpPurchaseOrder, ErpSupplier, ErpWarehouse, UserRole } from '../../../types/studio';
import { apiClient, formatVnd } from '../../../utils/api-client';
import { Badge } from '../../ui/Badge';

interface ErpPurchasingTabProps {
  purchaseOrders: ErpPurchaseOrder[];
  suppliers: ErpSupplier[];
  products: ErpProductItem[];
  warehouses: ErpWarehouse[];
  userRole: UserRole;
  canViewCost: boolean;
  onChanged: () => Promise<void>;
  onNotice: (notice: { tone: 'ok' | 'err'; text: string }) => void;
}

/** Phân hệ Mua hàng Nhà cung cấp (PO), 1-Click Auto-PO từ tồn thấp & Nhận hàng nhập kho */
export function ErpPurchasingTab({
  purchaseOrders,
  suppliers,
  products,
  warehouses,
  userRole,
  canViewCost,
  onChanged,
  onNotice,
}: ErpPurchasingTabProps) {
  const [showForm, setShowForm] = useState(false);
  const [supplierId, setSupplierId] = useState(suppliers[0]?.id || 'sup_cnc_bn');
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id || 'wh_hn_main');
  const [sku, setSku] = useState('CNC-SKU-02');
  const [qty, setQty] = useState(30);
  const [unitCostVnd, setUnitCostVnd] = useState('');
  const [note, setNote] = useState('');
  const [busyId, setBusyId] = useState('');

  const singleProducts = products.filter((p) => p.productType === 'SINGLE');
  const canCreatePo = ['bgd', 'kho', 'ke_toan'].includes(userRole);
  const canReceivePo = ['bgd', 'kho'].includes(userRole);

  async function handleAutoPo() {
    setBusyId('auto');
    try {
      const res = await apiClient.autoGenerateLowStockPo({ supplierId, warehouseId });
      onNotice({ tone: 'ok', text: res.message });
      await onChanged();
    } catch (err) {
      onNotice({ tone: 'err', text: err instanceof Error ? err.message : 'Không thể sinh Auto-PO.' });
    } finally {
      setBusyId('');
    }
  }

  async function handleCreatePo(e: FormEvent) {
    e.preventDefault();
    setBusyId('create');
    try {
      const res = await apiClient.createErpPurchaseOrder({
        supplierId,
        warehouseId,
        note,
        lines: [{ sku, qty, ...(canViewCost && unitCostVnd !== '' ? { unitCostVnd: Number(unitCostVnd) } : {}) }],
      });
      setShowForm(false);
      setNote('');
      onNotice({ tone: 'ok', text: res.message });
      await onChanged();
    } catch (err) {
      onNotice({ tone: 'err', text: err instanceof Error ? err.message : 'Không thể lập đơn mua hàng PO.' });
    } finally {
      setBusyId('');
    }
  }

  async function handleReceive(poId: string) {
    setBusyId(poId);
    try {
      const res = await apiClient.receiveErpPurchaseOrder(poId);
      onNotice({ tone: 'ok', text: res.message });
      await onChanged();
    } catch (err) {
      onNotice({ tone: 'err', text: err instanceof Error ? err.message : 'Không thể nhận hàng PO.' });
    } finally {
      setBusyId('');
    }
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-bold text-white">
          <Factory className="h-4 w-4 text-violet-400" />
          Đơn Mua Hàng Nhà Cung Cấp — PO ({purchaseOrders.length})
        </div>
        {canCreatePo && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busyId === 'auto'}
              onClick={() => void handleAutoPo()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-600/20 px-3.5 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-600/35"
            >
              <Sparkles className="h-3.5 w-3.5" />
              1-Click Auto-PO từ SKU sắp hết
            </button>
            <button
              type="button"
              onClick={() => setShowForm((p) => !p)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
            >
              <Plus className="h-3.5 w-3.5" />
              {showForm ? 'Đóng form PO' : 'Lập PO mới'}
            </button>
          </div>
        )}
      </div>

      {showForm && (
        <form onSubmit={handleCreatePo} className="grid grid-cols-1 gap-2.5 rounded-2xl border border-violet-500/35 bg-slate-900/80 p-4 md:grid-cols-12">
          <select
            value={supplierId}
            onChange={(e) => setSupplierId(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white md:col-span-3"
          >
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.code} — {s.name}
              </option>
            ))}
          </select>
          <select
            value={sku}
            onChange={(e) => setSku(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 font-mono text-xs text-white md:col-span-3"
          >
            {singleProducts.map((p) => (
              <option key={p.sku} value={p.sku}>
                {p.sku} (tồn {p.sellableAvailable}) — {p.name}
              </option>
            ))}
          </select>
          <input
            type="number"
            min={1}
            value={qty}
            onChange={(e) => setQty(Number(e.target.value))}
            placeholder="SL"
            className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 font-mono text-xs text-white md:col-span-1"
          />
          {canViewCost ? (
            <input
              type="number"
              value={unitCostVnd}
              onChange={(e) => setUnitCostVnd(e.target.value)}
              placeholder="Giá nhập (tùy chọn)"
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 font-mono text-xs text-white md:col-span-2"
            />
          ) : (
            <div className="flex items-center text-[11px] text-amber-300 md:col-span-2">Giá vốn do BGĐ/KT duyệt</div>
          )}
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Ghi chú đặt mua..."
            className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white md:col-span-2"
          />
          <button
            type="submit"
            disabled={busyId === 'create'}
            className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-500 md:col-span-1"
          >
            Gửi duyệt
          </button>
        </form>
      )}

      {/* Bảng đơn mua hàng PO */}
      <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/75">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-slate-400">
              <th className="px-3.5 py-2.5">Mã PO & NCC</th>
              <th className="px-3 py-2.5">Danh sách Master SKU</th>
              <th className="px-3 py-2.5 text-right">Tổng SL</th>
              <th className="px-3 py-2.5 text-right">Tổng giá trị PO</th>
              <th className="px-3 py-2.5">Trạng thái duyệt</th>
              <th className="px-3 py-2.5 text-right">Nhận hàng kho</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80 text-slate-200">
            {purchaseOrders.map((po) => (
              <tr key={po.id} className="hover:bg-slate-800/30">
                <td className="px-3.5 py-2.5">
                  <div className="font-mono font-bold text-white">{po.poNo}</div>
                  <div className="text-[11px] text-slate-400">{po.supplierName}</div>
                  {po.receivedVoucherNo && (
                    <div className="font-mono text-[10px] text-emerald-400">Đã nhập: {po.receivedVoucherNo}</div>
                  )}
                </td>
                <td className="px-3 py-2.5 font-mono text-[11px] text-slate-300">
                  {po.lines.map((l) => `${l.qty}x ${l.sku}`).join(', ')}
                </td>
                <td className="px-3 py-2.5 text-right font-mono font-bold">{po.totalQty}</td>
                <td className="px-3 py-2.5 text-right font-mono">
                  {po.costMaskedByRbac || po.totalAmountVnd === null ? (
                    <span className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-0.5 text-[10px] text-amber-300">
                      <Lock className="h-2.5 w-2.5" />
                      Ẩn (MAT-KT-99)
                    </span>
                  ) : (
                    formatVnd(po.totalAmountVnd)
                  )}
                </td>
                <td className="px-3 py-2.5">
                  <Badge
                    tone={
                      po.status === 'RECEIVED'
                        ? 'success'
                        : po.status === 'APPROVED'
                          ? 'indigo'
                          : po.status === 'REJECTED'
                            ? 'danger'
                            : 'warning'
                    }
                  >
                    {po.status}
                  </Badge>
                </td>
                <td className="px-3 py-2.5 text-right">
                  {po.status === 'APPROVED' && canReceivePo ? (
                    <button
                      type="button"
                      disabled={busyId === po.id}
                      onClick={() => void handleReceive(po.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500"
                    >
                      <PackageCheck className="h-3.5 w-3.5" />
                      Nhận hàng & Nhập kho
                    </button>
                  ) : (
                    <span className="text-[11px] text-slate-500">
                      {po.status === 'PENDING_APPROVAL' ? 'Chờ tab Phê duyệt' : po.status === 'RECEIVED' ? 'Hoàn tất' : '—'}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Danh sách Nhà cung cấp */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        {suppliers.map((s) => (
          <div key={s.id} className="rounded-xl border border-slate-800 bg-slate-900/75 p-3.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] font-bold text-violet-300">{s.code}</span>
              <Badge tone="success">★ {s.rating} · {s.leadTimeDays} ngày</Badge>
            </div>
            <div className="mt-1 font-semibold text-white">{s.name}</div>
            <div className="mt-1 text-[11px] text-slate-400">{s.contactName} · {s.paymentTerms}</div>
          </div>
        ))}
      </div>
    </section>
  );
}
