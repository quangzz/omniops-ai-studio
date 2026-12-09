import {
  Activity,
  Bot,
  Boxes,
  Briefcase,
  ChevronDown,
  ChevronUp,
  Cpu,
  Database,
  ExternalLink,
  Landmark,
  Layers,
  Plug,
  Settings,
  Share2,
  Sparkles,
} from 'lucide-react';
import type { HealthResponse, NavTab } from '../../types/studio';
import { isLocalDevMachine } from '../../utils/api-client';

export type UiDensity = 'simple' | 'full';

interface SidebarProps {
  activeTab: NavTab;
  uiDensity: UiDensity;
  onToggleDensity: (next: UiDensity) => void;
  onSelectTab: (tab: NavTab) => void;
  onOpenAdmin: () => void;
  studioTitle?: string;
  studioSubtitle?: string;
  health: HealthResponse | null;
}

interface NavItemConfig {
  id: NavTab;
  simpleLabel?: string;
  simpleDesc?: string;
  fullLabel: string;
  fullDesc: string;
  icon: typeof Bot;
  inSimpleMode?: boolean;
}

// Danh sách phân hệ: Chế độ Dùng thử Gọn hiển thị 4 bước cốt lõi đánh số 1 -> 4 dễ hiểu cho người mới
const NAV_ITEMS: NavItemConfig[] = [
  {
    id: 'amis_bridge',
    simpleLabel: '1. MISA AMIS → Khách hàng',
    simpleDesc: 'Đồng bộ Kho, Zalo Bảo hành & AI',
    fullLabel: '1. Cầu nối AMIS → Khách hàng',
    fullDesc: 'No-API Sync, Kho & Zalo ZNS',
    icon: Share2,
    inSimpleMode: true,
  },
  {
    id: 'command',
    simpleLabel: '2. Đội AI Đối soát & Điều hành',
    simpleDesc: 'Tìm đơn lệch tiền & nhắc việc tự động',
    fullLabel: '2. Trung tâm Multi-Agent',
    fullDesc: 'Điều phối 4 AI & Phân quyền',
    icon: Bot,
    inSimpleMode: true,
  },
  {
    id: 'erp_inventory',
    simpleLabel: '3. Kho hàng & Bộ sản phẩm',
    simpleDesc: 'Xem tồn kho 2 điểm & tách bộ Combo',
    fullLabel: '3. Kho vận & BOM ERP',
    fullDesc: 'Nhập-Xuất-Tồn & Tách Combo',
    icon: Boxes,
    inSimpleMode: true,
  },
  {
    id: 'growth',
    simpleLabel: '4. Chăm sóc Khách & Marketing',
    simpleDesc: 'Đọc đánh giá khách & viết kịch bản Ads',
    fullLabel: '4. Growth & AI Creative',
    fullDesc: 'App Review + Kịch bản Ads',
    icon: Sparkles,
    inSimpleMode: true,
  },
  {
    id: 'erp_operations',
    fullLabel: '5. Đơn bán, Mua hàng & Duyệt',
    fullDesc: 'OMS, PO & Phê duyệt BGĐ',
    icon: Briefcase,
  },
  {
    id: 'erp_finance',
    fullLabel: '6. Tài chính, Lãi lỗ & Sổ quỹ',
    fullDesc: 'P&L, Công nợ & Khóa dữ liệu mật',
    icon: Landmark,
  },
  {
    id: 'data',
    fullLabel: '7. Tải file Excel/CSV Đối soát',
    fullDesc: 'Nạp file mẫu & kiểm tra lệch ví',
    icon: Database,
  },
  {
    id: 'connectors',
    fullLabel: '8. Kênh Kết nối Thực tế (9 kênh)',
    fullDesc: 'Sàn TMĐT, ERP, Lark & Gmail',
    icon: Plug,
  },
  {
    id: 'analytics',
    fullLabel: '9. Nhật ký Chạy & Kiểm toán',
    fullDesc: 'Lịch sử phiên AI & Audit Logs',
    icon: Activity,
  },
  {
    id: 'architecture',
    fullLabel: '10. Sơ đồ Kiến trúc & Kho tri thức',
    fullDesc: 'Cấu trúc hệ thống & Tra cứu RAG',
    icon: Cpu,
  },
];

