import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Download, Mail, Send, Settings2, X } from 'lucide-react';
import type { EmailDispatchResponse, StudioMode } from '../../types/studio';
import { apiClient, resolveApiUrl } from '../../utils/api-client';

interface EmailReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  jobId?: string;
  mode: StudioMode;
  onSentSuccess?: () => void;
}

/** Hộp thoại gửi file CSV báo cáo qua Email (hỗ trợ SMTP thực hoặc đóng gói RFC-2822 .eml mở thẳng) */
export function EmailReportModal({ isOpen, onClose, jobId, mode, onSentSuccess }: EmailReportModalProps) {
  const [toEmail, setToEmail] = useState('quangsicmedia@gmail.com');
  const [subject, setSubject] = useState('');
  const [note, setNote] = useState(
    'Kính gửi Anh/Chị,\n\nĐính kèm file CSV báo cáo chuẩn Excel được tổng hợp tự động bởi đội ngũ Multi-Agent trên OmniOps AI Studio.\n\nTrân trọng,\nPhạm Phúc Quang'
  );
  const [showSmtp, setShowSmtp] = useState(false);
  const [smtpHost, setSmtpHost] = useState('smtp.gmail.com');
  const [smtpPort, setSmtpPort] = useState(465);
  const [smtpUser, setSmtpUser] = useState('');
  const [smtpPass, setSmtpPass] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [result, setResult] = useState<EmailDispatchResponse | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const nowText = new Date().toLocaleString('vi-VN');
    setSubject(
      mode === 'growth'
        ? `[OmniOps AI Studio] Báo cáo App Review Insight & Growth (${nowText})`
        : `[OmniOps AI Studio] Báo cáo Đối soát Đơn hàng & Tiến độ 5 Phòng (${nowText})`
    );
    setErrorMsg('');
    setResult(null);

    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, mode, onClose]);

  if (!isOpen) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg('');
    setIsSending(true);
    try {
      const res = await apiClient.sendReportEmail({
        toEmail,
        subject,
        note,
        jobId,
        mode,
        smtpOverride:
          showSmtp && smtpUser && smtpPass
            ? { host: smtpHost, port: Number(smtpPort), user: smtpUser, pass: smtpPass }
            : undefined,
      });
      setResult(res);
      onSentSuccess?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể gửi email báo cáo.');
    } finally {
      setIsSending(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-500/20 text-indigo-300">
              <Mail className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">Gửi file CSV báo cáo qua Email</h3>
              <p className="text-xs text-slate-400">Đính kèm tự động file CSV UTF-8 BOM mới nhất</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-300">Email người nhận</label>
            <input
              type="email"
              required
              value={toEmail}
              onChange={(e) => setToEmail(e.target.value)}
              placeholder="vd: ngocpt@apero.vn hoặc quangsicmedia@gmail.com"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-indigo-500"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-300">Tiêu đề Email</label>
            <input
              type="text"
              required
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-indigo-500"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-300">Nội dung thư</label>
            <textarea
              rows={4}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white outline-none focus:border-indigo-500"
            />
          </div>

          {/* Tùy chọn nhập nhanh Gmail SMTP App Password nếu muốn gửi trực tiếp */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <button
              type="button"
              onClick={() => setShowSmtp((prev) => !prev)}
              className="flex w-full items-center justify-between text-xs font-semibold text-slate-300"
            >
              <span className="inline-flex items-center gap-1.5">
                <Settings2 className="h-3.5 w-3.5 text-indigo-400" />
                Tùy chọn cấu hình Gmail SMTP gửi thẳng (không bắt buộc khi demo)
              </span>
              <span className="text-indigo-400">{showSmtp ? 'Ẩn' : 'Mở rộng'}</span>
            </button>

            {showSmtp && (
              <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <input
                  type="text"
                  value={smtpHost}
                  onChange={(e) => setSmtpHost(e.target.value)}
                  placeholder="smtp.gmail.com"
                  className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
                />
                <input
                  type="number"
                  value={smtpPort}
                  onChange={(e) => setSmtpPort(Number(e.target.value))}
                  placeholder="465"
                  className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
                />
                <input
                  type="email"
                  value={smtpUser}
                  onChange={(e) => setSmtpUser(e.target.value)}
                  placeholder="Gmail của bạn"
                  className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
                />
                <input
                  type="password"
                  value={smtpPass}
                  onChange={(e) => setSmtpPass(e.target.value)}
                  placeholder="App Password 16 ký tự"
                  className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
                />
              </div>
            )}
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-200">
              {errorMsg}
            </div>
          )}

          {result && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/35 p-3.5 text-xs text-emerald-100">
              <div className="flex items-center gap-2 font-semibold text-emerald-300">
                <CheckCircle2 className="h-4 w-4" />
                {result.deliveryMode === 'GMAIL_OAUTH2'
                  ? 'Đã gửi Email qua Gmail OAuth2 REST API thành công!'
                  : result.deliveryMode === 'REAL_SMTP'
                    ? 'Đã gửi Email SMTP thành công!'
                    : 'Đã đóng gói Email đính kèm CSV sẵn sàng!'}
              </div>
              <p className="mt-1 leading-relaxed text-emerald-100/90">{result.message}</p>
              {result.emlDownloadUrl && (
                <a
                  href={resolveApiUrl(result.emlDownloadUrl)}
                  download={result.emlFileName}
                  className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                >
                  <Download className="h-3.5 w-3.5" />
                  Tải gói thư .EML (đính kèm sẵn CSV)
                </a>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800"
            >
              Đóng
            </button>
            <button
              type="submit"
              disabled={isSending}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              {isSending ? 'Đang xử lý gửi...' : 'Gửi Báo cáo kèm CSV'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
