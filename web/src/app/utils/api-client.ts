// Lớp giao tiếp API duy nhất với Backend Express Gateway v3.0
// Hỗ trợ Zero-Touch Auto-Discovery, JWT SSO Auth (Google/Lark/Local), Hybrid RAG, Queue và Live Connectors

import type {
  AdminConfigResponse,
  AdminScenarioItem,
  AdminSystemSettings,
  AgentRunResult,
  AmisBridgeOverview,
  AmisCustomerAskResponse,
  AnalyticsResponse,
  AuthProvidersInfo,
  AuthUser,
  AutomationOverview,
  AutomationPlaybook,
  AutomationRunItem,
  ChatOpsDeliveryItem,
  ConnectorItem,
  ConnectorSyncLog,
  DatasetSummaryResponse,
  DepartmentTask,
  EmailDispatchResponse,
  ErpApprovalRequest,
  ErpArApLedger,
  ErpBomExplodePreview,
  ErpCashflowEntry,
  ErpCustomer,
  ErpFinanceAccount,
  ErpFinanceOverview,
  ErpInventoryOverview,
  ErpLedgerEntry,
  ErpOperationsOverview,
  ErpPnlReport,
  ErpProductItem,
  ErpPurchaseOrder,
  ErpSalesOrder,
  ErpSupplier,
  ErpVoucherItem,
  ErpVoucherType,
  ExecutionMode,
  HealthResponse,
  JobDetailsResponse,
  JobStatusItem,
  KnowledgeDoc,
  LocalAiNode,
  LocalAiOverview,
  LocalAiPolicy,
  LocalAiTestResponse,
  QueueStatusResponse,
  RagSearchResponse,
  RagStatusResponse,
  SaasControlPlaneOverview,
  SaasCurrentResponse,
  SaasIndustryTemplate,
  SaasPlan,
  SaasPlanId,
  SaasTenant,
  StudioMode,
  UserRole,
} from '../types/studio';

const STORAGE_API_KEY = 'omniops_api_base_url';
const STORAGE_ADMIN_TOKEN_KEY = 'omniops_admin_token';
const STORAGE_USER_JWT_KEY = 'omniops_user_jwt';
const STORAGE_TENANT_KEY = 'omniops_active_tenant_id';
const GIST_ID = '8e01bc0a78127c53023fab33bbd86528';
const GIST_API_URL = `https://api.github.com/gists/${GIST_ID}`;
const GIST_RAW_URL = `https://gist.githubusercontent.com/quangzz/${GIST_ID}/raw/omniops-tunnel.json`;

let activeSessionToken = '';
let activeUserJwt =
  typeof window !== 'undefined' ? window.localStorage.getItem(STORAGE_USER_JWT_KEY) || '' : '';
let activeAdminToken =
  typeof window !== 'undefined' ? window.sessionStorage.getItem(STORAGE_ADMIN_TOKEN_KEY) || '' : '';
let activeTenantId =
  typeof window !== 'undefined' ? window.localStorage.getItem(STORAGE_TENANT_KEY) || 'tenant_omniops_hq' : 'tenant_omniops_hq';
let discoveredBaseUrl = '';
let inflightRediscovery: Promise<string> | null = null;

export function getActiveTenantId(): string {
  return activeTenantId || 'tenant_omniops_hq';
}

export function setActiveTenantId(tenantId: string): string {
  const clean = String(tenantId || 'tenant_omniops_hq').trim() || 'tenant_omniops_hq';
  activeTenantId = clean;
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(STORAGE_TENANT_KEY, clean);
  }
  return clean;
}

/** Kiểm tra và tiếp nhận token SSO trả về trong URL hash (#sso_token=...) sau khi Google/Lark redirect */
export function consumeSsoHashToken(): string | null {
  if (typeof window === 'undefined') return null;
  const hash = window.location.hash || '';
  if (!hash.includes('sso_token=')) return null;
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const token = params.get('sso_token');
  if (token) {
    setUserAuthToken(token);
    window.history.replaceState({}, '', `${window.location.pathname}${window.location.search}`);
    return token;
  }
  return null;
}

