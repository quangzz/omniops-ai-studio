import { ArrowDownLeft, ArrowUpRight, Layers, Lock } from 'lucide-react';
import type { ErpInventoryOverview, ErpVoucherItem } from '../../../types/studio';
import { formatVnd } from '../../../utils/api-client';
import { Badge } from '../../ui/Badge';

interface ErpVouchersTabProps {
  vouchers: ErpVoucherItem[];
  orderSync: ErpInventoryOverview['orderSync'];
  canPostStock: boolean;
  busy: boolean;
  onSyncOrders: (action: 'return_inbound' | 'outbound_completed') => Promise<void>;
}

/** Bảng chứng từ kho đã ghi sổ & khối đồng bộ 1-Click đơn hàng TMĐT <-> Kho */
export function ErpVouchersTab({ vouchers, orderSync, canPostStock, busy, onSyncOrders }: ErpVouchersTabProps) {
  return (
    <section className="space-y-4">
      {/* Khối đối chiếu & đồng bộ 1-Click Đơn hàng TMĐT -> Chứng từ Kho */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-amber-500/35 bg-amber-950/15 p-4">
          <div>
            <div className="text-xs font-bold text-amber-200">
              Đơn Hoàn (RETURNED) chờ Nhập kho: {orderSync.pendingReturnOrders.length} đơn
            </div>
            <p className="mt-1 text-[11px] text-slate-300">
              {orderSync.pendingReturnOrders.length > 0
                ? orderSync.pendingReturnOrders.map((o) => `${o.orderId} (${o.sku} ×${o.qty})`).join(', ')
                : 'Toàn bộ đơn hoàn đã được nhập kho theo đúng SLA 24h (QT-KHO-01).'}
            </p>
          </div>
          <button
            type="button"
            disabled={!canPostStock || busy || orderSync.pendingReturnOrders.length === 0}
            onClick={() => void onSyncOrders('return_inbound')}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-amber-600 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-40"
          >
            <ArrowDownLeft className="h-3.5 w-3.5" />
            Nhập hoàn 1-Click
          </button>
        </div>

        <div className="flex items-center justify-between gap-3 rounded-2xl border border-indigo-500/35 bg-indigo-950/15 p-4">
          <div>
            <div className="text-xs font-bold text-indigo-200">
              Đơn COMPLETED chờ Xuất tách BOM: {orderSync.pendingOutboundOrders.length} đơn
            </div>
            <p className="mt-1 text-[11px] text-slate-300">
              {orderSync.pendingOutboundOrders.length > 0
                ? `Tự động bung mã Combo (DM-SKU-03) & trừ tồn kho cho ${orderSync.pendingOutboundOrders.length} đơn hàng.`
                : 'Toàn bộ đơn hàng COMPLETED hiện tại đã được ghi sổ xuất kho.'}
            </p>
          </div>
          <button
            type="button"
            disabled={!canPostStock || busy || orderSync.pendingOutboundOrders.length === 0}
            onClick={() => void onSyncOrders('outbound_completed')}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-40"
          >
            <ArrowUpRight className="h-3.5 w-3.5" />
            Xuất kho 1-Click
          </button>
        </div>
      </div>

      {/* Bảng danh sách chứng từ đã ghi sổ */}
      <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/75">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-slate-400">
              <th className="px-3.5 py-2.5">Số chứng từ</th>
              <th className="px-3 py-2.5">Loại & Kho</th>
              <th className="px-3 py-2.5">Chi tiết SKU (Tách BOM)</th>
              <th className="px-3 py-2.5 text-right">Tổng SL</th>
              <th className="px-3 py-2.5 text-right">Giá trị vốn</th>
              <th className="px-3 py-2.5 text-right">Người lập & Thời gian</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80 text-slate-200">
            {vouchers.map((v) => (
              <tr key={v.id} className="hover:bg-slate-800/30">
                <td className="px-3.5 py-2.5">
                  <div className="font-mono font-bold text-white">{v.voucherNo}</div>
                  {v.refId && <div className="font-mono text-[10px] text-indigo-300">Ref: {v.refId}</div>}
                </td>
                <td className="px-3 py-2.5">
                  <Badge
                    tone={
                      v.voucherType === 'OUTBOUND_ORDER'
                        ? 'indigo'
                        : v.voucherType === 'RETURN_INBOUND'
                          ? 'warning'
                          : 'success'
                    }
                  >
                    {v.voucherType}
                  </Badge>
                  <div className="mt-1 font-mono text-[10px] text-slate-400">
                    {v.warehouseId}
                    {v.targetWarehouseId ? ` → ${v.targetWarehouseId}` : ''}
                  </div>
                </td>
                <td className="px-3 py-2.5">
                  <div className="flex flex-wrap gap-1">
                    {v.lines.slice(0, 4).map((l) => (
                      <span
                        key={l.id}
                        className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] ${
                          l.isFromBom ? 'bg-violet-500/20 text-violet-200' : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        {l.isFromBom && <Layers className="h-2.5 w-2.5" />}
                        {l.resolvedSku} ({l.qty > 0 ? `+${l.qty}` : l.qty})
                      </span>
                    ))}
                    {v.lines.length > 4 && <span className="text-[10px] text-slate-500">+{v.lines.length - 4} dòng</span>}
                  </div>
                  {v.note && <div className="mt-1 text-[11px] text-slate-400">{v.note}</div>}
                </td>
                <td className="px-3 py-2.5 text-right font-mono font-bold">{v.totalQty}</td>
                <td className="px-3 py-2.5 text-right font-mono">
                  {v.costMaskedByRbac || v.totalCostVnd === null ? (
                    <span className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-0.5 text-[10px] text-amber-300">
                      <Lock className="h-2.5 w-2.5" />
                      Ẩn RBAC
                    </span>
                  ) : (
                    formatVnd(v.totalCostVnd)
                  )}
                </td>
                <td className="px-3 py-2.5 text-right text-[11px] text-slate-400">
                  <div className="text-slate-300">{v.createdBy}</div>
                  <div>{new Date(v.postedAt).toLocaleString('vi-VN')}</div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
