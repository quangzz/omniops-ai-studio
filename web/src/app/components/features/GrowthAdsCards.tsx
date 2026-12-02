import { useState } from 'react';
import { Check, Clapperboard, Copy, ShieldCheck, Wrench } from 'lucide-react';
import type { AdCreativeCard, RoadmapProposal } from '../../types/studio';
import { Badge } from '../ui/Badge';

interface GrowthAdsCardsProps {
  roadmap: RoadmapProposal[];
  adCreatives: AdCreativeCard[];
}

/** Hiển thị bảng Product Roadmap ưu tiên P0-P3 và 3 Thẻ Kịch bản TikTok/Meta Ads tương tác cho Apero */
export function GrowthAdsCards({ roadmap, adCreatives }: GrowthAdsCardsProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  function handleCopyCreative(card: AdCreativeCard) {
    const scriptText = [
      `[${card.id}] ${card.title} (${card.channel})`,
      `Đối tượng: ${card.audience}`,
      `Hook 3s: ${card.hook3s}`,
      `Body: ${card.body}`,
      `CTA: ${card.cta}`,
      `Brand Safety: ${card.brandSafetyStatus}`,
    ].join('\n');
    navigator.clipboard.writeText(scriptText);
    setCopiedId(card.id);
    setTimeout(() => setCopiedId(null), 1800);
  }

  return (
    <div className="space-y-5">
      {/* 3 Thẻ Kịch bản Quảng cáo AI sẵn quay/chạy Ads */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clapperboard className="h-4 w-4 text-violet-400" />
            <h3 className="text-sm font-bold text-white">
              3 Thẻ Kịch Bản Quảng Cáo TikTok / Reels (Tự Động Rút Từ Review 5★)
            </h3>
          </div>
          <Badge tone="success">
            <ShieldCheck className="h-3.5 w-3.5" />
            Kiểm duyệt ADS-SAFE-01
          </Badge>
        </div>

        <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-3">
          {adCreatives.map((card) => (
            <article
              key={card.id}
              className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-950/80 p-4 transition hover:border-violet-500/50"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-bold text-violet-400">{card.id}</span>
                  <Badge tone="success">{card.brandSafetyStatus}</Badge>
                </div>
                <h4 className="mt-2 text-sm font-bold text-white">{card.title}</h4>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  {card.channel} · {card.audience}
                </p>

                <div className="mt-3 space-y-2 text-xs leading-relaxed">
                  <div className="rounded-lg border border-indigo-500/25 bg-indigo-950/30 p-2.5">
                    <span className="font-bold text-indigo-300">Hook 3s: </span>
                    <span className="text-slate-100">{card.hook3s}</span>
                  </div>
                  <p className="text-slate-300">
                    <span className="font-semibold text-slate-400">Nội dung: </span>
                    {card.body}
                  </p>
                  <p className="text-emerald-300">
                    <span className="font-semibold text-slate-400">CTA: </span>
                    {card.cta}
                  </p>
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-slate-800/80 pt-3">
                <span className="font-mono text-[11px] text-slate-400">Nguồn: {card.evidenceReviewId}</span>
                <button
                  type="button"
                  onClick={() => handleCopyCreative(card)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-semibold text-slate-200 transition hover:border-violet-500 hover:text-white"
                >
                  {copiedId === card.id ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      Đã copy
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy kịch bản
                    </>
                  )}
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Bảng Đề xuất Cải tiến Sản phẩm P0-P3 */}
      {roadmap.length > 0 && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
          <div className="mb-3 flex items-center gap-2">
            <Wrench className="h-4 w-4 text-amber-400" />
            <h3 className="text-sm font-bold text-white">Đề Xuất Cải Tiến Sản Phẩm Theo Tác Động Retention (P0 – P3)</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="px-3 py-2 font-semibold">Ưu tiên</th>
                  <th className="px-3 py-2 font-semibold">Nhóm lỗi</th>
                  <th className="px-3 py-2 font-semibold">Đội phụ trách</th>
                  <th className="px-3 py-2 font-semibold">Giải pháp kỹ thuật / UX</th>
                  <th className="px-3 py-2 font-semibold">Tác động kỳ vọng</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 text-slate-200">
                {roadmap.map((item) => (
                  <tr key={item.priority + item.category} className="hover:bg-slate-800/35">
                    <td className="px-3 py-2.5">
                      <Badge tone={item.priority === 'P0' ? 'danger' : item.priority === 'P1' ? 'warning' : 'indigo'}>
                        {item.priority}
                      </Badge>
                    </td>
                    <td className="px-3 py-2.5 font-semibold text-white whitespace-nowrap">
                      {item.category} ({item.negativeCount})
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap text-indigo-300">{item.owner}</td>
                    <td className="px-3 py-2.5 text-slate-300">{item.solution}</td>
                    <td className="px-3 py-2.5 font-semibold text-emerald-300">{item.impact}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
