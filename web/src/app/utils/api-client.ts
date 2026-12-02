// Lớp giao tiếp API duy nhất với Backend Express Gateway
// Hỗ trợ Zero-Touch Auto-Discovery: khi mở trên Vercel ở bất kỳ máy nào, tự động tìm URL Cloudflare Tunnel mới nhất từ máy local!

import type {
  AdminConfigResponse,
  AdminScenarioItem,
  AdminSystemSettings,
  AgentRunResult,
  AnalyticsResponse,
  DatasetSummaryResponse,
  DepartmentTask,
  EmailDispatchResponse,
  ExecutionMode,
  HealthResponse,
  JobDetailsResponse,
  JobStatusItem,
  KnowledgeDoc,
  StudioMode,
  UserRole,
} from '../types/studio';

const STORAGE_API_KEY = 'omniops_api_base_url';
const STORAGE_ADMIN_TOKEN_KEY = 'omniops_admin_token';
const GIST_ID = '8e01bc0a78127c53023fab33bbd86528';
const GIST_API_URL = `https://api.github.com/gists/${GIST_ID}`;
const GIST_RAW_URL = `https://gist.githubusercontent.com/quangzz/${GIST_ID}/raw/omniops-tunnel.json`;

// Lưu mã phiên RBAC và phiên quản trị /admin (ký bằng HMAC-SHA256 từ Server)
let activeSessionToken = '';
let activeAdminToken =
  typeof window !== 'undefined' ? window.sessionStorage.getItem(STORAGE_ADMIN_TOKEN_KEY) || '' : '';
let discoveredBaseUrl = '';

export function hasAdminSession(): boolean {
  return Boolean(activeAdminToken);
}

export function clearAdminSession(): void {
  activeAdminToken = '';
  if (typeof window !== 'undefined') {
    window.sessionStorage.removeItem(STORAGE_ADMIN_TOKEN_KEY);
  }
}

/** Chuẩn hóa URL gốc backend (bỏ dấu gạch chéo cuối) */
function cleanBaseUrl(raw: string): string {
  return String(raw || '').trim().replace(/\/+$/, '');
}

function isLocalhostRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
}

/** Tự động truy vấn URL Cloudflare Tunnel mới nhất do máy local Watchdog đồng bộ lên GitHub Gist */
export async function discoverLiveBackendUrl(forceRefresh = false): Promise<string> {
  if (isLocalhostRuntime()) return '';

  // Ưu tiên tuyệt đối tham số ?api= nếu người dùng chủ động chỉ định
  if (typeof window !== 'undefined' && !forceRefresh) {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get('api');
    if (fromQuery && /^https?:\/\//i.test(fromQuery.trim())) {
      const cleaned = cleanBaseUrl(fromQuery);
      discoveredBaseUrl = cleaned;
      window.localStorage.setItem(STORAGE_API_KEY, cleaned);
      return cleaned;
    }
  }

  // Nguồn 1: GitHub Gist API (không dính cache CDN, cập nhật tức thì trong <1s)
  try {
    const res = await fetch(`${GIST_API_URL}?_t=${Date.now()}`, { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      const rawContent = data?.files?.['omniops-tunnel.json']?.content;
      if (rawContent) {
        const parsed = JSON.parse(rawContent);
        if (parsed?.apiBaseUrl && /^https?:\/\//i.test(parsed.apiBaseUrl)) {
          const cleaned = cleanBaseUrl(parsed.apiBaseUrl);
          discoveredBaseUrl = cleaned;
          if (typeof window !== 'undefined') {
            window.localStorage.setItem(STORAGE_API_KEY, cleaned);
          }
          console.log('[DEBUG][discovery] Đã tự động nhận Tunnel URL mới nhất từ Gist API:', cleaned);
          return cleaned;
        }
      }
    }
  } catch (err) {
    console.warn('[DEBUG][discovery] Gist API không phản hồi, chuyển nguồn dự phòng:', err);
  }

  // Nguồn 2: GitHub Gist Raw (không giới hạn rate-limit)
  try {
    const rawRes = await fetch(`${GIST_RAW_URL}?_t=${Date.now()}`, { cache: 'no-store' });
    if (rawRes.ok) {
      const parsed = await rawRes.json();
      if (parsed?.apiBaseUrl && /^https?:\/\//i.test(parsed.apiBaseUrl)) {
        const cleaned = cleanBaseUrl(parsed.apiBaseUrl);
        discoveredBaseUrl = cleaned;
        if (typeof window !== 'undefined') {
          window.localStorage.setItem(STORAGE_API_KEY, cleaned);
        }
        return cleaned;
      }
    }
  } catch {
    // Rơi về localStorage / VITE_API_BASE_URL bên dưới
  }

  return getApiBaseUrl();
}

/** Đọc API Base URL hiện tại */
export function getApiBaseUrl(): string {
  if (isLocalhostRuntime()) return '';
  if (discoveredBaseUrl) return discoveredBaseUrl;

  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get('api');
    if (fromQuery && /^https?:\/\//i.test(fromQuery.trim())) {
      const cleaned = cleanBaseUrl(fromQuery);
      window.localStorage.setItem(STORAGE_API_KEY, cleaned);
      return cleaned;
    }

    const fromStorage = window.localStorage.getItem(STORAGE_API_KEY);
    if (fromStorage && /^https?:\/\//i.test(fromStorage.trim())) {
      return cleanBaseUrl(fromStorage);
    }
  }
  return cleanBaseUrl(import.meta.env.VITE_API_BASE_URL || '');
}

