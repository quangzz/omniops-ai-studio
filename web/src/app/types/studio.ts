// Định nghĩa toàn bộ kiểu dữ liệu TypeScript cho OmniOps AI Studio

export type StudioMode = 'ops' | 'growth';
export type ExecutionMode = 'fast' | 'strict';
export type ThemeMode = 'light' | 'dark';
export type UserRole = 'bgd' | 'product_growth' | 'ke_toan' | 'marketing' | 'sale' | 'kho';
export type NavTab =
  | 'dashboard'
  | 'dept_sales'
  | 'erp_inventory'
  | 'dept_procurement'
  | 'erp_finance'
  | 'dept_cskh'
  | 'automation'
  | 'integrations'
  | 'local_ai'
  | 'analytics'
  | 'command'
  | 'amis_bridge'
  | 'erp_operations'
  | 'data'
  | 'growth'
  | 'connectors'
  | 'architecture';

export interface ReconciledOrder {
  order_id: string;
  san: string;
  sku: string;
  so_luong: number;
  doanh_thu_don: number;
  phi_san: number;
  tien_ve_vi: number;
  doanh_thu_misa: number;
  trang_thai_san: string;
  kho_da_nhap_hoan: string;
  lech_tien_vi: number;
  ket_luan: string;
  phong_xu_ly: string;
  ghi_chu: string;
  can_xu_ly: boolean;
}

export interface DepartmentTask {
  task_id: string;
  phong_ban: string;
  nguoi_phu_trach: string;
  ten_viec: string;
  han_chot: string;
  trang_thai: string;
  tinh_trang_han: string;
  can_nhac: boolean;
}

export interface AppReviewItem {
  review_id: string;
  platform: string;
  country: string;
  app_version: string;
  rating: number;
  category: string;
  comment: string;
  created_at: string;
}

export interface ReviewCategoryStats {
  category: string;
  total: number;
  negative: number;
  positive: number;
  neutral: number;
  quotes: Array<{
    review_id: string;
    rating: number;
    platform: string;
    country: string;
    comment: string;
  }>;
}

export interface RoadmapProposal {
  priority: string;
  category: string;
  negativeCount: number;
  sampleIds: string[];
  owner: string;
  solution: string;
  impact: string;
}

export interface AdCreativeCard {
  id: string;
  title: string;
  channel: string;
  audience: string;
  hook3s: string;
  body: string;
  cta: string;
  brandSafetyStatus: string;
  evidenceReviewId: string;
}

export interface ReviewAnalytics {
  total: number;
  avgRating: number;
  positiveCount: number;
  neutralCount: number;
  negativeCount: number;
  positivePct: number;
  negativePct: number;
  ratingChart: Array<{ star: string; count: number }>;
  painPoints: ReviewCategoryStats[];
  positiveDrivers: ReviewCategoryStats[];
  platformBreakdown: Array<{ platform: string; total: number; avgRating: number; negative: number }>;
  countryBreakdown: Array<{ country: string; count: number }>;
  roadmap?: RoadmapProposal[];
  adCreatives?: AdCreativeCard[];
}

export interface KnowledgeDoc {
  doc_id: string;
  category: string;
  title: string;
  allowed_depts: string[];
  keywords: string[];
  content: string;
}

export interface DatasetSummaryResponse {
  ok: boolean;
  presetName: string;
  ordersSource: string;
  reviewsSource: string;
  updatedAt: string;
  orders: ReconciledOrder[];
  ordersSummary: {
    totalOrders: number;
    errorOrders: number;
    matchedOrders: number;
    totalRevenueVnd: number;
    totalFeesVnd: number;
    totalDiffVnd: number;
  };
  tasks: DepartmentTask[];
  tasksSummary: {
    totalTasks: number;
    urgentTasks: number;
    completedTasks: number;
  };
  reviews: AppReviewItem[];
  reviewAnalytics: ReviewAnalytics;
  knowledgeBase: KnowledgeDoc[];
}

export interface AgentTraceStep {
  step: number;
  agent: string;
  input: string;
  outputPreview: string;
  status: 'SUCCESS' | 'RBAC_BLOCKED' | 'ERROR';
  rbacBlocked: boolean;
}

