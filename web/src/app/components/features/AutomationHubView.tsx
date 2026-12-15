import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Clock, Lock, Play, Plus, RefreshCw, ShieldAlert, Trash2, Workflow, Zap } from 'lucide-react';
import type { AutomationOverview, AutomationRunItem, UserRole } from '../../types/studio';
import { apiClient } from '../../utils/api-client';
import { KpiCard } from '../ui/KpiCard';
import { CustomPlaybookModal } from './CustomPlaybookModal';

interface AutomationHubViewProps {
  userRole: UserRole;
  onUpdated?: () => Promise<void>;
}

const SAMPLE_EVENTS = [
  { topic: 'amis.stock.synced', label: 'MISA AMIS vừa đồng bộ kho' },
  { topic: 'order.confirmed', label: 'Đơn B2B vừa xác nhận (Tách BOM)' },
  { topic: 'order.delivered', label: 'Bàn giao lắp đặt xong (Zalo BH)' },
  { topic: 'quote.requested', label: 'Khách yêu cầu Báo giá dự án' },
  { topic: 'ar.invoice.overdue', label: 'Quét công nợ AR quá hạn' },
];

/** Màn hình Quản lý 12 Luồng Tự động hóa cho 6 Phòng ban & Bộ phát sự kiện Event Bus */
export function AutomationHubView({ userRole, onUpdated }: AutomationHubViewProps) {
  const [data, setData] = useState<AutomationOverview | null>(null);
  const [selectedDept, setSelectedDept] = useState<string>('all');
  const [busyKey, setBusyKey] = useState('');
  const [builderOpen, setBuilderOpen] = useState(false);
  const [lastRun, setLastRun] = useState<AutomationRunItem | null>(null);
  const [banner, setBanner] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null);

  const loadOverview = useCallback(async () => {
    const res = await apiClient.getAutomationOverview(20).catch(() => null);
    if (res) setData(res);
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  async function handleToggle(id: string, currentEnabled: boolean) {
    setBusyKey(`toggle:${id}`);
    try {
      const res = await apiClient.updatePlaybook(id, { enabled: !currentEnabled });
      setData(res.overview);
      setBanner({ tone: 'ok', text: res.message });
      if (onUpdated) await onUpdated();
    } catch (err) {
      setBanner({ tone: 'warn', text: err instanceof Error ? err.message : 'Không thể cập nhật trạng thái luồng.' });
    } finally {
      setBusyKey('');
    }
  }

  async function handleRun(id: string) {
    setBusyKey(`run:${id}`);
    setBanner(null);
    try {
      const res = await apiClient.runPlaybook(id, userRole);
      setData(res.overview);
      setLastRun(res);
      setBanner({ tone: res.ok ? 'ok' : 'warn', text: res.message });
      if (onUpdated) await onUpdated();
    } catch (err) {
      setBanner({ tone: 'warn', text: err instanceof Error ? err.message : 'Không thể chạy luồng tự động.' });
    } finally {
      setBusyKey('');
    }
  }

  async function handleEmitEvent(topic: string) {
    setBusyKey(`event:${topic}`);
    setBanner(null);
    try {
      const res = await apiClient.emitAutomationEvent(topic, userRole);
      setData(res.overview);
      if (res.triggeredRuns[0]) setLastRun(res.triggeredRuns[0]);
      setBanner({ tone: 'ok', text: res.message });
      if (onUpdated) await onUpdated();
    } catch (err) {
      setBanner({ tone: 'warn', text: err instanceof Error ? err.message : 'Không thể phát sự kiện Event Bus.' });
    } finally {
      setBusyKey('');
    }
  }

  async function handleDeleteCustom(id: string, name: string) {
    if (!window.confirm(`Xóa luồng No-Code "${name}"?`)) return;
    setBusyKey(`del:${id}`);
    try {
      const res = await apiClient.deleteCustomPlaybook(id);
      setData(res.overview);
      setBanner({ tone: 'ok', text: res.message });
      if (onUpdated) await onUpdated();
    } catch (err) {
      setBanner({ tone: 'warn', text: err instanceof Error ? err.message : 'Không thể xóa luồng tùy chỉnh.' });
    } finally {
      setBusyKey('');
    }
  }

  const playbooks = (data?.playbooks || []).filter((p) => selectedDept === 'all' || p.department === selectedDept);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Luồng đang hoạt động" value={`${data?.summary.activePlaybooks ?? 0} / ${data?.summary.totalPlaybooks ?? 12}`} subtext={`Phủ đủ ${data?.summary.departmentsCovered ?? 6} phòng ban · ${data?.summary.customPlaybooks ?? 0} No-Code`} icon={<Workflow className="h-4 w-4 text-indigo-400" />} accent="indigo" />
        <KpiCard label="Tổng lượt tự động chạy" value={data?.summary.totalRuns ?? 0} subtext="Ghi đủ 6 file Audit Log từng phiên" icon={<CheckCircle2 className="h-4 w-4 text-emerald-400" />} accent="emerald" />
        <KpiCard label="Luồng MẬT Air-Gapped" value={data?.summary.secretAirGappedCount ?? 3} subtext="Khóa RBAC MAT-KT-99 · 100% xử lý LAN" icon={<Lock className="h-4 w-4 text-amber-400" />} accent="amber" />
        <KpiCard label="Cổng Event Bus & Webhook" value="Sẵn sàng" subtext="Endpoint: /webhooks/:source" icon={<Zap className="h-4 w-4 text-emerald-400" />} accent="default" />
      </div>

      <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-indigo-300">Kích hoạt liên phòng ban theo sự kiện (Event Bus)</h3>
            <p className="mt-0.5 text-xs text-slate-400">Bấm chọn 1 sự kiện nghiệp vụ để xem các Playbook đang BẬT của nhiều phòng ban tự động chạy đồng loạt:</p>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setBuilderOpen(true)} className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-500">
              <Plus className="h-3.5 w-3.5" /> Tạo Luồng No-Code
            </button>
            <button type="button" onClick={() => void loadOverview()} className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-800">
              <RefreshCw className="h-3.5 w-3.5" /> Làm mới
            </button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          {SAMPLE_EVENTS.map((ev) => (
            <button
              key={ev.topic}
              type="button"
              disabled={busyKey === `event:${ev.topic}`}
              onClick={() => void handleEmitEvent(ev.topic)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-indigo-500 hover:text-indigo-300 disabled:opacity-50"
            >
              <Zap className="h-3.5 w-3.5 text-amber-400" />
              {busyKey === `event:${ev.topic}` ? 'Đang kích hoạt...' : ev.label}
            </button>
          ))}
        </div>
      </div>

      {banner && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-medium ${
            banner.tone === 'ok'
              ? 'border-emerald-500/40 bg-emerald-950/35 text-emerald-200'
              : 'border-amber-500/40 bg-amber-950/35 text-amber-200'
          }`}
        >
          {banner.tone === 'ok' ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <ShieldAlert className="h-4 w-4 shrink-0" />}
          {banner.text}
        </div>
      )}

      {/* Kết quả lần chạy vừa xong */}
      {lastRun && (
        <div className="rounded-2xl border border-indigo-500/35 bg-indigo-950/25 p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-indigo-200">
              Kết quả chạy [{lastRun.playbookCode}] · Engine: {lastRun.aiEngine}
            </span>
            <span className="text-slate-400">
              {lastRun.durationMs}ms · Trạng thái: {lastRun.status}
            </span>
          </div>
          <p className="mt-2 font-medium text-slate-100">{lastRun.summary}</p>
          {Array.isArray(lastRun.output?.actions) && lastRun.output.actions.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-300">
              {lastRun.output.actions.map((act, idx) => (
                <li key={idx}>{act}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Bộ lọc theo 6 Phòng ban */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setSelectedDept('all')}
          className={`rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition ${
            selectedDept === 'all'
              ? 'border-indigo-500 bg-indigo-600 text-white'
              : 'border-slate-800 bg-slate-900/75 text-slate-300 hover:border-slate-700'
          }`}
        >
          Tất cả ({data?.playbooks.length ?? 12})
        </button>
        {(data?.departments || []).map((d) => (
          <button
            key={d.id}
            type="button"
            onClick={() => setSelectedDept(d.id)}
            className={`rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition ${
              selectedDept === d.id
                ? 'border-indigo-500 bg-indigo-600 text-white'
                : 'border-slate-800 bg-slate-900/75 text-slate-300 hover:border-slate-700'
            }`}
          >
            {d.shortLabel} ({d.activePlaybooks}/{d.totalPlaybooks})
          </button>
        ))}
      </div>

      {/* Lưới 12 Playbooks sạch, thoáng */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {playbooks.map((pb) => (
          <div
            key={pb.id}
            className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/75 p-4"
          >
            <div>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-md bg-indigo-950/50 px-2 py-0.5 font-mono text-[11px] font-bold text-indigo-300">
                      {pb.code}
                    </span>
                    <span className="text-[11px] font-semibold text-slate-400">{pb.departmentLabel}</span>
                    {pb.isCustom && (
                      <span className="rounded-md bg-emerald-950/50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                        No-Code
                      </span>
                    )}
                    {pb.securityLevel === 'SECRET' && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-amber-950/50 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                        <Lock className="h-2.5 w-2.5" /> MẬT Air-Gap
                      </span>
                    )}
                  </div>
                  <h4 className="mt-1.5 text-sm font-bold text-white">{pb.name}</h4>
                </div>

                <button
                  type="button"
                  disabled={busyKey === `toggle:${pb.id}`}
                  onClick={() => void handleToggle(pb.id, pb.enabled)}
                  className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold transition ${
                    pb.enabled ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {pb.enabled ? 'BẬT' : 'TẮT'}
                </button>
              </div>

              <p className="mt-2 text-xs leading-relaxed text-slate-400">{pb.description}</p>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-3 text-[11px]">
              <span className="inline-flex items-center gap-1.5 text-slate-400">
                <Clock className="h-3.5 w-3.5 text-slate-500" />
                {pb.triggerSpec}
              </span>
              <div className="flex items-center gap-1.5">
                {pb.isCustom && (
                  <button
                    type="button"
                    disabled={busyKey === `del:${pb.id}`}
                    onClick={() => void handleDeleteCustom(pb.id, pb.name)}
                    aria-label={`Xóa ${pb.name}`}
                    className="rounded-lg border border-rose-500/40 p-1.5 text-rose-300 hover:bg-rose-950/50"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
                <button
                  type="button"
                  disabled={busyKey === `run:${pb.id}`}
                  onClick={() => void handleRun(pb.id)}
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                >
                  <Play className="h-3 w-3" />
                  {busyKey === `run:${pb.id}` ? 'Đang chạy...' : 'Chạy ngay'}
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      <CustomPlaybookModal
        isOpen={builderOpen}
        onClose={() => setBuilderOpen(false)}
        builderMeta={data?.builderMeta}
        onCreated={async (nextOverview, msg) => {
          setData(nextOverview);
          setBanner({ tone: 'ok', text: msg });
          if (onUpdated) await onUpdated();
        }}
      />
    </div>
  );
}