export function setUserAuthToken(token: string, isAdmin = false): void {
  activeUserJwt = token;
  if (typeof window !== 'undefined') {
    if (token) window.localStorage.setItem(STORAGE_USER_JWT_KEY, token);
    else window.localStorage.removeItem(STORAGE_USER_JWT_KEY);
  }
  if (isAdmin && token) {
    activeAdminToken = token;
    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem(STORAGE_ADMIN_TOKEN_KEY, token);
    }
  }
}

export function clearUserAuthToken(): void {
  activeUserJwt = '';
  if (typeof window !== 'undefined') {
    window.localStorage.removeItem(STORAGE_USER_JWT_KEY);
  }
}

export function hasAdminSession(): boolean {
  return Boolean(activeAdminToken);
}

export function clearAdminSession(): void {
  activeAdminToken = '';
  if (typeof window !== 'undefined') {
    window.sessionStorage.removeItem(STORAGE_ADMIN_TOKEN_KEY);
  }
}

function cleanBaseUrl(raw: string): string {
  return String(raw || '').trim().replace(/\/+$/, '');
}

function isLocalhostRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
}

/** Kiểm tra xem người dùng có đang mở trên máy dev local hay đang truy cập link dùng thử từ xa */
export function isLocalDevMachine(): boolean {
  return isLocalhostRuntime();
}

async function fetchGistRawTunnelUrl(): Promise<string> {
  try {
    const rawRes = await fetch(`${GIST_RAW_URL}?_t=${Date.now()}`, { cache: 'no-store' });
    if (rawRes.ok) {
      const parsed = await rawRes.json();
      if (parsed?.apiBaseUrl && /^https?:\/\//i.test(parsed.apiBaseUrl)) {
        return cleanBaseUrl(parsed.apiBaseUrl);
      }
    }
  } catch {
    // Bỏ qua khi CDN tạm trễ
  }
  return '';
}

async function fetchGistApiTunnelUrl(): Promise<string> {
  try {
    const res = await fetch(`${GIST_API_URL}?_t=${Date.now()}`, { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      const rawContent = data?.files?.['omniops-tunnel.json']?.content;
      if (rawContent) {
        const parsed = JSON.parse(rawContent);
        if (parsed?.apiBaseUrl && /^https?:\/\//i.test(parsed.apiBaseUrl)) {
          return cleanBaseUrl(parsed.apiBaseUrl);
        }
      }
    }
  } catch {
    // Rơi về nguồn dự phòng
  }
  return '';
}

export async function discoverLiveBackendUrl(forceRefresh = false, excludeUrl = ''): Promise<string> {
  if (isLocalhostRuntime()) return '';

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

  // Khi cứu lỗi tunnel đổi URL (forceRefresh=true), ưu tiên GitHub REST API (real-time 0s cache) trước CDN Raw
  const fetchers = forceRefresh
    ? [fetchGistApiTunnelUrl, fetchGistRawTunnelUrl]
    : [fetchGistRawTunnelUrl, fetchGistApiTunnelUrl];

  const excluded = cleanBaseUrl(excludeUrl);
  let fallbackCandidate = '';

  for (const fetcher of fetchers) {
    const candidate = await fetcher();
    if (!candidate) continue;
    if (!excluded || candidate !== excluded) {
      discoveredBaseUrl = candidate;
      if (typeof window !== 'undefined') window.localStorage.setItem(STORAGE_API_KEY, candidate);
      if (forceRefresh) {
        console.log('[DEBUG][api-client] Đã tự động cập nhật Backend Tunnel mới:', candidate);
      }
      return candidate;
    }
    fallbackCandidate = candidate;
  }

  if (fallbackCandidate) {
    discoveredBaseUrl = fallbackCandidate;
    if (typeof window !== 'undefined') window.localStorage.setItem(STORAGE_API_KEY, fallbackCandidate);
    return fallbackCandidate;
  }

  return getApiBaseUrl();
}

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

export function setApiBaseUrl(url: string): string {
  const cleaned = cleanBaseUrl(url);
  discoveredBaseUrl = cleaned;
  if (typeof window !== 'undefined') {
    if (cleaned) window.localStorage.setItem(STORAGE_API_KEY, cleaned);
    else window.localStorage.removeItem(STORAGE_API_KEY);
  }
  return cleaned;
}

export function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const base = getApiBaseUrl();
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return base ? `${base}${normalizedPath}` : normalizedPath;
}