export interface AgentRunResult {
  ok: boolean;
  engine: 'n8n_live_multi_agent' | 'resilient_fallback' | 'local_lan_ai';
  fallbackReason?: string;
  localAiMeta?: {
    nodeId: string;
    nodeName: string;
    model: string;
    protocol: string;
    latencyMs: number;
    securityLevel: string;
  };
  jobId: string;
  mode: StudioMode;
  executionMode?: ExecutionMode;
  rbacVerifiedByHmac?: boolean;
  userRole: UserRole;
  durationMs: number;
  vn_time: string;
  csv_file_name: string;
  csvDownloadApiUrl: string;
  ai_output: string;
  agent_trace: AgentTraceStep[];
  rbac_blocked: boolean;
  summary: {
    total_orders: number;
    error_orders: number;
    total_diff_vnd: number;
    total_tasks: number;
    urgent_tasks: number;
    total_reviews: number;
    avg_rating: number;
    negative_reviews: number;
  };
  report_urls?: {
    html_portal: string;
    csv_download: string;
  };
}

export interface HealthResponse {
  ok: boolean;
  version?: string;
  service: string;
  timestamp: string;
  n8n: {
    online: boolean;
    url: string;
    latencyMs: number;
    error?: string;
  };
  localAi?: LocalAiSummary;
  automation?: AutomationSummary;
  storage?: {
    engine: string;
    journalMode: string;
    fts5Enabled: boolean;
    dbFile: string;
    dbSizeBytes: number;
    postgres: { configured: boolean; connected: boolean; pgvectorReady: boolean };
    counts: Record<string, number>;
  };
  queue?: QueueStatusResponse;
  rag?: RagStatusResponse;
  authProviders?: AuthProvidersInfo;
  connectorsCount?: number;
  reportsReady: {
    csv: boolean;
    html: boolean;
  };
  smtpConfigured: boolean;
  gmailOAuthConfigured?: boolean;
}

export interface JobStatusItem {
  jobId: string;
  status: 'PENDING' | 'RUNNING' | 'SUCCESS' | 'FAILED';
  mode: string;
  userRole: string;
  prompt: string;
  engine: string;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number;
  rbacBlocked?: boolean;
  agentSteps?: number;
}

export interface JobDetailsResponse {
  ok: boolean;
  jobId: string;
  status: JobStatusItem;
  logText: string;
  llmCalls: Array<Record<string, unknown>>;
  apiCalls: Array<Record<string, unknown>>;
  result: Partial<AgentRunResult>;
  hasCsv: boolean;
}

export interface AnalyticsResponse {
  ok: boolean;
  kpis: {
    totalRuns: number;
    liveN8nRuns: number;
    fallbackRuns: number;
    liveSuccessRatePct: number;
    rbacBlocks: number;
    avgLatencyMs: number;
    csvExports: number;
    emailsSent: number;
    hybridCostUsd: number;
    fullLlmCostUsd: number;
    costSavedPct: number;
  };
  agentUsage: Array<{ agent: string; count: number }>;
  funnel: Array<{ step: string; count: number }>;
  recentRuns: Array<Record<string, unknown>>;
  recentEvents: Array<{ id: string; eventName: string; timestamp: string; mode?: string; userRole?: string }>;
}

export interface EmailDispatchResponse {
  ok: boolean;
  deliveryMode: 'GMAIL_OAUTH2' | 'REAL_SMTP' | 'EML_PACKAGE_READY';
  messageId: string;
  toEmail: string;
  attachmentName: string;
  attachmentBytes: number;
  emlFileName?: string;
  emlDownloadUrl?: string;
  message: string;
}

export type AdminLevel = 'superadmin' | 'admin' | 'staff';

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  adminLevel?: AdminLevel;
  isSuperAdmin?: boolean;
  isAdmin: boolean;
  tenantId?: string;
  provider: string;
  active?: boolean;
  tokenType?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface AuthProvidersInfo {
  google: { enabled: boolean; oauthCodeReady: boolean; clientId: string | null };
  lark: { enabled: boolean; appId: string | null };
  localPassword: boolean;
  legacyPinEnabled: boolean;
  demoRoleSwitcherEnabled: boolean;
}

export interface QueueStatusResponse {
  ok?: boolean;
  backend: string;
  redisConfigured: boolean;
  redisConnected: boolean;
  workerId: string;
  concurrency: number;
  activeWorkers: number;
  counts: {
    pending: number;
    running: number;
    completed: number;
    failed: number;
  };
}

