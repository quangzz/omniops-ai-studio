import { useState, type FormEvent } from 'react';
import { Bell, Send } from 'lucide-react';
import type { ChatOpsDeliveryItem, ConnectorSyncLog } from '../../types/studio';
import { apiClient } from '../../utils/api-client';
import { Badge } from '../ui/Badge';

interface ChatOpsAlertPanelProps {
  logs: ConnectorSyncLog[];
  onDelivered: () => Promise<void>;
  onNotice: (notice: { tone: 'ok' | 'err'; text: string }) => void;
}

/** Form bắn cảnh báo đa kênh Lark / Slack / Telegram & bảng nhật ký đồng bộ SQLite WAL */
export function ChatOpsAlertPanel({ logs, onDelivered, onNotice }: ChatOpsAlertPanelProps) {
  const [alertChannels, setAlertChannels] = useState<string[]>(['lark_webhook', 'slack_webhook', 'telegram_bot']);
  const [alertTitle, setAlertTitle] = useState('[OmniOps AI Studio] Cảnh báo Đơn lỗi & SLA 24h');
  const [alertMessage, setAlertMessage] = useState(
    'Phát hiện đơn hàng lệch tiền ví & đơn hoàn chưa nhập kho. Đề nghị Kế toán & Kho kiểm tra ngay theo QT-KHO-01 / QT-KT-02.'
  );
  const [sending, setSending] = useState(false);
  const [deliveries, setDeliveries] = useState<ChatOpsDeliveryItem[]>([]);

  function toggleChannel(ch: string) {
    setAlertChannels((prev) => (prev.includes(ch) ? prev.filter((x) => x !== ch) : [...prev, ch]));
  }

  async function handleSendAlert(e: FormEvent) {
    e.preventDefault();
    setSending(true);
    try {
      const res = await apiClient.sendChatOpsAlert({
        channels: alertChannels,
        title: alertTitle,
        message: alertMessage,
      });
      setDeliveries(res.deliveries || []);
      await onDelivered();
      onNotice({ tone: 'ok', text: `Đã xử lý gửi cảnh báo tới ${res.deliveries.length} kênh ChatOps!` });
    } catch (err) {
      onNotice({ tone: 'err', text: err instanceof Error ? err.message : 'Gửi cảnh báo thất bại.' });
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      <form onSubmit={handleSendAlert} className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/75 p-5 lg:col-span-6">
        <div className="flex items-center gap-2">
          <Bell className="h-4 w-4 text-emerald-400" />
          <h3 className="text-sm font-bold text-white">Bắn Cảnh báo Đa Kênh (Lark / Slack / Telegram)</h3>
        </div>
        <div className="flex flex-wrap gap-2">
          {[
            ['lark_webhook', 'Lark Bot Card'],
            ['slack_webhook', 'Slack Block Kit'],
            ['telegram_bot', 'Telegram Bot'],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => toggleChannel(id)}
              className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                alertChannels.includes(id)
                  ? 'border-emerald-500/50 bg-emerald-600/20 text-emerald-200'
                  : 'border-slate-700 bg-slate-950 text-slate-400'
              }`}
            >
              {alertChannels.includes(id) ? '✓ ' : ''}
              {label}
            </button>
          ))}
        </div>
        <input
          type="text"
          value={alertTitle}
          onChange={(e) => setAlertTitle(e.target.value)}
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
        />
        <textarea
          rows={3}
          value={alertMessage}
          onChange={(e) => setAlertMessage(e.target.value)}
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
        />
        <button
          type="submit"
          disabled={sending || alertChannels.length === 0}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
        >
          <Send className="h-3.5 w-3.5" />
          {sending ? 'Đang gửi...' : 'Gửi cảnh báo ngay'}
        </button>

        {deliveries.length > 0 && (
          <div className="space-y-2 pt-1">
            {deliveries.map((d) => (
              <div key={d.channel} className="rounded-xl border border-slate-800 bg-slate-950 p-2.5 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold text-white">{d.channel}</span>
                  <Badge tone={d.mode === 'LIVE_API' ? 'success' : 'indigo'}>{d.mode}</Badge>
                </div>
                <p className="mt-1 text-slate-300">{d.message}</p>
              </div>
            ))}
          </div>
        )}
      </form>

      <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5 lg:col-span-6">
        <h3 className="mb-3 text-sm font-bold text-white">Nhật ký Đồng bộ & Cảnh báo (SQLite WAL)</h3>
        <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
          {logs.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">
              Chưa có lượt đồng bộ nào. Bấm "Sync ngay" ở trên để chạy thử!
            </p>
          ) : (
            logs.map((log) => (
              <div key={log.id} className="rounded-xl border border-slate-800 bg-slate-950/75 p-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-indigo-300">{log.connectorId}</span>
                  <div className="flex items-center gap-1.5">
                    <Badge tone={log.status === 'SUCCESS' ? 'success' : 'danger'}>{log.mode}</Badge>
                    <span className="text-[10px] text-slate-500">
                      {new Date(log.createdAt).toLocaleTimeString('vi-VN')}
                    </span>
                  </div>
                </div>
                <p className="mt-1 text-[11px] text-slate-300">{log.message}</p>
              </div>
            ))
          )}
        </div>
      </div>
    </section>
  );
}
