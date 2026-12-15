import { useEffect, useState, type FormEvent } from 'react';
import { Lock, Plus, Sparkles, Workflow, X } from 'lucide-react';
import type { AutomationOverview } from '../../types/studio';
import { apiClient } from '../../utils/api-client';

interface CustomPlaybookModalProps {
  isOpen: boolean;
  onClose: () => void;
  builderMeta?: AutomationOverview['builderMeta'];
  onCreated: (overview: AutomationOverview, message: string) => Promise<void>;
}

const DEPT_OPTIONS = [
  { id: 'sales', label: 'Kinh doanh & Báo giá' },
  { id: 'warehouse', label: 'Kho vận & Giao lắp' },
  { id: 'procurement', label: 'Mua hàng & Cung ứng' },
  { id: 'finance', label: 'Tài chính & Kế toán' },
  { id: 'marketing_cs', label: 'CSKH & Marketing' },
  { id: 'executive_hr', label: 'Ban Giám đốc & HCNS' },
];

const EVENT_TOPICS = [
  { id: 'quote.requested', label: 'quote.requested — Có yêu cầu báo giá mới' },
  { id: 'amis.stock.synced', label: 'amis.stock.synced — Kho vừa đồng bộ MISA AMIS' },
  { id: 'order.confirmed', label: 'order.confirmed — Đơn hàng B2B vừa xác nhận' },
  { id: 'order.delivered', label: 'order.delivered — Hoàn tất bàn giao & lắp đặt' },
  { id: 'ar.invoice.overdue', label: 'ar.invoice.overdue — Phát hiện công nợ quá hạn' },
];

const CHANNEL_OPTIONS = [
  { id: 'web_workspace', label: 'Web Workspace' },
  { id: 'lark_webhook', label: 'Lark Bot' },
  { id: 'zalo_oa_zns', label: 'Zalo OA/ZNS' },
  { id: 'telegram_bot', label: 'Telegram' },
  { id: 'msteams_office365', label: 'MS Teams' },
  { id: 'slack_webhook', label: 'Slack' },
];