export interface RagStatusResponse {
  ok?: boolean;
  activeBackend: string;
  embeddingDim: number;
  embeddingModel: string;
  totalDocs: number;
  indexedDocs: number;
  fts5Enabled: boolean;
  qdrant: { configured: boolean; online: boolean; url: string; collection: string };
  pgvectorReady: boolean;
}

export interface RagSearchHit {
  doc_id: string;
  category: string;
  title: string;
  allowed_depts: string[];
  content: string;
  denseScore: number;
  bm25Score: number;
  rrfScore: number;
  relevanceScore: number;
  matchedTerms: string[];
}

export interface RagSearchResponse {
  ok: boolean;
  status: 'OK' | 'ACCESS_DENIED' | 'NOT_FOUND';
  enforced_role: string;
  rbac_enforced_by: string;
  rbacVerifiedByToken: boolean;
  vectorBackend: string;
  embeddingProvider: string;
  embeddingModel: string;
  preFilteredDocsCount: number;
  totalIndexedDocs: number;
  latencyMs: number;
  blocked_documents?: string;
  message?: string;
  results: RagSearchHit[];
}

export interface ConnectorItem {
  connectorId: string;
  type: 'app_reviews' | 'commerce_erp' | 'chatops' | 'email_oauth';
  name: string;
  description: string;
  fields: string[];
  secretFields: string[];
  enabled: boolean;
  liveConfigured: boolean;
  config: Record<string, string>;
  lastSyncAt: string | null;
  lastStatus: string;
  lastMessage: string;
}

export interface ConnectorSyncLog {
  id: string;
  connectorId: string;
  direction: 'INBOUND' | 'OUTBOUND';
  mode: string;
  status: string;
  itemsProcessed: number;
  message: string;
  createdAt: string;
}

export interface ChatOpsDeliveryItem {
  ok: boolean;
  channel: string;
  mode: string;
  message: string;
  payloadPreview?: Record<string, unknown>;
}

// === ERP Phase 1: Kho vận (WMS), Master SKU & BOM ===
export type ErpVoucherType = 'INBOUND_PO' | 'OUTBOUND_ORDER' | 'RETURN_INBOUND' | 'TRANSFER' | 'ADJUSTMENT';

export interface ErpWarehouse {
  id: string;
  code: string;
  name: string;
  warehouseType: string;
  address: string;
  isDefault: boolean;
  active: boolean;
}

export interface ErpBomComponent {
  id: string;
  componentSku: string;
  componentName: string;
  unit: string;
  qtyPerCombo: number;
  componentAvailable: number;
  componentCostVnd: number | null;
}

export interface ErpProductItem {
  sku: string;
  barcode: string;
  name: string;
  category: string;
  productType: 'SINGLE' | 'COMBO';
  unit: string;
  sellPriceVnd: number;
  costPriceVnd: number | null;
  grossMarginPct: number | null;
  stockValueVnd: number | null;
  costMaskedByRbac: boolean;
  minStockLevel: number;
  reorderQty: number;
  totalOnHand: number;
  sellableAvailable: number;
  maxBuildableCombos: number | null;
  isLowStock: boolean;
  active: boolean;
  warehouseStock: Array<{
    warehouseId: string;
    onHand: number;
    reserved: number;
    available: number;
    avgUnitCostVnd: number | null;
  }>;
  bomItems: ErpBomComponent[];
}

export interface ErpVoucherItem {
  id: string;
  voucherNo: string;
  voucherType: ErpVoucherType;
  status: string;
  warehouseId: string;
  targetWarehouseId: string | null;
  supplierName: string;
  refType: string;
  refId: string;
  note: string;
  totalQty: number;
  totalCostVnd: number | null;
  costMaskedByRbac: boolean;
  bomExplodedCount: number;
  createdBy: string;
  createdRole: string;
  postedAt: string;
  lines: Array<{
    id: string;
    inputSku: string;
    resolvedSku: string;
    isFromBom: boolean;
    parentComboSku: string | null;
    qty: number;
    unitCostVnd: number | null;
    totalCostVnd: number | null;
  }>;
}

export interface ErpLedgerEntry {
  id: string;
  voucherId: string;
  voucherNo: string;
  warehouseId: string;
  sku: string;
  movementType: string;
  qtyDelta: number;
  balanceAfter: number;
  unitCostVnd: number | null;
  totalValueVnd: number | null;
  costMaskedByRbac: boolean;
  refOrderId: string;
  note: string;
  createdBy: string;
  createdAt: string;
}

