import { useState, type FormEvent } from 'react';
import { Lock, Package, Plus, Save, Wrench } from 'lucide-react';
import type { ErpProductItem, UserRole } from '../../../types/studio';
import { apiClient, formatVnd } from '../../../utils/api-client';
import { Badge } from '../../ui/Badge';
import { ErpBomEditorCard } from './ErpBomEditorCard';

interface ErpProductsBomTabProps {
  products: ErpProductItem[];
  canViewCost: boolean;
  userRole: UserRole;
  onChanged: () => Promise<void>;
  onNotice: (notice: { tone: 'ok' | 'err'; text: string }) => void;
}

/** Bảng Master SKU, tồn đa kho, cảnh báo tồn tối thiểu & trình chỉnh định mức BOM Combo (DM-SKU-03) */
export function ErpProductsBomTab({ products, canViewCost, userRole, onChanged, onNotice }: ErpProductsBomTabProps) {
  const [filter, setFilter] = useState<'ALL' | 'SINGLE' | 'COMBO' | 'LOW'>('ALL');
  const [showCreate, setShowCreate] = useState(false);
  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Nhóm CNC');
  const [productType, setProductType] = useState<'SINGLE' | 'COMBO'>('SINGLE');
  const [sellPriceVnd, setSellPriceVnd] = useState(300000);
  const [costPriceVnd, setCostPriceVnd] = useState(140000);
  const [minStockLevel, setMinStockLevel] = useState(10);
  const [busy, setBusy] = useState(false);

  const [editingBomSku, setEditingBomSku] = useState('');
  const [bomDraft, setBomDraft] = useState<Array<{ componentSku: string; qtyPerCombo: number }>>([]);

  const singleProducts = products.filter((p) => p.productType === 'SINGLE');
  const canEditCatalog = ['bgd', 'kho', 'ke_toan'].includes(userRole);

  const visibleProducts = products.filter((p) => {
    if (filter === 'SINGLE') return p.productType === 'SINGLE';
    if (filter === 'COMBO') return p.productType === 'COMBO';
    if (filter === 'LOW') return p.isLowStock;
    return true;
  });

  async function handleCreateProduct(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiClient.upsertErpProduct({
        sku,
        name,
        category,
        productType,
        sellPriceVnd,
        costPriceVnd: canViewCost ? costPriceVnd : undefined,
        minStockLevel,
      });
      setSku('');
      setName('');
      setShowCreate(false);
      onNotice({ tone: 'ok', text: res.message });
      await onChanged();
    } catch (err) {
      onNotice({ tone: 'err', text: err instanceof Error ? err.message : 'Không thể lưu sản phẩm.' });
    } finally {
      setBusy(false);
    }
  }

  function openBomEditor(prod: ErpProductItem) {
    setEditingBomSku(prod.sku);
    setBomDraft(
      prod.bomItems.length > 0
        ? prod.bomItems.map((b) => ({ componentSku: b.componentSku, qtyPerCombo: b.qtyPerCombo }))
        : [{ componentSku: singleProducts[0]?.sku || '', qtyPerCombo: 1 }]
    );
  }

  async function handleSaveBom() {
    setBusy(true);
    try {
      const res = await apiClient.saveErpBom(editingBomSku, bomDraft);
      setEditingBomSku('');
      onNotice({ tone: 'ok', text: res.message });
      await onChanged();
    } catch (err) {
      onNotice({ tone: 'err', text: err instanceof Error ? err.message : 'Không thể lưu định mức BOM.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['ALL', `Tất cả (${products.length})`],
              ['SINGLE', `SKU lẻ (${singleProducts.length})`],
              ['COMBO', `Combo BOM (${products.length - singleProducts.length})`],
              ['LOW', `Sắp hết hàng (${products.filter((p) => p.isLowStock).length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                filter === id
                  ? 'border-indigo-500 bg-indigo-600/25 text-white'
                  : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {canEditCatalog && (
          <button
            type="button"
            onClick={() => setShowCreate((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
          >
            <Plus className="h-3.5 w-3.5" />
            {showCreate ? 'Đóng form SKU' : 'Thêm Master SKU / Combo'}
          </button>
        )}
      </div>

      {showCreate && (
        <form onSubmit={handleCreateProduct} className="grid grid-cols-1 gap-2.5 rounded-2xl border border-indigo-500/35 bg-slate-900/80 p-4 md:grid-cols-12">
          <input
            type="text"
            required
            value={sku}
            onChange={(e) => setSku(e.target.value)}
            placeholder="Mã SKU (vd: CNC-SKU-04)"
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white md:col-span-2"
          />
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Tên sản phẩm / Combo"
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white md:col-span-3"
          />
          <select
            value={productType}
            onChange={(e) => setProductType(e.target.value as 'SINGLE' | 'COMBO')}
            className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white md:col-span-2"
          >
            <option value="SINGLE">SKU lẻ (SINGLE)</option>
            <option value="COMBO">Combo tách BOM</option>
          </select>
          <input
            type="number"
            value={sellPriceVnd}
            onChange={(e) => setSellPriceVnd(Number(e.target.value))}
            placeholder="Giá bán VNĐ"
            className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 font-mono text-xs text-white md:col-span-2"
          />
          {canViewCost ? (
            <input
              type="number"
              value={costPriceVnd}
              onChange={(e) => setCostPriceVnd(Number(e.target.value))}
              placeholder="Giá vốn VNĐ"
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 font-mono text-xs text-white md:col-span-1"
            />
          ) : (
            <input
              type="text"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="Nhóm hàng"
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white md:col-span-1"
            />
          )}
          <input
            type="number"
            value={minStockLevel}
            onChange={(e) => setMinStockLevel(Number(e.target.value))}
            placeholder="Min tồn"
            className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 font-mono text-xs text-white md:col-span-1"
          />
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500 md:col-span-1"
          >
            <Save className="h-3.5 w-3.5" />
            Lưu
          </button>
        </form>
      )}

      {editingBomSku && (
        <ErpBomEditorCard
          parentSku={editingBomSku}
          singleProducts={singleProducts}
          bomDraft={bomDraft}
          busy={busy}
          onChange={setBomDraft}
          onSave={handleSaveBom}
          onCancel={() => setEditingBomSku('')}
        />
      )}

      <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/75">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-slate-400">
              <th className="px-3.5 py-2.5">Mã SKU & Sản phẩm</th>
              <th className="px-3 py-2.5">Loại / BOM</th>
              <th className="px-3 py-2.5 text-right">Tồn khả dụng</th>
              <th className="px-3 py-2.5 text-right">Định mức Min</th>
              <th className="px-3 py-2.5 text-right">Giá bán</th>
              <th className="px-3 py-2.5 text-right">Giá vốn / Biên LN</th>
              <th className="px-3 py-2.5 text-right">Trạng thái</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80 text-slate-200">
            {visibleProducts.map((p) => {
              const isCombo = p.productType === 'COMBO';
              return (
                <tr key={p.sku} className="hover:bg-slate-800/30">
                  <td className="px-3.5 py-2.5">
                    <div className="flex items-center gap-2">
                      <Package className={`h-3.5 w-3.5 ${isCombo ? 'text-violet-400' : 'text-indigo-400'}`} />
                      <span className="font-mono font-bold text-white">{p.sku}</span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-400">{p.name}</div>
                  </td>
                  <td className="px-3 py-2.5">
                    {isCombo ? (
                      <div className="space-y-1">
                        <div className="flex items-center gap-1.5">
                          <Badge tone="indigo">COMBO BOM</Badge>
                          {canEditCatalog && (
                            <button
                              type="button"
                              onClick={() => openBomEditor(p)}
                              className="inline-flex items-center gap-1 rounded border border-violet-500/40 px-1.5 py-0.5 text-[10px] font-semibold text-violet-300 hover:bg-violet-950/60"
                            >
                              <Wrench className="h-2.5 w-2.5" />
                              Sửa BOM
                            </button>
                          )}
                        </div>
                        <div className="font-mono text-[10px] text-slate-400">
                          {p.bomItems.map((b) => `${b.qtyPerCombo}x ${b.componentSku}`).join(' + ') || 'Chưa gắn BOM'}
                        </div>
                      </div>
                    ) : (
                      <Badge tone="neutral">SINGLE · {p.unit}</Badge>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono font-bold">
                    {isCombo ? (
                      <span className="text-violet-300">{p.maxBuildableCombos ?? 0} bộ</span>
                    ) : (
                      <span className={p.isLowStock ? 'text-rose-400' : 'text-emerald-300'}>{p.sellableAvailable}</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-slate-400">{p.minStockLevel}</td>
                  <td className="px-3 py-2.5 text-right font-mono text-slate-200">{formatVnd(p.sellPriceVnd)}</td>
                  <td className="px-3 py-2.5 text-right font-mono">
                    {p.costMaskedByRbac || p.costPriceVnd === null ? (
                      <span className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-0.5 text-[10px] text-amber-300">
                        <Lock className="h-2.5 w-2.5" />
                        Ẩn (MAT-KT-99)
                      </span>
                    ) : (
                      <div>
                        <div className="text-slate-200">{formatVnd(p.costPriceVnd)}</div>
                        <div className="text-[10px] text-emerald-400">Biên {p.grossMarginPct}%</div>
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <Badge tone={p.isLowStock ? 'danger' : 'success'}>
                      {p.isLowStock ? `Cần nhập +${p.reorderQty}` : 'Đủ hàng'}
                    </Badge>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
