import { useEffect, useState } from 'react';
import { Download, Lock, RefreshCw } from 'lucide-react';
import type { ErpLedgerEntry, ErpProductItem, ErpWarehouse } from '../../../types/studio';
import { apiClient, formatVnd, resolveApiUrl } from '../../../utils/api-client';
import { Badge } from '../../ui/Badge';

interface ErpLedgerTabProps {
  products: ErpProductItem[];
  warehouses: ErpWarehouse[];
  refreshKey: number;
}

/** Sổ cái Tồn kho bất biến (Immutable Stock Ledger / Thẻ kho) có lọc theo SKU & Kho + xuất Excel UTF-8 BOM */
export function ErpLedgerTab({ products, warehouses, refreshKey }: ErpLedgerTabProps) {
  const [entries, setEntries] = useState<ErpLedgerEntry[]>([]);
  const [skuFilter, setSkuFilter] = useState('');
  const [whFilter, setWhFilter] = useState('');
  const [loading, setLoading] = useState(true);

  async function loadLedger() {
    setLoading(true);
    try {
      const res = await apiClient.getErpLedger({ sku: skuFilter, warehouseId: whFilter });
      setEntries(res.entries || []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadLedger();
  }, [skuFilter, whFilter, refreshKey]);

  const exportUrl = resolveApiUrl(
    `/api/erp/inventory/ledger.csv?sku=${encodeURIComponent(skuFilter)}&warehouseId=${encodeURIComponent(whFilter)}`
  );

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <select
            value={skuFilter}
            onChange={(e) => setSkuFilter(e.target.value)}
            className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-white"
          >
            <option value="">Tất cả Master SKU</option>
            {products
              .filter((p) => p.productType === 'SINGLE')
              .map((p) => (
                <option key={p.sku} value={p.sku}>
                  {p.sku} — {p.name}
                </option>
              ))}
          </select>

          <select
            value={whFilter}
            onChange={(e) => setWhFilter(e.target.value)}
            className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
          >
            <option value="">Tất cả Kho</option>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.code} — {w.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => void loadLedger()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Làm mới
          </button>
          <a
            href={exportUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-600/20 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-600/35"
          >
            <Download className="h-3.5 w-3.5" />
            Xuất Thẻ kho Excel CSV
          </a>
        </div>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/75">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-slate-400">
              <th className="px-3.5 py-2.5">Thời gian & Chứng từ</th>
              <th className="px-3 py-2.5">Kho / SKU</th>
              <th className="px-3 py-2.5">Loại biến động</th>
              <th className="px-3 py-2.5 text-right">Nhập / Xuất</th>
              <th className="px-3 py-2.5 text-right">Tồn sau GD</th>
              <th className="px-3 py-2.5 text-right">Giá trị vốn</th>
              <th className="px-3 py-2.5">Ghi chú & Tham chiếu</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80 text-slate-200">
            {entries.map((e) => (
              <tr key={e.id} className="hover:bg-slate-800/30">
                <td className="px-3.5 py-2">
                  <div className="font-mono font-bold text-white">{e.voucherNo}</div>
                  <div className="text-[10px] text-slate-500">{new Date(e.createdAt).toLocaleString('vi-VN')}</div>
                </td>
                <td className="px-3 py-2 font-mono">
                  <div className="font-semibold text-indigo-300">{e.sku}</div>
                  <div className="text-[10px] text-slate-400">{e.warehouseId}</div>
                </td>
                <td className="px-3 py-2">
                  <Badge tone={e.qtyDelta >= 0 ? 'success' : 'indigo'}>{e.movementType}</Badge>
                </td>
                <td className={`px-3 py-2 text-right font-mono font-bold ${e.qtyDelta >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {e.qtyDelta > 0 ? `+${e.qtyDelta}` : e.qtyDelta}
                </td>
                <td className="px-3 py-2 text-right font-mono font-semibold text-white">{e.balanceAfter}</td>
                <td className="px-3 py-2 text-right font-mono">
                  {e.costMaskedByRbac || e.totalValueVnd === null ? (
                    <span className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-0.5 text-[10px] text-amber-300">
                      <Lock className="h-2.5 w-2.5" />
                      Ẩn RBAC
                    </span>
                  ) : (
                    formatVnd(e.totalValueVnd)
                  )}
                </td>
                <td className="px-3 py-2 text-[11px] text-slate-400">
                  {e.refOrderId && <span className="mr-1.5 font-mono text-indigo-300">[{e.refOrderId}]</span>}
                  {e.note || e.createdBy}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