function isTunnelOutageStatus(status: number): boolean {
  return status === 502 || status === 503 || status === 530;
}

async function refreshTunnelOnce(failedBase: string): Promise<string> {
  if (!inflightRediscovery) {
    inflightRediscovery = discoverLiveBackendUrl(true, failedBase).finally(() => {
      inflightRediscovery = null;
    });
  }
  return inflightRediscovery;
}

async function requestJson<T>(path: string, options?: RequestInit): Promise<T> {
  const buildInit = (): RequestInit => ({
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(activeUserJwt ? { Authorization: `Bearer ${activeUserJwt}` } : {}),
      ...(activeSessionToken ? { 'x-omniops-session': activeSessionToken } : {}),
      ...(activeAdminToken ? { 'x-omniops-admin': activeAdminToken } : {}),
      ...(activeTenantId ? { 'x-omniops-tenant': activeTenantId } : {}),
      ...(options?.headers || {}),
    },
  });

  const canAutoRecover = !isLocalhostRuntime() && !/^https?:\/\//i.test(path);
  let baseBefore = getApiBaseUrl();
  let res: Response;

  try {
    res = await fetch(resolveApiUrl(path), buildInit());
    // Nếu Cloudflare Quick Tunnel cũ trả 530/502/503 (error 1033), tự dò URL mới từ Gist và gọi lại 1 lần
    if (canAutoRecover && isTunnelOutageStatus(res.status)) {
      console.log('[DEBUG][api-client] Tunnel trả mã gián đoạn, đang tự dò URL mới...', { path, status: res.status, baseBefore });
      await refreshTunnelOnce(baseBefore);
      res = await fetch(resolveApiUrl(path), buildInit());
    }
  } catch (err) {
    if (canAutoRecover) {
      console.log('[DEBUG][api-client] Kết nối tunnel cũ bị gián đoạn (Failed to fetch), tự dò địa chỉ mới từ Gist...', {
        path,
        baseBefore,
        err: err instanceof Error ? err.message : String(err),
      });
      await refreshTunnelOnce(baseBefore);
      try {
        res = await fetch(resolveApiUrl(path), buildInit());
      } catch (retryErr) {
        console.log('[DEBUG][api-client] Thử lại sau khi dò tunnel vẫn thất bại:', retryErr);
        throw new Error(
          'Không thể kết nối máy chủ Backend (tunnel vừa đổi địa chỉ hoặc máy chủ đang khởi động lại). Vui lòng đợi 3–5 giây rồi bấm Làm mới.'
        );
      }
    } else {
      throw new Error('Không thể kết nối máy chủ Backend cục bộ. Vui lòng kiểm tra tiến trình server và thử lại.');
    }
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && path.startsWith('/api/admin/')) {
      clearAdminSession();
    }
    throw new Error(data.message || data.error || `Yêu cầu thất bại (HTTP ${res.status}).`);
  }
  return data as T;
}

