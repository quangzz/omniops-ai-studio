import { useEffect, useState } from 'react';
import { Building2, Check, Layers, Rocket, ShieldCheck, X } from 'lucide-react';
import type { SaasIndustryTemplate, SaasPlan, SaasPlanId } from '../../../types/studio';
import { apiClient, formatVnd } from '../../../utils/api-client';

interface TenantOnboardingModalProps {
  isOpen: boolean;
  onClose: () => void;
  plans: SaasPlan[];
  templates: SaasIndustryTemplate[];
  onCreated: (tenantId: string, message: string) => Promise<void>;
}

const BRAND_COLORS = ['#4f46e5', '#0d9488', '#7c3aed', '#d97706', '#e11d48', '#0284c7'];

/** Trình hướng dẫn Onboarding Doanh nghiệp mới 3 bước (Gói 1 — Multi-Tenant SaaS) */
export function TenantOnboardingModal({ isOpen, onClose, plans, templates, onCreated }: TenantOnboardingModalProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [customDomain, setCustomDomain] = useState('');
  const [brandColor, setBrandColor] = useState('#4f46e5');
  const [industry, setIndustry] = useState('b2b_distribution');
  const [planId, setPlanId] = useState<SaasPlanId>('pro');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminName, setAdminName] = useState('');
  const [adminPassword, setAdminPassword] = useState('Admin@2026');
  const [saving, setSaving] = useState(false);
  const [errMsg, setErrMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setStep(1);
    setErrMsg('');
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  async function handleSubmit() {
    if (name.trim().length < 2) {
      setErrMsg('Vui lòng nhập tên doanh nghiệp tối thiểu 2 ký tự.');
      setStep(1);
      return;
    }
    setSaving(true);
    setErrMsg('');
    try {
      const res = await apiClient.onboardSaasTenant({
        name: name.trim(),
        slug: slug.trim() || undefined,
        customDomain: customDomain.trim() || undefined,
        brandColor,
        industry,
        planId,
        adminEmail: adminEmail.trim() || undefined,
        adminName: adminName.trim() || undefined,
        adminPassword: adminPassword.trim() || undefined,
      });
      await onCreated(res.tenant.id, res.message);
      setName('');
      setSlug('');
      setCustomDomain('');
      setAdminEmail('');
      setAdminName('');
      onClose();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Không thể khởi tạo doanh nghiệp mới.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs">
      <div className="omni-content-surface w-full max-w-xl rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-950/50 text-indigo-300">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">Khởi tạo Doanh nghiệp Mới (Onboarding 3 bước)</h3>
              <p className="text-xs text-slate-400">Tách biệt hoàn toàn Không gian, Gói cước, Quota &amp; Tài khoản Admin riêng</p>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Đóng" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Thanh tiến độ 3 bước */}
        <div className="mb-5 grid grid-cols-3 gap-2 text-xs">
          {[
            { n: 1 as const, label: '1. Thương hiệu', icon: Building2 },
            { n: 2 as const, label: '2. Ngành mẫu', icon: Layers },
            { n: 3 as const, label: '3. Gói & Admin', icon: ShieldCheck },
          ].map(({ n, label, icon: Icon }) => (
            <button
              key={n}
              type="button"
              onClick={() => setStep(n)}
              className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 font-semibold transition ${
                step === n
                  ? 'border-indigo-600 bg-indigo-600 text-white'
                  : step > n
                    ? 'border-emerald-500/40 bg-emerald-950/35 text-emerald-300'
                    : 'border-slate-800 bg-slate-950 text-slate-400'
              }`}
            >
              {step > n ? <Check className="h-3.5 w-3.5" /> : <Icon className="h-3.5 w-3.5" />}
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* Bước 1: Thông tin thương hiệu & Domain */}
        {step === 1 && (
          <div className="space-y-3 text-xs">
            <div>
              <label className="mb-1 block font-semibold text-slate-300">Tên doanh nghiệp / Công ty khách hàng *</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="VD: Công ty TNHH Thương mại An Thịnh"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-white outline-none focus:border-indigo-500"
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-semibold text-slate-300">Mã định danh (Slug — tự tạo nếu để trống)</label>
                <input
                  type="text"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  placeholder="vd: an-thinh-group"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 font-mono text-white outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-300">Tên miền riêng (tùy chọn)</label>
                <input
                  type="text"
                  value={customDomain}
                  onChange={(e) => setCustomDomain(e.target.value)}
                  placeholder="erp.anthinh.vn"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 font-mono text-white outline-none focus:border-indigo-500"
                />
              </div>
            </div>
            <div>
              <label className="mb-1.5 block font-semibold text-slate-300">Màu nhận diện không gian</label>
              <div className="flex flex-wrap gap-2">
                {BRAND_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setBrandColor(hex)}
                    style={{ backgroundColor: hex }}
                    aria-label={`Chọn màu ${hex}`}
                    className={`h-7 w-7 rounded-full border-2 transition ${brandColor === hex ? 'scale-110 border-white ring-2 ring-indigo-500' : 'border-transparent opacity-80'}`}
                  />
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Bước 2: Chọn ngành mẫu để tự khởi tạo Playbook phù hợp */}
        {step === 2 && (
          <div className="grid grid-cols-1 gap-2 text-xs">
            {templates.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => {
                  setIndustry(tpl.id);
                  setBrandColor(tpl.defaultColor);
                }}
                className={`rounded-xl border p-3 text-left transition ${
                  industry === tpl.id
                    ? 'border-indigo-500 bg-indigo-950/35'
                    : 'border-slate-800 bg-slate-950 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-white">{tpl.label}</span>
                  <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-indigo-300">
                    {tpl.starterPlaybooksCount > 0 ? `+${tpl.starterPlaybooksCount} Playbook mẫu` : 'Trống sạch'}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-slate-400">{tpl.summary}</p>
              </button>
            ))}
          </div>
        )}

        {/* Bước 3: Chọn gói cước & tài khoản Admin khởi tạo */}
        {step === 3 && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {plans.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPlanId(p.id)}
                  className={`rounded-xl border p-3 text-left transition ${
                    planId === p.id ? 'border-indigo-500 bg-indigo-950/35' : 'border-slate-800 bg-slate-950'
                  }`}
                >
                  <div className="font-bold text-white">{p.name}</div>
                  <div className="mt-0.5 font-mono text-[11px] font-bold text-indigo-300">{formatVnd(p.monthlyPriceVnd)}/th</div>
                  <div className="mt-1 text-[10px] text-slate-400">
                    {p.quotas.maxUsers} users · {p.quotas.maxAiRunsPerMonth} AI/th
                  </div>
                </button>
              ))}
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-2.5">
              <div className="font-semibold text-slate-200">Tạo luôn tài khoản Admin riêng cho doanh nghiệp này (tùy chọn)</div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  type="email"
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  placeholder="admin@doanhnghiep.vn"
                  className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-white outline-none focus:border-indigo-500"
                />
                <input
                  type="text"
                  value={adminName}
                  onChange={(e) => setAdminName(e.target.value)}
                  placeholder="Họ tên Quản trị viên"
                  className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-white outline-none focus:border-indigo-500"
                />
              </div>
              <input
                type="password"
                value={adminPassword}
                onChange={(e) => setAdminPassword(e.target.value)}
                placeholder="Mật khẩu khởi tạo (>= 6 ký tự)"
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-white outline-none focus:border-indigo-500"
              />
            </div>
          </div>
        )}

        {errMsg && (
          <div className="mt-3 rounded-xl border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">{errMsg}</div>
        )}

        <div className="mt-5 flex items-center justify-between gap-2 border-t border-slate-800 pt-4">
          <button
            type="button"
            onClick={() => (step > 1 ? setStep((s) => (s - 1) as 1 | 2 | 3) : onClose())}
            className="rounded-xl border border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800"
          >
            {step > 1 ? 'Quay lại' : 'Hủy'}
          </button>

          {step < 3 ? (
            <button
              type="button"
              onClick={() => setStep((s) => (s + 1) as 1 | 2 | 3)}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-500"
            >
              Tiếp tục →
            </button>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSubmit()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              <Rocket className="h-3.5 w-3.5" />
              {saving ? 'Đang khởi tạo...' : 'Khởi tạo Doanh nghiệp'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
