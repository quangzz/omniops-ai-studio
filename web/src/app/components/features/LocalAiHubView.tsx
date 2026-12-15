import { useCallback, useEffect, useState } from 'react';
import { Activity, Cpu, Database, Plus, RefreshCw, Server, ShieldCheck, Trash2, Wifi } from 'lucide-react';
import type { LocalAiNode, LocalAiOverview, LocalAiTestResponse, UserRole } from '../../types/studio';
import { apiClient } from '../../utils/api-client';
import { KpiCard } from '../ui/KpiCard';
import { HybridRagPlayground } from './HybridRagPlayground';
import { LocalAiNodeModal } from './LocalAiNodeModal';
import { LocalAiPolicyTestPanel } from './LocalAiPolicyTestPanel';

interface LocalAiHubViewProps {
  userRole: UserRole;
  onUpdated?: () => Promise<void>;
}

/** Màn hình Máy chủ AI Nội bộ (On-Premise LAN AI Hub): cấu hình Ollama/vLLM văn phòng, Air-Gapped & Hybrid RAG */
export function LocalAiHubView({ userRole, onUpdated }: LocalAiHubViewProps) {
  const [subTab, setSubTab] = useState<'nodes' | 'rag'>('nodes');
  const [data, setData] = useState<LocalAiOverview | null>(null);
  const [busyId, setBusyId] = useState('');
  const [editingNode, setEditingNode] = useState<LocalAiNode | null | undefined>(undefined);
  const [notice, setNotice] = useState('');
  const [testPrompt, setTestPrompt] = useState('Xác nhận kết nối máy chủ AI nội bộ OmniOps và gợi ý 2 lợi ích cho Kho vận.');
  const [testResult, setTestResult] = useState<LocalAiTestResponse | null>(null);

  const loadOverview = useCallback(async () => {
    const res = await apiClient.getLocalAiOverview().catch(() => null);
    if (res) setData(res);
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  async function handleProbe(nodeId: string) {
    setBusyId(`probe:${nodeId}`);
    setNotice('');
    try {
      const res = await apiClient.probeLocalAiNode(nodeId);
      setData(res.overview);
      setNotice(res.message);
      if (onUpdated) await onUpdated();
    } finally {
      setBusyId('');
    }
  }

  async function handleTogglePolicy(field: 'airGappedStrict' | 'preferLocalFirst' | 'allowCloudFallbackForPublic') {
    if (!data) return;
    setBusyId(`policy:${field}`);
    try {
      const res = await apiClient.updateLocalAiPolicy({ [field]: !data.policy[field] });
      setData(res.overview);
      setNotice(res.message);
      if (onUpdated) await onUpdated();
    } finally {
      setBusyId('');
    }
  }

  async function handleRunTest() {
    setBusyId('test');
    setNotice('');
    try {
      const res = await apiClient.testLocalAiInference({ prompt: testPrompt, tier: 'fast' });
      setTestResult(res);
      setData(res.overview);
    } finally {
      setBusyId('');
    }
  }

  async function handleDeleteNode(nodeId: string) {
    setBusyId(`del:${nodeId}`);
    try {
      const res = await apiClient.deleteLocalAiNode(nodeId);
      setData(res.overview);
      setNotice(res.message);
    } finally {
      setBusyId('');
    }
  }

  const summary = data?.summary;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setSubTab('nodes')}
            className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-bold transition ${
              subTab === 'nodes' ? 'border-indigo-500 bg-indigo-600 text-white' : 'border-slate-800 bg-slate-900/75 text-slate-300'
            }`}
          >
            <Server className="h-4 w-4" />
            Cụm Máy chủ AI Văn phòng ({data?.nodes.length ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('rag')}
            className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-bold transition ${
              subTab === 'rag' ? 'border-indigo-500 bg-indigo-600 text-white' : 'border-slate-800 bg-slate-900/75 text-slate-300'
            }`}
          >
            <Database className="h-4 w-4" />
            Kho tri thức Hybrid RAG Nội bộ
          </button>
        </div>

        {subTab === 'nodes' && (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void loadOverview()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Làm mới
            </button>
            <button
              type="button"
              onClick={() => setEditingNode(null)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
            >
              <Plus className="h-3.5 w-3.5" /> Thêm máy chủ LAN
            </button>
          </div>
        )}
      </div>

      {notice && (
        <div className="rounded-xl border border-indigo-500/40 bg-indigo-950/35 px-4 py-2.5 text-xs font-medium text-indigo-200">
          {notice}
        </div>
      )}

      {subTab === 'rag' ? (
        <HybridRagPlayground userRole={userRole} />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard
              label="Máy chủ AI Văn phòng"
              value={`${summary?.onlineNodes ?? 0} / ${summary?.totalNodes ?? 0} Online`}
              subtext="Hỗ trợ Ollama & OpenAI-Compatible (vLLM/LM Studio)"
              icon={<Server className="h-4 w-4 text-indigo-400" />}
              accent={(summary?.onlineNodes ?? 0) > 0 ? 'emerald' : 'indigo'}
            />
            <KpiCard
              label="Chính sách Bảo mật LAN"
              value={data?.policy.airGappedStrict ? 'Air-Gapped 100%' : 'Hybrid Mode'}
              subtext="Khóa dữ liệu MẬT (MAT-KT-99) không ra Internet"
              icon={<ShieldCheck className="h-4 w-4 text-emerald-400" />}
              accent="emerald"
            />
            <KpiCard
              label="Hàng đợi bảo vệ VRAM"
              value={`${summary?.activeInFlight ?? 0} / ${summary?.maxConcurrency ?? 3} luồng`}
              subtext={`Đang chờ: ${summary?.queuedWaiters ?? 0} · Chống tràn GPU`}
              icon={<Cpu className="h-4 w-4 text-amber-400" />}
            />
            <KpiCard
              label="Hiệu suất suy luận LAN"
              value={summary?.avgLatencyMs ? `${summary.avgLatencyMs} ms` : 'Sẵn sàng'}
              subtext={`Tổng lượt gọi nội bộ: ${summary?.totalLocalCalls ?? 0}`}
              icon={<Activity className="h-4 w-4 text-indigo-400" />}
              accent="indigo"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {(data?.nodes || []).map((node) => (
              <div key={node.nodeId} className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/75 p-4">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-white">{node.name}</span>
                        <span className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${node.lastStatus === 'ONLINE' ? 'bg-emerald-950/50 text-emerald-300' : 'bg-slate-800 text-slate-300'}`}>
                          {node.lastStatus}
                        </span>
                      </div>
                      <p className="mt-1 font-mono text-xs text-indigo-300">{node.baseUrl}</p>
                    </div>
                    <span className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-300">
                      {node.protocol === 'ollama' ? 'Ollama' : 'OpenAI API'} · {node.tier}
                    </span>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl border border-slate-800/80 bg-slate-950/60 p-2.5 text-xs">
                    <div>
                      <span className="text-[10px] uppercase text-slate-400">Model Chat</span>
                      <div className="truncate font-mono font-semibold text-slate-100">{node.defaultModel}</div>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-slate-400">Embedding RAG</span>
                      <div className="truncate font-mono font-semibold text-slate-100">{node.embeddingModel || 'Mặc định'}</div>
                    </div>
                  </div>
                  <p className="mt-2 text-[11px] text-slate-400">{node.lastMessage}</p>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-3">
                  <span className="text-[11px] text-slate-400">{node.location || node.gpuSpec}</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busyId === `probe:${node.nodeId}`}
                      onClick={() => void handleProbe(node.nodeId)}
                      className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/40 bg-indigo-950/40 px-2.5 py-1.5 text-xs font-semibold text-indigo-200"
                    >
                      <Wifi className="h-3.5 w-3.5" />
                      {busyId === `probe:${node.nodeId}` ? 'Ping...' : 'Ping LAN'}
                    </button>
                    <button type="button" onClick={() => setEditingNode(node)} className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-300">
                      Sửa
                    </button>
                    <button type="button" onClick={() => void handleDeleteNode(node.nodeId)} aria-label="Xóa node" className="rounded-lg border border-slate-700 p-1.5 text-slate-400 hover:text-rose-400">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <LocalAiPolicyTestPanel
            policy={data?.policy}
            busyId={busyId}
            testPrompt={testPrompt}
            testResult={testResult}
            onChangePrompt={setTestPrompt}
            onTogglePolicy={(field) => void handleTogglePolicy(field)}
            onRunTest={() => void handleRunTest()}
          />
        </>
      )}

      {editingNode !== undefined && (
        <LocalAiNodeModal
          initialNode={editingNode}
          onClose={() => setEditingNode(undefined)}
          onSave={async (payload) => {
            const res = await apiClient.saveLocalAiNode(payload);
            setData(res.overview);
            setNotice(res.message);
            if (onUpdated) await onUpdated();
          }}
        />
      )}
    </div>
  );
}
