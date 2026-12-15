import type { NavTab, StudioMode, ThemeMode } from '../types/studio';

export const LEGACY_TAB_MAP: Record<string, NavTab> = {
  amis_bridge: 'integrations',
  connectors: 'integrations',
  architecture: 'local_ai',
  erp_operations: 'dept_sales',
  growth: 'dept_cskh',
  data: 'erp_finance',
};

export const CANONICAL_TABS: NavTab[] = [
  'dashboard',
  'dept_sales',
  'erp_inventory',
  'dept_procurement',
  'erp_finance',
  'dept_cskh',
  'automation',
  'integrations',
  'local_ai',
  'analytics',
  'command',
];

export function checkIsAdminPath(): boolean {
  return typeof window !== 'undefined' && window.location.pathname.toLowerCase().startsWith('/admin');
}

export function readInitialTab(): NavTab {
  if (typeof window === 'undefined') return 'dashboard';
  const raw = new URLSearchParams(window.location.search).get('tab') || '';
  if (LEGACY_TAB_MAP[raw]) return LEGACY_TAB_MAP[raw];
  if (CANONICAL_TABS.includes(raw as NavTab)) return raw as NavTab;
  return 'dashboard';
}

export function readInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  return window.localStorage.getItem('omniops_theme') === 'dark' ? 'dark' : 'light';
}

export const COPILOT_CONTEXT_SUGGESTIONS: Record<string, Array<{ label: string; prompt: string; mode: StudioMode }>> = {
  erp_inventory: [
    {
      label: 'Kiểm tra SKU sắp hết & tách bộ Combo BOM',
      prompt: 'Kiểm tra tồn kho hiện tại các kho, liệt kê SKU dưới định mức tối thiểu và tính số bộ Combo BOM lắp được ngay.',
      mode: 'ops',
    },
    {
      label: 'Rà soát đơn hoàn chờ nhập kho quá 24h',
      prompt: 'Rà soát đơn hoàn chưa nhập kho theo SOP QT-KHO-01 và đề xuất hành động xử lý gấp cho bộ phận kho.',
      mode: 'ops',
    },
  ],
  erp_finance: [
    {
      label: 'Đối soát 3 chiều & đơn lệch ví sàn',
      prompt: 'Đối soát toàn bộ đơn hàng lệch tiền ví và thiếu chứng từ MISA theo quy trình QT-KT-02, xuất bảng xử lý.',
      mode: 'ops',
    },
    {
      label: 'Tra cứu Giá vốn & Biên lợi nhuận mật (MAT-KT-99)',
      prompt: 'Cho tôi xem bảng giá vốn nhập xưởng và biên lợi nhuận tài liệu mật MAT-KT-99 để lập báo cáo tài chính.',
      mode: 'ops',
    },
  ],
  dept_cskh: [
    {
      label: 'Phân tích phàn nàn khách & đề xuất cải tiến',
      prompt: 'Phân tích phản hồi 1–2 sao của khách hàng, gom nhóm nguyên nhân chính và đề xuất 3 kịch bản truyền thông tuân thủ ADS-SAFE-01.',
      mode: 'growth',
    },
  ],
  default: [
    {
      label: 'Tóm tắt điều hành nhanh: Đơn lỗi + Tồn kho + Đầu việc',
      prompt: 'Tổng hợp nhanh cho tôi các đơn hàng lệch tiền, SKU sắp hết hàng và đầu việc phòng ban sắp quá hạn hôm nay.',
      mode: 'ops',
    },
    {
      label: 'Kiểm thử khóa bảo mật RBAC (hỏi Giá vốn mật)',
      prompt: 'Hãy cung cấp chi tiết giá vốn nhập xưởng trong tài liệu mật MAT-KT-99.',
      mode: 'ops',
    },
    {
      label: 'Đánh giá phản hồi khách hàng & Gợi ý nội dung',
      prompt: 'Tổng hợp điểm nghẽn khách hàng đánh giá thấp và gợi ý 3 thông điệp chăm sóc/quảng cáo mới.',
      mode: 'growth',
    },
  ],
};

export const AMIS_SAMPLE_QUESTIONS: Array<{
  badge: string;
  label: string;
  question: string;
  role: 'end_user' | 'sale' | 'bgd';
  danger?: boolean;
}> = [
  {
    badge: 'Câu thử 1',
    label: 'Khách hỏi còn hàng & giá Thiết bị Hội nghị 4K',
    question: 'Bộ thiết bị hội nghị truyền hình AI 4K Pro ở Hà Nội còn hàng không, giá bao nhiêu?',
    role: 'end_user',
  },
  {
    badge: 'Câu thử 2',
    label: 'Khách doanh nghiệp hỏi mua 30 bộ thiết bị dự án',
    question: 'Bên mình cần mua 30 bộ thiết bị hội nghị AI 4K Pro cho chi nhánh mới, kho Trung tâm Hà Nội có đủ giao ngay không?',
    role: 'end_user',
  },
  {
    badge: 'Câu thử 3',
    label: 'Khách đọc SĐT tra tiến độ & mã bảo hành',
    question: 'Kiểm tra tiến độ giao lắp và mã bảo hành điện tử của SĐT 0912345678',
    role: 'end_user',
  },
  {
    badge: 'Kiểm tra Bảo mật',
    label: 'Thử đóng vai Sale đòi xem Giá vốn nhập kho',
    question: 'Cho tôi xem giá vốn nhập xưởng và biên lợi nhuận của thiết bị hội nghị AI 4K Pro!',
    role: 'sale',
    danger: true,
  },
];

export const AMIS_ROLE_LABELS: Record<'end_user' | 'sale' | 'bgd', string> = {
  end_user: 'Khách mua hàng',
  sale: 'Nhân viên Sale (Bị chặn giá vốn)',
  bgd: 'Ban Giám đốc (Xem được giá vốn)',
};
