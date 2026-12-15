/**
 * Danh mục Gói cước SaaS thương mại (Starter / Pro / Enterprise On-Premise),
 * Feature Flags & Bộ Mẫu Ngành nghề Onboarding (OmniOps SaaS v6.0).
 */

export const DEFAULT_TENANT_ID = 'tenant_omniops_hq';

export const SAAS_FEATURE_LABELS = {
  erp_core: 'ERP Kho, Đơn bán OMS & Mua hàng PO',
  erp_finance: 'Tài chính – Kế toán, Sổ quỹ & P&L',
  automation_basic: '12 Luồng Tự động hóa Phòng ban',
  custom_playbooks: 'Trình tạo Playbook No-Code tùy chỉnh',
  amis_bridge: 'Cầu nối MISA AMIS No-API & Zalo ZNS',
  local_ai_lan: 'Cụm Máy chủ AI Nội bộ LAN (Air-Gapped)',
  custom_domain: 'Gắn Tên miền riêng (Custom Domain HTTPS)',
  sso_enterprise: 'Đăng nhập SSO Google / Lark / SAML',
  postgres_dedicated: 'Cụm PostgreSQL / pgvector chuyên biệt',
};

export const SAAS_PLANS = {
  starter: {
    id: 'starter',
    name: 'Starter SME',
    tagline: 'Dành cho đội nhóm & doanh nghiệp nhỏ bắt đầu số hóa',
    monthlyPriceVnd: 1990000,
    badgeTone: 'neutral',
    quotas: {
      maxUsers: 10,
      maxAiRunsPerMonth: 50,
      maxPlaybookRunsPerMonth: 150,
      maxCustomPlaybooks: 3,
      maxConnectors: 5,
    },
    features: {
      erp_core: true,
      erp_finance: false,
      automation_basic: true,
      custom_playbooks: true,
      amis_bridge: false,
      local_ai_lan: false,
      custom_domain: false,
      sso_enterprise: false,
      postgres_dedicated: false,
    },
  },
  pro: {
    id: 'pro',
    name: 'Pro Growth',
    tagline: 'Tối ưu doanh nghiệp SME đa kênh & tự động hóa 6 phòng ban',
    monthlyPriceVnd: 4990000,
    badgeTone: 'indigo',
    quotas: {
      maxUsers: 50,
      maxAiRunsPerMonth: 500,
      maxPlaybookRunsPerMonth: 2000,
      maxCustomPlaybooks: 25,
      maxConnectors: 14,
    },
    features: {
      erp_core: true,
      erp_finance: true,
      automation_basic: true,
      custom_playbooks: true,
      amis_bridge: true,
      local_ai_lan: false,
      custom_domain: true,
      sso_enterprise: true,
      postgres_dedicated: false,
    },
  },
  enterprise: {
    id: 'enterprise',
    name: 'Enterprise On-Premise',
    tagline: 'Toàn quyền Multi-Branch, Local AI Air-Gapped & hạ tầng riêng',
    monthlyPriceVnd: 12900000,
    badgeTone: 'warning',
    quotas: {
      maxUsers: 500,
      maxAiRunsPerMonth: 10000,
      maxPlaybookRunsPerMonth: 50000,
      maxCustomPlaybooks: 100,
      maxConnectors: 14,
    },
    features: {
      erp_core: true,
      erp_finance: true,
      automation_basic: true,
      custom_playbooks: true,
      amis_bridge: true,
      local_ai_lan: true,
      custom_domain: true,
      sso_enterprise: true,
      postgres_dedicated: true,
    },
  },
};

