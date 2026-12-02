import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  KeyRound,
  Lock,
  LogOut,
  Settings,
  ShieldCheck,
  Sliders,
  Sparkles,
} from 'lucide-react';
import type {
  AdminConfigResponse,
  AdminScenarioItem,
  AdminSystemSettings,
  DatasetSummaryResponse,
  DepartmentTask,
  KnowledgeDoc,
} from '../../../types/studio';
import { apiClient, clearAdminSession, hasAdminSession } from '../../../utils/api-client';
import { Badge } from '../../ui/Badge';
import { AdminScenariosEditor } from './AdminScenariosEditor';
import { AdminKnowledgeEditor } from './AdminKnowledgeEditor';
import { AdminSettingsEditor, AdminTasksEditor } from './AdminSettingsTasksEditor';

interface AdminPanelViewProps {
  config: AdminConfigResponse | null;
  dataset: DatasetSummaryResponse | null;
  onExitAdmin: () => void;
  onConfigSaved: () => Promise<void>;
}

type AdminTab = 'scenarios' | 'kb' | 'settings' | 'tasks';

/** Trang quản trị độc lập /admin cho phép chỉnh sửa kịch bản, RBAC, prompt và đầu việc theo thời gian thực */
export function AdminPanelView({ config, dataset, onExitAdmin, onConfigSaved }: AdminPanelViewProps) {
  const [unlocked, setUnlocked] = useState(() => hasAdminSession());
  const [pinInput, setPinInput] = useState('');
  const [activeSubTab, setActiveSubTab] = useState<AdminTab>('scenarios');
  const [scenarios, setScenarios] = useState<AdminScenarioItem[]>(config?.scenarios || []);
  const [settings, setSettings] = useState<AdminSystemSettings>(
    config?.settings || {
      studioTitle: 'OmniOps AI Studio',
      studioSubtitle: 'Multi-Agent & Growth Engine',
      defaultExecutionMode: 'fast',
      n8nTimeoutSec: 90,
      customSystemDirectives: '',
    }
  );
  const [kbDocs, setKbDocs] = useState<KnowledgeDoc[]>(dataset?.knowledgeBase || []);
  const [tasks, setTasks] = useState<DepartmentTask[]>(dataset?.tasks || []);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (config) {
      setScenarios(config.scenarios);
      setSettings(config.settings);
    }
  }, [config]);

  useEffect(() => {
    if (dataset) {
      setKbDocs(dataset.knowledgeBase || []);
      setTasks(dataset.tasks || []);
    }
  }, [dataset]);

  async function handleUnlock(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    setSaving(true);
    try {
      const res = await apiClient.unlockAdmin(pinInput);
      setUnlocked(true);
      setPinInput('');
      setNotice({ tone: 'ok', text: res.message });
    } catch (err) {
      setNotice({ tone: 'err', text: err instanceof Error ? err.message : 'Mã PIN không đúng.' });
    } finally {
      setSaving(false);
    }
  }

  async function runSave(action: () => Promise<{ message?: string }>) {
    setSaving(true);
    setNotice(null);
    try {
      const res = await action();
      await onConfigSaved();
      setNotice({ tone: 'ok', text: res.message || 'Đã lưu thay đổi hệ thống thành công!' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể lưu cấu hình.';
      if (!hasAdminSession()) setUnlocked(false);
      setNotice({ tone: 'err', text: msg });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#090e1a] text-slate-100">
      <header className="sticky top-0 z-20 border-b border-slate-800 bg-slate-950/95 px-5 py-4 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onExitAdmin}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:border-indigo-500 hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Quay lại Studio
            </button>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-extrabold text-white">Bảng Điều Chỉnh Hệ Thống (/admin)</h1>
                <Badge tone={unlocked ? 'success' : 'warning'}>
                  {unlocked ? 'HMAC Admin Unlocked' : 'Đang khóa'}
                </Badge>
              </div>
              <p className="text-xs text-slate-400">
                Chỉnh sửa trực tiếp kịch bản Demo, Kho Tri thức RBAC, Prompt điều hành & Đầu việc — lưu thật vào Backend local.
              </p>
            </div>
          </div>

          {unlocked && (
            <button
              type="button"
              onClick={() => {
                clearAdminSession();
                setUnlocked(false);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 px-3 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800"
            >
              <LogOut className="h-3.5 w-3.5" />
              Khóa phiên Admin
            </button>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-5 p-5">
        {notice && (
          <div
            className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-medium ${
              notice.tone === 'ok'
                ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-200'
                : 'border-rose-500/40 bg-rose-950/40 text-rose-200'
            }`}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {notice.text}
          </div>
        )}

        {!unlocked ? (
          <section className="mx-auto mt-10 max-w-md rounded-2xl border border-slate-800 bg-slate-900/90 p-6 shadow-2xl">
            <div className="mb-4 flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-500/20 text-indigo-300">
                <Lock className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-white">Xác thực Quyền Quản Trị</h2>
                <p className="text-xs text-slate-400">Bảo vệ cấu hình hệ thống công khai bằng mã PIN ký HMAC-SHA256</p>
              </div>
            </div>

            <form onSubmit={handleUnlock} className="space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-300">Nhập mã Admin PIN</label>
                <input
                  type="password"
                  required
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  placeholder="Nhập mã PIN quản trị..."
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 font-mono text-sm text-white outline-none focus:border-indigo-500"
                />
                <p className="mt-1.5 text-[11px] text-slate-400">
                  Mặc định cho buổi demo: <code className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-indigo-300">apero2026</code> (có thể đổi bằng biến <code className="font-mono">ADMIN_PIN</code> trong server/.env).
                </p>
              </div>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-indigo-500 disabled:opacity-50"
              >
                <KeyRound className="h-4 w-4" />
                {saving ? 'Đang xác thực...' : 'Mở khóa Bảng Điều Chỉnh /admin'}
              </button>
            </form>
          </section>
        ) : (
          <>
            {/* 4 Tab quản trị */}
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ['scenarios', 'Kịch bản Demo 1-Click', Sparkles],
                  ['kb', 'Kho Tri thức & RBAC', ShieldCheck],
                  ['settings', 'Cấu hình & Prompt', Settings],
                  ['tasks', 'Đầu việc 5 Phòng', ClipboardList],
                ] as const
              ).map(([id, label, Icon]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveSubTab(id)}
                  className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-bold transition ${
                    activeSubTab === id
                      ? 'border-indigo-500 bg-indigo-600/25 text-white'
                      : 'border-slate-800 bg-slate-900/75 text-slate-400 hover:border-slate-700 hover:text-slate-100'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {label}
                </button>
              ))}
            </div>

            {activeSubTab === 'scenarios' && (
              <AdminScenariosEditor
                scenarios={scenarios}
                onChange={setScenarios}
                saving={saving}
                onSave={() => runSave(() => apiClient.saveAdminScenarios(scenarios))}
              />
            )}

            {activeSubTab === 'kb' && (
              <AdminKnowledgeEditor
                docs={kbDocs}
                onChange={setKbDocs}
                saving={saving}
                onSave={() => runSave(() => apiClient.saveAdminKnowledgeBase(kbDocs))}
              />
            )}

            {activeSubTab === 'settings' && (
              <AdminSettingsEditor
                settings={settings}
                onChange={setSettings}
                saving={saving}
                onSave={() => runSave(() => apiClient.saveAdminSettings(settings))}
                onResetAll={() => runSave(() => apiClient.resetAdminConfig())}
              />
            )}

            {activeSubTab === 'tasks' && (
              <AdminTasksEditor
                tasks={tasks}
                onChange={setTasks}
                saving={saving}
                onSave={() => runSave(() => apiClient.saveAdminTasks(tasks))}
              />
            )}
          </>
        )}
      </main>
    </div>
  );
}
