import { Plus, RotateCcw, Save, Trash2 } from 'lucide-react';
import type { AdminSystemSettings, DepartmentTask, ExecutionMode } from '../../../types/studio';

interface AdminSettingsEditorProps {
  settings: AdminSystemSettings;
  onChange: (next: AdminSystemSettings) => void;
  onSave: () => Promise<void>;
  onResetAll: () => Promise<void>;
  saving: boolean;
}

/** Cấu hình tiêu đề Studio, chế độ tốc độ mặc định, timeout và chỉ thị điều hành cho Manager_Agent */
export function AdminSettingsEditor({ settings, onChange, onSave, onResetAll, saving }: AdminSettingsEditorProps) {
  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-white">Cấu hình Hệ thống & Chỉ thị Điều hành Manager_Agent</h3>
          <p className="text-xs text-slate-400">
            Tùy chỉnh tên thương hiệu Studio (VD: OmniOps SaaS Enterprise / Workspace doanh nghiệp của bạn) và chỉ thị chỉ đạo trực tiếp n8n.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={() => void onResetAll()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-950/30 px-3.5 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-900/40 disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Khôi phục mặc định
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void onSave()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Đang lưu...' : 'Lưu Cấu hình'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-300">Tên hiển thị Studio</label>
          <input
            type="text"
            value={settings.studioTitle}
            onChange={(e) => onChange({ ...settings, studioTitle: e.target.value })}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-indigo-500"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-300">Dòng mô tả ngắn (Subtitle)</label>
          <input
            type="text"
            value={settings.studioSubtitle}
            onChange={(e) => onChange({ ...settings, studioSubtitle: e.target.value })}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-indigo-500"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-300">Chế độ tốc độ mặc định</label>
          <select
            value={settings.defaultExecutionMode}
            onChange={(e) => onChange({ ...settings, defaultExecutionMode: e.target.value as ExecutionMode })}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-indigo-500"
          >
            <option value="fast">Nhanh (~10–14s · FAST_DIRECT)</option>
            <option value="strict">Kiểm duyệt Chéo 4-Agent (STRICT_4_AGENT)</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-300">Ngưỡng Timeout kích hoạt Fallback (giây)</label>
          <input
            type="number"
            min={20}
            max={180}
            value={settings.n8nTimeoutSec}
            onChange={(e) => onChange({ ...settings, n8nTimeoutSec: Number(e.target.value || 90) })}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 font-mono text-sm text-white outline-none focus:border-indigo-500"
          />
        </div>
      </div>

      <div className="mt-4">
        <label className="mb-1 block text-xs font-semibold text-slate-300">
          Chỉ thị điều hành bổ sung gửi trực tiếp cho Manager_Agent trên n8n
        </label>
        <textarea
          rows={3}
          value={settings.customSystemDirectives}
          onChange={(e) => onChange({ ...settings, customSystemDirectives: e.target.value })}
          placeholder="VD: Luôn kết thúc báo cáo bằng 3 gạch đầu dòng ưu tiên hành động trong 24h tới..."
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-xs leading-relaxed text-white outline-none focus:border-indigo-500"
        />
      </div>
    </section>
  );
}

interface AdminTasksEditorProps {
  tasks: DepartmentTask[];
  onChange: (next: DepartmentTask[]) => void;
  onSave: () => Promise<void>;
  saving: boolean;
}

/** Bảng quản trị trực tiếp danh sách đầu việc 5 phòng ban */
export function AdminTasksEditor({ tasks, onChange, onSave, saving }: AdminTasksEditorProps) {
  function handleUpdate(index: number, patch: Partial<DepartmentTask>) {
    onChange(tasks.map((t, i) => (i === index ? { ...t, ...patch } : t)));
  }

  function handleAddTask() {
    onChange([
      ...tasks,
      {
        task_id: `TSK-${String(tasks.length + 1).padStart(3, '0')}`,
        phong_ban: 'Product',
        nguoi_phu_trach: 'Phạm Phúc Quang',
        ten_viec: 'Đầu việc mới thêm từ bảng /admin',
        han_chot: new Date().toISOString().slice(0, 10),
        trang_thai: 'CHUA_LAM',
        tinh_trang_han: 'ĐẾN HẠN HÔM NAY',
        can_nhac: true,
      },
    ]);
  }

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-white">Quản trị Đầu việc Các Phòng ban ({tasks.length})</h3>
          <p className="text-xs text-slate-400">Thêm, cập nhật hạn chót hoặc đánh dấu hoàn thành để kiểm thử Data_Ops_Agent trực tiếp.</p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={handleAddTask}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700"
          >
            <Plus className="h-3.5 w-3.5" />
            Thêm đầu việc
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void onSave()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Đang lưu...' : 'Lưu Đầu việc'}
          </button>
        </div>
      </div>

      <div className="space-y-2.5">
        {tasks.map((t, idx) => (
          <div key={`${t.task_id}-${idx}`} className="grid grid-cols-1 gap-2 rounded-xl border border-slate-800 bg-slate-950/75 p-3 md:grid-cols-12">
            <input
              type="text"
              value={t.task_id}
              onChange={(e) => handleUpdate(idx, { task_id: e.target.value })}
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-white md:col-span-2"
            />
            <input
              type="text"
              value={t.phong_ban}
              onChange={(e) => handleUpdate(idx, { phong_ban: e.target.value })}
              placeholder="Phòng ban"
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white md:col-span-2"
            />
            <input
              type="text"
              value={t.nguoi_phu_trach}
              onChange={(e) => handleUpdate(idx, { nguoi_phu_trach: e.target.value })}
              placeholder="Phụ trách"
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white md:col-span-2"
            />
            <input
              type="text"
              value={t.ten_viec}
              onChange={(e) => handleUpdate(idx, { ten_viec: e.target.value })}
              placeholder="Nội dung việc"
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white md:col-span-3"
            />
            <input
              type="date"
              value={t.han_chot}
              onChange={(e) => handleUpdate(idx, { han_chot: e.target.value })}
              className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-xs text-white md:col-span-1"
            />
            <div className="flex items-center gap-1.5 md:col-span-2">
              <select
                value={t.trang_thai}
                onChange={(e) => handleUpdate(idx, { trang_thai: e.target.value })}
                className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-white"
              >
                <option value="CHUA_LAM">Chưa làm</option>
                <option value="DANG_LAM">Đang làm</option>
                <option value="HOAN_THANH">Hoàn thành</option>
              </select>
              <button
                type="button"
                onClick={() => onChange(tasks.filter((_, i) => i !== idx))}
                aria-label="Xóa đầu việc"
                className="rounded-lg border border-rose-500/35 p-1.5 text-rose-300 hover:bg-rose-950/50"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
