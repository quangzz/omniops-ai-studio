import { useState } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import type { ErpArApLedger, ErpFinanceAccount } from '../../../types/studio';
import { apiClient, formatVnd } from '../../../utils/api-client';
import { Badge } from '../../ui/Badge';

interface ErpArApTabProps {
  items: ErpArApLedger[];
  accounts: ErpFinanceAccount[];
  onChanged: () => Promise<void>;
  onNotice: (notice: { tone: 'ok' | 'err'; text: string }) => void;
}

/** Sổ Công nợ Phải thu (AR — Sàn TMĐT/B2B) & Phải trả (AP — Nhà cung cấp PO) với nút Thu/Chi 1-Click */
export function ErpArApTab({ items, accounts, onChanged, onNotice }: ErpArApTabProps) {
  const [filter, setFilter] = useState<'ALL' | 'AR' | 'AP'>('ALL');
  const [selectedAcc, setSelectedAcc] = useState(accounts.find((a) => a.accountType === 'BANK')?.id || accounts[0]?.id || 'acc_bank_tcb');
  const [busyId, setBusyId] = useState('');

  const visible = items.filter((it) => (filter === 'ALL' ? true : it.ledgerType === filter));

  async function handleSettle(item: ErpArApLedger) {
    setBusyId(item.id);
    try {
      const res = await apiClient.settleErpArAp(item.id, { accountId: selectedAcc });
      onNotice({ tone: 'ok', text: res.message });
      await onChanged();
    } catch (err) {
      onNotice({ tone: 'err', text: err instanceof Error ? err.message : 'Không thể tất toán công nợ.' });
    } finally {
      setBusyId('');
    }
  }

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1.5">
          {(
            [
              ['ALL', `Tất cả (${items.length})`],
              ['AR', `Phải thu AR (${items.filter((i) => i.ledgerType === 'AR').length})`],
              ['AP', `Phải trả AP (${items.filter((i) => i.ledgerType === 'AP').length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                filter === id ? 'border-indigo-500 bg-indigo-600/25 text-white' : 'border-slate-800 bg-slate-900 text-slate-400'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="text-slate-400">TK thu/chi:</span>
          <select
            value={selectedAcc}
            onChange={(e) => setSelectedAcc(e.target.value)}
            className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
          >
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.code} — {a.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/75">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-slate-400">
              <th className="px-3.5 py-2.5">Mã sổ & Chứng từ gốc</th>
              <th className="px-3 py-2.5">Loại & Đối tác</th>
              <th className="px-3 py-2.5 text-right">Tổng công nợ</th>
              <th className="px-3 py-2.5 text-right">Còn lại</th>
              <th className="px-3 py-2.5">Hạn thanh toán</th>
              <th className="px-3 py-2.5 text-right">Hạch toán</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80 text-slate-200">
            {visible.map((it) => (
              <tr key={it.id} className="hover:bg-slate-800/30">
                <td className="px-3.5 py-2.5">
                  <div className="font-mono font-bold text-white">{it.ledgerNo}</div>
                  <div className="font-mono text-[10px] text-indigo-300">Ref: {it.refNo}</div>
                </td>
                <td className="px-3 py-2.5">
                  <Badge tone={it.ledgerType === 'AR' ? 'indigo' : 'warning'}>
                    {it.ledgerType === 'AR' ? 'PHẢI THU (AR)' : 'PHẢI TRẢ (AP)'}
                  </Badge>
                  <div className="mt-1 font-semibold text-white">{it.counterpartyName}</div>
                </td>
                <td className="px-3 py-2.5 text-right font-mono text-slate-300">{formatVnd(it.totalAmountVnd)}</td>
                <td
                  className={`px-3 py-2.5 text-right font-mono font-bold ${
                    it.remainingVnd === 0 ? 'text-emerald-400' : it.ledgerType === 'AR' ? 'text-indigo-300' : 'text-amber-300'
                  }`}
                >
                  {formatVnd(it.remainingVnd)}
                </td>
                <td className="px-3 py-2.5">
                  <div className="flex items-center gap-1.5 font-mono">
                    {it.isOverdue && <AlertTriangle className="h-3.5 w-3.5 text-rose-400" />}
                    <span className={it.isOverdue ? 'font-bold text-rose-400' : 'text-slate-300'}>{it.dueDate}</span>
                  </div>
                  <Badge tone={it.status === 'PAID' ? 'success' : it.status === 'CANCELLED' ? 'neutral' : it.isOverdue ? 'danger' : 'warning'}>
                    {it.isOverdue ? 'QUÁ HẠN' : it.status}
                  </Badge>
                </td>
                <td className="px-3 py-2.5 text-right">
                  {['OPEN', 'PARTIAL'].includes(it.status) ? (
                    <button
                      type="button"
                      disabled={busyId === it.id}
                      onClick={() => void handleSettle(it)}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {it.ledgerType === 'AR' ? 'Thu đủ nợ' : 'Trả đủ NCC'}
                    </button>
                  ) : (
                    <span className="text-[11px] text-slate-500">Hoàn tất</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
