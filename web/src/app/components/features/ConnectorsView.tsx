import { useEffect, useState } from 'react';
import { CheckCircle2, Plug, RefreshCw, Save, Settings2 } from 'lucide-react';
import type { ConnectorItem, ConnectorSyncLog } from '../../types/studio';
import { apiClient } from '../../utils/api-client';
import { Badge } from '../ui/Badge';
import { ChatOpsAlertPanel } from './ChatOpsAlertPanel';

interface ConnectorsViewProps {
  onDatasetUpdated: () => Promise<void>;
}

const GROUP_META = [
  { type: 'app_reviews', title: '1. App Stores Reviews (App Store Connect & Google Play)', accent: 'text-violet-300' },
  { type: 'commerce_erp', title: '2. Sàn TMĐT & ERP / Khách sạn (Shopee, TikTok, MISA / PMS / POS)', accent: 'text-indigo-300' },
  { type: 'chatops', title: '3. Kênh Cảnh báo ChatOps (Lark Bot, Slack, Telegram)', accent: 'text-emerald-300' },
  { type: 'email_oauth', title: '4. Gửi Mail Tự động (Gmail OAuth2 REST API)', accent: 'text-amber-300' },
] as const;

/** Màn hình quản lý & đồng bộ trực tiếp 9 Live Connectors thực tế (Hạng mục #4) */
export function ConnectorsView({ onDatasetUpdated }: ConnectorsViewProps) {
  const [connectors, setConnectors] = useState<ConnectorItem[]>([]);
  const [logs, setLogs] = useState<ConnectorSyncLog[]>([]);
  const [busyId, setBusyId] = useState('');
  const [editingId, setEditingId] = useState('');
  const [draftConfig, setDraftConfig] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  async function loadConnectors() {
    try {
      const res = await apiClient.getConnectors();
      setConnectors(res.connectors || []);
      setLogs(res.logs || []);
    } catch (err) {
      setNotice({ tone: 'err', text: err instanceof Error ? err.message : 'Không tải được danh sách Connectors.' });
    }
  }

  useEffect(() => {
    void loadConnectors();
  }, []);

  async function handleSync(connectorId: string) {
    setBusyId(connectorId);
    setNotice(null);
    try {
      const res = await apiClient.syncConnector(connectorId, false);
      await Promise.all([loadConnectors(), onDatasetUpdated()]);
      setNotice({ tone: 'ok', text: `[${res.mode}] ${res.message}` });
    } catch (err) {
      setNotice({ tone: 'err', text: err instanceof Error ? err.message : 'Đồng bộ thất bại.' });
    } finally {
      setBusyId('');
    }
  }

  async function handleSaveConfig(connectorId: string) {
    setBusyId(connectorId);
    setNotice(null);
    try {
      const res = await apiClient.updateConnectorConfig(connectorId, { config: draftConfig });
      setEditingId('');
      setNotice({ tone: 'ok', text: res.message });
      await loadConnectors();
    } catch (err) {
      setNotice({ tone: 'err', text: err instanceof Error ? err.message : 'Cần đăng nhập Admin để lưu cấu hình kênh.' });
    } finally {
      setBusyId('');
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-white">
            <Plug className="h-4 w-4 text-indigo-400" />
            Trung tâm Kết nối Kênh Thực tế (9 Live Connectors)
          </h2>
          <p className="text-xs text-slate-400">
            Đồng bộ trực tiếp App Store/Google Play, Shopee/TikTok/MISA-PMS-POS vào SQLite WAL (hỗ trợ cả LIVE API có ký chữ ký thật và Sandbox kiểm thử).
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadConnectors()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Làm mới trạng thái
        </button>
      </div>

      {notice && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-medium ${
            notice.tone === 'ok'
              ? 'border-emerald-500/40 bg-emerald-950/35 text-emerald-200'
              : 'border-rose-500/40 bg-rose-950/35 text-rose-200'
          }`}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {notice.text}
        </div>
      )}

      {GROUP_META.map((group) => {
        const items = connectors.filter((c) => c.type === group.type);
        return (
          <section key={group.type} className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
            <h3 className={`mb-3 text-sm font-bold ${group.accent}`}>{group.title}</h3>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {items.map((conn) => {
                const isEditing = editingId === conn.connectorId;
                const canSync = conn.type === 'app_reviews' || conn.type === 'commerce_erp';
                return (
                  <div key={conn.connectorId} className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-950/75 p-4">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-white">{conn.name}</span>
                        <Badge tone={conn.liveConfigured ? 'success' : 'warning'}>
                          {conn.liveConfigured ? 'LIVE API' : 'Sandbox Ready'}
                        </Badge>
                      </div>
                      <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">{conn.description}</p>
                      {conn.lastSyncAt && (
                        <p className="mt-2 truncate text-[10px] text-slate-500">
                          Lần gần nhất: {new Date(conn.lastSyncAt).toLocaleString('vi-VN')} ({conn.lastStatus})
                        </p>
                      )}
                    </div>

                    {isEditing && (
                      <div className="mt-3 space-y-2 border-t border-slate-800 pt-3">
                        {conn.fields.map((field) => (
                          <input
                            key={field}
                            type={conn.secretFields.includes(field) ? 'password' : 'text'}
                            value={draftConfig[field] ?? ''}
                            onChange={(e) => setDraftConfig((prev) => ({ ...prev, [field]: e.target.value }))}
                            placeholder={field}
                            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-[11px] text-white"
                          />
                        ))}
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={busyId === conn.connectorId}
                            onClick={() => void handleSaveConfig(conn.connectorId)}
                            className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-indigo-600 py-1.5 text-[11px] font-semibold text-white hover:bg-indigo-500"
                          >
                            <Save className="h-3 w-3" />
                            Lưu (Admin)
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId('')}
                            className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-[11px] text-slate-300"
                          >
                            Hủy
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="mt-3 flex gap-2">
                      {canSync && (
                        <button
                          type="button"
                          disabled={busyId === conn.connectorId}
                          onClick={() => void handleSync(conn.connectorId)}
                          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-indigo-600/90 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                        >
                          <RefreshCw className={`h-3.5 w-3.5 ${busyId === conn.connectorId ? 'animate-spin' : ''}`} />
                          Sync ngay
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(isEditing ? '' : conn.connectorId);
                          setDraftConfig({ ...conn.config });
                        }}
                        className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-300 hover:text-white"
                      >
                        <Settings2 className="h-3.5 w-3.5" />
                        Cấu hình
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}

      <ChatOpsAlertPanel logs={logs} onDelivered={loadConnectors} onNotice={setNotice} />
    </div>
  );
}
