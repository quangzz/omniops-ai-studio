import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Flame, Globe2, MessageSquareWarning, Sparkles, Star } from 'lucide-react';
import type { DatasetSummaryResponse } from '../../types/studio';
import { Badge } from '../ui/Badge';
import { KpiCard } from '../ui/KpiCard';
import { GrowthAdsCards } from './GrowthAdsCards';

interface GrowthStudioViewProps {
  dataset: DatasetSummaryResponse | null;
  onTriggerGrowthAgent: (prompt: string) => void;
  isRunning: boolean;
}

const STAR_COLORS = ['#10b981', '#34d399', '#f59e0b', '#fb7185', '#ef4444'];

/** Màn hình chuyên biệt cho Apero: App Reviews toàn cầu, Roadmap P0-P3 & 3 Thẻ Kịch bản TikTok Ads tương tác */
export function GrowthStudioView({ dataset, onTriggerGrowthAgent, isRunning }: GrowthStudioViewProps) {
  const analytics = dataset?.reviewAnalytics;
  const reviews = dataset?.reviews || [];

  const handleGenerateCreative = () => {
    onTriggerGrowthAgent(
      'Phân tích sâu toàn bộ dữ liệu App Reviews hiện có (đặc biệt lỗi Android 15 và phàn nàn Paywall), lập bảng ưu tiên cải tiến P0/P1/P2 cho team Product và viết 3 kịch bản quảng cáo TikTok/Reels (Hook 3s - Body - CTA) tuân thủ Brand Safety ADS-SAFE-01.'
    );
  };

  return (
    <div className="space-y-5">
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-violet-500/30 bg-gradient-to-r from-violet-950/60 via-slate-900 to-indigo-950/50 p-5">
        <div>
          <div className="flex items-center gap-2">
            <Badge tone="indigo">Apero Product & Growth Spotlight</Badge>
            <Badge tone="success">Brand Safety ADS-SAFE-01</Badge>
          </div>
          <h2 className="mt-2 text-lg font-extrabold text-white">
            Phân tích Hành vi User Toàn cầu & Studio Sáng tạo Ads AI
          </h2>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-300">
            Tự động gom phản hồi App Store / Google Play (US, VN, BR, IN, JP, KR), định lượng chính xác điểm đau (Pain Points)
            bằng Code, sinh sẵn 3 thẻ kịch bản TikTok Ads kèm Roadmap P0–P3 và kích hoạt phân tích sâu qua{' '}
            <span className="font-mono text-violet-300">Growth_Insight_Agent</span>.
          </p>
        </div>

        <button
          type="button"
          disabled={isRunning}
          onClick={handleGenerateCreative}
          className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-5 py-3 text-xs font-bold text-white shadow-lg shadow-violet-600/30 transition hover:bg-violet-500 disabled:opacity-50"
        >
          <Sparkles className="h-4 w-4" />
          Chạy LIVE Growth_Insight_Agent trên n8n
        </button>
      </section>

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Điểm Rating Trung bình"
          value={analytics ? `${analytics.avgRating} / 5.0 ★` : '...'}
          subtext={analytics ? `Tổng ${analytics.total} đánh giá đa quốc gia` : ''}
          icon={<Star className="h-4 w-4 text-amber-400" />}
          accent="amber"
        />
        <KpiCard
          label="Tỉ lệ Tích cực (4–5★)"
          value={analytics ? `${analytics.positivePct}%` : '...'}
          subtext={analytics ? `${analytics.positiveCount} review làm Social Proof Ads` : ''}
          icon={<Flame className="h-4 w-4 text-emerald-400" />}
          accent="emerald"
        />
        <KpiCard
          label="Tỉ lệ Tiêu cực (1–2★)"
          value={analytics ? `${analytics.negativePct}%` : '...'}
          subtext={analytics ? `${analytics.negativeCount} review cảnh báo Churn / Bug` : ''}
          icon={<MessageSquareWarning className="h-4 w-4 text-rose-400" />}
          accent="rose"
        />
        <KpiCard
          label="Thị trường đang thu thập"
          value={analytics ? `${analytics.countryBreakdown.length} quốc gia` : '...'}
          subtext={analytics ? analytics.countryBreakdown.slice(0, 4).map((c) => c.country).join(' · ') : ''}
          icon={<Globe2 className="h-4 w-4 text-indigo-400" />}
          accent="indigo"
        />
      </div>

      {/* 3 Thẻ Kịch Bản TikTok Ads tương tác + Bảng Product Roadmap P0-P3 */}
      <GrowthAdsCards roadmap={analytics?.roadmap || []} adCreatives={analytics?.adCreatives || []} />

      {/* Biểu đồ phân bổ sao + Chênh lệch iOS vs Android */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
          <h3 className="mb-3 text-sm font-bold text-white">Phân bổ Đánh giá (1★ – 5★)</h3>
          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics?.ratingChart || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="star" stroke="#94a3b8" fontSize={12} />
                <YAxis stroke="#94a3b8" fontSize={12} allowDecimals={false} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#0f172a', border: '1px solid #334155', borderRadius: 12, fontSize: 12 }}
                />
                <Bar dataKey="count" name="Số lượng review" radius={[6, 6, 0, 0]}>
                  {(analytics?.ratingChart || []).map((entry, idx) => (
                    <Cell key={entry.star} fill={STAR_COLORS[idx % STAR_COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
          <h3 className="mb-3 text-sm font-bold text-white">Top Pain Points & Chênh lệch Store</h3>
          <div className="space-y-2.5">
            {(analytics?.painPoints || []).slice(0, 3).map((p, idx) => (
              <div key={p.category} className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Badge tone={idx === 0 ? 'danger' : 'warning'}>P{idx}</Badge>
                    <span className="text-xs font-bold text-white">{p.category}</span>
                  </div>
                  <span className="text-xs font-semibold text-rose-400">{p.negative} review tiêu cực</span>
                </div>
                {p.quotes[0] && (
                  <p className="mt-1 text-xs text-slate-400">
                    “{p.quotes[0].comment}” — <span className="font-mono text-slate-300">{p.quotes[0].platform} ({p.quotes[0].country})</span>
                  </p>
                )}
              </div>
            ))}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2.5">
            {(analytics?.platformBreakdown || []).map((pl) => (
              <div key={pl.platform} className="rounded-xl border border-slate-800 bg-slate-950/50 p-3 text-xs">
                <div className="font-semibold text-slate-300">{pl.platform}</div>
                <div className="mt-1 flex items-baseline justify-between">
                  <span className="text-lg font-bold text-white">{pl.avgRating} ★</span>
                  <span className="text-[11px] text-rose-400">{pl.negative} lỗi 1–2★</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Bảng dữ liệu thô App Reviews */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
        <h3 className="mb-3 text-sm font-bold text-white">Dữ liệu Phản hồi Người dùng Đang Nạp ({reviews.length} mẫu)</h3>
        <div className="max-h-64 overflow-y-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 bg-slate-900 text-slate-400">
              <tr className="border-b border-slate-800">
                <th className="px-3 py-2 font-semibold">Mã</th>
                <th className="px-3 py-2 font-semibold">Store / Quốc gia</th>
                <th className="px-3 py-2 font-semibold">Sao</th>
                <th className="px-3 py-2 font-semibold">Nhóm</th>
                <th className="px-3 py-2 font-semibold">Nội dung phản hồi thực tế</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/75 text-slate-200">
              {reviews.map((r) => (
                <tr key={r.review_id} className="hover:bg-slate-800/35">
                  <td className="px-3 py-2 font-mono font-semibold text-white">{r.review_id}</td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {r.platform} · <span className="font-mono text-indigo-300">{r.country}</span>
                  </td>
                  <td className="px-3 py-2">
                    <Badge tone={Number(r.rating) >= 4 ? 'success' : Number(r.rating) <= 2 ? 'danger' : 'warning'}>
                      {r.rating} ★
                    </Badge>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap text-slate-300">{r.category}</td>
                  <td className="px-3 py-2 text-slate-300">{r.comment}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
