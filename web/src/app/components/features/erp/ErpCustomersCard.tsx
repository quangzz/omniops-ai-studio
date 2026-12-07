import { Users } from 'lucide-react';
import type { ErpCustomer } from '../../../types/studio';
import { formatVnd } from '../../../utils/api-client';
import { Badge } from '../../ui/Badge';

interface ErpCustomersCardProps {
  customers: ErpCustomer[];
}

/** Danh mục Khách hàng & Đại lý CRM hiển thị tổng đơn & tổng doanh thu tích lũy */
export function ErpCustomersCard({ customers }: ErpCustomersCardProps) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4">
      <div className="mb-2.5 flex items-center gap-2 text-xs font-bold text-slate-200">
        <Users className="h-4 w-4 text-emerald-400" />
        Danh mục Khách hàng & Đại lý CRM ({customers.length})
      </div>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        {customers.map((c) => (
          <div key={c.id} className="rounded-xl border border-slate-800 bg-slate-950/75 p-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] font-bold text-indigo-300">{c.code}</span>
              <Badge tone={c.tier.includes('VIP') ? 'indigo' : 'neutral'}>{c.tier}</Badge>
            </div>
            <div className="mt-1 truncate font-semibold text-white">{c.name}</div>
            <div className="mt-1 text-[11px] text-slate-400">
              {c.totalOrders} đơn · <strong className="text-emerald-300">{formatVnd(c.totalSpentVnd)}</strong>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
