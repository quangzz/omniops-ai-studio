import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ShieldAlert } from 'lucide-react';
import type { AmisBridgeOverview } from '../../../types/studio';
import { apiClient } from '../../../utils/api-client';
import { KpiCard } from '../../ui/KpiCard';
import { AmisGuidedBanner } from './AmisGuidedBanner';
import { AmisIngestionPanel } from './AmisIngestionPanel';
import { AmisEndUserTouchpointPanel } from './AmisEndUserTouchpointPanel';

interface AmisNoApiBridgeViewProps {
  sectionMode?: 'full' | 'ingestion' | 'touchpoint';
  onDatasetUpdated?: () => Promise<void>;
}

const waitMs = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Cầu nối MISA AMIS (CSV/Excel .xlsx/RPA) & Trải nghiệm Khách hàng Zalo ZNS (tách rõ góc nhìn Kết nối vs CSKH) */
export function AmisNoApiBridgeView({ sectionMode = 'full', onDatasetUpdated }: AmisNoApiBridgeViewProps) {
  const [data, setData] = useState<AmisBridgeOverview | null>(null);
  const [busyAction, setBusyAction] = useState('');
  const [tourStep, setTourStep] = useState<0 | 1 | 2 | 3>(0);
  const [highlightLatestZns, setHighlightLatestZns] = useState(false);
  const [autoAskSignal, setAutoAskSignal] = useState<{ id: number; question: string; role: 'end_user' | 'sale' | 'bgd' } | null>(null);
  const [banner, setBanner] = useState<{ tone: 'ok' | 'warn' | 'err'; text: string } | null>(null);

  const loadOverview = useCallback(async () => {
    try {
      setData(await apiClient.getAmisBridgeOverview());
    } catch (err) {
      setBanner({ tone: 'err', text: err instanceof Error ? err.message : 'Không tải được dữ liệu cầu nối MISA AMIS.' });
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  async function runAction(key: string, fn: () => Promise<{ message: string; overview: AmisBridgeOverview; deduped?: boolean }>) {
    setBusyAction(key);
    setBanner(null);
    try {
      const res = await fn();
      setData(res.overview);
      setHighlightLatestZns(!res.deduped);
      setBanner({ tone: res.deduped ? 'warn' : 'ok', text: res.message });
      if (onDatasetUpdated) await onDatasetUpdated();
    } catch (err) {
      setBanner({ tone: 'err', text: err instanceof Error ? err.message : 'Thao tác không thành công.' });
    } finally {
      setBusyAction('');
    }
  }

  async function handleRunGuidedDemo() {
    if (busyAction) return;
    setBusyAction('guided');
    setTourStep(1);
    setBanner({ tone: 'ok', text: 'Bước 1/3: Đang đọc file xuất Kho & Đơn hàng mới từ MISA AMIS...' });
    try {
      const res = await apiClient.dropAmisWatchFolderSample();
      setData(res.overview);
      if (onDatasetUpdated) void onDatasetUpdated();
      await waitMs(900);
      setTourStep(2);
      setHighlightLatestZns(true);
      setBanner({ tone: 'ok', text: 'Bước 2/3: Đã cập nhật tồn kho 2 miền & bắn Event Bus + tin Zalo Bảo hành!' });
      await waitMs(900);
      setTourStep(3);
      setAutoAskSignal({
        id: Date.now(),
        question: 'Bên mình cần mua 30 bộ thiết bị hội nghị AI 4K Pro cho chi nhánh mới, kho Trung tâm Hà Nội có đủ giao ngay không?',
        role: 'end_user',
      });
      setBanner({ tone: 'ok', text: 'Hoàn tất chạy thử tự động 3 bước MISA AMIS → Kho → Khách hàng!' });
    } catch (err) {
      setBanner({ tone: 'err', text: err instanceof Error ? err.message : 'Không chạy được kịch bản tự động.' });
    } finally {
      setTourStep(0);
      setBusyAction('');
    }
  }

  return (
    <div className="space-y-5">
      <AmisGuidedBanner
        sectionMode={sectionMode}
        busyAction={busyAction}
        tourStep={tourStep}
        onRunGuidedDemo={() => void handleRunGuidedDemo()}
        onResetDemo={() => void runAction('reset', () => apiClient.resetAmisDemoData())}
        onRefresh={() => void loadOverview()}
      />

      {banner && (
        <div
          className={`flex items-center gap-2.5 rounded-xl border px-4 py-3 text-xs font-semibold ${
            banner.tone === 'ok'
              ? 'border-emerald-500/45 bg-emerald-950/35 text-emerald-200'
              : banner.tone === 'warn'
                ? 'border-amber-500/45 bg-amber-950/35 text-amber-200'
                : 'border-rose-500/40 bg-rose-950/35 text-rose-200'
          }`}
        >
          {banner.tone === 'warn' ? <ShieldAlert className="h-4 w-4 shrink-0" /> : <CheckCircle2 className="h-4 w-4 shrink-0" />}
          <span>{banner.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Hàng sẵn bán (2 Kho)"
          value={data ? `${data.kpis.totalAvailableUnits} sp (${data.kpis.distinctSkus} mẫu)` : '...'}
          subtext="Kho Trung tâm Hà Nội & Kho Chi nhánh TP.HCM"
          accent="emerald"
        />
        <KpiCard
          label="Đơn đồng bộ từ AMIS"
          value={data ? `${data.kpis.syncedOrdersCount} đơn hàng` : '...'}
          subtext="Tự động cập nhật tiến độ giao lắp"
          accent="indigo"
        />
        <KpiCard
          label="Tin Zalo ZNS đã gửi"
          value={data ? `${data.kpis.znsSentCount} tin nhắn` : '...'}
          subtext="Xác nhận đơn & Mã Bảo hành 36T"
          accent="indigo"
        />
        <KpiCard
          label="Chặn gửi trùng ZNS"
          value={data ? `${data.kpis.znsDedupedCount} lần` : '...'}
          subtext="Khóa Idempotency mỗi chặng đúng 1 tin"
          accent="amber"
        />
      </div>

      {sectionMode !== 'touchpoint' && (
        <AmisIngestionPanel
          data={data}
          busyAction={busyAction}
          onDropWatchFolder={() => void runAction('watch', () => apiClient.dropAmisWatchFolderSample())}
          onRunRpaPull={() => void runAction('rpa', () => apiClient.runAmisPlaywrightPull())}
          onUploadCsv={(c, f, x) => void runAction('upload', () => apiClient.uploadAmisCsv(c, f, x))}
          onSimulateStage={(o, s) => void runAction('stage', () => apiClient.simulateAmisOrderStage(o, s))}
        />
      )}

      {sectionMode !== 'ingestion' && (
        <AmisEndUserTouchpointPanel
          znsOutbox={data?.znsOutbox || []}
          highlightLatestZns={highlightLatestZns}
          autoAskSignal={autoAskSignal}
        />
      )}
    </div>
  );
}
