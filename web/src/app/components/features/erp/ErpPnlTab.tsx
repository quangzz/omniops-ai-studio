import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download, TrendingUp } from 'lucide-react';
import type { ErpPnlReport } from '../../../types/studio';
import { formatVnd, resolveApiUrl } from '../../../utils/api-client';
import { Badge } from '../../ui/Badge';

interface ErpPnlTabProps {
  pnl: ErpPnlReport;
}

/** Báo cáo Lãi Lỗ (P&L) theo Kênh bán & Master SKU + Xuất bảng định khoản import MISA AMIS */
export function ErpPnlTab({ pnl }: ErpPnlTabProps) {
  const s = pnl.summary;
  const chartData = pnl.byChannel.map((c) => ({
    channel: c.channel,
    doanhThu: Math.round(c.netRevenueVnd / 1000),
    giaVon: Math.round(c.cogsVnd / 1000),
    laiGop: Math.round(c.grossProfitVnd / 1000),
  }));

  return (
    <section className="space-y-4">
      {/* Thác lợi nhuận P&L tổng hợp */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-bold text-white">Báo cáo Kết quả Kinh doanh — P&L Thời gian thực</h3>
          </div>
          <a
            href={resolveApiUrl('/api/erp/finance/export/misa.csv')}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-600/20 px-3.5 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-600/35"
          >
            <Download className="h-3.5 w-3.5" />
            Xuất File Import MISA AMIS (TT200/133)
          </a>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            ['Doanh thu gộp', formatVnd(s.grossRevenueVnd), 'text-white'],
            ['Phí sàn TMĐT', `- ${formatVnd(s.platformFeesVnd)}`, 'text-amber-300'],
            ['Giá vốn (COGS)', `- ${formatVnd(s.totalCogsVnd)}`, 'text-rose-300'],
            [`Lãi gộp (${s.grossMarginPct}%)`, formatVnd(s.grossProfitVnd), 'text-indigo-300'],
            ['Chi phí OPEX', `- ${formatVnd(s.opexVnd)}`, 'text-amber-300'],
            [`Lãi ròng (${s.netMarginPct}%)`, formatVnd(s.netProfitVnd), s.netProfitVnd >= 0 ? 'text-emerald-400' : 'text-rose-400'],
          ].map(([label, val, cls]) => (
            <div key={label} className="rounded-xl border border-slate-800 bg-slate-950/75 p-3">
              <div className="text-[11px] text-slate-400">{label}</div>
              <div className={`mt-1 font-mono text-sm font-extrabold ${cls}`}>{val}</div>
            </div>
          ))}
        </div>

        <div className="mt-5 h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis dataKey="channel" stroke="#94a3b8" fontSize={11} />
              <YAxis stroke="#94a3b8" fontSize={11} />
              <Tooltip
                contentStyle={{ backgroundColor: '#0f172a', border: '1px solid #334155', borderRadius: 12, fontSize: 12 }}
              />
              <Bar dataKey="doanhThu" name="Doanh thu thuần (k)" fill="#6366f1" radius={[6, 6, 0, 0]} />
              <Bar dataKey="giaVon" name="Giá vốn COGS (k)" fill="#f43f5e" radius={[6, 6, 0, 0]} />
              <Bar dataKey="laiGop" name="Lãi gộp (k)" fill="#10b981" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Bảng P&L chi tiết theo từng Master SKU */}
      <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/75">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-slate-400">
              <th className="px-3.5 py-2.5">Mã SKU & Sản phẩm</th>
              <th className="px-3 py-2.5 text-right">SL bán</th>
              <th className="px-3 py-2.5 text-right">Doanh thu</th>
              <th className="px-3 py-2.5 text-right">Giá vốn COGS</th>
              <th className="px-3 py-2.5 text-right">Lợi nhuận gộp</th>
              <th className="px-3 py-2.5 text-right">Biên LN</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80 text-slate-200">
            {pnl.bySku.map((row) => (
              <tr key={row.sku} className="hover:bg-slate-800/30">
                <td className="px-3.5 py-2.5">
                  <div className="font-mono font-bold text-white">{row.sku}</div>
                  <div className="text-[11px] text-slate-400">{row.name}</div>
                </td>
                <td className="px-3 py-2.5 text-right font-mono">{row.qtySold}</td>
                <td className="px-3 py-2.5 text-right font-mono text-white">{formatVnd(row.revenueVnd)}</td>
                <td className="px-3 py-2.5 text-right font-mono text-rose-300">{formatVnd(row.cogsVnd)}</td>
                <td className="px-3 py-2.5 text-right font-mono font-bold text-emerald-300">
                  {formatVnd(row.grossProfitVnd)}
                </td>
                <td className="px-3 py-2.5 text-right">
                  <Badge tone={row.grossMarginPct >= 45 ? 'success' : 'indigo'}>{row.grossMarginPct}%</Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
