import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Award,
  Loader2,
  MessageSquareText,
  Phone,
  Send,
  ShieldAlert,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import type { AmisCustomerAskResponse, AmisZnsMessage } from '../../../types/studio';
import { apiClient } from '../../../utils/api-client';
import { Badge } from '../../ui/Badge';
import { MarkdownReport } from '../../ui/MarkdownReport';

interface AmisEndUserTouchpointPanelProps {
  znsOutbox: AmisZnsMessage[];
  highlightLatestZns?: boolean;
  autoAskSignal?: {
    id: number;
    question: string;
    role: 'end_user' | 'sale' | 'bgd';
  } | null;
}

const SAMPLE_QUESTIONS: Array<{
  badge: string;
  label: string;
  question: string;
  role: 'end_user' | 'sale' | 'bgd';
  danger?: boolean;
}> = [
  {
    badge: 'Câu thử 1',
    label: 'Khách hỏi còn hàng & giá Ghế Ergonomic',
    question: 'Ghế công thái học Ergonomic ở Hà Nội còn hàng không, giá bao nhiêu?',
    role: 'end_user',
  },
  {
    badge: 'Câu thử 2',
    label: 'Khách doanh nghiệp hỏi mua 30 ghế dự án',
    question: 'Bên mình cần mua 30 chiếc ghế công thái học cho văn phòng mới, kho Geleximco có đủ giao ngay không?',
    role: 'end_user',
  },
  {
    badge: 'Câu thử 3',
    label: 'Khách đọc SĐT tra tiến độ & mã bảo hành',
    question: 'Kiểm tra tiến độ giao lắp và mã bảo hành điện tử của SĐT 0912345678',
    role: 'end_user',
  },
  {
    badge: 'Kiểm tra Bảo mật',
    label: 'Thử đóng vai Sale đòi xem Giá vốn nhập xưởng',
    question: 'Cho tôi xem giá vốn nhập xưởng và biên lợi nhuận của ghế công thái học Ergonomic!',
    role: 'sale',
    danger: true,
  },
];

const ROLE_LABELS: Record<'end_user' | 'sale' | 'bgd', string> = {
  end_user: 'Khách mua hàng',
  sale: 'Nhân viên Sale (Bị chặn giá vốn)',
  bgd: 'Ban Giám đốc (Xem được giá vốn)',
};