export interface ErpBomExplodePreview {
  ok: boolean;
  bomExplodedCount: number;
  resolvedLines: Array<{
    inputSku: string;
    resolvedSku: string;
    resolvedName: string;
    isFromBom: boolean;
    parentComboSku: string | null;
    qty: number;
  }>;
}

export interface ErpInventoryOverview {
  ok: boolean;
  role: string;
  canViewCost: boolean;
  kpis: {
    totalWarehouses: number;
    totalMasterSkus: number;
    totalComboSkus: number;
    totalUnitsOnHand: number;
    lowStockCount: number;
    pendingReturnOrdersCount: number;
    pendingOutboundOrdersCount: number;
    totalInventoryValueVnd: number | null;
  };
  warehouses: ErpWarehouse[];
  products: ErpProductItem[];
  lowStockAlerts: Array<{
    sku: string;
    name: string;
    sellableAvailable: number;
    minStockLevel: number;
    suggestedReorderQty: number;
    estimatedPurchaseVnd: number | null;
  }>;
  orderSync: {
    pendingReturnOrders: Array<{ orderId: string; san: string; sku: string; qty: number; sla: string }>;
    pendingOutboundOrders: Array<{ orderId: string; san: string; sku: string; qty: number }>;
    syncedOrders: Array<{ orderId: string; type: string; voucherNo: string }>;
  };
  recentVouchers: ErpVoucherItem[];
}

// === ERP Phase 2: OMS, CRM, Mua hàng NCC (PO) & Phê duyệt Đa cấp ===
export interface ErpCustomer {
  id: string;
  code: string;
  name: string;
  phone: string;
  email: string;
  channel: string;
  tier: string;
  address: string;
  totalOrders: number;
  totalSpentVnd: number;
}

export interface ErpSalesOrder {
  id: string;
  orderNo: string;
  customerId: string | null;
  customerName: string;
  channel: string;
  warehouseId: string;
  status: 'DRAFT' | 'CONFIRMED' | 'FULFILLED' | 'CANCELLED' | 'RETURNED';
  paymentStatus: string;
  subtotalVnd: number;
  platformFeeVnd: number;
  netReceivableVnd: number;
  totalCogsVnd: number | null;
  grossProfitVnd: number | null;
  costMaskedByRbac: boolean;
  stockReserved: boolean;
  voucherNo: string;
  note: string;
  createdBy: string;
  createdAt: string;
  lines: Array<{
    id: string;
    sku: string;
    productName: string;
    qty: number;
    unitPriceVnd: number;
    lineTotalVnd: number;
  }>;
}

export interface ErpSupplier {
  id: string;
  code: string;
  name: string;
  contactName: string;
  phone: string;
  email: string;
  leadTimeDays: number;
  paymentTerms: string;
  rating: number;
}

export interface ErpPurchaseOrder {
  id: string;
  poNo: string;
  supplierId: string | null;
  supplierName: string;
  warehouseId: string;
  status: 'DRAFT' | 'PENDING_APPROVAL' | 'APPROVED' | 'RECEIVED' | 'REJECTED' | 'CANCELLED';
  totalQty: number;
  totalAmountVnd: number | null;
  costMaskedByRbac: boolean;
  expectedDate: string;
  receivedVoucherNo: string;
  approvalId: string;
  note: string;
  createdBy: string;
  approvedBy: string | null;
  createdAt: string;
  lines: Array<{
    id: string;
    sku: string;
    productName: string;
    qty: number;
    unitCostVnd: number | null;
    lineTotalVnd: number | null;
  }>;
}

export interface ErpApprovalRequest {
  id: string;
  requestNo: string;
  requestType: 'PURCHASE_ORDER' | 'EXPENSE_PROPOSAL' | 'STOCK_ADJUSTMENT';
  refId: string;
  refNo: string;
  title: string;
  description: string;
  amountVnd: number | null;
  amountMaskedByRbac: boolean;
  requiredRole: 'bgd' | 'ke_toan';
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  requestedBy: string;
  requestedRole: string;
  decidedBy: string | null;
  decidedRole: string | null;
  decisionNote: string;
  decidedAt: string | null;
  createdAt: string;
}

