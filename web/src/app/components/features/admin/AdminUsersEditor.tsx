import { useEffect, useState, type FormEvent } from 'react';
import { Plus, RefreshCw, Shield, Trash2, UserCheck } from 'lucide-react';
import type { AuthUser, UserRole } from '../../../types/studio';
import { apiClient, ROLE_OPTIONS } from '../../../utils/api-client';
import { Badge } from '../../ui/Badge';

interface AdminUsersEditorProps {
  onNotice: (notice: { tone: 'ok' | 'err'; text: string }) => void;
}

/** Bảng quản trị đa tài khoản Admin & phân quyền RBAC lưu trên SQLite WAL */
export function AdminUsersEditor({ onNotice }: AdminUsersEditorProps) {
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('product_growth');
  const [isAdmin, setIsAdmin] = useState(false);

  async function loadUsers() {
    setLoading(true);
    try {
      const res = await apiClient.getAdminUsers();
      setUsers(res.users || []);
    } catch (err) {
      onNotice({ tone: 'err', text: err instanceof Error ? err.message : 'Không tải được danh sách tài khoản.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadUsers();
  }, []);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    try {
      const res = await apiClient.createAdminUser({ email, displayName, password, role, isAdmin });
      setEmail('');
      setDisplayName('');
      setPassword('');
      setIsAdmin(false);
      onNotice({ tone: 'ok', text: res.message });
      await loadUsers();
    } catch (err) {
      onNotice({ tone: 'err', text: err instanceof Error ? err.message : 'Không thể tạo tài khoản mới.' });
    }
  }

  async function handlePatch(user: AuthUser, patch: Partial<AuthUser>) {
    try {
      const res = await apiClient.updateAdminUser(user.id, patch);
      onNotice({ tone: 'ok', text: res.message });
      await loadUsers();
    } catch (err) {
      onNotice({ tone: 'err', text: err instanceof Error ? err.message : 'Không thể cập nhật tài khoản.' });
    }
  }

  async function handleDelete(user: AuthUser) {
    try {
      const res = await apiClient.deleteAdminUser(user.id);
      onNotice({ tone: 'ok', text: res.message });
      await loadUsers();
    } catch (err) {
      onNotice({ tone: 'err', text: err instanceof Error ? err.message : 'Không thể xóa tài khoản.' });
    }
  }

  return (
    <section className="space-y-4">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-white">Thêm tài khoản mới (Hỗ trợ đa Admin & SSO Email Mapping)</h3>
            <p className="text-xs text-slate-400">
              Khi người dùng đăng nhập Google OAuth2 hoặc Lark SSO bằng email trùng khớp, hệ thống tự động gán đúng vai trò RBAC bên dưới.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadUsers()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Tải lại
          </button>
        </div>

        <form onSubmit={handleCreate} className="grid grid-cols-1 gap-2.5 md:grid-cols-12">
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Email (vd: lead@apero.vn)"
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white md:col-span-3"
          />
          <input
            type="text"
            required
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Họ tên hiển thị"
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white md:col-span-3"
          />
          <input
            type="password"
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Mật khẩu (>=6 ký tự)"
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white md:col-span-2"
          />
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as UserRole)}
            className="rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white md:col-span-2"
          >
            {ROLE_OPTIONS.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
          <div className="flex items-center justify-between gap-2 md:col-span-2">
            <label className="flex items-center gap-1.5 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={isAdmin}
                onChange={(e) => setIsAdmin(e.target.checked)}
                className="accent-indigo-500"
              />
              Admin
            </label>
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
            >
              <Plus className="h-3.5 w-3.5" />
              Tạo
            </button>
          </div>
        </form>
      </div>

      <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
        <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-white">
          <UserCheck className="h-4 w-4 text-emerald-400" />
          Danh sách Tài khoản & Phân quyền ({users.length})
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="px-3 py-2">Email & Họ tên</th>
                <th className="px-3 py-2">Nguồn SSO</th>
                <th className="px-3 py-2">Vai trò RBAC</th>
                <th className="px-3 py-2">Quyền / Trạng thái</th>
                <th className="px-3 py-2 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 text-slate-200">
              {users.map((u) => (
                <tr key={u.id} className="hover:bg-slate-800/30">
                  <td className="px-3 py-2.5">
                    <div className="font-semibold text-white">{u.displayName}</div>
                    <div className="font-mono text-[11px] text-slate-400">{u.email}</div>
                  </td>
                  <td className="px-3 py-2.5">
                    <Badge tone={u.provider === 'local' ? 'neutral' : 'indigo'}>{u.provider.toUpperCase()}</Badge>
                  </td>
                  <td className="px-3 py-2.5">
                    <select
                      value={u.role}
                      onChange={(e) => void handlePatch(u, { role: e.target.value as UserRole })}
                      className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
                    >
                      {ROLE_OPTIONS.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.id}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handlePatch(u, { isAdmin: !u.isAdmin })}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-semibold ${
                          u.isAdmin
                            ? 'border-indigo-500/50 bg-indigo-600/25 text-indigo-200'
                            : 'border-slate-700 bg-slate-950 text-slate-400'
                        }`}
                      >
                        <Shield className="h-3 w-3" />
                        {u.isAdmin ? 'Admin' : 'Member'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handlePatch(u, { active: !u.active })}
                        className={`rounded-lg border px-2 py-0.5 text-[11px] font-semibold ${
                          u.active
                            ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300'
                            : 'border-rose-500/40 bg-rose-950/40 text-rose-300'
                        }`}
                      >
                        {u.active ? 'Hoạt động' : 'Đã khóa'}
                      </button>
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => void handleDelete(u)}
                      aria-label="Xóa tài khoản"
                      className="rounded-lg border border-rose-500/35 p-1.5 text-rose-300 hover:bg-rose-950/50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