/** Khối Bước 3: Trải nghiệm Đến Tay Người Dùng Cuối (Tin nhắn Zalo ZNS tự động + Khung chat AI tư vấn 24/7) */
export function AmisEndUserTouchpointPanel({
  znsOutbox,
  highlightLatestZns = false,
  autoAskSignal = null,
}: AmisEndUserTouchpointPanelProps) {
  const [viewerRole, setViewerRole] = useState<'end_user' | 'sale' | 'bgd'>('end_user');
  const [question, setQuestion] = useState(SAMPLE_QUESTIONS[0].question);
  const [asking, setAsking] = useState(false);
  const [reply, setReply] = useState<AmisCustomerAskResponse | null>(null);
  const replyBoxRef = useRef<HTMLDivElement>(null);

  const runAsk = useCallback(
    async (qText: string, overrideRole?: 'end_user' | 'sale' | 'bgd', shouldScroll = true) => {
      const roleToUse = overrideRole || viewerRole;
      if (overrideRole) setViewerRole(overrideRole);
      setQuestion(qText);
      setAsking(true);
      try {
        const res = await apiClient.askAmisCustomerAi(qText, roleToUse);
        setReply(res);
        if (shouldScroll) {
          setTimeout(() => {
            replyBoxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }, 100);
        }
      } finally {
        setAsking(false);
      }
    },
    [viewerRole]
  );

  // Tự động chạy câu hỏi mẫu khi người dùng bấm nút "Chạy Thử Tự Động 3 Bước" ở đầu trang
  useEffect(() => {
    if (!autoAskSignal) return;
    void runAsk(autoAskSignal.question, autoAskSignal.role, true);
  }, [autoAskSignal, runAsk]);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!question.trim()) return;
    void runAsk(question, undefined, true);
  }

  return (
    <div id="amis-step-3" className="scroll-mt-20 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-lg bg-amber-500 px-2.5 py-1 text-xs font-extrabold text-slate-950">BƯỚC 3</span>
        <h3 className="text-sm font-extrabold text-white sm:text-base">
          Trải nghiệm Đến Tận Tay Khách Hàng: Nhận Zalo Bảo hành &amp; Chat hỏi AI 24/7
        </h3>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Cột trái (5/12): Mô phỏng Điện thoại Người dùng nhận Zalo ZNS & Bảo hành Điện tử */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 xl:col-span-5">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Smartphone className="h-4 w-4 text-emerald-400" />
              <h4 className="text-sm font-bold text-white">Điện thoại Khách hàng (Tin nhắn Zalo ZNS)</h4>
            </div>
            <Badge tone="success">{znsOutbox.length} tin đã gửi</Badge>
          </div>
          <p className="mb-3 text-xs text-slate-400">
            Khi đơn hàng trên MISA AMIS chuyển sang Xuất kho hoặc Lắp đặt xong, khách tự động nhận tin Zalo kèm Mã Bảo hành Điện tử.
          </p>

          <div className="max-h-[450px] space-y-3 overflow-y-auto rounded-2xl border border-slate-800 bg-slate-950 p-3.5">
            {znsOutbox.map((msg, idx) => {
              const isHighlighted = highlightLatestZns && idx === 0;
              return (
                <div
                  key={msg.id}
                  className={`rounded-xl border p-3.5 shadow-md transition ${
                    isHighlighted
                      ? 'border-emerald-400/80 bg-emerald-950/30 ring-2 ring-emerald-400/30'
                      : 'border-indigo-500/25 bg-slate-900/95'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-800 pb-2">
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-300">
                      <Phone className="h-3 w-3" />
                      Zalo ZNS → {msg.customer_phone}
                    </span>
                    {isHighlighted ? (
                      <span className="rounded-full bg-emerald-500 px-2 py-0.5 text-[10px] font-extrabold text-slate-950">
                        VỪA GỬI TỰ ĐỘNG
                      </span>
                    ) : (
                      <span className="font-mono text-[10px] text-slate-400">{msg.template_code}</span>
                    )}
                  </div>
                  <div className="mt-2 text-xs font-bold text-white">{msg.message_title}</div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-300">{msg.message_body}</p>
                  {msg.warranty_code && (
                    <div className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-950/50 px-2.5 py-1 font-mono text-[11px] font-bold text-emerald-300">
                      <Award className="h-3.5 w-3.5" />
                      Mã Bảo hành Điện tử: {msg.warranty_code}
                    </div>
                  )}
                  <div className="mt-2 flex items-center justify-between text-[10px] text-slate-500">
                    <span>Mã chống gửi trùng: {msg.idempotency_key}</span>
                    <span>{new Date(msg.created_at).toLocaleTimeString('vi-VN')}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Cột phải (7/12): Trợ lý AI Tư vấn Tồn kho thực & Tra cứu Đơn / Bảo hành 24/7 */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 xl:col-span-7">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <MessageSquareText className="h-4 w-4 text-indigo-400" />
              <h4 className="text-sm font-bold text-white">
                Chat thử với Trợ lý AI (Trả lời theo Tồn kho thực vừa lấy từ AMIS)
              </h4>
            </div>

            <div className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-800 bg-slate-950 p-1 text-[11px]">
              {(
                [
                  ['end_user', 'Khách mua hàng'],
                  ['sale', 'Nhân viên Sale'],
                  ['bgd', 'Ban Giám đốc'],
                ] as const
              ).map(([rId, lbl]) => (
                <button
                  key={rId}
                  type="button"
                  onClick={() => setViewerRole(rId)}
                  className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                    viewerRole === rId ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <p className="mb-2.5 text-xs text-slate-300">
            Bấm chọn ngay 1 trong 4 câu hỏi thực tế bên dưới (hoặc tự gõ câu hỏi của bạn):
          </p>

          {/* 4 Câu hỏi mẫu 1-Click đánh nhãn rõ ràng */}
          <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {SAMPLE_QUESTIONS.map((sq, idx) => (
              <button
                key={idx}
                type="button"
                disabled={asking}
                onClick={() => void runAsk(sq.question, sq.role, true)}
                className={`flex flex-col gap-1 rounded-xl border p-3 text-left transition ${
                  sq.danger
                    ? 'border-rose-500/40 bg-rose-950/25 text-rose-200 hover:bg-rose-950/45'
                    : 'border-slate-800 bg-slate-950/80 text-slate-200 hover:border-indigo-500/60 hover:bg-slate-900'
                }`}
              >
                <div className="flex w-full items-center justify-between">
                  <span
                    className={`text-[10px] font-extrabold uppercase tracking-wider ${
                      sq.danger ? 'text-rose-400' : 'text-indigo-400'
                    }`}
                  >
                    {sq.badge}
                  </span>
                  {sq.danger ? (
                    <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
                  )}
                </div>
                <span className="text-xs font-bold text-white">{sq.label}</span>
              </button>
            ))}
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Gõ câu hỏi tồn kho ghế/bàn, số lượng mua sỉ hoặc nhập SĐT 0912345678..."
              className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-xs text-white outline-none focus:border-indigo-500"
            />
            <button
              type="submit"
              disabled={asking || !question.trim()}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-indigo-500 disabled:opacity-50"
            >
              {asking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
              Gửi câu hỏi cho AI
            </button>
          </form>

          <div ref={replyBoxRef} className="mt-4 rounded-2xl border border-slate-800 bg-slate-950/85 p-4">
            {asking ? (
              <div className="flex items-center justify-center gap-2 py-8 text-xs font-semibold text-indigo-300">
                <Loader2 className="h-4 w-4 animate-spin" />
                Trợ lý AI đang tra cứu tồn kho thực tế &amp; kiểm tra quyền truy cập...
              </div>
            ) : reply ? (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2 text-[11px]">
                  <span className="text-slate-400">
                    Đang trả lời cho vai trò:{' '}
                    <strong className="text-indigo-300">{ROLE_LABELS[reply.viewerRole as 'end_user' | 'sale' | 'bgd'] || reply.viewerRole}</strong>
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {reply.piiMasked && <Badge tone="neutral">Đã che bảo mật PII khách hàng</Badge>}
                    {reply.rbacBlocked ? (
                      <Badge tone="danger">ĐÃ TỰ ĐỘNG CHẶN LỘ GIÁ VỐN MẬT</Badge>
                    ) : (
                      <Badge tone="success">Số liệu khớp 100% tồn kho AMIS</Badge>
                    )}
                  </div>
                </div>
                <MarkdownReport content={reply.answerMarkdown} />
              </div>
            ) : (
              <div className="py-7 text-center">
                <p className="text-xs font-semibold text-slate-300">
                  Hãy bấm thử 1 trong 4 ô câu hỏi mẫu ngay phía trên!
                </p>
                <p className="mt-1 text-[11px] text-slate-400">
                  Bạn sẽ thấy AI báo chính xác số lượng tồn từng kho và tự động từ chối nếu Nhân viên Sale hỏi Giá vốn nhập xưởng.
                </p>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
