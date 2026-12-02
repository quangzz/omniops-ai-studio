import { useRef, useState, type ChangeEvent } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CheckCircle2, FileSpreadsheet, Layers, Upload } from 'lucide-react';
import type { DatasetSummaryResponse } from '../../types/studio';
import { apiClient } from '../../utils/api-client';
import { OrdersTasksTables } from './OrdersTasksTables';

interface DataWorkspaceViewProps {
  dataset: DatasetSummaryResponse | null;
  onDatasetUpdated: () => Promise<void>;
}

/** Trang nạp dữ liệu CSV thật (không hardcode), chuyển bộ mẫu Stress-Test và xem biểu đồ + bảng đối soát */
export function DataWorkspaceView({ dataset, onDatasetUpdated }: DataWorkspaceViewProps) {
  const [uploadBanner, setUploadBanner] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const ordersInputRef = useRef<HTMLInputElement>(null);
  const reviewsInputRef = useRef<HTMLInputElement>(null);

  async function handlePresetChange(preset: 'default' | 'stress_test') {
    setBusy(true);
    setUploadBanner(null);
    try {
      await apiClient.switchPreset(preset);
      await onDatasetUpdated();
      setUploadBanner({
        tone: 'ok',
        text:
          preset === 'stress_test'
            ? 'Đã chuyển sang bộ Stress Test (12 đơn Shopee/TikTok nhiều sai lệch) — đội Agent sẽ tự đọc bộ dữ liệu mới này!'
            : 'Đã khôi phục bộ dữ liệu tiêu chuẩn (5 đơn TMĐT + 18 App Reviews).',
      });
    } catch (err) {
      setUploadBanner({ tone: 'err', text: err instanceof Error ? err.message : 'Lỗi đổi bộ dữ liệu.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleFileUpload(type: 'orders' | 'reviews', e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setUploadBanner(null);
    try {
      const text = await file.text();
      const res = await apiClient.uploadCsv(type, text, file.name);
      await onDatasetUpdated();
      setUploadBanner({ tone: 'ok', text: res.message });
    } catch (err) {
      setUploadBanner({ tone: 'err', text: err instanceof Error ? err.message : 'Không thể nạp file CSV.' });
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  }

  const orders = dataset?.orders || [];
  const chartData = orders.slice(0, 10).map((o) => ({
    order: o.order_id.slice(-5),
    doanhThu: Math.round(o.doanh_thu_don / 1000),
    tienVeVi: Math.round(o.tien_ve_vi / 1000),
  }));

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-white">Nguồn Dữ Liệu Sống (100% Động — Không Hardcode)</h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Mọi thay đổi hoặc file CSV upload tại đây sẽ được truyền thẳng vào các Code Tools trên n8n ở lượt chạy tiếp theo.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => handlePresetChange('default')}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                dataset?.presetName === 'default'
                  ? 'border-indigo-500 bg-indigo-600/25 text-white'
                  : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              Bộ mẫu chuẩn (5 đơn)
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handlePresetChange('stress_test')}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                dataset?.presetName === 'stress_test'
                  ? 'border-amber-500 bg-amber-600/25 text-amber-100'
                  : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500'
              }`}
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Stress Test (12 đơn lỗi)
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-slate-700 bg-slate-950/60 p-4">
            <div className="min-w-0">
              <div className="text-xs font-bold text-white">Upload CSV Đơn hàng (Shopee / TikTok / MISA)</div>
              <p className="mt-0.5 truncate text-[11px] text-slate-400">Đang dùng: {dataset?.ordersSource || '...'}</p>
            </div>
            <input
              ref={ordersInputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => handleFileUpload('orders', e)}
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => ordersInputRef.current?.click()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
            >
              <Upload className="h-3.5 w-3.5" />
              Chọn CSV Đơn
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-slate-700 bg-slate-950/60 p-4">
            <div className="min-w-0">
              <div className="text-xs font-bold text-white">Upload CSV App Reviews (App Store / Google Play)</div>
              <p className="mt-0.5 truncate text-[11px] text-slate-400">Đang dùng: {dataset?.reviewsSource || '...'}</p>
            </div>
            <input
              ref={reviewsInputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => handleFileUpload('reviews', e)}
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => reviewsInputRef.current?.click()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-violet-500"
            >
              <Upload className="h-3.5 w-3.5" />
              Chọn CSV Review
            </button>
          </div>
        </div>

        {uploadBanner && (
          <div
            className={`mt-3 flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
              uploadBanner.tone === 'ok'
                ? 'border-emerald-500/40 bg-emerald-950/35 text-emerald-200'
                : 'border-rose-500/40 bg-rose-950/35 text-rose-200'
            }`}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {uploadBanner.text}
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
        <h3 className="mb-3 text-sm font-bold text-white">Biểu đồ Đối chiếu Doanh thu đơn vs Tiền về ví (Nghìn VNĐ)</h3>
        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis dataKey="order" stroke="#94a3b8" fontSize={11} />
              <YAxis stroke="#94a3b8" fontSize={11} />
              <Tooltip
                contentStyle={{ backgroundColor: '#0f172a', border: '1px solid #334155', borderRadius: 12, fontSize: 12 }}
              />
              <Bar dataKey="doanhThu" name="Doanh thu đơn (k)" fill="#6366f1" radius={[6, 6, 0, 0]} />
              <Bar dataKey="tienVeVi" name="Tiền về ví (k)" fill="#10b981" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      <OrdersTasksTables orders={orders} tasks={dataset?.tasks || []} />
    </div>
  );
}