/** Trình tạo Playbook Tự động hóa No-Code (Gói 3: Trigger -> Điều kiện -> Prompt AI + Biến động -> Kênh gửi) */
export function CustomPlaybookModal({ isOpen, onClose, builderMeta, onCreated }: CustomPlaybookModalProps) {
  const [name, setName] = useState('');
  const [department, setDepartment] = useState('sales');
  const [triggerType, setTriggerType] = useState<'EVENT' | 'SCHEDULE' | 'MANUAL'>('EVENT');
  const [eventTopic, setEventTopic] = useState('quote.requested');
  const [triggerSpec, setTriggerSpec] = useState('');
  const [condType, setCondType] = useState('always');
  const [thresholdVnd, setThresholdVnd] = useState(50000000);
  const [keyword, setKeyword] = useState('');
  const [securityLevel, setSecurityLevel] = useState<'INTERNAL' | 'SECRET'>('INTERNAL');
  const [channels, setChannels] = useState<string[]>(['web_workspace', 'lark_webhook']);
  const [promptTemplate, setPromptTemplate] = useState(
    'Báo cáo nhanh cho {{tenant_name}} ngày {{date_vn}}: Hiện có {{low_stock_count}} SKU sắp hết, {{error_orders}} đơn cần đối soát, doanh thu đã xuất {{revenue_vnd}}. Đề xuất 3 việc cần xử lý ngay.'
  );
  const [saving, setSaving] = useState(false);
  const [errMsg, setErrMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setErrMsg('');
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const variables = builderMeta?.variables || [
    { key: '{{tenant_name}}', label: 'Doanh nghiệp' },
    { key: '{{date_vn}}', label: 'Ngày VN' },
    { key: '{{low_stock_count}}', label: 'SKU sắp hết' },
    { key: '{{error_orders}}', label: 'Đơn lệch' },
    { key: '{{revenue_vnd}}', label: 'Doanh thu' },
  ];
  const conditionTypes = builderMeta?.conditionTypes || [
    { id: 'always', label: 'Luôn thực thi khi kích hoạt' },
    { id: 'low_stock_only', label: 'Chỉ chạy khi có SKU dưới định mức' },
    { id: 'error_orders_only', label: 'Chỉ chạy khi có đơn lệch đối soát' },
    { id: 'min_amount_vnd', label: 'Chỉ chạy khi giá trị >= ngưỡng VNĐ' },
    { id: 'keyword_contains', label: 'Chỉ chạy khi dữ liệu chứa từ khóa' },
  ];

  function toggleChannel(id: string) {
    setChannels((prev) => (prev.includes(id) ? (prev.length > 1 ? prev.filter((c) => c !== id) : prev) : [...prev, id]));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErrMsg('');
    try {
      const res = await apiClient.createCustomPlaybook({
        name: name.trim(),
        department,
        triggerType,
        eventTopic: triggerType === 'EVENT' ? eventTopic : '',
        triggerSpec: triggerSpec.trim() || undefined,
        securityLevel,
        channels,
        condition: {
          type: condType,
          ...(condType === 'min_amount_vnd' ? { thresholdVnd } : {}),
          ...(condType === 'keyword_contains' ? { keyword } : {}),
        },
        promptTemplate,
      });
      await onCreated(res.overview, res.message);
      setName('');
      onClose();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Không thể tạo Playbook No-Code.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs">
      <div className="omni-content-surface max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-950/50 text-indigo-300">
              <Workflow className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">Trình tạo Luồng Tự động No-Code</h3>
              <p className="text-xs text-slate-400">Trigger → Điều kiện lọc → Prompt AI chèn biến ERP sống → Kênh gửi</p>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Đóng" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800">
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
            <div className="sm:col-span-6">
              <label className="mb-1 block font-semibold text-slate-300">Tên Luồng Tự động *</label>
              <input type="text" required minLength={3} value={name} onChange={(e) => setName(e.target.value)} placeholder="VD: Cảnh báo đơn B2B trên 50 triệu về Lark BGĐ" className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white outline-none focus:border-indigo-500" />
            </div>
            <div className="sm:col-span-3">
              <label className="mb-1 block font-semibold text-slate-300">Phòng ban</label>
              <select value={department} onChange={(e) => setDepartment(e.target.value)} className="w-full rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-2 text-white">
                {DEPT_OPTIONS.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
              </select>
            </div>
            <div className="sm:col-span-3">
              <label className="mb-1 block font-semibold text-slate-300">Bảo mật AI</label>
              <select value={securityLevel} onChange={(e) => setSecurityLevel(e.target.value as 'INTERNAL' | 'SECRET')} className="w-full rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-2 text-white">
                <option value="INTERNAL">Nội bộ (Internal)</option>
                <option value="SECRET">MẬT (Air-Gap LAN)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 sm:grid-cols-2">
            <div className="space-y-2">
              <div className="font-bold text-indigo-300">1. Điểm kích hoạt (Trigger)</div>
              <select value={triggerType} onChange={(e) => setTriggerType(e.target.value as 'EVENT' | 'SCHEDULE' | 'MANUAL')} className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-white">
                <option value="EVENT">Theo sự kiện Event Bus</option>
                <option value="SCHEDULE">Theo lịch định kỳ (Cron)</option>
                <option value="MANUAL">Chạy thủ công 1-Click</option>
              </select>
              {triggerType === 'EVENT' ? (
                <select value={eventTopic} onChange={(e) => setEventTopic(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-white">
                  {EVENT_TOPICS.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                </select>
              ) : (
                <input type="text" value={triggerSpec} onChange={(e) => setTriggerSpec(e.target.value)} placeholder={triggerType === 'SCHEDULE' ? 'VD: 09:00 Thứ 2–Thứ 6 hàng tuần' : 'Chạy theo nhu cầu'} className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-white" />
              )}
            </div>

            <div className="space-y-2">
              <div className="font-bold text-emerald-300">2. Điều kiện lọc (Condition Rule)</div>
              <select value={condType} onChange={(e) => setCondType(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-white">
                {conditionTypes.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
              {condType === 'min_amount_vnd' && (
                <input type="number" min={0} step={1000000} value={thresholdVnd} onChange={(e) => setThresholdVnd(Number(e.target.value))} placeholder="Ngưỡng VNĐ (vd: 50000000)" className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-white" />
              )}
              {condType === 'keyword_contains' && (
                <input type="text" value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="Từ khóa cần khớp (vd: VIP, gấp)" className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-white" />
              )}
            </div>
          </div>

          {/* Prompt AI & Biến động */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="font-semibold text-slate-300">3. Mẫu Prompt AI &amp; Nội dung tự động (bấm chip để chèn biến ERP sống)</label>
              <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
            </div>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {variables.map((v) => (
                <button
                  key={v.key}
                  type="button"
                  onClick={() => setPromptTemplate((p) => `${p} ${v.key}`)}
                  className="rounded-md border border-indigo-500/35 bg-indigo-950/35 px-2 py-0.5 font-mono text-[10px] font-semibold text-indigo-300 hover:bg-indigo-600 hover:text-white"
                >
                  + {v.key}
                </button>
              ))}
            </div>
            <textarea
              rows={3}
              required
              value={promptTemplate}
              onChange={(e) => setPromptTemplate(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-white outline-none focus:border-indigo-500"
            />
          </div>

          {/* Kênh gửi thông báo */}
          <div>
            <label className="mb-1.5 block font-semibold text-slate-300">4. Kênh nhận kết quả tự động</label>
            <div className="flex flex-wrap gap-1.5">
              {CHANNEL_OPTIONS.map((ch) => {
                const active = channels.includes(ch.id);
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => toggleChannel(ch.id)}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                      active
                        ? 'border-indigo-600 bg-indigo-600 text-white'
                        : 'border-slate-700 bg-slate-950 text-slate-400 hover:border-slate-600'
                    }`}
                  >
                    {ch.label}
                  </button>
                );
              })}
            </div>
          </div>

          {securityLevel === 'SECRET' && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-950/35 px-3 py-2 text-[11px] text-amber-200">
              <Lock className="h-3.5 w-3.5 shrink-0" />
              Luồng MẬT sẽ khóa RBAC chỉ cho Ban Giám đốc / Kế toán và ép xử lý 100% trên Local AI LAN.
            </div>
          )}

          {errMsg && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">{errMsg}</div>
          )}

          <div className="flex justify-end gap-2 border-t border-slate-800 pt-3">
            <button type="button" onClick={onClose} className="rounded-xl border border-slate-700 px-4 py-2 font-semibold text-slate-300 hover:bg-slate-800">
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 font-bold text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              {saving ? 'Đang lưu...' : 'Lưu & Kích hoạt Playbook'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
