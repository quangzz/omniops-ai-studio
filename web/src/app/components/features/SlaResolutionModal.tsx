import { useState } from 'react';
import { Check, CheckCircle2, Clock, Edit3, RotateCcw, Wrench, X } from 'lucide-react';
import type { DatasetSummaryResponse, ReconciledOrder, UserRole } from '../../types/studio';
import { apiClient, formatVnd } from '../../utils/api-client';

interface SlaResolutionModalProps {
  isOpen: boolean;
  dataset: DatasetSummaryResponse | null;
  userRole: UserRole;
  onClose: () => void;
  onResolved: () => Promise<void>;
}

/** Hộp thoại Xử lý Đơn lỗi đối soát & Đầu việc SLA: sửa từng đơn (tự động hoặc nhập tay) và đánh dấu hoàn thành để xóa hết lỗi */
export function SlaResolutionModal({ isOpen, dataset, userRole, onClose, onResolved }: SlaResolutionModalProps) {
  const [tab, setTab] = useState<'orders' | 'tasks'>('orders');
  const [busyKey, setBusyKey] = useState('');
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [editingOrder, setEditingOrder] = useState<ReconciledOrder | null>(null);
  const [editWallet, setEditWallet] = useState('');
  const [editMisa, setEditMisa] = useState('');
  const [editReturn, setEditReturn] = useState<'YES' | 'NO'>('YES');

  if (!isOpen) return null;

  const errorOrders = (dataset?.orders || []).filter((o) => o.can_xu_ly);
  const urgentTasks = (dataset?.tasks || []).filter((t) => t.can_nhac);
  const canBulkResolve = userRole === 'bgd' || userRole === 'ke_toan';

  function openManualEdit(order: ReconciledOrder) {
    setEditingOrder(order);
    setEditWallet(String(order.tien_ve_vi));
    setEditMisa(String(order.doanh_thu_misa));
    setEditReturn(order.kho_da_nhap_hoan === 'YES' ? 'YES' : 'NO');
  }

  async function runAndRefresh(key: string, fn: () => Promise<{ message?: string }>) {
    setBusyKey(key);
    setNotice(null);
    try {
      const res = await fn();
      await onResolved();
      setNotice({ tone: 'ok', text: res.message || 'Đã cập nhật thành công!' });
    } catch (err) {
      setNotice({ tone: 'err', text: err instanceof Error ? err.message : 'Không thể xử lý mục này.' });
    } finally {
      setBusyKey('');
    }
  }

  function nextThreeDaysDate() {
    const d = new Date(Date.now() + 3 * 86_400_000);
    return d.toISOString().slice(0, 10);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px]">
      <div className="omni-content-surface flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-600 text-white">
              <Wrench className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-white">Trung tâm Xử lý Đơn lỗi Đối soát &amp; Đầu việc SLA</h2>
              <p className="text-xs text-slate-400">
                Xử lý từng mục hoặc chốt hàng loạt để kéo số lỗi về 0 / {dataset?.ordersSummary.totalOrders ?? 0} sạch sổ.
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Đóng" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Chuyển 2 tab Đơn lỗi / Đầu việc gấp */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-5 py-3">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setTab('orders')}
              className={`rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                tab === 'orders' ? 'bg-indigo-600 text-white' : 'border border-slate-700 bg-slate-950 text-slate-300'
              }`}
            >
              Đơn hàng lỗi ({errorOrders.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('tasks')}
              className={`rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                tab === 'tasks' ? 'bg-indigo-600 text-white' : 'border border-slate-700 bg-slate-950 text-slate-300'
              }`}
            >
              Đầu việc quá hạn / đến hạn ({urgentTasks.length})
            </button>
          </div>

          <div className="flex items-center gap-2">
            {tab === 'orders' && errorOrders.length > 0 && canBulkResolve && (
              <button
                type="button"
                disabled={Boolean(busyKey)}
                onClick={() => void runAndRefresh('all-orders', () => apiClient.resolveAllErrorOrders())}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {busyKey === 'all-orders' ? 'Đang xử lý...' : 'Khớp sạch tất cả đơn lỗi'}
              </button>
            )}
            {errorOrders.length === 0 && (
              <button
                type="button"
                disabled={Boolean(busyKey)}
                onClick={() =>
                  void runAndRefresh('reset-preset', async () => {
                    await apiClient.switchPreset('default');
                    return { message: 'Đã nạp lại bộ dữ liệu mẫu ban đầu để kiểm thử.' };
                  })
                }
                className="inline-flex items-center gap-1 rounded-xl border border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-300"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Nạp lại mẫu test
              </button>
            )}
          </div>
        </div>

        {/* Nội dung chính */}
        <div className="flex-1 space-y-3 overflow-y-auto p-5">
          {notice && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
                notice.tone === 'ok'
                  ? 'border-emerald-500/40 bg-emerald-950/35 text-emerald-200'
                  : 'border-rose-500/40 bg-rose-950/35 text-rose-200'
              }`}
            >
              {notice.text}
            </div>
          )}

          {tab === 'orders' ? (
            errorOrders.length === 0 ? (
              <div className="rounded-2xl border border-emerald-500/35 bg-emerald-950/30 p-7 text-center">
                <CheckCircle2 className="mx-auto h-9 w-9 text-emerald-400" />
                <div className="mt-2 text-sm font-bold text-emerald-200">
                  Sạch lỗi 100% — Không còn đơn hàng lệch sổ hay đơn hoàn tồn đọng!
                </div>
                <p className="mt-1 text-xs text-slate-400">
                  Thẻ KPI &quot;Đơn cần đối soát / SLA&quot; trên Bảng Điều hành đã tự động cập nhật về 0 lỗi.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {errorOrders.map((o) => {
                  const isEditing = editingOrder?.order_id === o.order_id;
                  return (
                    <div key={o.order_id} className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 text-xs">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-bold text-white">{o.order_id}</span>
                            <span className="rounded-md bg-rose-950/50 px-2 py-0.5 text-[10px] font-bold text-rose-300">{o.ket_luan}</span>
                            <span className="text-slate-400">{o.san} · {o.sku}</span>
                          </div>
                          <p className="mt-1 text-slate-300">{o.ghi_chu}</p>
                          <div className="mt-1 text-[11px] text-slate-400">
                            DT: {formatVnd(o.doanh_thu_don)} · Phí: {formatVnd(o.phi_san)} · Ví: {formatVnd(o.tien_ve_vi)} · MISA: {formatVnd(o.doanh_thu_misa)}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button type="button" onClick={() => (isEditing ? setEditingOrder(null) : openManualEdit(o))} className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 font-semibold text-slate-200">
                            <Edit3 className="h-3.5 w-3.5" /> {isEditing ? 'Đóng' : 'Sửa số'}
                          </button>
                          <button
                            type="button"
                            disabled={busyKey === `ord:${o.order_id}`}
                            onClick={() => void runAndRefresh(`ord:${o.order_id}`, () => apiClient.resolveOrder(o.order_id, { action: 'auto_fix' }))}
                            className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 font-bold text-white hover:bg-indigo-500 disabled:opacity-50"
                          >
                            <Check className="h-3.5 w-3.5" /> {o.trang_thai_san === 'RETURNED' ? 'Nhập hoàn' : 'Khớp sổ'}
                          </button>
                        </div>
                      </div>
                      {isEditing && (
                        <div className="mt-3 grid grid-cols-1 gap-2 border-t border-slate-800 pt-3 sm:grid-cols-4">
                          <label className="block">
                            <span className="text-[10px] font-semibold uppercase text-slate-400">Tiền về ví</span>
                            <input type="number" value={editWallet} onChange={(e) => setEditWallet(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs" />
                          </label>
                          <label className="block">
                            <span className="text-[10px] font-semibold uppercase text-slate-400">Doanh thu MISA</span>
                            <input type="number" value={editMisa} onChange={(e) => setEditMisa(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs" />
                          </label>
                          <label className="block">
                            <span className="text-[10px] font-semibold uppercase text-slate-400">Nhập hoàn kho</span>
                            <select value={editReturn} onChange={(e) => setEditReturn(e.target.value as 'YES' | 'NO')} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs">
                              <option value="YES">YES</option>
                              <option value="NO">NO</option>
                            </select>
                          </label>
                          <div className="flex items-end">
                            <button
                              type="button"
                              onClick={() => void runAndRefresh(`save:${o.order_id}`, async () => {
                                const res = await apiClient.resolveOrder(o.order_id, { action: 'manual_edit', tien_ve_vi: Number(editWallet || 0), doanh_thu_misa: Number(editMisa || 0), kho_da_nhap_hoan: editReturn });
                                setEditingOrder(null);
                                return res;
                              })}
                              className="w-full rounded-lg bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-500"
                            >
                              Lưu số
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          ) : urgentTasks.length === 0 ? (
            <div className="rounded-2xl border border-emerald-500/35 bg-emerald-950/30 p-8 text-center">
              <CheckCircle2 className="mx-auto h-9 w-9 text-emerald-400" />
              <div className="mt-2 text-sm font-bold text-emerald-200">
                Toàn bộ đầu việc phòng ban đều đúng hạn hoặc đã hoàn thành!
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              {urgentTasks.map((t) => (
                <div key={t.task_id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 text-xs">
                  <div>
                    <div className="font-bold text-white">{t.ten_viec}</div>
                    <div className="mt-0.5 text-[11px] text-slate-400">
                      {t.phong_ban} · {t.nguoi_phu_trach} · Hạn: {t.han_chot} ({t.tinh_trang_han})
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busyKey === `ext:${t.task_id}`}
                      onClick={() =>
                        void runAndRefresh(`ext:${t.task_id}`, () =>
                          apiClient.updateDepartmentTask(t.task_id, { han_chot: nextThreeDaysDate() })
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 font-semibold text-slate-200"
                    >
                      <Clock className="h-3.5 w-3.5" /> +3 ngày
                    </button>
                    <button
                      type="button"
                      disabled={busyKey === `done:${t.task_id}`}
                      onClick={() =>
                        void runAndRefresh(`done:${t.task_id}`, () =>
                          apiClient.updateDepartmentTask(t.task_id, { trang_thai: 'HOAN_THANH' })
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-500"
                    >
                      <Check className="h-3.5 w-3.5" /> Hoàn thành
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
