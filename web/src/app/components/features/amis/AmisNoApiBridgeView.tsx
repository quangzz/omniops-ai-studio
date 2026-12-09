import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, Loader2, Play, RefreshCw, RotateCcw, ShieldAlert, Sparkles } from 'lucide-react';
import type { AmisBridgeOverview } from '../../../types/studio';
import { apiClient } from '../../../utils/api-client';
import { KpiCard } from '../../ui/KpiCard';
import { AmisIngestionPanel } from './AmisIngestionPanel';
import { AmisEndUserTouchpointPanel } from './AmisEndUserTouchpointPanel';

interface AmisNoApiBridgeViewProps {
  onDatasetUpdated?: () => Promise<void>;
}

const waitMs = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function scrollToSection(elementId: string) {
  if (typeof document === 'undefined') return;
  document.getElementById(elementId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/** Màn hình hướng dẫn từng bước dễ dùng cho khách dùng thử: MISA AMIS (Chưa có API) -> Kho & Đơn -> Đến Tay Khách Hàng */
export function AmisNoApiBridgeView({ onDatasetUpdated }: AmisNoApiBridgeViewProps) {
  const [data, setData] = useState<AmisBridgeOverview | null>(null);
  const [busyAction, setBusyAction] = useState('');
  const [tourStep, setTourStep] = useState<0 | 1 | 2 | 3>(0);
  const [highlightLatestZns, setHighlightLatestZns] = useState(false);
  const [autoAskSignal, setAutoAskSignal] = useState<{
    id: number;
    question: string;
    role: 'end_user' | 'sale' | 'bgd';
  } | null>(null);
  const [banner, setBanner] = useState<{ tone: 'ok' | 'warn' | 'err'; text: string } | null>(null);

  const loadOverview = useCallback(async () => {
    try {
      const res = await apiClient.getAmisBridgeOverview();
      setData(res);
    } catch (err) {
      setBanner({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Không tải được dữ liệu cầu nối MISA AMIS.',
      });
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  async function handleDropWatchFolder() {
    setBusyAction('watch');
    setBanner(null);
    try {
      const res = await apiClient.dropAmisWatchFolderSample();
      setData(res.overview);
      setHighlightLatestZns(true);
      setBanner({ tone: 'ok', text: res.message });
      if (onDatasetUpdated) await onDatasetUpdated();
    } catch (err) {
      setBanner({ tone: 'err', text: err instanceof Error ? err.message : 'Lỗi xử lý file xuất AMIS.' });
    } finally {
      setBusyAction('');
    }
  }

  async function handleRunRpaPull() {
    setBusyAction('rpa');
    setBanner(null);
    try {
      const res = await apiClient.runAmisPlaywrightPull();
      setData(res.overview);
      setHighlightLatestZns(true);
      setBanner({ tone: 'ok', text: res.message });
      if (onDatasetUpdated) await onDatasetUpdated();
    } catch (err) {
      setBanner({ tone: 'err', text: err instanceof Error ? err.message : 'Lỗi chạy Robot quét Web AMIS.' });
    } finally {
      setBusyAction('');
    }
  }

  async function handleUploadCsv(content: string, fileName: string) {
    setBusyAction('upload');
    setBanner(null);
    try {
      const res = await apiClient.uploadAmisCsv(content, fileName);
      setData(res.overview);
      setHighlightLatestZns(true);
      setBanner({ tone: 'ok', text: res.message });
      if (onDatasetUpdated) await onDatasetUpdated();
    } catch (err) {
      setBanner({ tone: 'err', text: err instanceof Error ? err.message : 'Không đọc được file CSV.' });
    } finally {
      setBusyAction('');
    }
  }

  async function handleSimulateStage(orderNo: string, nextStage: string) {
    setBusyAction('stage');
    setBanner(null);
    try {
      const res = await apiClient.simulateAmisOrderStage(orderNo, nextStage);
      setData(res.overview);
      setHighlightLatestZns(!res.deduped);
      setBanner({ tone: res.deduped ? 'warn' : 'ok', text: res.message });
      if (!res.deduped) scrollToSection('amis-step-3');
    } catch (err) {
      setBanner({ tone: 'err', text: err instanceof Error ? err.message : 'Lỗi gửi tin Zalo ZNS.' });
    } finally {
      setBusyAction('');
    }
  }

  async function handleResetDemoData() {
    if (busyAction) return;
    setBusyAction('reset');
    setBanner(null);
    try {
      const res = await apiClient.resetAmisDemoData();
      setData(res.overview);
      setHighlightLatestZns(false);
      setBanner({ tone: 'ok', text: res.message });
      if (onDatasetUpdated) await onDatasetUpdated();
    } catch (err) {
      setBanner({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Không khôi phục được dữ liệu mẫu.',
      });
    } finally {
      setBusyAction('');
    }
  }

  /** Chạy tự động trọn vẹn 3 bước chỉ bằng 1 cú bấm để người xem mới hiểu ngay toàn bộ luồng */
  async function handleRunGuidedDemo() {
    if (busyAction) return;
    setBusyAction('guided');
    setTourStep(1);
    setBanner({
      tone: 'ok',
      text: 'Đang chạy Bước 1/3: Tự động đọc file xuất Kho & Đơn hàng mới từ MISA AMIS (không cần API)...',
    });

    try {
      const res = await apiClient.dropAmisWatchFolderSample();
      setData(res.overview);
      if (onDatasetUpdated) void onDatasetUpdated();

      await waitMs(1100);
      setTourStep(2);
      setHighlightLatestZns(true);
      setBanner({
        tone: 'ok',
        text: 'Đang chạy Bước 2/3: Đã cập nhật tồn kho 2 điểm & tự động gửi tin Zalo Bảo hành tới điện thoại khách!',
      });
      scrollToSection('amis-step-3');

      await waitMs(1400);
      setTourStep(3);
      setBanner({
        tone: 'ok',
        text: 'Đang chạy Bước 3/3: Khách hàng hỏi AI mua 30 ghế dự án → AI đối chiếu tồn kho thực vừa đồng bộ để báo ngay!',
      });
      setAutoAskSignal({
        id: Date.now(),
        question: 'Bên mình cần mua 30 chiếc ghế công thái học cho văn phòng mới, kho Geleximco có đủ giao ngay không?',
        role: 'end_user',
      });

      await waitMs(1200);
      setBanner({
        tone: 'ok',
        text: 'Hoàn tất chạy thử tự động 3 bước! Bạn có thể bấm thử các câu hỏi mẫu bên dưới hoặc thử đóng vai Sale hỏi Giá vốn mật.',
      });
    } catch (err) {
      setBanner({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Không chạy được kịch bản tự động. Vui lòng thử lại.',
      });
    } finally {
      setTourStep(0);
      setBusyAction('');
    }
  }

  return (
    <div className="space-y-5">
      {/* Khối Hero chào mừng & Nút Chạy Thử Tự Động 1 Chạm dành cho người lần đầu mở link */}
      <section className="rounded-2xl border border-indigo-500/45 bg-gradient-to-br from-indigo-950/65 via-slate-900 to-slate-900 p-5 shadow-lg shadow-indigo-950/30">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div className="max-w-3xl">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-indigo-400/35 bg-indigo-500/15 px-3 py-1 text-[11px] font-bold text-indigo-200">
              <Sparkles className="h-3.5 w-3.5 text-indigo-300" />
              Giải bài toán thực tế khi MISA AMIS chưa có cổng API
            </div>
            <h2 className="mt-2 text-lg font-extrabold tracking-tight text-white sm:text-xl">
              Tự Động Hóa Dữ Liệu Từ MISA AMIS → Kho Hàng → Đến Tận Tay Khách Hàng
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-300 sm:text-sm">
              Không cần can thiệp phần mềm kế toán gốc. Hệ thống tự lấy dữ liệu Kho &amp; Đơn hàng từ AMIS để gửi{' '}
              <strong className="text-emerald-300">Zalo Bảo hành Điện tử</strong> và cho phép khách chat với{' '}
              <strong className="text-indigo-300">Trợ lý AI báo tồn kho chính xác 24/7</strong>.
            </p>
          </div>

          <div className="flex w-full shrink-0 flex-wrap items-center gap-2 lg:w-auto">
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() => void handleRunGuidedDemo()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 px-5 py-3 text-sm font-extrabold text-slate-950 shadow-lg shadow-emerald-500/25 transition hover:from-emerald-400 hover:to-teal-400 disabled:opacity-60 sm:w-auto"
            >
              {busyAction === 'guided' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Play className="h-4 w-4 fill-slate-950" />
              )}
              {busyAction === 'guided' ? `Đang chạy Bước ${tourStep}/3...` : 'Bấm Chạy Thử Tự Động 3 Bước (6 giây)'}
            </button>

            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() => void handleResetDemoData()}
              title="Dọn sạch các đơn phát sinh khi test và khôi phục bộ dữ liệu mẫu gốc"
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900/90 px-3 py-2.5 text-xs font-semibold text-slate-200 transition hover:border-indigo-500 hover:bg-slate-800 disabled:opacity-50 sm:flex-none sm:py-3"
            >
              {busyAction === 'reset' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5 text-indigo-300" />}
              Khôi phục mẫu
            </button>

            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() => void loadOverview()}
              title="Làm mới số liệu"
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900/90 px-3 py-2.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-800 disabled:opacity-50 sm:py-3"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Làm mới
            </button>
          </div>
        </div>

        {/* Thanh 3 bước bấm để cuộn nhanh tới từng phần */}
        <div className="mt-4 grid grid-cols-1 gap-2.5 text-xs md:grid-cols-3">
          <button
            type="button"
            onClick={() => scrollToSection('amis-step-1')}
            className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition ${
              tourStep === 1
                ? 'border-emerald-400 bg-emerald-950/50 text-white'
                : 'border-slate-800 bg-slate-950/80 text-slate-200 hover:border-indigo-500/50'
            }`}
          >
            <span>
              <strong className="text-indigo-300">Bước 1:</strong> Lấy dữ liệu từ MISA AMIS (Không cần API)
            </span>
            <ArrowRight className="hidden h-4 w-4 shrink-0 text-slate-500 md:block" />
          </button>

          <button
            type="button"
            onClick={() => scrollToSection('amis-step-2')}
            className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition ${
              tourStep === 2
                ? 'border-emerald-400 bg-emerald-950/50 text-white'
                : 'border-slate-800 bg-slate-950/80 text-slate-200 hover:border-indigo-500/50'
            }`}
          >
            <span>
              <strong className="text-emerald-300">Bước 2:</strong> Đồng bộ Tồn kho 2 điểm &amp; Khóa Giá vốn mật
            </span>
            <ArrowRight className="hidden h-4 w-4 shrink-0 text-slate-500 md:block" />
          </button>

          <button
            type="button"
            onClick={() => scrollToSection('amis-step-3')}
            className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition ${
              tourStep === 3
                ? 'border-emerald-400 bg-emerald-950/50 text-white'
                : 'border-slate-800 bg-slate-950/80 text-slate-200 hover:border-indigo-500/50'
            }`}
          >
            <span>
              <strong className="text-amber-300">Bước 3:</strong> Tự gửi Zalo cho Khách &amp; Chat AI 24/7
            </span>
          </button>
        </div>
      </section>

      {banner && (
        <div
          className={`flex items-center gap-2.5 rounded-xl border px-4 py-3 text-xs font-semibold shadow-sm ${
            banner.tone === 'ok'
              ? 'border-emerald-500/45 bg-emerald-950/50 text-emerald-200'
              : banner.tone === 'warn'
                ? 'border-amber-500/45 bg-amber-950/50 text-amber-200'
                : 'border-rose-500/40 bg-rose-950/50 text-rose-200'
          }`}
        >
          {banner.tone === 'warn' ? (
            <ShieldAlert className="h-4 w-4 shrink-0 text-amber-400" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          )}
          <span>{banner.text}</span>
        </div>
      )}

      {/* 4 Thẻ số liệu tổng quan dễ hiểu */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Hàng sẵn sàng bán (2 Kho)"
          value={data ? `${data.kpis.totalAvailableUnits} sản phẩm (${data.kpis.distinctSkus} mẫu)` : '...'}
          subtext="Tổng kho Geleximco & Showroom Nguyễn Khang"
          accent="emerald"
        />
        <KpiCard
          label="Đơn khách hàng từ AMIS"
          value={data ? `${data.kpis.syncedOrdersCount} đơn hàng` : '...'}
          subtext="Tự động cập nhật tiến độ giao & lắp đặt"
          accent="indigo"
        />
        <KpiCard
          label="Tin Zalo đã gửi tới Khách"
          value={data ? `${data.kpis.znsSentCount} tin nhắn Zalo` : '...'}
          subtext="Báo giao hàng & cấp Mã Bảo hành Điện tử 36T"
          accent="indigo"
        />
        <KpiCard
          label="Tin trùng lặp đã tự chặn"
          value={data ? `${data.kpis.znsDedupedCount} lần chặn làm phiền` : '...'}
          subtext="Đảm bảo mỗi chặng chỉ nhắn khách đúng 1 lần"
          accent="amber"
        />
      </div>

      <AmisIngestionPanel
        data={data}
        busyAction={busyAction}
        onDropWatchFolder={() => void handleDropWatchFolder()}
        onRunRpaPull={() => void handleRunRpaPull()}
        onUploadCsv={(c, f) => void handleUploadCsv(c, f)}
        onSimulateStage={(o, s) => void handleSimulateStage(o, s)}
      />

      <AmisEndUserTouchpointPanel
        znsOutbox={data?.znsOutbox || []}
        highlightLatestZns={highlightLatestZns}
        autoAskSignal={autoAskSignal}
      />
    </div>
  );
}