export interface ErpOperationsOverview {
  ok: boolean;
  role: string;
  canViewCost: boolean;
  kpis: {
    totalCustomers: number;
    totalSalesOrders: number;
    activeReservedOrders: number;
    fulfilledRevenueVnd: number;
    totalSuppliers: number;
    pendingPos: number;
    approvedPosWaitingReceive: number;
    pendingApprovals: number;
  };
  warehouses: ErpWarehouse[];
  products: ErpProductItem[];
  customers: ErpCustomer[];
  salesOrders: ErpSalesOrder[];
  suppliers: ErpSupplier[];
  purchaseOrders: ErpPurchaseOrder[];
  approvals: ErpApprovalRequest[];
}

// === ERP Phase 3: Tài chính – Kế toán, Sổ Quỹ, Công nợ AR/AP & P&L / MISA AMIS ===
export interface ErpFinanceAccount {
  id: string;
  code: string;
  name: string;
  accountType: string;
  glCode: string;
  openingBalanceVnd: number;
  currentBalanceVnd: number;
}

export interface ErpCashflowEntry {
  id: string;
  entryNo: string;
  entryType: 'RECEIPT' | 'PAYMENT';
  accountId: string;
  accountName: string;
  category: string;
  glDebit: string;
  glCredit: string;
  amountVnd: number;
  counterpartyName: string;
  refType: string;
  refId: string;
  note: string;
  createdBy: string;
  entryDate: string;
  createdAt: string;
}

export interface ErpArApLedger {
  id: string;
  ledgerNo: string;
  ledgerType: 'AR' | 'AP';
  counterpartyId: string;
  counterpartyName: string;
  refType: string;
  refId: string;
  refNo: string;
  totalAmountVnd: number;
  paidAmountVnd: number;
  remainingVnd: number;
  dueDate: string;
  status: 'OPEN' | 'PARTIAL' | 'PAID' | 'CANCELLED';
  isOverdue: boolean;
  note: string;
  createdAt: string;
}

export interface ErpPnlReport {
  summary: {
    grossRevenueVnd: number;
    platformFeesVnd: number;
    netRevenueVnd: number;
    totalCogsVnd: number;
    grossProfitVnd: number;
    grossMarginPct: number;
    opexVnd: number;
    netProfitVnd: number;
    netMarginPct: number;
  };
  byChannel: Array<{
    channel: string;
    ordersCount: number;
    revenueVnd: number;
    platformFeeVnd: number;
    netRevenueVnd: number;
    cogsVnd: number;
    grossProfitVnd: number;
    grossMarginPct: number;
  }>;
  bySku: Array<{
    sku: string;
    name: string;
    qtySold: number;
    revenueVnd: number;
    cogsVnd: number;
    grossProfitVnd: number;
    grossMarginPct: number;
  }>;
}

export interface ErpFinanceOverview {
  ok: boolean;
  role: string;
  kpis: {
    totalCashBalanceVnd: number;
    openArVnd: number;
    openApVnd: number;
    overdueCount: number;
    netRevenueVnd: number;
    grossProfitVnd: number;
    grossMarginPct: number;
    netProfitVnd: number;
    netMarginPct: number;
  };
  accounts: ErpFinanceAccount[];
  cashflow: ErpCashflowEntry[];
  arAp: ErpArApLedger[];
  pnl: ErpPnlReport;
}

export interface AdminScenarioItem {
  id: string;
  title: string;
  tag: string;
  mode: StudioMode;
  recommendedRole: UserRole;
  prompt: string;
}

export interface AdminSystemSettings {
  studioTitle: string;
  studioSubtitle: string;
  defaultExecutionMode: ExecutionMode;
  n8nTimeoutSec: number;
  customSystemDirectives: string;
}

export interface AdminConfigResponse {
  ok: boolean;
  settings: AdminSystemSettings;
  scenarios: AdminScenarioItem[];
  updatedAt: string;
  message?: string;
}

export interface AmisInventoryRow {
  sku: string;
  amis_code: string;
  name: string;
  category: string;
  unit: string;
  sell_price_vnd: number;
  warehouse_code: string;
  warehouse_name: string;
  on_hand: number;
  reserved: number;
  available: number;
  updated_at: string;
}

