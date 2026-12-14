import { Loader2, Play, RefreshCw, RotateCcw, Sparkles } from 'lucide-react';

interface AmisGuidedBannerProps {
  sectionMode: 'full' | 'ingestion' | 'touchpoint';
  busyAction: string;
  tourStep: 0 | 1 | 2 | 3;
  onRunGuidedDemo: () => void;
  onResetDemo: () => void;
  onRefresh: () => void;
}

/** Khối tiêu đề & nút thao tác nhanh gọn cho Cầu nối MISA AMIS (phân biệt rõ góc nhìn Nạp dữ liệu vs CSKH) */
export function AmisGuidedBanner({
  sectionMode,
  busyAction,
  tourStep,
  onRunGuidedDemo,
  onResetDemo,
  onRefresh,
}: AmisGuidedBannerProps) {
  const isIngestion = sectionMode === 'ingestion';
  const isTouchpoint = sectionMode === 'touchpoint';

  return (
    <section className="rounded-2xl border border-indigo-500/35 bg-slate-900/80 p-5">
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div className="max-w-3xl">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-indigo-400/35 bg-indigo-500/15 px-3 py-1 text-[11px] font-bold text-indigo-300">
            <Sparkles className="h-3.5 w-3.5" />
            {isTouchpoint
              ? 'Chăm sóc Khách hàng & Bảo hành Điện tử 24/7'
              : 'Cầu nối MISA AMIS No-API (Hỗ trợ CSV, Excel .xlsx & Bot RPA)'}
          </div>
          <h2 className="mt-2 text-base font-extrabold tracking-tight text-white sm:text-lg">
            {isTouchpoint
              ? 'Zalo ZNS Bảo hành Điện tử & Trợ lý AI Tư vấn Tồn kho Khách hàng'
              : isIngestion
                ? 'Đồng bộ Tự động MISA AMIS (Watch Folder CSV/Excel & Bot RPA)'
                : 'Tự Động Hóa MISA AMIS → Kho Hàng → Đến Tận Tay Khách Hàng'}
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-400">
            {isTouchpoint
              ? 'Tự động gửi tin Zalo ZNS theo chặng giao lắp (chống gửi trùng tuyệt đối) và cho khách tra cứu tồn kho / mã bảo hành 24/7 (khóa ẩn 100% giá vốn).'
              : 'Kế toán/Thủ kho xuất file .csv hoặc .xlsx từ MISA AMIS vào thư mục chung (hoặc dùng Bot RPA chỉ-đọc) → hệ thống tự khớp mã, cập nhật tồn kho và kích hoạt Event Bus liên phòng ban.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isTouchpoint && (
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={onRunGuidedDemo}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-500 disabled:opacity-60"
            >
              {busyAction === 'guided' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
              {busyAction === 'guided' ? `Đang chạy Bước ${tourStep}/3...` : 'Chạy thử tự động 3 bước'}
            </button>
          )}

          <button
            type="button"
            disabled={Boolean(busyAction)}
            onClick={onResetDemo}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-50"
          >
            {busyAction === 'reset' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
            Khôi phục mẫu
          </button>

          <button
            type="button"
            disabled={Boolean(busyAction)}
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Làm mới
          </button>
        </div>
      </div>
    </section>
  );
}
