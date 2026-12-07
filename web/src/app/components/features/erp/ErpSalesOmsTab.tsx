import { useState, type FormEvent } from 'react';
import { Check, Lock, Plus, RotateCcw, ShoppingCart, Truck, XCircle } from 'lucide-react';
import type { ErpCustomer, ErpProductItem, ErpSalesOrder, ErpWarehouse, UserRole } from '../../../types/studio';
import { apiClient, formatVnd } from '../../../utils/api-client';
import { Badge } from '../../ui/Badge';
import { ErpCustomersCard } from './ErpCustomersCard';

interface ErpSalesOmsTabProps {
  salesOrders: ErpSalesOrder[];
  customers: ErpCustomer[];
  products: ErpProductItem[];
  warehouses: ErpWarehouse[];
  userRole: UserRole;
  onChanged: () => Promise<void>;
  onNotice: (notice: { tone: 'ok' | 'err'; text: string }) => void;
}

/** Quản trị Đơn hàng Bán đa kênh OMS (Giữ chỗ tồn kho + Xuất tách BOM) & Khách hàng CRM */
export function ErpSalesOmsTab({
  salesOrders,
  customers,
  products,
  warehouses,
  userRole,
  onChanged,
  onNotice,
}: ErpSalesOmsTabProps) {
  const [showForm, setShowForm] = useState(false);
  const [customerId, setCustomerId] = useState(customers[0]?.id || '');
  const [channel, setChannel] = useState('Shopee');
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id || 'wh_hn_main');
  const [sku, setSku] = useState('CNC-COMBO-A');
  const [qty, setQty] = useState(1);
  const [autoConfirm, setAutoConfirm] = useState(true);
  const [note, setNote] = useState('');
  const [busyId, setBusyId] = useState('');

  const canFulfill = userRole === 'bgd' || userRole === 'kho';

  async function handleCreateOrder(e: FormEvent) {
    e.preventDefault();
    setBusyId('create');
    try {
      const res = await apiClient.createErpSalesOrder({
        customerId: customerId || undefined,
        channel,
        warehouseId,
        autoConfirm,
        note,
        lines: [{ sku, qty }],
      });
      setShowForm(false);
      setNote('');
      onNotice({ tone: 'ok', text: res.message });
      await onChanged();
    } catch (err) {
      onNotice({ tone: 'err', text: err instanceof Error ? err.message : 'Không thể tạo đơn bán.' });
    } finally {
      setBusyId('');
    }
  }

  async function handleTransition(orderId: string, action: 'confirm' | 'fulfill' | 'cancel' | 'return') {
    setBusyId(orderId);
    try {
      const res = await apiClient.transitionErpSalesOrder(orderId, action);
      onNotice({ tone: 'ok', text: res.message });
      await onChanged();
    } catch (err) {
      onNotice({ tone: 'err', text: err instanceof Error ? err.message : 'Không thể chuyển trạng thái đơn hàng.' });
    } finally {
      setBusyId('');
    }
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-bold text-white">
          <ShoppingCart className="h-4 w-4 text-indigo-400" />
          Đơn hàng Bán Đa kênh OMS ({salesOrders.length}) — Giữ chỗ tồn kho & Tách BOM
        </div>
        <button
          type="button"
          onClick={() => setShowForm((p) => !p)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
        >
          <Plus className="h-3.5 w-3.5" />
          {showForm ? 'Đóng form tạo đơn' : 'Tạo Đơn bán OMS'}
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleCreateOrder} className="grid grid-cols-1 gap-2.5 rounded-2xl border border-indigo-500/35 bg-slate-900/80 p-4 md:grid-cols-12">
          <select
            value={customerId}
            onChange={(e) => setCustomerId(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white md:col-span-3"
          >
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} — {c.name}
              </option>
            ))}
          </select>
          <select
            value={channel}
            onChange={(e) => setChannel(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white md:col-span-2"
          >
            <option value="Shopee">Shopee (9% phí)</option>
            <option value="TikTokShop">TikTokShop (8% phí)</option>
            <option value="B2B_WHOLESALE">Đại lý B2B (0%)</option>
            <option value="POS_DIRECT">Bán trực tiếp POS</option>
          </select>
          <select
            value={sku}
            onChange={(e) => setSku(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 font-mono text-xs text-white md:col-span-3"
          >
            {products.map((p) => (
              <option key={p.sku} value={p.sku}>
                {p.sku} ({p.productType === 'COMBO' ? `BOM: ${p.maxBuildableCombos} bộ` : `tồn ${p.sellableAvailable}`})
              </option>
            ))}
          </select>
          <input
            type="number"
            min={1}
            value={qty}
            onChange={(e) => setQty(Number(e.target.value))}
            className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 font-mono text-xs text-white md:col-span-1"
          />
          <select
            value={warehouseId}
            onChange={(e) => setWarehouseId(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-xs text-white md:col-span-2"
          >
            {warehouses
              .filter((w) => w.warehouseType !== 'RETURN')
              .map((w) => (
                <option key={w.id} value={w.id}>
                  {w.code}
                </option>
              ))}
          </select>
          <button
            type="submit"
            disabled={busyId === 'create'}
            className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-500 md:col-span-1"
          >
            Lưu
          </button>
          <div className="flex flex-wrap items-center justify-between gap-2 md:col-span-12">
            <label className="flex items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={autoConfirm}
                onChange={(e) => setAutoConfirm(e.target.checked)}
                className="accent-indigo-500"
              />
              Xác nhận & Giữ chỗ tồn kho ngay (tự động bung BOM Combo)
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Ghi chú đơn hàng..."
              className="w-full max-w-sm rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
            />
          </div>
        </form>
      )}

      {/* Bảng đơn hàng OMS */}
      <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/75">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-slate-400">
              <th className="px-3.5 py-2.5">Mã đơn & Kênh</th>
              <th className="px-3 py-2.5">Khách hàng & Sản phẩm</th>
              <th className="px-3 py-2.5 text-right">Doanh thu / Thực nhận</th>
              <th className="px-3 py-2.5 text-right">Giá vốn / Lãi gộp</th>
              <th className="px-3 py-2.5">Trạng thái</th>
              <th className="px-3 py-2.5 text-right">Thao tác OMS</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80 text-slate-200">
            {salesOrders.map((o) => (
              <tr key={o.id} className="hover:bg-slate-800/30">
                <td className="px-3.5 py-2.5">
                  <div className="font-mono font-bold text-white">{o.orderNo}</div>
                  <div className="text-[10px] text-indigo-300">{o.channel} · {o.warehouseId}</div>
                  {o.voucherNo && <div className="font-mono text-[10px] text-emerald-400">Phiếu: {o.voucherNo}</div>}
                </td>
                <td className="px-3 py-2.5">
                  <div className="font-semibold text-white">{o.customerName}</div>
                  <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                    {o.lines.map((l) => `${l.qty}x ${l.sku}`).join(', ')}
                  </div>
                </td>
                <td className="px-3 py-2.5 text-right font-mono">
                  <div className="text-white">{formatVnd(o.subtotalVnd)}</div>
                  <div className="text-[10px] text-slate-400">Net: {formatVnd(o.netReceivableVnd)}</div>
                </td>
                <td className="px-3 py-2.5 text-right font-mono">
                  {o.costMaskedByRbac || o.totalCogsVnd === null ? (
                    <span className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-0.5 text-[10px] text-amber-300">
                      <Lock className="h-2.5 w-2.5" />
                      Ẩn RBAC
                    </span>
                  ) : o.status === 'FULFILLED' ? (
                    <div>
                      <div className="text-slate-300">COGS: {formatVnd(o.totalCogsVnd)}</div>
                      <div className="text-[10px] text-emerald-400">Lãi: {formatVnd(o.grossProfitVnd || 0)}</div>
                    </div>
                  ) : (
                    <span className="text-[10px] text-slate-500">Tính khi xuất</span>
                  )}
                </td>
                <td className="px-3 py-2.5">
                  <Badge
                    tone={
                      o.status === 'FULFILLED'
                        ? 'success'
                        : o.status === 'CONFIRMED'
                          ? 'indigo'
                          : o.status === 'RETURNED' || o.status === 'CANCELLED'
                            ? 'danger'
                            : 'warning'
                    }
                  >
                    {o.status}
                    {o.stockReserved ? ' · Đã giữ tồn' : ''}
                  </Badge>
                </td>
                <td className="px-3 py-2.5 text-right">
                  <div className="flex justify-end gap-1.5">
                    {o.status === 'DRAFT' && (
                      <button
                        type="button"
                        disabled={busyId === o.id}
                        onClick={() => void handleTransition(o.id, 'confirm')}
                        className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-500"
                      >
                        <Check className="h-3 w-3" />
                        Giữ chỗ
                      </button>
                    )}
                    {(o.status === 'DRAFT' || o.status === 'CONFIRMED') && canFulfill && (
                      <button
                        type="button"
                        disabled={busyId === o.id}
                        onClick={() => void handleTransition(o.id, 'fulfill')}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500"
                      >
                        <Truck className="h-3 w-3" />
                        Xuất giao
                      </button>
                    )}
                    {(o.status === 'DRAFT' || o.status === 'CONFIRMED') && (
                      <button
                        type="button"
                        disabled={busyId === o.id}
                        onClick={() => void handleTransition(o.id, 'cancel')}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-950/50"
                      >
                        <XCircle className="h-3 w-3" />
                        Hủy
                      </button>
                    )}
                    {o.status === 'FULFILLED' && canFulfill && (
                      <button
                        type="button"
                        disabled={busyId === o.id}
                        onClick={() => void handleTransition(o.id, 'return')}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 px-2 py-1 text-[11px] text-amber-200 hover:bg-amber-950/50"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Hoàn
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ErpCustomersCard customers={customers} />
    </section>
  );
}
