import { useCallback, useEffect, useState } from 'react';
import { BarChart3, CheckCircle2, Landmark, Lock, Receipt, RefreshCw, ShieldAlert } from 'lucide-react';
import type { ErpFinanceOverview, UserRole } from '../../../types/studio';
import { apiClient, formatVnd } from '../../../utils/api-client';
import { KpiCard } from '../../ui/KpiCard';
import { Badge } from '../../ui/Badge';
import { ErpPnlTab } from './ErpPnlTab';
import { ErpCashflowTab } from './ErpCashflowTab';
import { ErpArApTab } from './ErpArApTab';

interface ErpFinanceViewProps {
  userRole: UserRole;
}

type FinanceSubTab = 'pnl' | 'cashflow' | 'arap';

/** Màn hình ERP Phase 3: Tài chính – Kế toán, Sổ Quỹ, Công nợ AR/AP, Báo cáo P&L & Xuất MISA AMIS (RBAC MAT-KT-99) */
export function ErpFinanceView({ userRole }: ErpFinanceViewProps) {
  const [data, setData] = useState<ErpFinanceOverview | null>(null);
  const [subTab, setSubTab] = useState<FinanceSubTab>('pnl');
  const [rbacError, setRbacError] = useState('');
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  const loadFinance = useCallback(async () => {
    setRbacError('');
    try {
      const res = await apiClient.getErpFinanceOverview();
      setData(res);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể tải dữ liệu Tài chính.';
      setData(null);
      setRbacError(msg);
    }
  }, []);

  useEffect(() => {
    void loadFinance();
  }, [loadFinance, userRole]);

  // Màn hình khóa RBAC khi vai trò không thuộc BGĐ hoặc Kế toán
  if (rbacError) {
    return (
      <section className="mx-auto mt-8 max-w-2xl rounded-2xl border border-rose-500/40 bg-rose-950/20 p-6 text-center">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-500/20 text-rose-400">
          <Lock className="h-6 w-6" />
        </div>
        <h2 className="text-base font-bold text-white">Khu vực Bảo mật Tài chính – Kế toán (MAT-KT-99)</h2>
        <p className="mt-2 text-xs leading-relaxed text-rose-200">{rbacError}</p>
        <div className="mt-4 inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs text-slate-300">
          <ShieldAlert className="h-4 w-4 text-amber-400" />
          Chuyển vai trò RBAC trên thanh TopHeader sang <strong className="text-white">Ban Giám đốc (BGĐ)</strong> hoặc{' '}
          <strong className="text-white">Kế toán trưởng</strong> để mở khóa.
        </div>
      </section>
    );
  }

  const kpis = data?.kpis;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Landmark className="h-5 w-5 text-emerald-400" />
            <h2 className="text-base font-bold text-white">OmniOps ERP — Tài chính, Công nợ AR/AP, P&L & MISA AMIS</h2>
            <Badge tone="success">RBAC Verified · MAT-KT-99</Badge>
          </div>
          <p className="mt-0.5 text-xs text-slate-400">
            Tự động phát sinh Phải thu AR từ đơn OMS & Phải trả AP từ PO nhận kho · Sổ quỹ ACID · Định khoản chuẩn TT200/133 MISA AMIS.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadFinance()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Làm mới số liệu
        </button>
      </div>

      {notice && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-medium ${
            notice.tone === 'ok'
              ? 'border-emerald-500/40 bg-emerald-950/35 text-emerald-200'
              : 'border-rose-500/40 bg-rose-950/35 text-rose-200'
          }`}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {notice.text}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Tổng Tiền mặt & Ngân hàng"
          value={formatVnd(kpis?.totalCashBalanceVnd ?? 0)}
          subtext="Quỹ tiền mặt + Techcombank + Ví sàn"
          accent="emerald"
        />
        <KpiCard
          label="Lợi nhuận gộp (P&L)"
          value={formatVnd(kpis?.grossProfitVnd ?? 0)}
          subtext={`Biên gộp ${kpis?.grossMarginPct ?? 0}% · Lãi ròng: ${formatVnd(kpis?.netProfitVnd ?? 0)}`}
          accent="indigo"
        />
        <KpiCard
          label="Công nợ Phải thu (AR)"
          value={formatVnd(kpis?.openArVnd ?? 0)}
          subtext={`Khách B2B & Ví sàn · Quá hạn: ${kpis?.overdueCount ?? 0}`}
          accent="amber"
        />
        <KpiCard
          label="Công nợ Phải trả NCC (AP)"
          value={formatVnd(kpis?.openApVnd ?? 0)}
          subtext="Tự động ghi nhận từ PO đã nhập kho"
          accent="rose"
        />
      </div>

      <div className="flex flex-wrap gap-2">
        {(
          [
            ['pnl', 'Báo cáo P&L & MISA AMIS', BarChart3],
            ['cashflow', `Sổ Quỹ Thu–Chi (${data?.cashflow?.length ?? 0})`, Landmark],
            ['arap', `Công nợ AR / AP (${data?.arAp?.length ?? 0})`, Receipt],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-bold transition ${
              subTab === id
                ? 'border-emerald-500 bg-emerald-600/20 text-white'
                : 'border-slate-800 bg-slate-900/75 text-slate-400 hover:border-slate-700 hover:text-slate-100'
            }`}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>

      {subTab === 'pnl' && data && <ErpPnlTab pnl={data.pnl} />}
      {subTab === 'cashflow' && data && (
        <ErpCashflowTab accounts={data.accounts} entries={data.cashflow} onChanged={loadFinance} onNotice={setNotice} />
      )}
      {subTab === 'arap' && data && (
        <ErpArApTab items={data.arAp} accounts={data.accounts} onChanged={loadFinance} onNotice={setNotice} />
      )}
    </div>
  );
}
