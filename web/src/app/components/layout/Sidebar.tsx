import {
  Activity,
  Bot,
  Boxes,
  Briefcase,
  Cpu,
  Database,
  ExternalLink,
  Landmark,
  Plug,
  Settings,
  Sparkles,
} from 'lucide-react';
import type { HealthResponse, NavTab } from '../../types/studio';

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onOpenAdmin: () => void;
  studioTitle?: string;
  studioSubtitle?: string;
  health: HealthResponse | null;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string; desc: string; icon: typeof Bot }> = [
  { id: 'command', label: 'Trung tâm Multi-Agent', desc: 'Điều phối & RBAC thực', icon: Bot },
  { id: 'erp_inventory', label: 'Kho vận & BOM ERP', desc: 'Nhập-Xuất-Tồn & Tách Combo', icon: Boxes },
  { id: 'erp_operations', label: 'OMS, Mua hàng & Duyệt', desc: 'Đơn bán, PO & Phê duyệt BGĐ', icon: Briefcase },
  { id: 'erp_finance', label: 'Tài chính, P&L & MISA', desc: 'Quỹ, AR/AP & Bảo mật MAT-KT-99', icon: Landmark },
  { id: 'data', label: 'Dữ liệu & Upload CSV', desc: 'Đối soát động 0% sai số', icon: Database },
  { id: 'growth', label: 'Growth & AI Creative', desc: 'App Review + Ads TikTok', icon: Sparkles },
  { id: 'connectors', label: 'Kênh Kết nối Thực tế', desc: 'Store, ERP, Lark & Gmail', icon: Plug },
  { id: 'analytics', label: 'Hành vi & Job Logs', desc: 'Telemetry & Audit Trail', icon: Activity },
  { id: 'architecture', label: 'Kiến trúc & Hybrid RAG', desc: 'WAL, Queue & Vector RAG', icon: Cpu },
];

/** Thanh điều hướng bên trái cho toàn bộ Studio */
export function Sidebar({
  activeTab,
  onSelectTab,
  onOpenAdmin,
  studioTitle = 'OmniOps AI Studio',
  studioSubtitle = 'Multi-Agent & Growth Engine',
  health,
}: SidebarProps) {
  const n8nOnline = Boolean(health?.n8n?.online);

  return (
    <aside className="flex w-full shrink-0 flex-col border-b border-slate-800/90 bg-slate-950/95 lg:w-68 lg:border-r lg:border-b-0">
      {/* Thương hiệu & định vị sản phẩm (cập nhật động từ /admin) */}
      <div className="border-b border-slate-800/80 px-5 py-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 shadow-lg shadow-indigo-500/25">
              <Bot className="h-5 w-5 text-white" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-base font-extrabold tracking-tight text-white">{studioTitle}</h1>
              <p className="truncate text-xs text-slate-400">{studioSubtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenAdmin}
            title="Mở trang quản trị /admin"
            className="rounded-lg border border-slate-800 bg-slate-900 p-2 text-slate-400 transition hover:border-indigo-500 hover:text-white lg:hidden"
          >
            <Settings className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Danh sách 5 màn hình chính */}
      <nav className="flex gap-1 overflow-x-auto p-3 lg:flex-1 lg:flex-col lg:overflow-visible">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`flex shrink-0 items-center gap-3 rounded-xl px-3.5 py-2.5 text-left transition lg:w-full ${
                isActive
                  ? 'border border-indigo-500/40 bg-indigo-600/20 text-white shadow-sm'
                  : 'border border-transparent text-slate-400 hover:bg-slate-900 hover:text-slate-100'
              }`}
            >
              <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-indigo-400' : 'text-slate-500'}`} />
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold">{item.label}</div>
                <div className="hidden truncate text-[11px] text-slate-400 lg:block">{item.desc}</div>
              </div>
            </button>
          );
        })}
      </nav>

      {/* Khối trạng thái kết nối LIVE n8n & lối tắt Canvas */}
      <div className="hidden border-t border-slate-800/80 p-4 lg:block">
        <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-300">n8n Orchestrator</span>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
              <span
                className={`h-2 w-2 rounded-full ${
                  n8nOnline ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]' : 'bg-amber-400'
                }`}
              />
              <span className={n8nOnline ? 'text-emerald-300' : 'text-amber-300'}>
                {n8nOnline ? 'LIVE :5678' : 'Fallback'}
              </span>
            </span>
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">
            Storage: <span className="font-mono text-emerald-300">{health?.storage?.journalMode || 'WAL'}</span> · RAG:{' '}
            <span className="font-mono text-violet-300">{health?.rag?.indexedDocs ?? 6} docs</span>
          </p>
          <button
            type="button"
            onClick={onOpenAdmin}
            className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-indigo-500/35 bg-indigo-950/40 px-2.5 py-1.5 text-xs font-semibold text-indigo-200 transition hover:bg-indigo-900/50 hover:text-white"
          >
            <Settings className="h-3.5 w-3.5" />
            Quản trị hệ thống (/admin)
          </button>
          <a
            href="http://localhost:5678"
            target="_blank"
            rel="noreferrer"
            className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-indigo-500/50 hover:text-white"
          >
            Mở n8n Visual Canvas
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
        <p className="mt-3 text-center text-[11px] text-slate-500">
          Built by <span className="font-semibold text-slate-300">Phạm Phúc Quang</span>
        </p>
      </div>
    </aside>
  );
}
