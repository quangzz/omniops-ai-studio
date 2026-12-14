import { useState } from 'react';
import { Server, X } from 'lucide-react';
import type { LocalAiNode } from '../../types/studio';

interface LocalAiNodeModalProps {
  initialNode: LocalAiNode | null;
  onClose: () => void;
  onSave: (payload: {
    nodeId?: string;
    name: string;
    protocol: 'ollama' | 'openai_compatible';
    baseUrl: string;
    apiKey?: string;
    tier: 'fast' | 'reasoning' | 'embedding' | 'general';
    defaultModel: string;
    embeddingModel?: string;
    location?: string;
    gpuSpec?: string;
    enabled: boolean;
  }) => Promise<void>;
}

/** Hộp thoại cấu hình thêm / sửa Máy chủ AI Local trong mạng LAN văn phòng */
export function LocalAiNodeModal({ initialNode, onClose, onSave }: LocalAiNodeModalProps) {
  const [name, setName] = useState(initialNode?.name || '');
  const [protocol, setProtocol] = useState<'ollama' | 'openai_compatible'>(initialNode?.protocol || 'openai_compatible');
  const [baseUrl, setBaseUrl] = useState(initialNode?.baseUrl || 'http://192.168.1.50:8000/v1');
  const [apiKey, setApiKey] = useState('');
  const [tier, setTier] = useState<'fast' | 'reasoning' | 'embedding' | 'general'>(initialNode?.tier || 'fast');
  const [defaultModel, setDefaultModel] = useState(initialNode?.defaultModel || 'qwen2.5:14b-instruct');
  const [embeddingModel, setEmbeddingModel] = useState(initialNode?.embeddingModel || 'bge-m3');
  const [location, setLocation] = useState(initialNode?.location || 'Phòng Server Văn phòng Hà Nội');
  const [gpuSpec, setGpuSpec] = useState(initialNode?.gpuSpec || 'RTX 4090 24GB');
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave({
        nodeId: initialNode?.nodeId,
        name,
        protocol,
        baseUrl,
        ...(apiKey ? { apiKey } : {}),
        tier,
        defaultModel,
        embeddingModel,
        location,
        gpuSpec,
        enabled: true,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
      <div className="omni-content-surface w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Server className="h-4 w-4 text-indigo-400" />
            {initialNode ? 'Chỉnh sửa Máy chủ AI LAN' : 'Kết nối thêm Máy chủ AI Văn phòng'}
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-800">
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-semibold text-slate-300">Tên máy chủ AI nội bộ</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="VD: GPU Server Văn phòng Govi (Ollama)"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100 outline-none focus:border-indigo-500"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-semibold text-slate-300">Giao thức máy chủ</label>
              <select
                value={protocol}
                onChange={(e) => setProtocol(e.target.value as 'ollama' | 'openai_compatible')}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100 outline-none focus:border-indigo-500"
              >
                <option value="ollama">Ollama Native (/api/chat)</option>
                <option value="openai_compatible">OpenAI-Compatible (vLLM / LM Studio / LocalAI)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-300">Phân tầng tác vụ</label>
              <select
                value={tier}
                onChange={(e) => setTier(e.target.value as 'fast' | 'reasoning' | 'embedding' | 'general')}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100 outline-none focus:border-indigo-500"
              >
                <option value="fast">Nhanh (7B–14B: Kho, Lead, JSON)</option>
                <option value="reasoning">Chuyên sâu (32B+: P&amp;L, Hợp đồng)</option>
                <option value="embedding">Chỉ chạy Embedding RAG</option>
                <option value="general">Đa năng</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block font-semibold text-slate-300">Địa chỉ mạng LAN (IP / Port)</label>
            <input
              required
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="http://192.168.1.50:11434 hoặc http://192.168.1.50:8000/v1"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-slate-100 outline-none focus:border-indigo-500"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-semibold text-slate-300">Model Chat mặc định</label>
              <input
                required
                value={defaultModel}
                onChange={(e) => setDefaultModel(e.target.value)}
                placeholder="qwen2.5:14b-instruct"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-slate-100 outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-300">Model Embedding (tùy chọn)</label>
              <input
                value={embeddingModel}
                onChange={(e) => setEmbeddingModel(e.target.value)}
                placeholder="bge-m3 hoặc nomic-embed-text"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-slate-100 outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-semibold text-slate-300">Vị trí lắp đặt</label>
              <input
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100 outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-300">Cấu hình GPU / API Key nội bộ</label>
              <input
                value={apiKey || gpuSpec}
                onChange={(e) => setGpuSpec(e.target.value)}
                placeholder="VD: RTX 4090 24GB"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100 outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-700 px-3.5 py-2 font-semibold text-slate-300 hover:bg-slate-800"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              {saving ? 'Đang lưu...' : 'Lưu máy chủ LAN'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