export const apiClient = {
  getHealth: () => requestJson<HealthResponse>('/api/health'),

  // === Auth, SSO & Multi-Account Admin ===
  getAuthProviders: () => requestJson<{ ok: boolean; providers: AuthProvidersInfo }>('/api/auth/providers'),

  getCurrentUser: () => requestJson<{ ok: boolean; authenticated: boolean; user: AuthUser | null }>('/api/auth/me'),

  loginWithPassword: async (email: string, password: string) => {
    const res = await requestJson<{
      ok: boolean;
      token: string;
      sessionToken: string;
      adminToken: string | null;
      user: AuthUser;
      message: string;
    }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setUserAuthToken(res.token, Boolean(res.user?.isAdmin));
    activeSessionToken = res.token;
    return res;
  },

  logout: async () => {
    await requestJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }).catch(() => {});
    clearUserAuthToken();
    clearAdminSession();
    activeSessionToken = '';
  },

  getGoogleSsoUrl: (redirectTo: string) =>
    requestJson<{ ok: boolean; url: string }>(`/api/auth/google/url?redirectTo=${encodeURIComponent(redirectTo)}`),

  getLarkSsoUrl: (redirectTo: string) =>
    requestJson<{ ok: boolean; url: string }>(`/api/auth/lark/url?redirectTo=${encodeURIComponent(redirectTo)}`),

  issueRoleSession: async (userRole: UserRole) => {
    const res = await requestJson<{ ok: boolean; userRole: UserRole; sessionToken: string }>('/api/auth/session', {
      method: 'POST',
      body: JSON.stringify({ userRole }),
    });
    activeSessionToken = res.sessionToken;
    return res;
  },

  getAdminUsers: () =>
    requestJson<{ ok: boolean; actorLevel?: 'superadmin' | 'admin' | 'staff'; actorIsSuperAdmin?: boolean; users: AuthUser[] }>(
      '/api/admin/users'
    ),

  createAdminUser: (payload: {
    email: string;
    displayName: string;
    password?: string;
    role: UserRole;
    isAdmin?: boolean;
    adminLevel?: 'superadmin' | 'admin' | 'staff';
    provider?: string;
  }) =>
    requestJson<{ ok: boolean; user: AuthUser; message: string }>('/api/admin/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateAdminUser: (id: string, patch: Partial<AuthUser> & { password?: string }) =>
    requestJson<{ ok: boolean; user: AuthUser; message: string }>(`/api/admin/users/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),

  deleteAdminUser: (id: string) =>
    requestJson<{ ok: boolean; deletedId: string; message: string }>(`/api/admin/users/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // === Dataset & Agent ===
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

  resolveOrder: (
    orderId: string,
    payload: {
      action?: 'auto_fix' | 'manual_edit';
      tien_ve_vi?: number;
      doanh_thu_misa?: number;
      kho_da_nhap_hoan?: 'YES' | 'NO';
      ghi_chu?: string;
    } = { action: 'auto_fix' }
  ) =>
    requestJson<{ ok: boolean; message: string; ordersSummary: DatasetSummaryResponse['ordersSummary'] }>(
      `/api/dataset/orders/${encodeURIComponent(orderId)}/resolve`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  resolveAllErrorOrders: () =>
    requestJson<{ ok: boolean; resolvedCount: number; message: string; ordersSummary: DatasetSummaryResponse['ordersSummary'] }>(
      '/api/dataset/orders/resolve-all',
      { method: 'POST' }
    ),

  updateDepartmentTask: (taskId: string, patch: { trang_thai?: string; han_chot?: string; ten_viec?: string }) =>
    requestJson<{ ok: boolean; message: string; tasksSummary: DatasetSummaryResponse['tasksSummary'] }>(
      `/api/dataset/tasks/${encodeURIComponent(taskId)}`,
      { method: 'PATCH', body: JSON.stringify(patch) }
    ),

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

  // === Hybrid Vector RAG & Queue ===
  getRagStatus: () => requestJson<RagStatusResponse>('/api/rag/status'),

  searchHybridRag: (query: string, userRole: UserRole, topK = 5) =>
    requestJson<RagSearchResponse>('/api/rag/search', {
      method: 'POST',
      body: JSON.stringify({ query, userRole, topK }),
    }),

  reindexRag: () => requestJson<{ ok: boolean; totalDocs: number; message: string }>('/api/rag/reindex', { method: 'POST' }),

  getQueueStatus: () => requestJson<QueueStatusResponse>('/api/queue/status'),

  // === Live Connectors ===
  getConnectors: () => requestJson<{ ok: boolean; connectors: ConnectorItem[]; logs: ConnectorSyncLog[] }>('/api/connectors'),

  updateConnectorConfig: (connectorId: string, payload: { enabled?: boolean; config: Record<string, string> }) =>
    requestJson<{ ok: boolean; connector: ConnectorItem; message: string }>(
      `/api/connectors/${encodeURIComponent(connectorId)}/config`,
      { method: 'PUT', body: JSON.stringify(payload) }
    ),

  syncConnector: (connectorId: string, forceSandbox = false) =>
    requestJson<{ ok: boolean; mode: string; itemsFetched: number; message: string }>(
      `/api/connectors/${encodeURIComponent(connectorId)}/sync`,
      { method: 'POST', body: JSON.stringify({ forceSandbox }) }
    ),

  sendChatOpsAlert: (payload: { channels: string[]; title: string; message: string; severity?: string }) =>
    requestJson<{ ok: boolean; deliveries: ChatOpsDeliveryItem[] }>('/api/connectors/notify', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // === ERP Phase 1: Kho vận (WMS), Master SKU & BOM ===
  getErpOverview: () => requestJson<ErpInventoryOverview>('/api/erp/overview'),

  upsertErpProduct: (payload: {
    sku: string;
    name: string;
    category?: string;
    productType: 'SINGLE' | 'COMBO';
    sellPriceVnd: number;
    costPriceVnd?: number;
    minStockLevel: number;
  }) =>
    requestJson<{ ok: boolean; product: ErpProductItem; message: string }>('/api/erp/products', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  saveErpBom: (parentSku: string, items: Array<{ componentSku: string; qtyPerCombo: number }>) =>
    requestJson<{ ok: boolean; product: ErpProductItem; message: string }>(
      `/api/erp/bom/${encodeURIComponent(parentSku)}`,
      { method: 'PUT', body: JSON.stringify({ items }) }
    ),

  explodeErpBom: (lines: Array<{ sku: string; qty: number }>) =>
    requestJson<ErpBomExplodePreview>('/api/erp/bom/explode', {
      method: 'POST',
      body: JSON.stringify({ lines }),
    }),

  postErpVoucher: (payload: {
    voucherType: ErpVoucherType;
    warehouseId: string;
    targetWarehouseId?: string;
    refId?: string;
    note?: string;
    lines: Array<{ sku: string; qty: number; unitCostVnd?: number }>;
  }) =>
    requestJson<{ ok: boolean; voucher: ErpVoucherItem; message: string }>('/api/erp/vouchers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  syncOrdersToErpVouchers: (action: 'return_inbound' | 'outbound_completed', orderIds?: string[]) =>
    requestJson<{ ok: boolean; processedCount: number; message: string }>('/api/erp/vouchers/from-orders', {
      method: 'POST',
      body: JSON.stringify({ action, orderIds }),
    }),

  getErpLedger: (params?: { sku?: string; warehouseId?: string; limit?: number }) => {
    const qs = new URLSearchParams();
    if (params?.sku) qs.set('sku', params.sku);
    if (params?.warehouseId) qs.set('warehouseId', params.warehouseId);
    if (params?.limit) qs.set('limit', String(params.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return requestJson<{ ok: boolean; role: string; entries: ErpLedgerEntry[] }>(`/api/erp/inventory/ledger${suffix}`);
  },

  dispatchErpLowStockAlert: (channels?: string[]) =>
    requestJson<{ ok: boolean; alertsCount: number; deliveries: ChatOpsDeliveryItem[] }>('/api/erp/alerts/dispatch', {
      method: 'POST',
      body: JSON.stringify({ channels }),
    }),

  // === ERP Phase 2: OMS, CRM, Mua hàng NCC (PO) & Phê duyệt Đa cấp ===
  getErpOperationsOverview: () => requestJson<ErpOperationsOverview>('/api/erp/operations/overview'),

  createErpCustomer: (payload: { name: string; phone?: string; email?: string; channel: string; tier?: string }) =>
    requestJson<{ ok: boolean; customer: ErpCustomer; message: string }>('/api/erp/customers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  createErpSalesOrder: (payload: {
    customerId?: string;
    customerName?: string;
    channel: string;
    warehouseId: string;
    autoConfirm: boolean;
    note?: string;
    lines: Array<{ sku: string; qty: number }>;
  }) =>
    requestJson<{ ok: boolean; order: ErpSalesOrder; message: string }>('/api/erp/sales-orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  transitionErpSalesOrder: (orderId: string, action: 'confirm' | 'fulfill' | 'cancel' | 'return') =>
    requestJson<{ ok: boolean; order: ErpSalesOrder; message: string }>(
      `/api/erp/sales-orders/${encodeURIComponent(orderId)}/transition`,
      { method: 'POST', body: JSON.stringify({ action }) }
    ),

  createErpSupplier: (payload: { name: string; contactName?: string; phone?: string; paymentTerms?: string }) =>
    requestJson<{ ok: boolean; supplier: ErpSupplier; message: string }>('/api/erp/suppliers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  createErpPurchaseOrder: (payload: {
    supplierId: string;
    warehouseId: string;
    note?: string;
    lines: Array<{ sku: string; qty: number; unitCostVnd?: number }>;
  }) =>
    requestJson<{ ok: boolean; purchaseOrder: ErpPurchaseOrder; message: string }>('/api/erp/purchase-orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  autoGenerateLowStockPo: (payload?: { supplierId?: string; warehouseId?: string }) =>
    requestJson<{ ok: boolean; purchaseOrder: ErpPurchaseOrder; message: string }>(
      '/api/erp/purchase-orders/auto-low-stock',
      { method: 'POST', body: JSON.stringify(payload || {}) }
    ),

  receiveErpPurchaseOrder: (poId: string) =>
    requestJson<{ ok: boolean; purchaseOrder: ErpPurchaseOrder; voucherNo: string; message: string }>(
      `/api/erp/purchase-orders/${encodeURIComponent(poId)}/receive`,
      { method: 'POST' }
    ),

  createErpApproval: (payload: { title: string; description?: string; requestType: string; amountVnd: number }) =>
    requestJson<{ ok: boolean; approval: ErpApprovalRequest; message: string }>('/api/erp/approvals', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  decideErpApproval: (approvalId: string, payload: { decision: 'APPROVED' | 'REJECTED'; decisionNote?: string; notifyChatOps?: boolean }) =>
    requestJson<{ ok: boolean; approval: ErpApprovalRequest; message: string }>(
      `/api/erp/approvals/${encodeURIComponent(approvalId)}/decide`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  // === ERP Phase 3: Tài chính – Kế toán, Sổ Quỹ, Công nợ AR/AP & P&L / MISA ===
  getErpFinanceOverview: () => requestJson<ErpFinanceOverview>('/api/erp/finance/overview'),

  getErpFinanceAccounts: () => requestJson<{ ok: boolean; accounts: ErpFinanceAccount[] }>('/api/erp/finance/accounts'),

  getErpArAp: () => requestJson<{ ok: boolean; items: ErpArApLedger[] }>('/api/erp/finance/ar-ap'),

  getErpFinancePnl: () => requestJson<{ ok: boolean } & ErpPnlReport>('/api/erp/finance/pnl'),

  postErpCashflow: (payload: {
    entryType: 'RECEIPT' | 'PAYMENT';
    accountId: string;
    category: string;
    amountVnd: number;
    counterpartyName?: string;
    note?: string;
  }) =>
    requestJson<{ ok: boolean; entry: ErpCashflowEntry; message: string }>('/api/erp/finance/cashflow', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  settleErpArAp: (ledgerId: string, payload: { amountVnd?: number; accountId?: string; note?: string }) =>
    requestJson<{ ok: boolean; ledgerNo: string; status: string; cashflowNo: string; message: string }>(
      `/api/erp/finance/ar-ap/${encodeURIComponent(ledgerId)}/settle`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  // === Jobs, Analytics, Email & Admin ===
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
    requestJson<AdminConfigResponse>('/api/admin/scenarios', { method: 'PUT', body: JSON.stringify({ scenarios }) }),

  saveAdminSettings: (settings: AdminSystemSettings) =>
    requestJson<AdminConfigResponse>('/api/admin/settings', { method: 'PUT', body: JSON.stringify({ settings }) }),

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

  resetAdminConfig: () => requestJson<AdminConfigResponse>('/api/admin/reset', { method: 'POST' }),

  // Mô-đun Cầu nối MISA AMIS Không Cần Open API (Watch Folder + Bot RPA -> Kho/CRM -> Zalo ZNS & AI Tư vấn)
  getAmisBridgeOverview: () => requestJson<AmisBridgeOverview>('/api/amis-bridge/overview'),

  dropAmisWatchFolderSample: () =>
    requestJson<{ ok: boolean; message: string; overview: AmisBridgeOverview }>('/api/amis-bridge/drop-watch-folder', {
      method: 'POST',
    }),

  uploadAmisCsv: (csvContent: string, fileName: string, xlsxBase64?: string) =>
    requestJson<{ ok: boolean; message: string; overview: AmisBridgeOverview }>('/api/amis-bridge/upload-csv', {
      method: 'POST',
      body: JSON.stringify({ csvContent, xlsxBase64, fileName }),
    }),

  runAmisPlaywrightPull: () =>
    requestJson<{ ok: boolean; message: string; overview: AmisBridgeOverview }>('/api/amis-bridge/run-rpa-pull', {
      method: 'POST',
    }),

  simulateAmisOrderStage: (orderNo: string, nextStage: string) =>
    requestJson<{ ok: boolean; deduped: boolean; message: string; overview: AmisBridgeOverview }>(
      '/api/amis-bridge/simulate-stage',
      {
        method: 'POST',
        body: JSON.stringify({ orderNo, nextStage }),
      }
    ),

  resetAmisDemoData: () =>
    requestJson<{ ok: boolean; message: string; overview: AmisBridgeOverview }>('/api/amis-bridge/reset-demo', {
      method: 'POST',
    }),

  askAmisCustomerAi: (question: string, viewerRole: string) =>
    requestJson<AmisCustomerAskResponse>('/api/amis-bridge/customer-ask', {
      method: 'POST',
      body: JSON.stringify({ question, viewerRole }),
    }),

  // === v5.0: Cụm Máy chủ AI Nội bộ Văn phòng (Local AI Hub) ===
  getLocalAiOverview: () => requestJson<LocalAiOverview>('/api/local-ai/overview'),

  saveLocalAiNode: (payload: {
    nodeId?: string;
    name: string;
    protocol: 'ollama' | 'openai_compatible';
    baseUrl: string;
    apiKey?: string;
    tier: 'fast' | 'reasoning' | 'embedding' | 'general';
    defaultModel: string;
    embeddingModel?: string;
    location?: string;
    gpuSpec?: string;
    enabled?: boolean;
    priority?: number;
  }) =>
    requestJson<{ ok: boolean; node: LocalAiNode; overview: LocalAiOverview; message: string }>('/api/local-ai/nodes', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteLocalAiNode: (nodeId: string) =>
    requestJson<{ ok: boolean; deletedId: string; overview: LocalAiOverview; message: string }>(
      `/api/local-ai/nodes/${encodeURIComponent(nodeId)}`,
      { method: 'DELETE' }
    ),

  probeLocalAiNode: (nodeId: string) =>
    requestJson<{ ok: boolean; node: LocalAiNode; overview: LocalAiOverview; message: string }>(
      `/api/local-ai/nodes/${encodeURIComponent(nodeId)}/probe`,
      { method: 'POST' }
    ),

  updateLocalAiPolicy: (patch: Partial<LocalAiPolicy>) =>
    requestJson<{ ok: boolean; policy: LocalAiPolicy; overview: LocalAiOverview; message: string }>(
      '/api/local-ai/policy',
      { method: 'PUT', body: JSON.stringify(patch) }
    ),

  testLocalAiInference: (payload: { nodeId?: string; tier?: 'fast' | 'reasoning'; prompt?: string }) =>
    requestJson<LocalAiTestResponse>('/api/local-ai/test', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // === v5.0: Tự động hóa 6 Phòng ban & Event Bus ===
  getAutomationOverview: (limit = 25) =>
    requestJson<AutomationOverview>(`/api/automation/overview?limit=${limit}`),

  updatePlaybook: (id: string, patch: { enabled?: boolean; triggerSpec?: string; channels?: string[] }) =>
    requestJson<{ ok: boolean; playbook: AutomationPlaybook; overview: AutomationOverview; message: string }>(
      `/api/automation/playbooks/${encodeURIComponent(id)}`,
      { method: 'PUT', body: JSON.stringify(patch) }
    ),

  runPlaybook: (id: string, userRole: UserRole) =>
    requestJson<AutomationRunItem & { ok: boolean; message: string; overview: AutomationOverview }>(
      `/api/automation/playbooks/${encodeURIComponent(id)}/run`,
      { method: 'POST', body: JSON.stringify({ userRole }) }
    ),

  emitAutomationEvent: (eventTopic: string, userRole: UserRole, payload: Record<string, unknown> = {}) =>
    requestJson<{
      ok: boolean;
      eventTopic: string;
      matchedPlaybooks: number;
      triggeredRuns: AutomationRunItem[];
      overview: AutomationOverview;
      message: string;
    }>('/api/automation/events/emit', {
      method: 'POST',
      body: JSON.stringify({ eventTopic, userRole, payload }),
    }),

  createCustomPlaybook: (payload: {
    name: string;
    department: string;
    description?: string;
    triggerType: 'EVENT' | 'SCHEDULE' | 'MANUAL';
    triggerSpec?: string;
    eventTopic?: string;
    aiTier?: 'fast' | 'reasoning' | 'none';
    securityLevel?: 'INTERNAL' | 'SECRET';
    channels: string[];
    condition: { type: string; thresholdVnd?: number; keyword?: string };
    promptTemplate: string;
  }) =>
    requestJson<{ ok: boolean; playbook: AutomationPlaybook; overview: AutomationOverview; message: string }>(
      '/api/automation/playbooks',
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  deleteCustomPlaybook: (id: string) =>
    requestJson<{ ok: boolean; deletedId: string; code: string; overview: AutomationOverview; message: string }>(
      `/api/automation/playbooks/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),

  // === v6.0: Nền tảng SaaS Multi-Tenant, Onboarding, Gói cước & Quota ===
  getCurrentSaasTenant: () => requestJson<SaasCurrentResponse>('/api/saas/current'),

  getSaasPlans: () =>
    requestJson<{
      ok: boolean;
      plans: SaasPlan[];
      featureLabels: Record<string, string>;
      industryTemplates: SaasIndustryTemplate[];
    }>('/api/saas/plans'),

  getSaasControlPlane: () => requestJson<SaasControlPlaneOverview>('/api/saas/control-plane'),

  onboardSaasTenant: (payload: {
    name: string;
    slug?: string;
    industry: string;
    planId: SaasPlanId;
    brandColor?: string;
    customDomain?: string;
    adminEmail?: string;
    adminName?: string;
    adminPassword?: string;
  }) =>
    requestJson<{
      ok: boolean;
      tenant: SaasTenant;
      createdAdmin?: { id: string; email: string; displayName: string } | null;
      seededPlaybooksCount: number;
      controlPlane: SaasControlPlaneOverview;
      message: string;
    }>('/api/saas/tenants/onboard', { method: 'POST', body: JSON.stringify(payload) }),

  updateSaasTenant: (
    tenantId: string,
    patch: {
      name?: string;
      planId?: SaasPlanId;
      status?: 'active' | 'suspended' | 'trial';
      customDomain?: string;
      brandColor?: string;
      featureOverrides?: Record<string, boolean>;
      quotaOverrides?: Record<string, number>;
    }
  ) =>
    requestJson<{ ok: boolean; tenant: SaasTenant; controlPlane: SaasControlPlaneOverview; message: string }>(
      `/api/saas/tenants/${encodeURIComponent(tenantId)}`,
      { method: 'PUT', body: JSON.stringify(patch) }
    ),

  deleteSaasTenant: (tenantId: string) =>
    requestJson<{ ok: boolean; deletedId: string; controlPlane: SaasControlPlaneOverview; message: string }>(
      `/api/saas/tenants/${encodeURIComponent(tenantId)}`,
      { method: 'DELETE' }
    ),
};

export function formatVnd(amount: number): string {
  return `${Number(amount || 0).toLocaleString('vi-VN')} ₫`;
}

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