/** Thanh điều hướng bên trái hỗ trợ 2 chế độ: Dùng thử Gọn (4 mục dễ hiểu) và Đầy đủ (10 phân hệ chuyên sâu) */
export function Sidebar({
  activeTab,
  uiDensity,
  onToggleDensity,
  onSelectTab,
  onOpenAdmin,
  studioTitle = 'OmniOps AI Studio',
  studioSubtitle = 'Hệ thống Tự động hóa Kho, ERP & AI',
  health,
}: SidebarProps) {
  const backendOnline = Boolean(health?.ok);
  const isLocal = isLocalDevMachine();
  const visibleItems = uiDensity === 'simple' ? NAV_ITEMS.filter((item) => item.inSimpleMode) : NAV_ITEMS;

  return (
    <aside className="flex w-full shrink-0 flex-col border-b border-slate-800/90 bg-slate-950/95 lg:w-72 lg:border-r lg:border-b-0">
      {/* Thương hiệu & định vị sản phẩm (thu gọn chiều cao trên điện thoại để lộ ngay nút Chạy thử 1 chạm) */}
      <div className="border-b border-slate-800/80 px-3.5 py-2.5 lg:px-5 lg:py-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5 lg:gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 shadow-lg shadow-indigo-500/25 lg:h-10 lg:w-10">
              <Bot className="h-4 w-4 text-white lg:h-5 lg:w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-extrabold tracking-tight text-white lg:text-base">{studioTitle}</h1>
              <p className="hidden truncate text-xs text-slate-400 sm:block">{studioSubtitle}</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 lg:hidden">
            <span className="inline-flex items-center gap-1 rounded-full border border-slate-800 bg-slate-900 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
              <span className={`h-1.5 w-1.5 rounded-full ${backendOnline ? 'bg-emerald-400' : 'bg-amber-400'}`} />
              {backendOnline ? 'Online' : '...'}
            </span>
            <button
              type="button"
              onClick={() => onToggleDensity(uiDensity === 'simple' ? 'full' : 'simple')}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2 py-1 text-[11px] font-semibold text-slate-200"
            >
              <Layers className="h-3 w-3 text-indigo-400" />
              {uiDensity === 'simple' ? '10 mục' : 'Gọn 4'}
            </button>
          </div>
        </div>
      </div>

      {/* Nhãn hướng dẫn ngắn cho người dùng thử trên Desktop */}
      <div className="hidden items-center justify-between px-4 pt-3 pb-1 lg:flex">
        <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-300">
          {uiDensity === 'simple' ? 'Lộ trình dùng thử (4 bước)' : 'Đầy đủ 10 phân hệ kỹ thuật'}
        </span>
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400">
          <span className={`h-1.5 w-1.5 rounded-full ${backendOnline ? 'bg-emerald-400' : 'bg-amber-400'}`} />
          {backendOnline ? 'Online' : 'Đang nối...'}
        </span>
      </div>

      {/* Danh sách mục điều hướng (1 hàng cuộn ngang siêu gọn trên Mobile, danh sách dọc trên Desktop) */}
      <nav
        aria-label="Điều hướng chính"
        className="flex gap-1.5 overflow-x-auto px-3 py-2 lg:flex-col lg:overflow-visible lg:p-3"
      >
        {visibleItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          const label = uiDensity === 'simple' && item.simpleLabel ? item.simpleLabel : item.fullLabel;
          const desc = uiDensity === 'simple' && item.simpleDesc ? item.simpleDesc : item.fullDesc;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`flex shrink-0 items-center gap-2 rounded-xl px-3 py-2 text-left transition lg:w-full lg:gap-3 lg:px-3.5 lg:py-2.5 ${
                isActive
                  ? 'border border-indigo-500/50 bg-indigo-600/25 text-white shadow-sm shadow-indigo-500/10'
                  : 'border border-transparent text-slate-300 hover:bg-slate-900 hover:text-white'
              }`}
            >
              <Icon className={`h-3.5 w-3.5 shrink-0 lg:h-4 lg:w-4 ${isActive ? 'text-indigo-300' : 'text-slate-500'}`} />
              <div className="min-w-0">
                <div className="truncate text-xs font-bold lg:text-[13px]">{label}</div>
                <div className="hidden truncate text-[11px] text-slate-400 lg:block">{desc}</div>
              </div>
            </button>
          );
        })}
      </nav>

      {/* Nút chuyển đổi giữa Chế độ Dùng thử Gọn (4 mục) và Chế độ Chuyên sâu (10 mục) trên Desktop */}
      <div className="hidden px-3 pb-3 lg:mt-auto lg:block">
        <button
          type="button"
          onClick={() => onToggleDensity(uiDensity === 'simple' ? 'full' : 'simple')}
          className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/90 px-3.5 py-2.5 text-left text-xs font-semibold text-slate-200 transition hover:border-indigo-500/50 hover:bg-slate-900 hover:text-white"
        >
          <span className="inline-flex items-center gap-2">
            <Layers className="h-3.5 w-3.5 text-indigo-400" />
            {uiDensity === 'simple' ? 'Mở thêm 6 phân hệ ERP & Kỹ thuật' : 'Thu gọn về 4 mục Dùng thử dễ hiểu'}
          </span>
          {uiDensity === 'simple' ? (
            <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
          ) : (
            <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
          )}
        </button>
      </div>

      {/* Khối trạng thái máy chủ & lối tắt an toàn không chứa dead-link localhost cho khách ở xa */}
      <div className="hidden border-t border-slate-800/80 p-4 lg:block">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-300">Máy chủ AI &amp; Dữ liệu</span>
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <span
                className={`h-2 w-2 rounded-full ${
                  backendOnline ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]' : 'bg-amber-400'
                }`}
              />
              <span className={backendOnline ? 'text-emerald-300' : 'text-amber-300'}>
                {backendOnline ? 'Đang hoạt động' : 'Đang kết nối'}
              </span>
            </span>
          </div>

          {uiDensity === 'full' && (
            <button
              type="button"
              onClick={onOpenAdmin}
              className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-indigo-500/35 bg-indigo-950/40 px-2.5 py-1.5 text-xs font-semibold text-indigo-200 transition hover:bg-indigo-900/50 hover:text-white"
            >
              <Settings className="h-3.5 w-3.5" />
              Quản trị hệ thống (/admin)
            </button>
          )}

          {isLocal ? (
            <a
              href="http://localhost:5678"
              target="_blank"
              rel="noreferrer"
              className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-indigo-500/50 hover:text-white"
            >
              Mở n8n Visual Canvas
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          ) : (
            <button
              type="button"
              onClick={() => onSelectTab('architecture')}
              className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-indigo-500/50 hover:text-white"
            >
              Xem Sơ đồ Kiến trúc Hệ thống
            </button>
          )}
        </div>
        <p className="mt-2.5 text-center text-[11px] text-slate-500">
          Thiết kế &amp; Phát triển bởi <span className="font-semibold text-slate-300">Phạm Phúc Quang</span>
        </p>
      </div>
    </aside>
  );
}