export const INDUSTRY_TEMPLATES = [
  {
    id: 'retail_ecom',
    label: 'Thương mại & Bán lẻ Đa kênh',
    summary: 'Shopee / TikTok Shop / POS · Tồn kho nhiều chi nhánh · Tự động đối soát & cảnh báo hết hàng.',
    defaultColor: '#4f46e5',
    starterPlaybooks: [
      {
        code: 'C-EC1',
        department: 'warehouse',
        name: 'Cảnh báo SKU bán chạy dưới mức an toàn (Bán lẻ)',
        description: 'Tự quét tồn kho đa kênh và đề xuất nhập bù trước mùa cao điểm.',
        triggerType: 'EVENT',
        triggerSpec: 'Khi tồn kho đồng bộ (amis.stock.synced)',
        eventTopic: 'amis.stock.synced',
        condition: { type: 'low_stock_only' },
        promptTemplate:
          'Tại {{tenant_name}} ngày {{date_vn}}, hiện có {{low_stock_count}} mã sắp hết hàng. Đề xuất top 3 hành động nhập hàng ưu tiên cho bộ phận Kho & Mua hàng.',
        channels: ['web_workspace', 'telegram_bot'],
        securityLevel: 'INTERNAL',
      },
    ],
  },
  {
    id: 'b2b_distribution',
    label: 'Phân phối B2B & Dự án',
    summary: 'Báo giá đại lý · Giữ chỗ tồn kho BOM · Theo dõi công nợ AR/AP & duyệt PO đa cấp.',
    defaultColor: '#0d9488',
    starterPlaybooks: [
      {
        code: 'C-B2B1',
        department: 'sales',
        name: 'Tóm tắt Báo giá B2B & Kiểm tra Công nợ Khách hàng',
        description: 'Khi có yêu cầu báo giá mới, tự tổng hợp doanh thu đã xuất và số đơn chờ duyệt của doanh nghiệp.',
        triggerType: 'EVENT',
        triggerSpec: 'Khi có yêu cầu báo giá mới (quote.requested)',
        eventTopic: 'quote.requested',
        condition: { type: 'always' },
        promptTemplate:
          'Tổng hợp nhanh cho đội B2B {{tenant_name}} ({{date_vn}}): Doanh thu đã xuất {{revenue_vnd}}, còn {{pending_approvals}} đề xuất chờ duyệt. Gợi ý quy trình chốt đơn nhanh.',
        channels: ['web_workspace', 'lark_webhook'],
        securityLevel: 'INTERNAL',
      },
    ],
  },
  {
    id: 'agency_service',
    label: 'Dịch vụ / Agency / Tư vấn B2B',
    summary: 'Quản lý đầu việc phòng ban · SLA khách hàng · Hợp đồng định kỳ & Báo cáo quản trị.',
    defaultColor: '#7c3aed',
    starterPlaybooks: [
      {
        code: 'C-AG1',
        department: 'executive_hr',
        name: 'Báo cáo Tiến độ Đầu việc & Cảnh báo SLA Dịch vụ',
        description: 'Tự tổng hợp đầu việc sắp đến hạn và đơn hàng cần xử lý gửi Ban điều hành.',
        triggerType: 'SCHEDULE',
        triggerSpec: '08:30 Thứ 2–Thứ 6 hàng tuần',
        eventTopic: '',
        condition: { type: 'always' },
        promptTemplate:
          'Bản tin điều hành Agency {{tenant_name}} ({{date_vn}}): Hiện có {{error_orders}} đầu mục cần đối soát và {{pending_approvals}} yêu cầu chờ duyệt. Đề xuất thứ tự ưu tiên trong ngày.',
        channels: ['web_workspace', 'msteams_office365'],
        securityLevel: 'INTERNAL',
      },
    ],
  },
  {
    id: 'manufacturing',
    label: 'Sản xuất & Lắp ráp (BOM)',
    summary: 'Định mức nguyên vật liệu BOM · Dự báo vật tư · Kiểm soát giá vốn COGS & phiếu xuất nhập.',
    defaultColor: '#d97706',
    starterPlaybooks: [
      {
        code: 'C-MFG1',
        department: 'procurement',
        name: 'Kiểm tra Thiếu Vật tư BOM & Nhắc Tạo PO Nhà cung cấp',
        description: 'Tự động cảnh báo vật tư dưới định mức khi đơn sản xuất được xác nhận.',
        triggerType: 'EVENT',
        triggerSpec: 'Khi đơn hàng xác nhận (order.confirmed)',
        eventTopic: 'order.confirmed',
        condition: { type: 'low_stock_only' },
        promptTemplate:
          'Nhà máy {{tenant_name}} ({{date_vn}}): Đang có {{low_stock_count}} vật tư/SKU dưới ngưỡng tồn tối thiểu. Liệt kê kế hoạch gom PO mua vật tư gấp.',
        channels: ['web_workspace', 'lark_webhook'],
        securityLevel: 'INTERNAL',
      },
    ],
  },
  {
    id: 'blank_clean',
    label: 'Không gian Trống chuẩn (Tự thiết lập)',
    summary: 'Khởi tạo workspace sạch gọn không kèm playbook ngành mẫu để doanh nghiệp tự cấu hình từ đầu.',
    defaultColor: '#334155',
    starterPlaybooks: [],
  },
];

export function getPlanDefinition(planId) {
  const key = String(planId || 'starter').trim().toLowerCase();
  return SAAS_PLANS[key] || SAAS_PLANS.starter;
}

export function getIndustryTemplate(industryId) {
  const key = String(industryId || 'b2b_distribution').trim().toLowerCase();
  return INDUSTRY_TEMPLATES.find((t) => t.id === key) || INDUSTRY_TEMPLATES[0];
}

export function resolveEffectiveQuotas(planId, overrides = {}) {
  const base = getPlanDefinition(planId).quotas;
  return {
    maxUsers: Number(overrides?.maxUsers ?? base.maxUsers),
    maxAiRunsPerMonth: Number(overrides?.maxAiRunsPerMonth ?? base.maxAiRunsPerMonth),
    maxPlaybookRunsPerMonth: Number(overrides?.maxPlaybookRunsPerMonth ?? base.maxPlaybookRunsPerMonth),
    maxCustomPlaybooks: Number(overrides?.maxCustomPlaybooks ?? base.maxCustomPlaybooks),
    maxConnectors: Number(overrides?.maxConnectors ?? base.maxConnectors),
  };
}

export function resolveEffectiveFeatures(planId, overrides = {}) {
  const base = getPlanDefinition(planId).features;
  const merged = { ...base };
  if (overrides && typeof overrides === 'object') {
    for (const key of Object.keys(base)) {
      if (typeof overrides[key] === 'boolean') merged[key] = overrides[key];
    }
  }
  return merged;
}
