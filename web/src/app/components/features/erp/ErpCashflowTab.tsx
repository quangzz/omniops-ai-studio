import { useState, type FormEvent } from 'react';
import { Landmark, Plus, Wallet } from 'lucide-react';
import type { ErpCashflowEntry, ErpFinanceAccount } from '../../../types/studio';
import { apiClient, formatVnd } from '../../../utils/api-client';
import { Badge } from '../../ui/Badge';

interface ErpCashflowTabProps {
  accounts: ErpFinanceAccount[];
  entries: ErpCashflowEntry[];
  onChanged: () => Promise<void>;
  onNotice: (notice: { tone: 'ok' | 'err'; text: string }) => void;
}

/** Sổ Quỹ Tiền mặt / Ngân hàng & Lập Phiếu Thu / Phiếu Chi chuẩn định khoản Nợ/Có MISA */
export function ErpCashflowTab({ accounts, entries, onChanged, onNotice }: ErpCashflowTabProps) {
  const [entryType, setEntryType] = useState<'RECEIPT' | 'PAYMENT'>('PAYMENT');
  const [accountId, setAccountId] = useState(accounts[0]?.id || 'acc_bank_tcb');
  const [category, setCategory] = useState('OPEX_MARKETING');
  const [amountVnd, setAmountVnd] = useState(1500000);
  const [counterpartyName, setCounterpartyName] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  async function handlePost(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiClient.postErpCashflow({
        entryType,
        accountId,
        category,
        amountVnd,
        counterpartyName,
        note,
      });
      setCounterpartyName('');
      setNote('');
      onNotice({ tone: 'ok', text: res.message });
      await onChanged();
    } catch (err) {
      onNotice({ tone: 'err', text: err instanceof Error ? err.message : 'Không thể ghi sổ thu/chi.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4">
      {/* 3 Tài khoản Tiền & Ví sàn */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {accounts.map((acc) => (
          <div key={acc.id} className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-300">
                {acc.accountType === 'BANK' ? <Landmark className="h-4 w-4" /> : <Wallet className="h-4 w-4" />}
                {acc.code}
              </span>
              <Badge tone="neutral">TK {acc.glCode}</Badge>
            </div>
            <div className="mt-1.5 text-xs font-semibold text-white">{acc.name}</div>
            <div className="mt-2 font-mono text-lg font-extrabold text-emerald-300">{formatVnd(acc.currentBalanceVnd)}</div>
          </div>
        ))}
      </div>

      {/* Form lập Phiếu Thu / Phiếu Chi nhanh */}
      <form onSubmit={handlePost} className="grid grid-cols-1 gap-2.5 rounded-2xl border border-indigo-500/35 bg-slate-900/80 p-4 md:grid-cols-12">
        <select
          value={entryType}
          onChange={(e) => {
            const next = e.target.value as 'RECEIPT' | 'PAYMENT';
            setEntryType(next);
            setCategory(next === 'RECEIPT' ? 'REVENUE_SETTLEMENT' : 'OPEX_MARKETING');
          }}
          className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs font-semibold text-white md:col-span-2"
        >
          <option value="PAYMENT">Phiếu Chi (PC)</option>
          <option value="RECEIPT">Phiếu Thu (PT)</option>
        </select>
        <select
          value={accountId}
          onChange={(e) => setAccountId(e.target.value)}
          className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white md:col-span-2"
        >
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.code} ({a.glCode})
            </option>
          ))}
        </select>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white md:col-span-2"
        >
          {entryType === 'PAYMENT' ? (
            <>
              <option value="OPEX_MARKETING">Chi Ads / Marketing (641)</option>
              <option value="OPEX_LOGISTICS">Chi Bao bì / Vận chuyển (641)</option>
              <option value="OPEX_WAREHOUSE">Chi Thuê kho / Quản lý (642)</option>
            </>
          ) : (
            <>
              <option value="REVENUE_SETTLEMENT">Thu đối soát ví sàn (131)</option>
              <option value="REVENUE_OTHER">Thu doanh thu bán lẻ (5111)</option>
              <option value="CAPITAL_INJECTION">Góp vốn / Điều chuyển (411)</option>
            </>
          )}
        </select>
        <input
          type="number"
          min={1000}
          required
          value={amountVnd}
          onChange={(e) => setAmountVnd(Number(e.target.value))}
          placeholder="Số tiền VNĐ"
          className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 font-mono text-xs text-white md:col-span-2"
        />
        <input
          type="text"
          required
          value={counterpartyName}
          onChange={(e) => setCounterpartyName(e.target.value)}
          placeholder="Đối tượng thu/chi..."
          className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white md:col-span-2"
        />
        <input
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Diễn giải..."
          className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white md:col-span-1"
        />
        <button
          type="submit"
          disabled={busy}
          className="inline-flex items-center justify-center gap-1 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-bold text-white hover:bg-indigo-500 disabled:opacity-50 md:col-span-1"
        >
          <Plus className="h-3.5 w-3.5" />
          Ghi sổ
        </button>
      </form>

      {/* Bảng Sổ Nhật Ký Thu–Chi */}
      <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/75">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-slate-400">
              <th className="px-3.5 py-2.5">Số phiếu & Ngày</th>
              <th className="px-3 py-2.5">Tài khoản & Định khoản</th>
              <th className="px-3 py-2.5">Đối tượng & Diễn giải</th>
              <th className="px-3 py-2.5 text-right">Số tiền</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80 text-slate-200">
            {entries.map((e) => (
              <tr key={e.id} className="hover:bg-slate-800/30">
                <td className="px-3.5 py-2.5">
                  <div className="font-mono font-bold text-white">{e.entryNo}</div>
                  <div className="text-[10px] text-slate-400">{e.entryDate}</div>
                </td>
                <td className="px-3 py-2.5">
                  <Badge tone={e.entryType === 'RECEIPT' ? 'success' : 'danger'}>
                    Nợ {e.glDebit} / Có {e.glCredit}
                  </Badge>
                  <div className="mt-0.5 text-[11px] text-slate-400">{e.accountName}</div>
                </td>
                <td className="px-3 py-2.5">
                  <div className="font-semibold text-white">{e.counterpartyName || e.category}</div>
                  <div className="text-[11px] text-slate-400">{e.note}</div>
                </td>
                <td
                  className={`px-3 py-2.5 text-right font-mono font-bold ${
                    e.entryType === 'RECEIPT' ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {e.entryType === 'RECEIPT' ? `+${formatVnd(e.amountVnd)}` : `-${formatVnd(e.amountVnd)}`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
