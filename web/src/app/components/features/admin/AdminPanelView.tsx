import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  ClipboardList,
  LogOut,
  Settings,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import type {
  AdminConfigResponse,
  AdminScenarioItem,
  AdminSystemSettings,
  AuthUser,
  DatasetSummaryResponse,
  DepartmentTask,
  KnowledgeDoc,
} from '../../../types/studio';
import { apiClient, clearAdminSession, hasAdminSession } from '../../../utils/api-client';
import { Badge } from '../../ui/Badge';
import { AdminScenariosEditor } from './AdminScenariosEditor';
import { AdminKnowledgeEditor } from './AdminKnowledgeEditor';
import { AdminSettingsEditor, AdminTasksEditor } from './AdminSettingsTasksEditor';
import { AdminUsersEditor } from './AdminUsersEditor';
import { AdminUnlockCard } from './AdminUnlockCard';
import { SaasControlPlaneView } from '../saas/SaasControlPlaneView';

interface AdminPanelViewProps {
  config: AdminConfigResponse | null;
  dataset: DatasetSummaryResponse | null;
  authUser: AuthUser | null;
  onAuthenticated: (user: AuthUser) => void;
  onExitAdmin: () => void;
  onConfigSaved: () => Promise<void>;
}

type AdminTab = 'saas' | 'users' | 'scenarios' | 'kb' | 'settings' | 'tasks';

/** Trang quản trị độc lập /admin: quản lý Đa tài khoản SSO, Kịch bản, Hybrid RAG, Prompt & Đầu việc */
export function AdminPanelView({
  config,
  dataset,
  authUser,
  onAuthenticated,
  onExitAdmin,
  onConfigSaved,
}: AdminPanelViewProps) {
  const [unlocked, setUnlocked] = useState(() => hasAdminSession() || Boolean(authUser?.isAdmin));
  const [activeSubTab, setActiveSubTab] = useState<AdminTab>('saas');
  const [scenarios, setScenarios] = useState<AdminScenarioItem[]>(config?.scenarios || []);
  const [settings, setSettings] = useState<AdminSystemSettings>(
    config?.settings || {
      studioTitle: 'OmniOps AI Studio',
      studioSubtitle: 'Multi-Agent & Growth Engine v3.0',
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
    if (authUser?.isAdmin) setUnlocked(true);
  }, [authUser]);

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

  async function runSave(action: () => Promise<{ message?: string }>) {
    setSaving(true);
    setNotice(null);
    try {
      const res = await action();
      await onConfigSaved();
      setNotice({ tone: 'ok', text: res.message || 'Đã lưu thay đổi hệ thống thành công!' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể lưu cấu hình.';
      if (!hasAdminSession() && !authUser?.isAdmin) setUnlocked(false);
      setNotice({ tone: 'err', text: msg });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="omni-content-surface min-h-screen bg-[#090e1a] text-slate-100">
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
                <Badge tone={unlocked ? (authUser?.isSuperAdmin ? 'warning' : 'success') : 'warning'}>
                  {unlocked
                    ? authUser?.isAdmin
                      ? `${authUser.isSuperAdmin ? 'SuperAdmin' : 'Admin'}: ${authUser.email}`
                      : 'Admin Unlocked'
                    : 'Đang khóa'}
                </Badge>
              </div>
              <p className="text-xs text-slate-400">
                Quản trị Đa tài khoản SSO, Kịch bản Demo, Kho Tri thức Hybrid Vector RAG, Prompt & Đầu việc — lưu ACID trên SQLite WAL.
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
          <AdminUnlockCard
            onAuthenticated={onAuthenticated}
            onUnlocked={(msg) => {
              setUnlocked(true);
              setNotice({ tone: 'ok', text: msg });
            }}
            onError={(msg) => setNotice({ tone: 'err', text: msg })}
          />
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ['saas', 'SaaS Multi-Tenant & Gói cước', Building2],
                  ['users', 'Tài khoản & SSO', Users],
                  ['scenarios', 'Kịch bản Demo 1-Click', Sparkles],
                  ['kb', 'Kho Tri thức & Vector RAG', ShieldCheck],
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
                      ? 'border-indigo-600 bg-indigo-600 text-white shadow-sm'
                      : 'border-slate-800 bg-slate-900/75 text-slate-400 hover:border-slate-700 hover:text-slate-100'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {label}
                </button>
              ))}
            </div>

            {activeSubTab === 'saas' && <SaasControlPlaneView onTenantSwitched={onConfigSaved} />}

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

            {activeSubTab === 'users' && <AdminUsersEditor onNotice={setNotice} />}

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
