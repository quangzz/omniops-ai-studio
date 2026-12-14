import { useRef, type ChangeEvent } from 'react';
import {
  Bot,
  CheckCircle2,
  Download,
  FolderSync,
  Loader2,
  Send,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import type { AmisBridgeOverview } from '../../../types/studio';
import { formatVnd, resolveApiUrl } from '../../../utils/api-client';
import { Badge } from '../../ui/Badge';

interface AmisIngestionPanelProps {
  data: AmisBridgeOverview | null;
  busyAction: string;
  onDropWatchFolder: () => void;
  onRunRpaPull: () => void;
  onUploadCsv: (content: string, fileName: string, xlsxBase64?: string) => void;
  onSimulateStage: (orderNo: string, nextStage: string) => void;
}

/** Khối Bước 1 & Bước 2: Lấy dữ liệu MISA AMIS (.csv hoặc Excel .xlsx) -> Tồn kho 2 điểm & Đơn hàng kích hoạt Zalo */
export function AmisIngestionPanel({
  data,
  busyAction,
  onDropWatchFolder,
  onRunRpaPull,
  onUploadCsv,
  onSimulateStage,
}: AmisIngestionPanelProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const latestRun = data?.runs?.[0] || null;

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.name.toLowerCase().endsWith('.xlsx')) {
      const reader = new FileReader();
      reader.onload = () => {
        const resultStr = typeof reader.result === 'string' ? reader.result : '';
        onUploadCsv('', file.name, resultStr);
      };
      reader.readAsDataURL(file);
    } else {
      const text = await file.text();
      onUploadCsv(text, file.name);
    }
    e.target.value = '';
  }

  return (
    <div className="space-y-5">
      {/* BƯỚC 1: 2 cách lấy dữ liệu MISA AMIS khi chưa có cổng API */}
      <div id="amis-step-1" className="scroll-mt-20 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-extrabold text-white">BƯỚC 1</span>
          <h3 className="text-sm font-extrabold text-white sm:text-base">
            Lấy dữ liệu tự động từ MISA AMIS (Chọn thử 1 trong 2 cách bên dưới)
          </h3>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <section className="rounded-2xl border border-indigo-500/35 bg-slate-900/80 p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-indigo-300">Cách 1 · Đọc tự động File Excel/CSV xuất từ AMIS</span>
              <Badge tone="success">Tự quét mỗi 4 giây</Badge>
            </div>
            <h4 className="mt-1.5 text-sm font-bold text-white">
              Kế toán/Thủ kho xuất file AMIS vào thư mục chung → Hệ thống tự nạp ngay
            </h4>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">
              Đơn giản nhất, áp dụng được ngay trong 1 ngày: chỉ cần lưu file báo cáo từ AMIS ra thư mục máy tính (hoặc tải file lên đây), hệ thống tự khớp mã hàng và cập nhật kho.
            </p>

            <input
              ref={fileRef}
              type="file"
              accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="hidden"
              onChange={handleFileChange}
            />

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={onDropWatchFolder}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow-md shadow-indigo-600/20 transition hover:bg-indigo-500 disabled:opacity-50"
              >
                {busyAction === 'watch' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FolderSync className="h-3.5 w-3.5" />
                )}
                Thử nạp File AMIS mới (1 bấm)
              </button>
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:border-indigo-500"
              >
                <Upload className="h-3.5 w-3.5" />
                Tải file CSV / Excel (.xlsx)
              </button>
              <a
                href={resolveApiUrl('/api/amis-bridge/sample-csv')}
                download="MISA_AMIS_Export_Kho_DonHang_Mau.csv"
                className="inline-flex items-center gap-1 rounded-xl border border-slate-700 px-3 py-2 text-xs font-semibold text-slate-300 transition hover:text-white"
              >
                <Download className="h-3.5 w-3.5" />
                Tải file mẫu
              </a>
            </div>
          </section>

          <section className="rounded-2xl border border-emerald-500/35 bg-slate-900/80 p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-emerald-300">Cách 2 · Robot tự động đọc trên Web MISA AMIS</span>
              <Badge tone="neutral">Tài khoản Chỉ-Xem an toàn</Badge>
            </div>
            <h4 className="mt-1.5 text-sm font-bold text-white">
              Robot tự đăng nhập Web AMIS định kỳ 15 phút/lần để lấy Tồn kho &amp; Đơn mới
            </h4>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">
              Nhân viên không cần thao tác tay. Robot chỉ dùng tài khoản chỉ-đọc (Read-Only) nên an toàn tuyệt đối cho sổ kế toán gốc trên MISA AMIS.
            </p>

            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={onRunRpaPull}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-md shadow-emerald-600/20 transition hover:bg-emerald-500 disabled:opacity-50"
              >
                {busyAction === 'rpa' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Bot className="h-3.5 w-3.5" />}
                Thử chạy Robot quét Web AMIS
              </button>
              <span className="text-[11px] text-slate-400">
                (Bấm 2 lần liên tiếp để thấy hệ thống tự chặn gửi trùng tin Zalo)
              </span>
            </div>
          </section>
        </div>

        {/* Tóm tắt kết quả phiên đồng bộ vừa chạy */}
        {latestRun && (
          <section className="rounded-2xl border border-slate-800 bg-slate-950/75 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-white">
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                Kết quả lần lấy dữ liệu gần nhất: <span className="text-indigo-300">{latestRun.source_label}</span>
              </div>
              <span className="font-mono text-[11px] text-slate-400">Mã phiên: {latestRun.job_id}</span>
            </div>
            <ul className="mt-2 space-y-1 text-xs text-slate-300">
              {latestRun.steps.map((step, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="mt-0.5 font-mono text-[11px] text-indigo-400">{i + 1}.</span>
                  <span>{step}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      {/* BƯỚC 2: Bảng Tồn kho 2 Kho & Bảng Đơn hàng Khách hàng đồng bộ từ MISA AMIS */}
      <div id="amis-step-2" className="scroll-mt-20 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-extrabold text-white">BƯỚC 2</span>
          <h3 className="text-sm font-extrabold text-white sm:text-base">
            Dữ liệu Tồn kho &amp; Đơn hàng đã chuẩn hóa (Sẵn sàng phục vụ Sale &amp; Khách hàng)
          </h3>
        </div>

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <section className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-white">Tồn kho Thực tế tại 2 Kho (Đã ẩn Giá vốn nhập xưởng)</h4>
              <Badge tone="success">Tra cứu tức thì</Badge>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 text-[11px] text-slate-400">
                  <tr>
                    <th className="pb-2 pr-2">Mã Web / Mã AMIS</th>
                    <th className="pb-2 pr-2">Sản phẩm &amp; Giá niêm yết</th>
                    <th className="pb-2 pr-2">Điểm kho</th>
                    <th className="pb-2 text-right">Có sẵn</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {(data?.inventory || []).map((row) => (
                    <tr key={`${row.warehouse_code}-${row.sku}`}>
                      <td className="py-2.5 pr-2 font-mono text-[11px]">
                        <div className="font-bold text-indigo-300">{row.sku}</div>
                        <div className="text-slate-500">{row.amis_code}</div>
                      </td>
                      <td className="py-2.5 pr-2">
                        <div className="font-semibold text-slate-100">{row.name}</div>
                        <div className="text-[11px] text-emerald-300">{formatVnd(row.sell_price_vnd)}</div>
                      </td>
                      <td className="py-2.5 pr-2 text-[11px] text-slate-300">{row.warehouse_code}</td>
                      <td className="py-2.5 text-right font-mono text-sm font-extrabold text-emerald-400">
                        {row.available}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-white">Đơn hàng từ AMIS → Bấm gửi thử Zalo cho Khách</h4>
              <span className="inline-flex items-center gap-1 text-[11px] text-amber-300">
                <ShieldCheck className="h-3.5 w-3.5" />
                Tự chặn nếu bấm gửi trùng
              </span>
            </div>
            <div className="space-y-2.5">
              {(data?.orders || []).slice(0, 4).map((ord) => (
                <div key={ord.order_no} className="rounded-xl border border-slate-800 bg-slate-950/75 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono text-xs font-bold text-indigo-300">{ord.order_no}</span>
                      <span className="mx-1.5 text-slate-600">•</span>
                      <span className="text-xs font-semibold text-white">{ord.customer_name}</span>
                      <span className="ml-1.5 font-mono text-[11px] text-slate-400">({ord.customer_phone})</span>
                    </div>
                    <span className="font-mono text-xs font-bold text-emerald-300">{formatVnd(ord.subtotal_vnd)}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-400">{ord.note}</span>
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          ['ORDER_CONFIRMED', '1. Báo xác nhận'],
                          ['WAREHOUSE_DISPATCHED', '2. Báo xuất kho'],
                          ['WARRANTY_ACTIVATED', '3. Cấp Bảo hành 36T'],
                        ] as const
                      ).map(([st, lbl]) => (
                        <button
                          key={st}
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() => onSimulateStage(ord.order_no, st)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] font-semibold text-slate-200 transition hover:border-indigo-500 hover:bg-indigo-600/20 hover:text-white"
                        >
                          <Send className="h-2.5 w-2.5 text-indigo-400" />
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
