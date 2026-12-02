// Định nghĩa toàn bộ kiểu dữ liệu TypeScript cho OmniOps AI Studio

export type StudioMode = 'ops' | 'growth';
export type ExecutionMode = 'fast' | 'strict';
export type UserRole = 'bgd' | 'product_growth' | 'ke_toan' | 'marketing' | 'sale' | 'kho';
export type NavTab = 'command' | 'data' | 'growth' | 'analytics' | 'architecture';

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
  engine: 'n8n_live_multi_agent' | 'resilient_fallback';
  fallbackReason?: string;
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
  service: string;
  timestamp: string;
  n8n: {
    online: boolean;
    url: string;
    latencyMs: number;
    error?: string;
  };
  reportsReady: {
    csv: boolean;
    html: boolean;
  };
  smtpConfigured: boolean;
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
  deliveryMode: 'REAL_SMTP' | 'EML_PACKAGE_READY';
  messageId: string;
  toEmail: string;
  attachmentName: string;
  attachmentBytes: number;
  emlFileName?: string;
  emlDownloadUrl?: string;
  message: string;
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
