import { useCallback, useEffect, useState } from 'react';
import { Building2, CheckCircle2, Crown, Globe, Plus, RefreshCw, Server, ShieldAlert, Trash2 } from 'lucide-react';
import type { SaasControlPlaneOverview, SaasPlanId, SaasTenant } from '../../../types/studio';
import { apiClient, formatVnd, setActiveTenantId } from '../../../utils/api-client';
import { KpiCard } from '../../ui/KpiCard';
import { TenantOnboardingModal } from './TenantOnboardingModal';

interface SaasControlPlaneViewProps {
  onTenantSwitched?: (tenantId: string) => Promise<void>;
}

const QUICK_FLAGS = ['erp_finance', 'custom_playbooks', 'amis_bridge', 'local_ai_lan', 'custom_domain'];

function pct(used: number, max: number): number {
  if (!max) return 0;
  return Math.min(100, Math.round((used / max) * 100));
}

/** Cổng SuperAdmin SaaS: Multi-Tenant, Gói cước, Quota, Feature Flags & Hạ tầng Thương mại (Gói 1 + 2 + 4) */
export function SaasControlPlaneView({ onTenantSwitched }: SaasControlPlaneViewProps) {
  const [data, setData] = useState<SaasControlPlaneOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [onboardOpen, setOnboardOpen] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.getSaasControlPlane();
      setData(res);
      setNotice((prev) => (prev?.tone === 'err' ? null : prev));
    } catch (err) {
      setNotice({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Chỉ SuperAdmin mới có quyền mở Cổng quản trị SaaS Multi-Tenant.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleUpdateTenant(tenantId: string, patch: Parameters<typeof apiClient.updateSaasTenant>[1]) {
    setBusyId(tenantId);
    try {
      const res = await apiClient.updateSaasTenant(tenantId, patch);
      setData(res.controlPlane);
      setNotice({ tone: 'ok', text: res.message });
    } catch (err) {
      setNotice({ tone: 'err', text: err instanceof Error ? err.message : 'Không cập nhật được doanh nghiệp.' });
    } finally {
      setBusyId('');
    }
  }

  async function handleDelete(t: SaasTenant) {
    if (!window.confirm(`Xóa hoàn toàn không gian "${t.name}" (${t.slug})?`)) return;
    setBusyId(t.id);
    try {
      const res = await apiClient.deleteSaasTenant(t.id);
      setData(res.controlPlane);
      setNotice({ tone: 'ok', text: res.message });
    } catch (err) {
      setNotice({ tone: 'err', text: err instanceof Error ? err.message : 'Không xóa được doanh nghiệp.' });
    } finally {
      setBusyId('');
    }
  }

  async function handleSwitch(tenantId: string) {
    setActiveTenantId(tenantId);
    if (onTenantSwitched) await onTenantSwitched(tenantId);
    await loadData();
    setNotice({ tone: 'ok', text: `Đã chuyển ngữ cảnh làm việc sang Tenant "${tenantId}".` });
  }

  return (
    <div className="space-y-5">
      {notice && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-medium ${
            notice.tone === 'ok'
              ? 'border-emerald-500/40 bg-emerald-950/35 text-emerald-200'
              : 'border-rose-500/40 bg-rose-950/35 text-rose-200'
          }`}
        >
          {notice.tone === 'ok' ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <ShieldAlert className="h-4 w-4 shrink-0" />}
          <span>{notice.text}</span>
        </div>
      )}

      {data && (
        <>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard label="Doanh thu định kỳ (MRR)" value={formatVnd(data.kpis.mrrVnd)} subtext={`ARR ước tính: ${formatVnd(data.kpis.arrVnd)}`} icon={<Crown className="h-4 w-4 text-amber-400" />} accent="amber" />
            <KpiCard label="Doanh nghiệp (Tenants)" value={`${data.kpis.activeTenants} / ${data.kpis.totalTenants} hoạt động`} subtext={`Tổng ${data.kpis.totalUsersAll} tài khoản đa doanh nghiệp`} icon={<Building2 className="h-4 w-4 text-indigo-400" />} accent="indigo" />
            <KpiCard label={`Tiêu thụ tháng ${data.kpis.monthKey}`} value={`${data.kpis.totalAiRunsMonth} AI · ${data.kpis.totalPlaybookRunsMonth} Flow`} subtext="Tự động cưỡng chế Quota theo gói" icon={<Server className="h-4 w-4 text-emerald-400" />} accent="emerald" />
            <KpiCard label="Hạ tầng thương mại (Gói 4)" value={data.infrastructure.mode === 'postgresql_production' ? 'PostgreSQL' : 'SQLite WAL'} subtext={`${data.infrastructure.totalEnterpriseTables} bảng · Domain: ${data.infrastructure.configuredDomain}`} icon={<Globe className="h-4 w-4 text-indigo-400" />} />
          </div>

          {/* 3 Gói cước thương mại */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {data.plans.map((p) => (
              <div key={p.id} className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-white">{p.name}</span>
                  <span className="font-mono font-bold text-indigo-300">{formatVnd(p.monthlyPriceVnd)}/th</span>
                </div>
                <p className="mt-1 text-[11px] text-slate-400">{p.tagline}</p>
                <div className="mt-2.5 flex flex-wrap gap-1.5 text-[10px] text-slate-300">
                  <span className="rounded bg-slate-800 px-2 py-0.5">{p.quotas.maxUsers} Users</span>
                  <span className="rounded bg-slate-800 px-2 py-0.5">{p.quotas.maxAiRunsPerMonth} AI/th</span>
                  <span className="rounded bg-slate-800 px-2 py-0.5">{p.quotas.maxPlaybookRunsPerMonth} Flows/th</span>
                  <span className="rounded bg-slate-800 px-2 py-0.5">{p.quotas.maxCustomPlaybooks} No-Code</span>
                </div>
              </div>
            ))}
          </div>

          {/* Quản trị danh sách Doanh nghiệp (Multi-Tenant) */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-white">Danh sách Doanh nghiệp Multi-Tenant ({data.tenants.length})</h3>
                <p className="text-xs text-slate-400">
                  Nâng/hạ gói cước, bật/tắt Feature Flags từng module, theo dõi Quota &amp; chuyển không gian làm việc.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void loadData()}
                  disabled={loading}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-800"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Tải lại
                </button>
                <button
                  type="button"
                  onClick={() => setOnboardOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-indigo-500"
                >
                  <Plus className="h-3.5 w-3.5" /> Tạo Doanh nghiệp (Onboarding)
                </button>
              </div>
            </div>

            <div className="space-y-3">
              {data.tenants.map((t) => {
                const isCurrent = data.activeTenant?.id === t.id;
                const isRoot = t.id === 'tenant_omniops_hq';
                return (
                  <div key={t.id} className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-xs">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <span className="h-3 w-3 rounded-full shrink-0" style={{ backgroundColor: t.brandColor }} />
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-white">{t.name}</span>
                            <span className="font-mono text-[10px] text-slate-400">@{t.slug}</span>
                            {isCurrent && (
                              <span className="rounded-md bg-emerald-950/50 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                                Đang chọn
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-400">
                            Ngành: {t.industryLabel} {t.customDomain ? `· Domain: ${t.customDomain}` : ''}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <select
                          aria-label={`Gói cước của ${t.name}`}
                          disabled={busyId === t.id}
                          value={t.planId}
                          onChange={(e) => void handleUpdateTenant(t.id, { planId: e.target.value as SaasPlanId })}
                          className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white"
                        >
                          {data.plans.map((p) => (
                            <option key={p.id} value={p.id}>{p.name}</option>
                          ))}
                        </select>

                        {!isRoot && (
                          <button
                            type="button"
                            disabled={busyId === t.id}
                            onClick={() => void handleUpdateTenant(t.id, { status: t.status === 'active' ? 'suspended' : 'active' })}
                            className={`rounded-lg border px-2.5 py-1 font-semibold ${
                              t.status === 'active'
                                ? 'border-emerald-500/40 bg-emerald-950/35 text-emerald-300'
                                : 'border-rose-500/40 bg-rose-950/35 text-rose-300'
                            }`}
                          >
                            {t.status === 'active' ? 'Hoạt động' : 'Tạm khóa'}
                          </button>
                        )}

                        {!isCurrent && (
                          <button
                            type="button"
                            onClick={() => void handleSwitch(t.id)}
                            className="rounded-lg bg-indigo-600 px-2.5 py-1 font-semibold text-white hover:bg-indigo-500"
                          >
                            Mở không gian
                          </button>
                        )}

                        {!isRoot && (
                          <button
                            type="button"
                            disabled={busyId === t.id}
                            onClick={() => void handleDelete(t)}
                            aria-label={`Xóa ${t.name}`}
                            className="rounded-lg border border-rose-500/40 p-1.5 text-rose-300 hover:bg-rose-950/50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Thanh tiến độ Quota tháng */}
                    <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      {[
                        ['Nhân sự', t.usage.usersCount, t.quotas.maxUsers],
                        ['Lượt AI / tháng', t.usage.aiRuns, t.quotas.maxAiRunsPerMonth],
                        ['Playbook / tháng', t.usage.playbookRuns, t.quotas.maxPlaybookRunsPerMonth],
                        ['Luồng No-Code', t.usage.customPlaybooksCount, t.quotas.maxCustomPlaybooks],
                      ].map(([label, used, max]) => (
                        <div key={String(label)} className="rounded-lg border border-slate-800 bg-slate-900/70 p-2">
                          <div className="flex justify-between text-[10px] text-slate-400">
                            <span>{label}</span>
                            <span className="font-mono font-bold text-slate-200">{used}/{max}</span>
                          </div>
                          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                            <div className="h-full rounded-full bg-indigo-500" style={{ width: `${pct(Number(used), Number(max))}%` }} />
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Feature Flags toggle nhanh */}
                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] font-semibold text-slate-400">Feature Flags:</span>
                      {QUICK_FLAGS.map((fk) => {
                        const enabled = Boolean(t.features[fk]);
                        return (
                          <button
                            key={fk}
                            type="button"
                            disabled={busyId === t.id}
                            onClick={() => void handleUpdateTenant(t.id, { featureOverrides: { [fk]: !enabled } })}
                            className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold transition ${
                              enabled
                                ? 'border-emerald-500/40 bg-emerald-950/35 text-emerald-300'
                                : 'border-slate-800 bg-slate-900 text-slate-500'
                            }`}
                          >
                            {enabled ? '✓ ' : '✕ '}
                            {fk}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <TenantOnboardingModal
            isOpen={onboardOpen}
            onClose={() => setOnboardOpen(false)}
            plans={data.plans}
            templates={data.industryTemplates}
            onCreated={async (newId, msg) => {
              setNotice({ tone: 'ok', text: msg });
              await handleSwitch(newId);
            }}
          />
        </>
      )}
    </div>
  );
}
