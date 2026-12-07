import { useEffect, useState, type FormEvent } from 'react';
import { Layers, Plus, Send, Trash2, X } from 'lucide-react';
import type { ErpBomExplodePreview, ErpProductItem, ErpVoucherType, ErpWarehouse } from '../../../types/studio';
import { apiClient } from '../../../utils/api-client';
import { Badge } from '../../ui/Badge';

interface ErpVoucherModalProps {
  isOpen: boolean;
  onClose: () => void;
  warehouses: ErpWarehouse[];
  products: ErpProductItem[];
  canViewCost: boolean;
  onPosted: (message: string) => Promise<void>;
}

const VOUCHER_TYPES: Array<{ id: ErpVoucherType; label: string }> = [
  { id: 'OUTBOUND_ORDER', label: 'Xuất bán / Tách BOM Combo (PXK)' },
  { id: 'INBOUND_PO', label: 'Nhập mua Nhà cung cấp (PNK)' },
  { id: 'RETURN_INBOUND', label: 'Nhập hoàn đơn sàn TMĐT (PNH)' },
  { id: 'TRANSFER', label: 'Chuyển kho nội bộ (PCK)' },
  { id: 'ADJUSTMENT', label: 'Kiểm kê điều chỉnh +/- (PKK)' },
];

/** Hộp thoại lập Chứng từ Kho kèm xem trước tự động tách mã Combo BOM (DM-SKU-03) */
export function ErpVoucherModal({ isOpen, onClose, warehouses, products, canViewCost, onPosted }: ErpVoucherModalProps) {
  const [voucherType, setVoucherType] = useState<ErpVoucherType>('OUTBOUND_ORDER');
  const [warehouseId, setWarehouseId] = useState('wh_hn_main');
  const [targetWarehouseId, setTargetWarehouseId] = useState('wh_hcm');
  const [refId, setRefId] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<Array<{ sku: string; qty: number; unitCostVnd: string }>>([
    { sku: 'CNC-COMBO-A', qty: 1, unitCostVnd: '' },
  ]);
  const [bomPreview, setBomPreview] = useState<ErpBomExplodePreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    if (voucherType === 'RETURN_INBOUND') setWarehouseId('wh_return');
    else if (warehouseId === 'wh_return') setWarehouseId('wh_hn_main');
  }, [isOpen, voucherType]);

  // Tự động gọi API xem trước tách mã Combo BOM mỗi khi đổi dòng SKU/SL
  useEffect(() => {
    if (!isOpen) return;
    const validLines = lines.filter((l) => l.sku && l.qty !== 0).map((l) => ({ sku: l.sku, qty: l.qty }));
    if (validLines.length === 0) {
      setBomPreview(null);
      return;
    }
    const timer = setTimeout(() => {
      void apiClient
        .explodeErpBom(validLines)
        .then(setBomPreview)
        .catch(() => setBomPreview(null));
    }, 180);
    return () => clearTimeout(timer);
  }, [isOpen, lines]);

  if (!isOpen) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMsg('');
    try {
      const payloadLines = lines.map((l) => ({
        sku: l.sku,
        qty: Number(l.qty),
        ...(voucherType === 'INBOUND_PO' && canViewCost && l.unitCostVnd !== ''
          ? { unitCostVnd: Number(l.unitCostVnd) }
          : {}),
      }));
      const res = await apiClient.postErpVoucher({
        voucherType,
        warehouseId,
        targetWarehouseId: voucherType === 'TRANSFER' ? targetWarehouseId : undefined,
        refId,
        note,
        lines: payloadLines,
      });
      await onPosted(res.message);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể ghi sổ chứng từ kho.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-white">Lập & Ghi Sổ Chứng Từ Kho (Sổ Cái Kép ACID)</h3>
            <p className="text-xs text-slate-400">
              Chọn mã Combo sẽ tự động tách ra Master SKU lẻ chuẩn DM-SKU-03 và chặn xuất âm kho 100%.
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-300">Loại chứng từ</label>
              <select
                value={voucherType}
                onChange={(e) => setVoucherType(e.target.value as ErpVoucherType)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              >
                {VOUCHER_TYPES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-300">
                {voucherType === 'TRANSFER' ? 'Kho xuất' : 'Kho thực hiện'}
              </label>
              <select
                value={warehouseId}
                onChange={(e) => setWarehouseId(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {voucherType === 'TRANSFER' && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-300">Kho đích nhận chuyển</label>
              <select
                value={targetWarehouseId}
                onChange={(e) => setTargetWarehouseId(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-300">Chi tiết hàng hóa (hỗ trợ cả SKU lẻ & Combo)</span>
              <button
                type="button"
                onClick={() => setLines((prev) => [...prev, { sku: products[0]?.sku || '', qty: 1, unitCostVnd: '' }])}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1 text-[11px] font-semibold text-indigo-300 hover:bg-slate-800"
              >
                <Plus className="h-3 w-3" />
                Thêm dòng
              </button>
            </div>

            {lines.map((line, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2">
                <select
                  value={line.sku}
                  onChange={(e) => setLines((p) => p.map((it, i) => (i === idx ? { ...it, sku: e.target.value } : it)))}
                  className="col-span-6 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 font-mono text-xs text-white"
                >
                  {products.map((pr) => (
                    <option key={pr.sku} value={pr.sku}>
                      {pr.sku} {pr.productType === 'COMBO' ? '[COMBO]' : `(tồn ${pr.sellableAvailable})`} — {pr.name}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  required
                  value={line.qty}
                  onChange={(e) => setLines((p) => p.map((it, i) => (i === idx ? { ...it, qty: Number(e.target.value) } : it)))}
                  placeholder="SL"
                  className="col-span-2 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 font-mono text-xs text-white"
                />
                {voucherType === 'INBOUND_PO' && canViewCost ? (
                  <input
                    type="number"
                    value={line.unitCostVnd}
                    onChange={(e) =>
                      setLines((p) => p.map((it, i) => (i === idx ? { ...it, unitCostVnd: e.target.value } : it)))
                    }
                    placeholder="Giá nhập"
                    className="col-span-3 rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 font-mono text-xs text-white"
                  />
                ) : (
                  <div className="col-span-3 flex items-center text-[11px] text-slate-500">
                    {voucherType === 'ADJUSTMENT' ? 'Âm = giảm kho' : 'Giá vốn BQ tự tính'}
                  </div>
                )}
                <button
                  type="button"
                  disabled={lines.length <= 1}
                  onClick={() => setLines((p) => p.filter((_, i) => i !== idx))}
                  className="col-span-1 flex items-center justify-center rounded-lg border border-rose-500/35 text-rose-300 disabled:opacity-35"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>

          {bomPreview && bomPreview.bomExplodedCount > 0 && (
            <div className="rounded-xl border border-violet-500/40 bg-violet-950/25 p-3 text-xs">
              <div className="mb-1.5 flex items-center gap-1.5 font-bold text-violet-200">
                <Layers className="h-3.5 w-3.5" />
                Xem trước Tách BOM Tự động ({bomPreview.bomExplodedCount} mã Combo → {bomPreview.resolvedLines.length} dòng Master SKU):
              </div>
              <div className="flex flex-wrap gap-1.5">
                {bomPreview.resolvedLines.map((rl, i) => (
                  <Badge key={i} tone="indigo">
                    {rl.resolvedSku} × {rl.qty} {rl.isFromBom ? `(từ ${rl.parentComboSku})` : ''}
                  </Badge>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input
              type="text"
              value={refId}
              onChange={(e) => setRefId(e.target.value)}
              placeholder="Mã đơn tham chiếu (VD: SP261130002)"
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white"
            />
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Ghi chú chứng từ..."
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            />
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-200">
              {errorMsg}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="rounded-xl border border-slate-700 px-4 py-2 text-xs text-slate-300">
              Đóng
            </button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              {busy ? 'Đang ghi sổ ACID...' : 'Ghi Sổ Chứng Từ Kho'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
