import { useEffect, useState, type FormEvent } from 'react';
import { KeyRound, LogIn, ShieldCheck, X } from 'lucide-react';
import type { AuthProvidersInfo, AuthUser } from '../../types/studio';
import { apiClient } from '../../utils/api-client';
import { Badge } from '../ui/Badge';

interface AuthLoginModalProps {
  isOpen: boolean;
  onClose: () => void;
  providers: AuthProvidersInfo | null;
  onAuthenticated: (user: AuthUser) => void;
}

/** Hộp thoại đăng nhập Enterprise SSO (Google OAuth2 / Lark SSO) và tài khoản nội bộ ký JWT */
export function AuthLoginModal({ isOpen, onClose, providers, onAuthenticated }: AuthLoginModalProps) {
  const [email, setEmail] = useState('quangsicmedia@gmail.com');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  async function handleLocalLogin(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await apiClient.loginWithPassword(email, password);
      onAuthenticated(res.user);
      setPassword('');
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Đăng nhập thất bại.');
    } finally {
      setLoading(false);
    }
  }

  async function handleSsoRedirect(provider: 'google' | 'lark') {
    setLoading(true);
    setErrorMsg('');
    try {
      const redirectTo = window.location.origin + window.location.pathname;
      const res =
        provider === 'google'
          ? await apiClient.getGoogleSsoUrl(redirectTo)
          : await apiClient.getLarkSsoUrl(redirectTo);
      window.location.href = res.url;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : `Chưa cấu hình ${provider.toUpperCase()} SSO trong server/.env.`);
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-500/20 text-indigo-300">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">Đăng nhập SSO & Phân quyền JWT</h3>
              <p className="text-xs text-slate-400">Google OAuth2 · Lark SSO · Tài khoản đa phòng ban</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại đăng nhập"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Nút đăng nhập SSO doanh nghiệp */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={loading}
            onClick={() => void handleSsoRedirect('google')}
            className="flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs font-semibold text-white transition hover:border-indigo-500"
          >
            <span>Google OAuth2</span>
            <Badge tone={providers?.google?.enabled ? 'success' : 'neutral'}>
              {providers?.google?.enabled ? 'LIVE' : 'Env'}
            </Badge>
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void handleSsoRedirect('lark')}
            className="flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs font-semibold text-white transition hover:border-indigo-500"
          >
            <span>Lark SSO</span>
            <Badge tone={providers?.lark?.enabled ? 'success' : 'neutral'}>
              {providers?.lark?.enabled ? 'LIVE' : 'Env'}
            </Badge>
          </button>
        </div>

        <div className="my-4 flex items-center gap-3 text-[11px] text-slate-500">
          <div className="h-px flex-1 bg-slate-800" />
          <span>hoặc tài khoản nội bộ (SQLite scrypt + JWT)</span>
          <div className="h-px flex-1 bg-slate-800" />
        </div>

        <form onSubmit={handleLocalLogin} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-300">Email doanh nghiệp</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-indigo-500"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-300">Mật khẩu</label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Nhập mật khẩu tài khoản..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-indigo-500"
            />
          </div>

          {/* Gợi ý nhanh 2 tài khoản mẫu để test Admin & Sale RBAC */}
          <div className="flex flex-wrap gap-1.5 text-[11px]">
            <button
              type="button"
              onClick={() => {
                setEmail('quangsicmedia@gmail.com');
                setPassword('Apero@2026');
              }}
              className="rounded-lg border border-indigo-500/30 bg-indigo-950/40 px-2 py-1 text-indigo-200 hover:bg-indigo-900/50"
            >
              Điền mẫu BGĐ Admin
            </button>
            <button
              type="button"
              onClick={() => {
                setEmail('sale@omniops.local');
                setPassword('OmniOps@2026');
              }}
              className="rounded-lg border border-amber-500/30 bg-amber-950/40 px-2 py-1 text-amber-200 hover:bg-amber-900/50"
            >
              Điền mẫu Sale (Bị chặn MAT-KT-99)
            </button>
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-indigo-500 disabled:opacity-50"
          >
            {loading ? <KeyRound className="h-4 w-4 animate-pulse" /> : <LogIn className="h-4 w-4" />}
            {loading ? 'Đang xác thực JWT...' : 'Đăng nhập bằng Tài khoản'}
          </button>
        </form>
      </div>
    </div>
  );
}
