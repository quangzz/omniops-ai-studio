/**
 * Bộ đánh giá điều kiện (Condition Evaluator) & Nội suy Biến động cho Trình tạo Playbook No-Code (Gói 3 — v6.0).
 */

export const VALID_CUSTOM_DEPARTMENTS = new Set([
  'sales',
  'warehouse',
  'procurement',
  'finance',
  'marketing_cs',
  'executive_hr',
]);

export const CUSTOM_PLAYBOOK_VARIABLES = [
  { key: '{{tenant_name}}', label: 'Tên doanh nghiệp' },
  { key: '{{date_vn}}', label: 'Ngày hiện tại (VN)' },
  { key: '{{low_stock_count}}', label: 'Số SKU sắp hết' },
  { key: '{{error_orders}}', label: 'Số đơn lệch đối soát' },
  { key: '{{pending_approvals}}', label: 'Số tờ trình chờ duyệt' },
  { key: '{{urgent_tasks}}', label: 'Đầu việc gấp' },
  { key: '{{revenue_vnd}}', label: 'Doanh thu đã xuất giao' },
  { key: '{{cash_balance_vnd}}', label: 'Số dư tiền mặt' },
];

export const CUSTOM_CONDITION_TYPES = [
  { id: 'always', label: 'Luôn thực thi khi kích hoạt' },
  { id: 'low_stock_only', label: 'Chỉ chạy khi có SKU dưới định mức tồn tối thiểu' },
  { id: 'error_orders_only', label: 'Chỉ chạy khi có đơn hàng lệch đối soát' },
  { id: 'pending_approvals_only', label: 'Chỉ chạy khi có tờ trình chờ phê duyệt' },
  { id: 'min_amount_vnd', label: 'Chỉ chạy khi giá trị >= ngưỡng VNĐ' },
  { id: 'keyword_contains', label: 'Chỉ chạy khi dữ liệu chứa từ khóa chỉ định' },
];

export function parseConditionJson(raw) {
  if (raw && typeof raw === 'object') return raw;
  try {
    const parsed = JSON.parse(String(raw || '{"type":"always"}'));
    return parsed && typeof parsed === 'object' ? parsed : { type: 'always' };
  } catch {
    return { type: 'always' };
  }
}

/** Đánh giá quy tắc điều kiện No-Code trên số liệu ERP sống và payload sự kiện */
export function evaluateCustomCondition(conditionObj, metrics, extraContext = {}) {
  const cond = parseConditionJson(conditionObj);
  const type = String(cond.type || 'always').toLowerCase();

  switch (type) {
    case 'low_stock_only': {
      const passed = Number(metrics.lowStockCount || 0) > 0;
      return {
        passed,
        reason: passed
          ? `Thỏa điều kiện: Có ${metrics.lowStockCount} SKU dưới mức tồn tối thiểu.`
          : 'Bỏ qua theo điều kiện No-Code: Toàn bộ SKU đang đủ tồn kho an toàn (0 mã dưới định mức).',
      };
    }
    case 'error_orders_only': {
      const passed = Number(metrics.errorOrders || 0) > 0;
      return {
        passed,
        reason: passed
          ? `Thỏa điều kiện: Phát hiện ${metrics.errorOrders} đơn hàng cần đối soát.`
          : 'Bỏ qua theo điều kiện No-Code: Không có đơn hàng lệch sổ nào cần xử lý.',
      };
    }
    case 'pending_approvals_only': {
      const passed = Number(metrics.pendingApprovals || 0) > 0;
      return {
        passed,
        reason: passed
          ? `Thỏa điều kiện: Có ${metrics.pendingApprovals} đề xuất đang chờ phê duyệt.`
          : 'Bỏ qua theo điều kiện No-Code: Hiện không còn đề xuất nào chờ duyệt.',
      };
    }
    case 'min_amount_vnd': {
      const threshold = Math.max(0, Number(cond.thresholdVnd || 0));
      const actual = Number(extraContext?.amountVnd ?? metrics.revenueVnd ?? 0);
      const passed = actual >= threshold;
      return {
        passed,
        reason: passed
          ? `Thỏa điều kiện: Giá trị ${actual.toLocaleString('vi-VN')} đ >= ngưỡng ${threshold.toLocaleString('vi-VN')} đ.`
          : `Bỏ qua theo điều kiện No-Code: Giá trị ${actual.toLocaleString('vi-VN')} đ thấp hơn ngưỡng ${threshold.toLocaleString('vi-VN')} đ.`,
      };
    }
    case 'keyword_contains': {
      const kw = String(cond.keyword || '').trim().toLowerCase();
      if (!kw) return { passed: true, reason: 'Không đặt từ khóa lọc — cho phép thực thi.' };
      const haystack = JSON.stringify(extraContext || {}).toLowerCase();
      const passed = haystack.includes(kw);
      return {
        passed,
        reason: passed
          ? `Thỏa điều kiện: Dữ liệu sự kiện chứa từ khóa "${kw}".`
          : `Bỏ qua theo điều kiện No-Code: Dữ liệu sự kiện không chứa từ khóa "${kw}".`,
      };
    }
    default:
      return { passed: true, reason: 'Điều kiện mặc định: Luôn thực thi khi kích hoạt.' };
  }
}

/** Nội suy biến động `{{...}}` bằng số liệu ERP thực tế của Tenant */
export function renderCustomPromptTemplate(template, vars) {
  const base = String(template || '').trim();
  if (!base) return '';
  return base.replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi, (_m, rawKey) => {
    const k = String(rawKey || '').toLowerCase();
    return vars[k] !== undefined ? String(vars[k]) : `{{${k}}}`;
  });
}
