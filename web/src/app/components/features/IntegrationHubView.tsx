import { useState } from 'react';
import { Copy, Check, Plug, Share2, Webhook } from 'lucide-react';
import { resolveApiUrl } from '../../utils/api-client';
import { AmisNoApiBridgeView } from './amis/AmisNoApiBridgeView';
import { ConnectorsView } from './ConnectorsView';

interface IntegrationHubViewProps {
  onDatasetUpdated: () => Promise<void>;
}

/** Trung tâm Kết nối Hệ thống (Enterprise Integration Hub): gom Cầu nối MISA AMIS No-API + 14 Connectors + Webhook Gateway */
export function IntegrationHubView({ onDatasetUpdated }: IntegrationHubViewProps) {
  const [subTab, setSubTab] = useState<'amis' | 'connectors'>('amis');
  const [copiedSource, setCopiedSource] = useState('');

  const webhookSamples = [
    { source: 'website', label: 'Website / Báo giá B2B' },
    { source: 'pancake', label: 'CRM / Pancake Chat' },
    { source: 'ghtk', label: 'GHTK / Viettel Post' },
    { source: 'amis', label: 'MISA AMIS / Watch NAS' },
  ];

  function copyWebhook(source: string) {
    const url = resolveApiUrl(`/api/automation/webhooks/${source}`);
    const fullUrl = url.startsWith('http') ? url : `${window.location.origin}${url}`;
    navigator.clipboard.writeText(fullUrl);
    setCopiedSource(source);
    setTimeout(() => setCopiedSource(''), 1800);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setSubTab('amis')}
            className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-bold transition ${
              subTab === 'amis'
                ? 'border-indigo-500 bg-indigo-600 text-white'
                : 'border-slate-800 bg-slate-900/75 text-slate-300 hover:border-slate-700'
            }`}
          >
            <Share2 className="h-4 w-4" />
            Cầu nối MISA AMIS (No-API / Watch Folder / RPA)
          </button>
          <button
            type="button"
            onClick={() => setSubTab('connectors')}
            className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-bold transition ${
              subTab === 'connectors'
                ? 'border-indigo-500 bg-indigo-600 text-white'
                : 'border-slate-800 bg-slate-900/75 text-slate-300 hover:border-slate-700'
            }`}
          >
            <Plug className="h-4 w-4" />
            14 Kênh Kết nối Doanh nghiệp (API &amp; Webhook)
          </button>
        </div>
      </div>

      {/* Hộp Cổng Webhook Gateway gọn gàng cho đội IT tích hợp hệ thống ngoài */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4">
        <div className="flex items-center gap-2 text-xs font-bold text-indigo-300">
          <Webhook className="h-4 w-4" />
          Universal Inbound Webhook Gateway (Tự nối thẳng vào Event Bus 6 phòng ban)
        </div>
        <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {webhookSamples.map((item) => (
            <button
              key={item.source}
              type="button"
              onClick={() => copyWebhook(item.source)}
              className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2 text-left text-xs transition hover:border-indigo-500/50"
            >
              <div className="min-w-0">
                <div className="truncate font-semibold text-slate-100">{item.label}</div>
                <div className="truncate font-mono text-[10px] text-slate-400">/webhooks/{item.source}</div>
              </div>
              {copiedSource === item.source ? (
                <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              )}
            </button>
          ))}
        </div>
      </div>

      {subTab === 'amis' ? (
        <AmisNoApiBridgeView sectionMode="ingestion" onDatasetUpdated={onDatasetUpdated} />
      ) : (
        <ConnectorsView onDatasetUpdated={onDatasetUpdated} />
      )}
    </div>
  );
}
