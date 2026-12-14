import { useState } from 'react';
import { Database, Landmark, MessageSquareHeart, Sparkles } from 'lucide-react';
import type { DatasetSummaryResponse, UserRole } from '../../types/studio';
import { ErpFinanceView } from './erp/ErpFinanceView';
import { DataWorkspaceView } from './DataWorkspaceView';
import { AmisNoApiBridgeView } from './amis/AmisNoApiBridgeView';
import { GrowthStudioView } from './GrowthStudioView';

interface FinanceDepartmentViewProps {
  userRole: UserRole;
  dataset: DatasetSummaryResponse | null;
  onDatasetUpdated: () => Promise<void>;
}

/** Không gian Phòng Tài chính & Kế toán: gom gọn P&L/Công nợ/MISA + Tải Excel/CSV Đối soát 3 chiều */
export function FinanceDepartmentView({ userRole, dataset, onDatasetUpdated }: FinanceDepartmentViewProps) {
  const [subTab, setSubTab] = useState<'finance' | 'reconcile'>('finance');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setSubTab('finance')}
          className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-bold transition ${
            subTab === 'finance'
              ? 'border-indigo-500 bg-indigo-600 text-white'
              : 'border-slate-800 bg-slate-900/75 text-slate-300 hover:border-slate-700'
          }`}
        >
          <Landmark className="h-4 w-4" />
          P&amp;L, Sổ quỹ, Công nợ AR/AP &amp; MISA AMIS
        </button>
        <button
          type="button"
          onClick={() => setSubTab('reconcile')}
          className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-bold transition ${
            subTab === 'reconcile'
              ? 'border-indigo-500 bg-indigo-600 text-white'
              : 'border-slate-800 bg-slate-900/75 text-slate-300 hover:border-slate-700'
          }`}
        >
          <Database className="h-4 w-4" />
          Nạp file Excel/CSV &amp; Đối soát 3 chiều
        </button>
      </div>

      {subTab === 'finance' ? (
        <ErpFinanceView userRole={userRole} />
      ) : (
        <DataWorkspaceView dataset={dataset} onDatasetUpdated={onDatasetUpdated} />
      )}
    </div>
  );
}

interface CskhMarketingViewProps {
  dataset: DatasetSummaryResponse | null;
  isRunning: boolean;
  onDatasetUpdated: () => Promise<void>;
  onTriggerGrowthAgent: (prompt: string) => void;
}

/** Không gian Phòng CSKH & Marketing: gom gọn Chăm sóc Zalo ZNS & Bảo hành + Đánh giá khách & AI Creative */
export function CskhMarketingView({
  dataset,
  isRunning,
  onDatasetUpdated,
  onTriggerGrowthAgent,
}: CskhMarketingViewProps) {
  const [subTab, setSubTab] = useState<'zalo' | 'growth'>('zalo');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setSubTab('zalo')}
          className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-bold transition ${
            subTab === 'zalo'
              ? 'border-indigo-500 bg-indigo-600 text-white'
              : 'border-slate-800 bg-slate-900/75 text-slate-300 hover:border-slate-700'
          }`}
        >
          <MessageSquareHeart className="h-4 w-4" />
          Chăm sóc Zalo ZNS, Bảo hành &amp; Trợ lý Khách hàng
        </button>
        <button
          type="button"
          onClick={() => setSubTab('growth')}
          className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-bold transition ${
            subTab === 'growth'
              ? 'border-indigo-500 bg-indigo-600 text-white'
              : 'border-slate-800 bg-slate-900/75 text-slate-300 hover:border-slate-700'
          }`}
        >
          <Sparkles className="h-4 w-4" />
          Phân tích Đánh giá Khách hàng &amp; Nội dung AI
        </button>
      </div>

      {subTab === 'zalo' ? (
        <AmisNoApiBridgeView sectionMode="touchpoint" onDatasetUpdated={onDatasetUpdated} />
      ) : (
        <GrowthStudioView dataset={dataset} isRunning={isRunning} onTriggerGrowthAgent={onTriggerGrowthAgent} />
      )}
    </div>
  );
}
