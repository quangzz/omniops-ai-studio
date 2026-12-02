import { Lock, Plus, Save, Trash2 } from 'lucide-react';
import type { KnowledgeDoc } from '../../../types/studio';

interface AdminKnowledgeEditorProps {
  docs: KnowledgeDoc[];
  onChange: (next: KnowledgeDoc[]) => void;
  onSave: () => Promise<void>;
  saving: boolean;
}

const ALL_DEPTS = ['all', 'bgd', 'ke_toan', 'product_growth', 'marketing', 'sale', 'kho', 'hcns'];

/** Trình chỉnh sửa Kho Tri thức & Ma trận Phân quyền RBAC (tác động trực tiếp vào RAG_Policy_Agent trên n8n) */
export function AdminKnowledgeEditor({ docs, onChange, onSave, saving }: AdminKnowledgeEditorProps) {
  function handleUpdate(index: number, patch: Partial<KnowledgeDoc>) {
    onChange(docs.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }

  function handleToggleDept(index: number, dept: string) {
    const current = docs[index].allowed_depts || [];
    const exists = current.includes(dept);
    const nextDepts = exists ? current.filter((d) => d !== dept) : [...current, dept];
    handleUpdate(index, { allowed_depts: nextDepts.length > 0 ? nextDepts : ['bgd'] });
  }

  function handleAddDoc() {
    const nextCode = `SOP-NEW-0${docs.length + 1} (v2026.12)`;
    onChange([
      ...docs,
      {
        doc_id: nextCode,
        category: 'Quy định mới',
        title: 'Quy định sản phẩm / vận hành mới thêm từ /admin',
        allowed_depts: ['all', 'bgd', 'product_growth'],
        keywords: ['sop-new', 'quy dinh moi', 'apero'],
        content: 'Nhập nội dung chính sách hoặc quy định nội bộ tại đây để RAG_Policy_Agent tra cứu tức thì.',
      },
    ]);
  }

  function handleDelete(index: number) {
    if (docs.length <= 1) return;
    onChange(docs.filter((_, i) => i !== index));
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/75 p-4">
        <div>
          <h3 className="text-sm font-bold text-white">Kho Tri thức & Ma trận Phân quyền RBAC ({docs.length} tài liệu)</h3>
          <p className="text-xs text-slate-400">
            Bỏ tích <code className="font-mono text-rose-300">all</code> và chỉ chọn <code className="font-mono text-rose-300">bgd / ke_toan</code> để tạo tài liệu MẬT chặn các phòng ban khác ngay lập tức.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleAddDoc}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700"
          >
            <Plus className="h-3.5 w-3.5" />
            Thêm tài liệu SOP
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void onSave()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Đang lưu...' : 'Lưu Kho Tri thức'}
          </button>
        </div>
      </div>

      <div className="space-y-3">
        {docs.map((doc, idx) => {
          const isSecret = !doc.allowed_depts.includes('all');
          return (
            <div
              key={`${doc.doc_id}-${idx}`}
              className={`rounded-2xl border p-4 ${
                isSecret ? 'border-rose-500/35 bg-rose-950/15' : 'border-slate-800 bg-slate-900/75'
              }`}
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {isSecret && <Lock className="h-3.5 w-3.5 text-rose-400" />}
                  <span className="font-mono text-xs font-bold text-white">{doc.doc_id}</span>
                  {isSecret && (
                    <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] font-bold text-rose-300">
                      GIỚI HẠN RBAC
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  disabled={docs.length <= 1}
                  onClick={() => handleDelete(idx)}
                  aria-label="Xóa tài liệu"
                  className="rounded-lg border border-rose-500/35 bg-rose-950/30 p-1.5 text-rose-300 hover:bg-rose-900/50 disabled:opacity-35"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-400">Mã tài liệu (doc_id)</label>
                  <input
                    type="text"
                    value={doc.doc_id}
                    onChange={(e) => handleUpdate(idx, { doc_id: e.target.value })}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-400">Nhóm danh mục</label>
                  <input
                    type="text"
                    value={doc.category}
                    onChange={(e) => handleUpdate(idx, { category: e.target.value })}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-400">Từ khóa khớp nhanh (cách nhau dấu phẩy)</label>
                  <input
                    type="text"
                    value={(doc.keywords || []).join(', ')}
                    onChange={(e) =>
                      handleUpdate(idx, {
                        keywords: e.target.value
                          .split(',')
                          .map((k) => k.trim())
                          .filter(Boolean),
                      })
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div className="mt-3">
                <label className="mb-1 block text-[11px] font-semibold text-slate-400">Tiêu đề quy định</label>
                <input
                  type="text"
                  value={doc.title}
                  onChange={(e) => handleUpdate(idx, { title: e.target.value })}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-indigo-500"
                />
              </div>

              <div className="mt-3">
                <label className="mb-1 block text-[11px] font-semibold text-slate-400">Nội dung chi tiết (RAG trả cho Agent)</label>
                <textarea
                  rows={2}
                  value={doc.content}
                  onChange={(e) => handleUpdate(idx, { content: e.target.value })}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs leading-relaxed text-white outline-none focus:border-indigo-500"
                />
              </div>

              <div className="mt-3">
                <span className="mb-1.5 block text-[11px] font-semibold text-slate-400">Phòng ban được phép xem (RBAC ACL):</span>
                <div className="flex flex-wrap gap-1.5">
                  {ALL_DEPTS.map((dept) => {
                    const checked = doc.allowed_depts.includes(dept);
                    return (
                      <button
                        key={dept}
                        type="button"
                        onClick={() => handleToggleDept(idx, dept)}
                        className={`rounded-lg border px-2.5 py-1 font-mono text-[11px] font-semibold transition ${
                          checked
                            ? dept === 'all'
                              ? 'border-emerald-500/50 bg-emerald-600/25 text-emerald-200'
                              : 'border-indigo-500/60 bg-indigo-600/30 text-indigo-100'
                            : 'border-slate-700 bg-slate-950 text-slate-500 hover:text-slate-300'
                        }`}
                      >
                        {checked ? '✓ ' : ''}
                        {dept}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
