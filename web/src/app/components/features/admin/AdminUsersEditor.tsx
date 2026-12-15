import { useEffect, useState, type FormEvent } from 'react';
import { Crown, KeyRound, Plus, RefreshCw, Shield, Trash2, User, UserCheck } from 'lucide-react';
import type { AdminLevel, AuthUser, UserRole } from '../../../types/studio';
import { apiClient, ROLE_OPTIONS } from '../../../utils/api-client';
import { Badge } from '../../ui/Badge';

interface AdminUsersEditorProps {
  onNotice: (notice: { tone: 'ok' | 'err'; text: string }) => void;
}

const LEVEL_META: Record<AdminLevel, { label: string; badgeCls: string }> = {
  superadmin: { label: 'SuperAdmin', badgeCls: 'border-amber-500/50 bg-amber-950/40 text-amber-300' },
  admin: { label: 'Admin', badgeCls: 'border-indigo-500/50 bg-indigo-950/40 text-indigo-300' },
  staff: { label: 'Nhân viên', badgeCls: 'border-slate-700 bg-slate-950 text-slate-300' },
};

/** Quản trị Tài khoản 3 Cấp Quyền (SuperAdmin > Admin > Nhân viên) chống leo thang đặc quyền */
export function AdminUsersEditor({ onNotice }: AdminUsersEditorProps) {
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [actorIsSuperAdmin, setActorIsSuperAdmin] = useState(true);
  const [filterLevel, setFilterLevel] = useState<'all' | AdminLevel>('all');
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('sale');
  const [adminLevel, setAdminLevel] = useState<AdminLevel>('staff');

  async function loadUsers() {
    setLoading(true);
    try {
      const res = await apiClient.getAdminUsers();
      setUsers(res.users || []);
      setActorIsSuperAdmin(res.actorIsSuperAdmin ?? true);
      if (res.actorIsSuperAdmin === false) setAdminLevel('staff');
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
      const res = await apiClient.createAdminUser({
        email,
        displayName,
        password,
        role,
        adminLevel: actorIsSuperAdmin ? adminLevel : 'staff',
        isAdmin: actorIsSuperAdmin ? adminLevel !== 'staff' : false,
      });
      setEmail('');
      setDisplayName('');
      setPassword('');
      setAdminLevel('staff');
      onNotice({ tone: 'ok', text: res.message });
      await loadUsers();
    } catch (err) {
      onNotice({ tone: 'err', text: err instanceof Error ? err.message : 'Không thể tạo tài khoản mới.' });
    }
  }

  async function handlePatch(user: AuthUser, patch: Partial<AuthUser> & { password?: string }) {
    try {
      const res = await apiClient.updateAdminUser(user.id, patch);
      onNotice({ tone: 'ok', text: res.message });
      await loadUsers();
    } catch (err) {
      onNotice({ tone: 'err', text: err instanceof Error ? err.message : 'Không thể cập nhật tài khoản.' });
    }
  }

  async function handleQuickResetPw(user: AuthUser) {
    const nextPw = window.prompt(`Nhập mật khẩu mới (>= 6 ký tự) cho ${user.email}:`, 'OmniOps@2026');
    if (!nextPw) return;
    await handlePatch(user, { password: nextPw.trim() });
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

  const getLevel = (u: AuthUser): AdminLevel => u.adminLevel || (u.isSuperAdmin ? 'superadmin' : u.isAdmin ? 'admin' : 'staff');
  const visibleUsers = users.filter((u) => filterLevel === 'all' || getLevel(u) === filterLevel);
  const superCount = users.filter((u) => getLevel(u) === 'superadmin').length;
  const adminCount = users.filter((u) => getLevel(u) === 'admin').length;
  const staffCount = users.filter((u) => getLevel(u) === 'staff').length;

  return (
    <section className="space-y-4">
      {/* Thẻ giải thích Ma trận 3 Cấp Quyền */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <div className="rounded-2xl border border-amber-500/35 bg-amber-950/25 p-3.5 text-xs">
          <div className="flex items-center gap-1.5 font-bold text-amber-300">
            <Crown className="h-4 w-4" /> SuperAdmin ({superCount})
          </div>
          <p className="mt-1 text-[11px] text-slate-300">
            Toàn quyền tối cao: quản lý Admin/SuperAdmin, cấu hình AI Local LAN, API Keys Connectors &amp; Reset hệ thống.
          </p>
        </div>
        <div className="rounded-2xl border border-indigo-500/35 bg-indigo-950/25 p-3.5 text-xs">
          <div className="flex items-center gap-1.5 font-bold text-indigo-300">
            <Shield className="h-4 w-4" /> Admin Vận hành ({adminCount})
          </div>
          <p className="mt-1 text-[11px] text-slate-300">
            Quản lý tài khoản Nhân viên (Staff), Playbook tự động hóa, Kho tri thức RAG; không được sửa Admin/SuperAdmin hay AI LAN.
          </p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-3.5 text-xs">
          <div className="flex items-center gap-1.5 font-bold text-slate-200">
            <User className="h-4 w-4" /> Nhân viên Phòng ban ({staffCount})
          </div>
          <p className="mt-1 text-[11px] text-slate-400">
            Chỉ thấy đúng không gian phòng ban của mình; bị chặn `/admin`; Sale/Kho bị khóa cứng tài liệu mật `MAT-KT-99`.
          </p>
        </div>
      </div>

      {/* Form tạo tài khoản mới */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-white">Tạo tài khoản Nhân viên / Quản trị mới</h3>
            <p className="text-xs text-slate-400">
              Quyền đang thao tác:{' '}
              <strong className={actorIsSuperAdmin ? 'text-amber-300' : 'text-indigo-300'}>
                {actorIsSuperAdmin ? 'SuperAdmin (được tạo mọi cấp)' : 'Admin (chỉ tạo tài khoản Nhân viên)'}
              </strong>
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadUsers()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Tải lại
          </button>
        </div>

        <form onSubmit={handleCreate} className="grid grid-cols-1 gap-2.5 md:grid-cols-12">
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email (vd: sale2@omniops.vn)" className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white md:col-span-3" />
          <input type="text" required value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Họ tên & Chức danh" className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white md:col-span-3" />
          <input type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Mật khẩu (>=6 ký tự)" className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white md:col-span-2" />
          <select value={role} onChange={(e) => setRole(e.target.value as UserRole)} className="rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white md:col-span-2">
            {ROLE_OPTIONS.map((r) => (
              <option key={r.id} value={r.id}>{r.label}</option>
            ))}
          </select>
          <div className="flex items-center gap-1.5 md:col-span-2">
            <select value={actorIsSuperAdmin ? adminLevel : 'staff'} disabled={!actorIsSuperAdmin} onChange={(e) => setAdminLevel(e.target.value as AdminLevel)} className="w-full rounded-xl border border-slate-700 bg-slate-950 px-2 py-2 text-xs text-white disabled:opacity-60">
              <option value="staff">Nhân viên</option>
              {actorIsSuperAdmin && <option value="admin">Admin</option>}
              {actorIsSuperAdmin && <option value="superadmin">SuperAdmin</option>}
            </select>
            <button type="submit" className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-500">
              <Plus className="h-3.5 w-3.5" /> Tạo
            </button>
          </div>
        </form>
      </div>

      {/* Bảng danh sách tài khoản + lọc cấp quyền */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-bold text-white">
            <UserCheck className="h-4 w-4 text-emerald-400" />
            Danh sách Tài khoản ({visibleUsers.length}/{users.length})
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {([['all', 'Tất cả'], ['superadmin', 'SuperAdmin'], ['admin', 'Admin'], ['staff', 'Nhân viên']] as const).map(
              ([id, lbl]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setFilterLevel(id)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                    filterLevel === id ? 'bg-indigo-600 text-white' : 'border border-slate-700 bg-slate-950 text-slate-300'
                  }`}
                >
                  {lbl}
                </button>
              )
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="px-3 py-2">Họ tên &amp; Email</th>
                <th className="px-3 py-2">Phòng ban RBAC</th>
                <th className="px-3 py-2">Cấp Quản trị</th>
                <th className="px-3 py-2">Trạng thái</th>
                <th className="px-3 py-2 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 text-slate-200">
              {visibleUsers.map((u) => {
                const lvl = getLevel(u);
                const lockedByHierarchy = !actorIsSuperAdmin && lvl !== 'staff';
                return (
                  <tr key={u.id} className="hover:bg-slate-800/30">
                    <td className="px-3 py-2.5">
                      <div className="font-semibold text-white">{u.displayName}</div>
                      <div className="font-mono text-[11px] text-slate-400">{u.email}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      <select
                        value={u.role}
                        disabled={lockedByHierarchy}
                        onChange={(e) => void handlePatch(u, { role: e.target.value as UserRole })}
                        className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white disabled:opacity-50"
                      >
                        {ROLE_OPTIONS.map((r) => (
                          <option key={r.id} value={r.id}>{r.label}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 py-2.5">
                      {actorIsSuperAdmin ? (
                        <select
                          value={lvl}
                          onChange={(e) => void handlePatch(u, { adminLevel: e.target.value as AdminLevel })}
                          className={`rounded-lg border px-2 py-1 text-[11px] font-bold ${LEVEL_META[lvl].badgeCls}`}
                        >
                          <option value="superadmin">SuperAdmin</option>
                          <option value="admin">Admin</option>
                          <option value="staff">Nhân viên</option>
                        </select>
                      ) : (
                        <Badge tone={lvl === 'superadmin' ? 'warning' : lvl === 'admin' ? 'indigo' : 'neutral'}>
                          {LEVEL_META[lvl].label}
                        </Badge>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <button
                        type="button"
                        disabled={lockedByHierarchy}
                        onClick={() => void handlePatch(u, { active: !u.active })}
                        className={`rounded-lg border px-2 py-0.5 text-[11px] font-semibold disabled:opacity-50 ${
                          u.active
                            ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300'
                            : 'border-rose-500/40 bg-rose-950/40 text-rose-300'
                        }`}
                      >
                        {u.active ? 'Hoạt động' : 'Đã khóa'}
                      </button>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={lockedByHierarchy}
                          onClick={() => void handleQuickResetPw(u)}
                          title="Đổi mật khẩu"
                          className="rounded-lg border border-slate-700 p-1.5 text-slate-300 hover:text-indigo-300 disabled:opacity-40"
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={lockedByHierarchy}
                          onClick={() => void handleDelete(u)}
                          aria-label="Xóa tài khoản"
                          className="rounded-lg border border-rose-500/35 p-1.5 text-rose-300 hover:bg-rose-950/50 disabled:opacity-40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
