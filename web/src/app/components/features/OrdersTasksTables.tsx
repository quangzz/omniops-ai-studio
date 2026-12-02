import { useState } from 'react';
import { Search } from 'lucide-react';
import type { DepartmentTask, ReconciledOrder } from '../../types/studio';
import { formatVnd } from '../../utils/api-client';
import { Badge } from '../ui/Badge';

interface OrdersTasksTablesProps {
  orders: ReconciledOrder[];
  tasks: DepartmentTask[];
}

/** Bảng chi tiết đối soát 3 chiều đơn hàng TMĐT (có tìm kiếm/lọc lỗi) và bảng tiến độ 5 phòng ban */
export function OrdersTasksTables({ orders, tasks }: OrdersTasksTablesProps) {
  const [filterStatus, setFilterStatus] = useState<'all' | 'errors' | 'ok'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const filteredOrders = orders.filter((o) => {
    if (filterStatus === 'errors' && !o.can_xu_ly) return false;
    if (filterStatus === 'ok' && o.can_xu_ly) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        o.order_id.toLowerCase().includes(q) ||
        o.san.toLowerCase().includes(q) ||
        o.sku.toLowerCase().includes(q) ||
        o.ket_luan.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-white">Chi tiết Đối soát 3 Chiều (Sàn TMĐT – MISA – Kho)</h3>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm mã đơn, sàn, SKU..."
                className="rounded-xl border border-slate-700 bg-slate-950 py-1.5 pr-3 pl-8 text-xs text-white outline-none focus:border-indigo-500"
              />
            </div>
            {(['all', 'errors', 'ok'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilterStatus(tab)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                  filterStatus === tab ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {tab === 'all' ? 'Tất cả' : tab === 'errors' ? 'Chỉ đơn lỗi' : 'Khớp 100%'}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="px-3 py-2.5 font-semibold">Mã đơn</th>
                <th className="px-3 py-2.5 font-semibold">Sàn</th>
                <th className="px-3 py-2.5 font-semibold">SKU</th>
                <th className="px-3 py-2.5 text-right font-semibold">Doanh thu</th>
                <th className="px-3 py-2.5 text-right font-semibold">Lệch ví</th>
                <th className="px-3 py-2.5 font-semibold">Kết luận</th>
                <th className="px-3 py-2.5 font-semibold">Bộ phận xử lý</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 text-slate-200">
              {filteredOrders.map((o) => (
                <tr key={o.order_id} className="hover:bg-slate-800/40">
                  <td className="px-3 py-2.5 font-mono font-semibold text-white">{o.order_id}</td>
                  <td className="px-3 py-2.5">{o.san}</td>
                  <td className="px-3 py-2.5 font-mono text-slate-300">{o.sku}</td>
                  <td className="px-3 py-2.5 text-right">{formatVnd(o.doanh_thu_don)}</td>
                  <td
                    className={`px-3 py-2.5 text-right font-semibold ${
                      o.lech_tien_vi !== 0 ? 'text-rose-400' : 'text-emerald-400'
                    }`}
                  >
                    {formatVnd(o.lech_tien_vi)}
                  </td>
                  <td className="px-3 py-2.5">
                    <Badge tone={!o.can_xu_ly ? 'success' : o.ket_luan === 'THIEU_TREN_MISA' ? 'warning' : 'danger'}>
                      {o.ket_luan}
                    </Badge>
                  </td>
                  <td className="px-3 py-2.5 text-slate-300">{o.phong_xu_ly}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
        <h3 className="mb-3 text-sm font-bold text-white">Tiến độ & SLA Đầu việc 5 Phòng ban</h3>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="px-3 py-2 font-semibold">Mã việc</th>
                <th className="px-3 py-2 font-semibold">Phòng ban</th>
                <th className="px-3 py-2 font-semibold">Phụ trách</th>
                <th className="px-3 py-2 font-semibold">Nội dung</th>
                <th className="px-3 py-2 font-semibold">Hạn chót</th>
                <th className="px-3 py-2 font-semibold">Tình trạng</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 text-slate-200">
              {tasks.map((t) => (
                <tr key={t.task_id} className="hover:bg-slate-800/40">
                  <td className="px-3 py-2 font-mono font-semibold text-white">{t.task_id}</td>
                  <td className="px-3 py-2">{t.phong_ban}</td>
                  <td className="px-3 py-2">{t.nguoi_phu_trach}</td>
                  <td className="px-3 py-2">{t.ten_viec}</td>
                  <td className="px-3 py-2 font-mono">{t.han_chot}</td>
                  <td className="px-3 py-2">
                    <Badge
                      tone={
                        t.tinh_trang_han.includes('QUÁ HẠN')
                          ? 'danger'
                          : t.tinh_trang_han.includes('HÔM NAY')
                            ? 'warning'
                            : 'success'
                      }
                    >
                      {t.tinh_trang_han}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