/** Cập nhật thủ công URL Backend Tunnel trong trình duyệt */
export function setApiBaseUrl(url: string): string {
  const cleaned = cleanBaseUrl(url);
  discoveredBaseUrl = cleaned;
  if (typeof window !== 'undefined') {
    if (cleaned) {
      window.localStorage.setItem(STORAGE_API_KEY, cleaned);
    } else {
      window.localStorage.removeItem(STORAGE_API_KEY);
    }
  }
  return cleaned;
}

/** Tạo đường dẫn đầy đủ tới Backend API (dùng cho cả fetch và link tải CSV / .eml) */
export function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const base = getApiBaseUrl();
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return base ? `${base}${normalizedPath}` : normalizedPath;
}

async function requestJson<T>(path: string, options?: RequestInit): Promise<T> {
  const url = resolveApiUrl(path);
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(activeSessionToken ? { 'x-omniops-session': activeSessionToken } : {}),
      ...(activeAdminToken ? { 'x-omniops-admin': activeAdminToken } : {}),
      ...(options?.headers || {}),
    },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && path.startsWith('/api/admin/')) {
      clearAdminSession();
    }
    throw new Error(data.message || `Yêu cầu thất bại (HTTP ${res.status}).`);
  }
  return data as T;
}

export const apiClient = {
  getHealth: () => requestJson<HealthResponse>('/api/health'),

  issueRoleSession: async (userRole: UserRole) => {
    const res = await requestJson<{ ok: boolean; userRole: UserRole; sessionToken: string }>('/api/auth/session', {
      method: 'POST',
      body: JSON.stringify({ userRole }),
    });
    activeSessionToken = res.sessionToken;
    return res;
  },

  getDatasetSummary: () => requestJson<DatasetSummaryResponse>('/api/dataset/summary'),

  switchPreset: (presetName: 'default' | 'stress_test') =>
    requestJson<{ ok: boolean; presetName: string }>('/api/dataset/preset', {
      method: 'POST',
      body: JSON.stringify({ presetName }),
    }),

  uploadCsv: (type: 'orders' | 'reviews', csvText: string, fileName: string) =>
    requestJson<{ ok: boolean; message: string }>('/api/dataset/upload', {
      method: 'POST',
      body: JSON.stringify({ type, csvText, fileName }),
    }),

  runMultiAgent: (payload: {
    prompt: string;
    mode: StudioMode;
    executionMode: ExecutionMode;
    userRole: UserRole;
  }) =>
    requestJson<AgentRunResult>('/api/agent/run', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getJobs: () => requestJson<{ ok: boolean; jobs: JobStatusItem[] }>('/api/jobs'),

  getJobDetails: (jobId: string) => requestJson<JobDetailsResponse>(`/api/jobs/${encodeURIComponent(jobId)}`),

  getAnalytics: () => requestJson<AnalyticsResponse>('/api/analytics'),

  trackEvent: (eventName: string, payload?: Record<string, unknown>) =>
    requestJson<{ ok: boolean }>('/api/analytics/event', {
      method: 'POST',
      body: JSON.stringify({ eventName, payload }),
    }).catch(() => ({ ok: false })),

  sendReportEmail: (payload: {
    toEmail: string;
    subject: string;
    note: string;
    jobId?: string;
    mode: StudioMode;
    smtpOverride?: { host: string; port: number; user: string; pass: string };
  }) =>
    requestJson<EmailDispatchResponse>('/api/email/send', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getPublicConfig: () => requestJson<AdminConfigResponse>('/api/config/public'),

  unlockAdmin: async (pin: string) => {
    const res = await requestJson<{ ok: boolean; adminToken: string; message: string }>('/api/admin/unlock', {
      method: 'POST',
      body: JSON.stringify({ pin }),
    });
    activeAdminToken = res.adminToken;
    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem(STORAGE_ADMIN_TOKEN_KEY, res.adminToken);
    }
    return res;
  },

  saveAdminScenarios: (scenarios: AdminScenarioItem[]) =>
    requestJson<AdminConfigResponse>('/api/admin/scenarios', {
      method: 'PUT',
      body: JSON.stringify({ scenarios }),
    }),

  saveAdminSettings: (settings: AdminSystemSettings) =>
    requestJson<AdminConfigResponse>('/api/admin/settings', {
      method: 'PUT',
      body: JSON.stringify({ settings }),
    }),

  saveAdminKnowledgeBase: (knowledgeBase: KnowledgeDoc[]) =>
    requestJson<{ ok: boolean; knowledgeBase: KnowledgeDoc[]; message: string }>('/api/admin/knowledge-base', {
      method: 'PUT',
      body: JSON.stringify({ knowledgeBase }),
    }),

  saveAdminTasks: (tasks: DepartmentTask[]) =>
    requestJson<{ ok: boolean; tasks: DepartmentTask[]; message: string }>('/api/admin/tasks', {
      method: 'PUT',
      body: JSON.stringify({ tasks }),
    }),

  resetAdminConfig: () =>
    requestJson<AdminConfigResponse>('/api/admin/reset', {
      method: 'POST',
    }),
};

/** Định dạng tiền tệ VNĐ dễ đọc */
export function formatVnd(amount: number): string {
  return `${Number(amount || 0).toLocaleString('vi-VN')} ₫`;
}

/** Danh sách cấu hình vai trò RBAC hiển thị trên thanh điều khiển */
export const ROLE_OPTIONS: Array<{
  id: UserRole;
  label: string;
  badge: string;
  canViewSecret: boolean;
}> = [
  { id: 'bgd', label: 'Ban Giám đốc (BGĐ)', badge: 'Toàn quyền + Tài liệu Mật', canViewSecret: true },
  { id: 'product_growth', label: 'Product & Growth', badge: 'App Reviews + Ads + SOP', canViewSecret: false },
  { id: 'ke_toan', label: 'Kế toán trưởng', badge: 'Đối soát + Tài liệu Mật', canViewSecret: true },
  { id: 'marketing', label: 'Marketing / Ads', badge: 'Brand Safety + Creative', canViewSecret: false },
  { id: 'sale', label: 'Nhân viên Sale', badge: 'Bị chặn Tài liệu Mật (Demo RBAC)', canViewSecret: false },
  { id: 'kho', label: 'Quản lý Kho', badge: 'Đơn hoàn + Định mức SKU', canViewSecret: false },
];