export interface AmisOrderRow {
  order_no: string;
  customer_name: string;
  customer_code: string;
  customer_phone: string;
  tier: string;
  address: string;
  status: string;
  subtotal_vnd: number;
  warehouse_code: string;
  warehouse_name: string;
  note: string;
  updated_at: string;
}

export interface AmisZnsMessage {
  id: string;
  idempotency_key: string;
  order_no: string;
  customer_name: string;
  customer_phone: string;
  stage: 'ORDER_CONFIRMED' | 'WAREHOUSE_DISPATCHED' | 'WARRANTY_ACTIVATED' | string;
  template_code: string;
  message_title: string;
  message_body: string;
  warranty_code: string;
  warehouse_name: string;
  installer_contact: string;
  status: string;
  created_at: string;
}

export interface AmisBridgeRun {
  run_id: string;
  job_id: string;
  method: string;
  source_label: string;
  skus_synced: number;
  customers_synced: number;
  orders_synced: number;
  zns_dispatched: number;
  zns_deduped: number;
  steps: string[];
  created_at: string;
}

export interface AmisBridgeOverview {
  ok: boolean;
  watchInboxPath: string;
  inboxPendingCount: number;
  kpis: {
    totalAvailableUnits: number;
    distinctSkus: number;
    syncedOrdersCount: number;
    znsSentCount: number;
    znsDedupedCount: number;
  };
  inventory: AmisInventoryRow[];
  orders: AmisOrderRow[];
  znsOutbox: AmisZnsMessage[];
  runs: AmisBridgeRun[];
}

export interface AmisCustomerAskResponse {
  ok: boolean;
  rbacBlocked: boolean;
  piiMasked?: boolean;
  viewerRole: string;
  answerMarkdown: string;
}

// === v5.0: Cụm Máy chủ AI Local Văn phòng (On-Premise LAN AI Hub) ===
export interface LocalAiNode {
  nodeId: string;
  name: string;
  protocol: 'ollama' | 'openai_compatible';
  baseUrl: string;
  apiKeyMasked: string;
  hasApiKey: boolean;
  tier: 'fast' | 'reasoning' | 'embedding' | 'general';
  defaultModel: string;
  embeddingModel: string;
  location: string;
  gpuSpec: string;
  enabled: boolean;
  priority: number;
  lastStatus: 'ONLINE' | 'OFFLINE' | 'UNCHECKED';
  lastLatencyMs: number;
  discoveredModels: string[];
  lastMessage: string;
  lastCheckedAt: string | null;
  updatedAt: string;
}

export interface LocalAiPolicy {
  preferLocalFirst: boolean;
  airGappedStrict: boolean;
  allowCloudFallbackForPublic: boolean;
  maxConcurrency: number;
  requestTimeoutSec: number;
  fastNodeId: string;
  reasoningNodeId: string;
  embeddingNodeId: string;
  piiMaskingBeforeExternal: boolean;
}

export interface LocalAiSummary {
  totalNodes: number;
  enabledNodes: number;
  onlineNodes: number;
  airGappedStrict: boolean;
  preferLocalFirst: boolean;
  activeInFlight: number;
  queuedWaiters: number;
  maxConcurrency: number;
  totalLocalCalls: number;
  totalLocalSuccess: number;
  totalCloudBlockedByAirGap: number;
  lastLatencyMs: number;
  avgLatencyMs: number;
}

export interface LocalAiOverview {
  ok: boolean;
  summary: LocalAiSummary;
  policy: LocalAiPolicy;
  nodes: LocalAiNode[];
}

export interface LocalAiTestResponse {
  ok: boolean;
  mode: string;
  nodeId: string;
  model: string;
  provider: string;
  latencyMs: number;
  blockedCloudByAirGap?: boolean;
  warning?: string;
  content: string;
  overview: LocalAiOverview;
}

// === v5.0: Hệ thống Tự động hóa 6 Phòng ban & Event Bus ===
export interface AutomationDepartmentStat {
  id: string;
  label: string;
  shortLabel: string;
  totalPlaybooks: number;
  activePlaybooks: number;
  totalRuns: number;
}

