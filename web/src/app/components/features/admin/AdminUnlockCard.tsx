import { useState, type FormEvent } from 'react';
import { KeyRound, Lock } from 'lucide-react';
import type { AuthUser } from '../../../types/studio';
import { apiClient } from '../../../utils/api-client';

interface AdminUnlockCardProps {
  onUnlocked: (message: string) => void;
  onAuthenticated: (user: AuthUser) => void;
  onError: (message: string) => void;
}

/** Khối xác thực quyền quản trị /admin hỗ trợ đăng nhập Tài khoản Admin JWT hoặc mã PIN nhanh */
export function AdminUnlockCard({ onUnlocked, onAuthenticated, onError }: AdminUnlockCardProps) {
  const [unlockMode, setUnlockMode] = useState<'account' | 'pin'>('account');
  const [emailInput, setEmailInput] = useState('quangsicmedia@gmail.com');
  const [passwordInput, setPasswordInput] = useState('');
  const [pinInput, setPinInput] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleAccountLogin(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiClient.loginWithPassword(emailInput, passwordInput);
      onAuthenticated(res.user);
      if (!res.user.isAdmin) {
        onError(`Tài khoản ${res.user.email} không có quyền Quản trị (Admin).`);
        return;
      }
      setPasswordInput('');
      onUnlocked(`Chào mừng ${res.user.displayName} — đã xác thực JWT Admin thành công!`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Đăng nhập Admin thất bại.');
    } finally {
      setBusy(false);
    }
  }

  async function handlePinUnlock(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiClient.unlockAdmin(pinInput);
      setPinInput('');
      onUnlocked(res.message);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Mã PIN không đúng.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mx-auto mt-10 max-w-md rounded-2xl border border-slate-800 bg-slate-900/90 p-6 shadow-2xl">
      <div className="mb-4 flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-500/20 text-indigo-300">
          <Lock className="h-5 w-5" />
        </div>
        <div>
          <h2 className="text-base font-bold text-white">Xác thực Quyền Quản Trị Đa Tài Khoản</h2>
          <p className="text-xs text-slate-400">Đăng nhập bằng tài khoản Admin (JWT) hoặc mã PIN dự phòng</p>
        </div>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-1.5 rounded-xl border border-slate-800 bg-slate-950 p-1 text-xs">
        <button
          type="button"
          onClick={() => setUnlockMode('account')}
          className={`rounded-lg py-1.5 font-semibold ${
            unlockMode === 'account' ? 'bg-indigo-600 text-white' : 'text-slate-400'
          }`}
        >
          Tài khoản Admin (JWT)
        </button>
        <button
          type="button"
          onClick={() => setUnlockMode('pin')}
          className={`rounded-lg py-1.5 font-semibold ${
            unlockMode === 'pin' ? 'bg-indigo-600 text-white' : 'text-slate-400'
          }`}
        >
          PIN nhanh (Demo)
        </button>
      </div>

      {unlockMode === 'account' ? (
        <form onSubmit={handleAccountLogin} className="space-y-3">
          <input
            type="email"
            required
            value={emailInput}
            onChange={(e) => setEmailInput(e.target.value)}
            placeholder="Email Admin (quangsicmedia@gmail.com)"
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-indigo-500"
          />
          <input
            type="password"
            required
            value={passwordInput}
            onChange={(e) => setPasswordInput(e.target.value)}
            placeholder="Mật khẩu Admin (mặc định: Apero@2026)"
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-indigo-500"
          />
          <button
            type="submit"
            disabled={busy}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            <KeyRound className="h-4 w-4" />
            {busy ? 'Đang xác thực...' : 'Đăng nhập Admin JWT'}
          </button>
        </form>
      ) : (
        <form onSubmit={handlePinUnlock} className="space-y-3.5">
          <input
            type="password"
            required
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value)}
            placeholder="Nhập mã PIN quản trị (mặc định: apero2026)..."
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 font-mono text-sm text-white outline-none focus:border-indigo-500"
          />
          <button
            type="submit"
            disabled={busy}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            <KeyRound className="h-4 w-4" />
            {busy ? 'Đang xác thực...' : 'Mở khóa bằng PIN'}
          </button>
        </form>
      )}
    </section>
  );
}
