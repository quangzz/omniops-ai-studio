import { useState, type FormEvent } from 'react';
import { CheckCircle2, Lock, Plus, ShieldCheck, XCircle } from 'lucide-react';
import type { ErpApprovalRequest, UserRole } from '../../../types/studio';
import { apiClient, formatVnd } from '../../../utils/api-client';
import { Badge } from '../../ui/Badge';

interface ErpApprovalsTabProps {
  approvals: ErpApprovalRequest[];
  userRole: UserRole;
  onChanged: () => Promise<void>;
  onNotice: (notice: { tone: 'ok' | 'err'; text: string }) => void;
}

/** Trung tâm Phê duyệt Đa cấp (BGĐ / Kế toán) — tự động cập nhật trạng thái PO & bắn cảnh báo Lark */
export function ErpApprovalsTab({ approvals, userRole, onChanged, onNotice }: ErpApprovalsTabProps) {
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [amountVnd, setAmountVnd] = useState(3500000);
  const [requestType, setRequestType] = useState('EXPENSE_PROPOSAL');
  const [noteById, setNoteById] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState('');

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setBusyId('create');
    try {
      const res = await apiClient.createErpApproval({ title, description, requestType, amountVnd });
      setTitle('');
      setDescription('');
      setShowCreate(false);
      onNotice({ tone: 'ok', text: res.message });
      await onChanged();
    } catch (err) {
      onNotice({ tone: 'err', text: err instanceof Error ? err.message : 'Không thể gửi đề xuất.' });
    } finally {
      setBusyId('');
    }
  }

  async function handleDecide(item: ErpApprovalRequest, decision: 'APPROVED' | 'REJECTED') {
    setBusyId(item.id);
    try {
      const res = await apiClient.decideErpApproval(item.id, {
        decision,
        decisionNote: noteById[item.id] || (decision === 'APPROVED' ? 'Đồng ý triển khai theo kế hoạch' : 'Cần bổ sung chứng từ'),
        notifyChatOps: true,
      });
      onNotice({ tone: 'ok', text: res.message });
      await onChanged();
    } catch (err) {
      onNotice({ tone: 'err', text: err instanceof Error ? err.message : 'Bạn không đủ thẩm quyền duyệt yêu cầu này.' });
    } finally {
      setBusyId('');
    }
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-bold text-white">
          <ShieldCheck className="h-4 w-4 text-emerald-400" />
          Trung tâm Phê duyệt Đa cấp ({approvals.filter((a) => a.status === 'PENDING').length} chờ duyệt)
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((p) => !p)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
        >
          <Plus className="h-3.5 w-3.5" />
          {showCreate ? 'Đóng form đề xuất' : 'Gửi Đề xuất Chi / Điều chỉnh'}
        </button>
      </div>

      {showCreate && (
        <form onSubmit={handleCreate} className="grid grid-cols-1 gap-2.5 rounded-2xl border border-indigo-500/35 bg-slate-900/80 p-4 md:grid-cols-12">
          <select
            value={requestType}
            onChange={(e) => setRequestType(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white md:col-span-3"
          >
            <option value="EXPENSE_PROPOSAL">Đề xuất Chi phí / Ngân sách UA</option>
            <option value="STOCK_ADJUSTMENT">Đề xuất Chốt Kiểm kê lệch kho</option>
          </select>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Tiêu đề đề xuất..."
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white md:col-span-4"
          />
          <input
            type="number"
            min={0}
            value={amountVnd}
            onChange={(e) => setAmountVnd(Number(e.target.value))}
            placeholder="Giá trị VNĐ"
            className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 font-mono text-xs text-white md:col-span-2"
          />
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Diễn giải ngắn..."
            className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white md:col-span-2"
          />
          <button
            type="submit"
            disabled={busyId === 'create'}
            className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-500 md:col-span-1"
          >
            Gửi
          </button>
        </form>
      )}

      <div className="space-y-3">
        {approvals.map((apr) => {
          const canApprove =
            userRole === 'bgd' || (apr.requiredRole === 'ke_toan' && userRole === 'ke_toan');
          return (
            <div key={apr.id} className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 text-xs">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-indigo-300">{apr.requestNo}</span>
                    <Badge tone={apr.status === 'APPROVED' ? 'success' : apr.status === 'REJECTED' ? 'danger' : 'warning'}>
                      {apr.status}
                    </Badge>
                    <Badge tone="indigo">Cấp duyệt: {apr.requiredRole.toUpperCase()}</Badge>
                    {apr.refNo && <span className="font-mono text-[11px] text-slate-400">Ref: {apr.refNo}</span>}
                  </div>
                  <div className="text-sm font-bold text-white">{apr.title}</div>
                  <p className="text-slate-300">{apr.description}</p>
                  <div className="text-[11px] text-slate-400">
                    Người đề xuất: <strong className="text-slate-200">{apr.requestedBy}</strong> ({apr.requestedRole}) ·{' '}
                    {new Date(apr.createdAt).toLocaleString('vi-VN')}
                  </div>
                </div>

                <div className="text-right">
                  {apr.amountMaskedByRbac || apr.amountVnd === null ? (
                    <span className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1 font-mono text-[11px] text-amber-300">
                      <Lock className="h-3 w-3" />
                      Giá trị PO ẩn (MAT-KT-99)
                    </span>
                  ) : (
                    <div className="font-mono text-base font-extrabold text-emerald-300">{formatVnd(apr.amountVnd)}</div>
                  )}
                </div>
              </div>

              {apr.status === 'PENDING' ? (
                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-800 pt-3">
                  <input
                    type="text"
                    value={noteById[apr.id] || ''}
                    onChange={(e) => setNoteById((p) => ({ ...p, [apr.id]: e.target.value }))}
                    placeholder="Ghi chú phê duyệt (gửi kèm thông báo Lark)..."
                    className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
                  />
                  <button
                    type="button"
                    disabled={!canApprove || busyId === apr.id}
                    onClick={() => void handleDecide(apr, 'APPROVED')}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-40"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Phê duyệt
                  </button>
                  <button
                    type="button"
                    disabled={!canApprove || busyId === apr.id}
                    onClick={() => void handleDecide(apr, 'REJECTED')}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-1.5 text-xs font-bold text-rose-200 hover:bg-rose-900/50 disabled:opacity-40"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    Từ chối
                  </button>
                  {!canApprove && (
                    <span className="text-[11px] text-amber-300">
                      Cần chuyển vai trò sang {apr.requiredRole.toUpperCase()} để duyệt
                    </span>
                  )}
                </div>
              ) : (
                <div className="mt-2.5 border-t border-slate-800 pt-2 text-[11px] text-slate-400">
                  Quyết định bởi <strong className="text-white">{apr.decidedBy}</strong> ({apr.decidedRole}) lúc{' '}
                  {apr.decidedAt ? new Date(apr.decidedAt).toLocaleString('vi-VN') : ''} — Ghi chú: {apr.decisionNote || '—'}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