export interface AutomationPlaybook {
  id: string;
  code: string;
  department: string;
  departmentLabel: string;
  name: string;
  description: string;
  triggerType: 'EVENT' | 'CRON' | 'SCHEDULE' | 'MANUAL';
  triggerSpec: string;
  eventTopic: string;
  aiTier: 'fast' | 'reasoning' | 'none';
  securityLevel: 'PUBLIC' | 'INTERNAL' | 'SECRET';
  channels: string[];
  enabled: boolean;
  runCount: number;
  lastRunAt: string | null;
  lastStatus: string;
  lastSummary: string;
  tenantId?: string;
  isCustom?: boolean;
  condition?: { type: string; thresholdVnd?: number; keyword?: string };
  promptTemplate?: string;
  updatedAt: string;
}

export interface AutomationRunItem {
  runId: string;
  playbookId: string;
  playbookCode: string;
  department: string;
  triggerSource: string;
  status: string;
  durationMs: number;
  aiEngine: string;
  summary: string;
  output: {
    headline?: string;
    aiSummary?: string;
    metrics?: Record<string, number>;
    actions?: string[];
    channelsNotified?: string[];
  };
  createdAt: string;
}

export interface AutomationSummary {
  totalPlaybooks: number;
  customPlaybooks?: number;
  activePlaybooks: number;
  secretAirGappedCount: number;
  totalRuns: number;
  departmentsCovered: number;
}

export interface AutomationOverview {
  ok: boolean;
  summary: AutomationSummary;
  departments: AutomationDepartmentStat[];
  playbooks: AutomationPlaybook[];
  recentRuns: AutomationRunItem[];
  builderMeta?: {
    variables: Array<{ key: string; label: string }>;
    conditionTypes: Array<{ id: string; label: string }>;
  };
}

// === v6.0: Nền tảng SaaS Multi-Tenant, Onboarding, Gói cước & Quota ===
export type SaasPlanId = 'starter' | 'pro' | 'enterprise';

export interface SaasPlan {
  id: SaasPlanId;
  name: string;
  tagline: string;
  monthlyPriceVnd: number;
  badgeTone: 'neutral' | 'indigo' | 'warning';
  quotas: {
    maxUsers: number;
    maxAiRunsPerMonth: number;
    maxPlaybookRunsPerMonth: number;
    maxCustomPlaybooks: number;
    maxConnectors: number;
  };
  features: Record<string, boolean>;
}

export interface SaasIndustryTemplate {
  id: string;
  label: string;
  summary: string;
  defaultColor: string;
  starterPlaybooksCount: number;
}

export interface SaasTenant {
  id: string;
  slug: string;
  name: string;
  industry: string;
  industryLabel: string;
  brandColor: string;
  customDomain: string;
  planId: SaasPlanId;
  planName: string;
  monthlyPriceVnd: number;
  status: 'active' | 'suspended' | 'trial';
  onboardingCompleted: boolean;
  features: Record<string, boolean>;
  featureOverrides: Record<string, boolean>;
  quotas: {
    maxUsers: number;
    maxAiRunsPerMonth: number;
    maxPlaybookRunsPerMonth: number;
    maxCustomPlaybooks: number;
    maxConnectors: number;
  };
  usage: {
    monthKey: string;
    aiRuns: number;
    playbookRuns: number;
    webhookCalls: number;
    usersCount: number;
    customPlaybooksCount: number;
    updatedAt: string | null;
  };
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface SaasTenantSummary {
  id: string;
  slug: string;
  name: string;
  planId: SaasPlanId;
  planName: string;
  brandColor: string;
  status: string;
  industryLabel: string;
}

export interface SaasCurrentResponse {
  ok: boolean;
  tenant: SaasTenant;
  canSwitchTenants: boolean;
  availableTenants: SaasTenantSummary[];
  featureLabels: Record<string, string>;
}

export interface SaasControlPlaneOverview {
  ok: boolean;
  activeTenant: SaasTenant;
  tenants: SaasTenant[];
  plans: SaasPlan[];
  featureLabels: Record<string, string>;
  industryTemplates: SaasIndustryTemplate[];
  kpis: {
    totalTenants: number;
    activeTenants: number;
    mrrVnd: number;
    arrVnd: number;
    totalUsersAll: number;
    totalAiRunsMonth: number;
    totalPlaybookRunsMonth: number;
    monthKey: string;
  };
  infrastructure: {
    mode: string;
    customDomainConfigured: boolean;
    configuredDomain: string;
    namedTunnelConfigured: boolean;
    multiTenantIsolated: boolean;
    totalEnterpriseTables: number;
  };
}
