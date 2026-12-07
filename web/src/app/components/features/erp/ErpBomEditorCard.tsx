import { Layers } from 'lucide-react';
import type { ErpProductItem } from '../../../types/studio';

interface ErpBomEditorCardProps {
  parentSku: string;
  singleProducts: ErpProductItem[];
  bomDraft: Array<{ componentSku: string; qtyPerCombo: number }>;
  busy: boolean;
  onChange: (next: Array<{ componentSku: string; qtyPerCombo: number }>) => void;
  onSave: () => Promise<void>;
  onCancel: () => void;
}

/** Thẻ chỉnh sửa định mức tách mã Combo (BOM chuẩn quy định DM-SKU-03) */
export function ErpBomEditorCard({
  parentSku,
  singleProducts,
  bomDraft,
  busy,
  onChange,
  onSave,
  onCancel,
}: ErpBomEditorCardProps) {
  return (
    <div className="rounded-2xl border border-violet-500/40 bg-violet-950/20 p-4">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs font-bold text-violet-200">
          <Layers className="h-4 w-4" />
          Định mức tách BOM cho Combo <code className="rounded bg-slate-900 px-1.5 py-0.5">{parentSku}</code> (DM-SKU-03)
        </div>
        <button
          type="button"
          onClick={() => onChange([...bomDraft, { componentSku: singleProducts[0]?.sku || '', qtyPerCombo: 1 }])}
          className="rounded-lg border border-violet-500/40 px-2.5 py-1 text-[11px] font-semibold text-violet-200 hover:bg-violet-900/40"
        >
          + Thêm thành phần
        </button>
      </div>
      <div className="space-y-2">
        {bomDraft.map((row, idx) => (
          <div key={idx} className="flex flex-wrap items-center gap-2">
            <select
              value={row.componentSku}
              onChange={(e) =>
                onChange(bomDraft.map((it, i) => (i === idx ? { ...it, componentSku: e.target.value } : it)))
              }
              className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-white"
            >
              {singleProducts.map((sp) => (
                <option key={sp.sku} value={sp.sku}>
                  {sp.sku} — {sp.name} (tồn {sp.sellableAvailable})
                </option>
              ))}
            </select>
            <input
              type="number"
              min={1}
              step="1"
              value={row.qtyPerCombo}
              onChange={(e) =>
                onChange(bomDraft.map((it, i) => (i === idx ? { ...it, qtyPerCombo: Number(e.target.value) } : it)))
              }
              className="w-24 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-white"
            />
            <button
              type="button"
              onClick={() => onChange(bomDraft.filter((_, i) => i !== idx))}
              className="rounded-lg border border-rose-500/40 px-2.5 py-1.5 text-xs text-rose-300"
            >
              Xóa
            </button>
          </div>
        ))}
      </div>
      <div className="mt-3 flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300">
          Hủy
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void onSave()}
          className="rounded-lg bg-violet-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-violet-500"
        >
          Lưu định mức BOM
        </button>
      </div>
    </div>
  );
}
