import { ArrowDown, ArrowUp, Plus, Save, Trash2 } from 'lucide-react';
import type { AdminScenarioItem, StudioMode, UserRole } from '../../../types/studio';
import { ROLE_OPTIONS } from '../../../utils/api-client';

interface AdminScenariosEditorProps {
  scenarios: AdminScenarioItem[];
  onChange: (next: AdminScenarioItem[]) => void;
  onSave: () => Promise<void>;
  saving: boolean;
}

/** Bảng thêm, sửa, xóa và sắp xếp các kịch bản Demo 1-Click hiển thị tại Trung tâm Multi-Agent */
export function AdminScenariosEditor({ scenarios, onChange, onSave, saving }: AdminScenariosEditorProps) {
  function handleUpdate(index: number, patch: Partial<AdminScenarioItem>) {
    onChange(scenarios.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }

  function handleMove(index: number, dir: -1 | 1) {
    const target = index + dir;
    if (target < 0 || target >= scenarios.length) return;
    const copy = [...scenarios];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    onChange(copy);
  }

  function handleAdd() {
    const nextNum = scenarios.length + 1;
    onChange([
      ...scenarios,
      {
        id: `custom-${Date.now()}`,
        title: `Kịch bản tùy chỉnh #${nextNum}`,
        tag: `Kịch bản #${nextNum} · Custom`,
        mode: 'ops',
        recommendedRole: 'bgd',
        prompt: 'Nhập câu lệnh giao việc cho Manager_Agent tại đây...',
      },
    ]);
  }

  function handleRemove(index: number) {
    if (scenarios.length <= 1) return;
    onChange(scenarios.filter((_, i) => i !== index));
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/75 p-4">
        <div>
          <h3 className="text-sm font-bold text-white">Danh sách Kịch bản Demo 1-Click ({scenarios.length})</h3>
          <p className="text-xs text-slate-400">
            Mọi chỉnh sửa tại đây sẽ cập nhật trực tiếp lên 4+ thẻ kịch bản ở màn hình Trung tâm Multi-Agent.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleAdd}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-700"
          >
            <Plus className="h-3.5 w-3.5" />
            Thêm kịch bản
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void onSave()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Đang lưu...' : 'Lưu Kịch bản'}
          </button>
        </div>
      </div>

      <div className="space-y-3">
        {scenarios.map((sc, idx) => (
          <div key={sc.id} className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <span className="rounded-lg bg-indigo-500/20 px-2.5 py-1 font-mono text-xs font-bold text-indigo-300">
                #{idx + 1} · {sc.id}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => handleMove(idx, -1)}
                  aria-label="Di chuyển lên"
                  className="rounded-lg border border-slate-700 p-1.5 text-slate-300 hover:bg-slate-800 disabled:opacity-35"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={idx === scenarios.length - 1}
                  onClick={() => handleMove(idx, 1)}
                  aria-label="Di chuyển xuống"
                  className="rounded-lg border border-slate-700 p-1.5 text-slate-300 hover:bg-slate-800 disabled:opacity-35"
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={scenarios.length <= 1}
                  onClick={() => handleRemove(idx)}
                  aria-label="Xóa kịch bản"
                  className="rounded-lg border border-rose-500/35 bg-rose-950/30 p-1.5 text-rose-300 hover:bg-rose-900/50 disabled:opacity-35"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-400">Tiêu đề thẻ kịch bản</label>
                <input
                  type="text"
                  value={sc.title}
                  onChange={(e) => handleUpdate(idx, { title: e.target.value })}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-400">Nhãn phân loại (Tag)</label>
                <input
                  type="text"
                  value={sc.tag}
                  onChange={(e) => handleUpdate(idx, { tag: e.target.value })}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-400">Chế độ xử lý (Mode)</label>
                <select
                  value={sc.mode}
                  onChange={(e) => handleUpdate(idx, { mode: e.target.value as StudioMode })}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-indigo-500"
                >
                  <option value="ops">ops — Vận hành & Đối soát TMĐT</option>
                  <option value="growth">growth — App Reviews & TikTok Ads AI</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-400">Vai trò RBAC tự động chọn</label>
                <select
                  value={sc.recommendedRole}
                  onChange={(e) => handleUpdate(idx, { recommendedRole: e.target.value as UserRole })}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-indigo-500"
                >
                  {ROLE_OPTIONS.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label} ({r.id})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-3">
              <label className="mb-1 block text-[11px] font-semibold text-slate-400">Nội dung lệnh Prompt gửi cho Manager_Agent</label>
              <textarea
                rows={2}
                value={sc.prompt}
                onChange={(e) => handleUpdate(idx, { prompt: e.target.value })}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs leading-relaxed text-white outline-none focus:border-indigo-500"
              />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
