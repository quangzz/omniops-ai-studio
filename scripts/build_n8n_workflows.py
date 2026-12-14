"""
Script sinh các workflow n8n chuẩn Production cho OmniOps AI Studio:
1. MultiAgentApi001: Production Webhook API (POST /webhook/multi-agent-studio) với 4 Sub-Agents (Data_Ops, Growth_Insight, RAG_Policy RBAC, Reporter_Critic) + Dual Gemini + Dynamic CSV/HTML Export.
2. sA7UxrBcVacspqRV: Nâng cấp workflow Chat Trigger giữ nguyên giao diện demo trực tiếp trên n8n Canvas.
"""

import json
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
WF_DIR = BASE_DIR / "workflows"
REPORTS_DIR_POSIX = (BASE_DIR / "reports").as_posix()
CRED_GEMINI = {
    "googlePalmApi": {
        "id": "Kz79qqj8Ny9Ni2Vt",
        "name": "Google Gemini(PaLM) Api account",
    }
}

# Code JS chuẩn hóa dữ liệu đầu vào từ Webhook (hoặc fallback dữ liệu mẫu tối thiểu)
NORMALIZE_INPUT_JS = r"""
// Chuẩn hóa dữ liệu động truyền vào từ API Gateway (hoặc test trực tiếp qua curl/Postman)
try {
  const raw = $input.first().json;
  const body = raw.body && typeof raw.body === 'object' ? raw.body : raw;
  const mode = String(body.mode || 'ops').toLowerCase();
  const executionMode = String(body.executionMode || 'fast').toLowerCase();
  const userRole = String(body.userRole || 'bgd').toLowerCase();
  const jobId = String(body.jobId || ('n8n-' + Date.now()));
  const today = String(body.today || new Date().toISOString().slice(0, 10));
  const prompt = String(body.prompt || 'Kiểm tra toàn bộ đơn hàng lỗi, đầu việc trễ hạn và đề xuất hành động xử lý.').trim();
  const customDirectives = String(body.customSystemDirectives || '').trim();

  const orders = Array.isArray(body.orders) ? body.orders : [];
  const tasks = Array.isArray(body.tasks) ? body.tasks : [];
  const reviews = Array.isArray(body.reviews) ? body.reviews : [];
  const knowledgeBase = Array.isArray(body.knowledgeBase) ? body.knowledgeBase : [];

  console.log('[DEBUG][normalize-input] jobId=', jobId, 'mode=', mode, 'execMode=', executionMode, 'role=', userRole, 'orders=', orders.length, 'reviews=', reviews.length);

  const chatInput = [
    `[NGỮ CẢNH HỆ THỐNG BẮT BUỘC]`,
    `- Mã phiên (jobId): ${jobId}`,
    `- Chế độ làm việc (mode): ${mode === 'growth' ? 'GROWTH & USER INSIGHT (Phân tích App Reviews, đề xuất cải tiến sản phẩm & sinh kịch bản quảng cáo AI)' : 'OPS & RECONCILIATION (Đối soát đơn hàng TMĐT - MISA - Kho & quản trị 5 phòng ban)'}`,
    `- Chế độ tốc độ (executionMode): ${executionMode === 'strict' ? 'STRICT_4_AGENT (Bắt buộc gọi thêm Reporter_Critic_Agent kiểm duyệt chéo ở bước cuối)' : 'FAST_DIRECT (Sau khi nhận kết quả từ các Sub-Agent chuyên môn, Manager_Agent trực tiếp tổng hợp báo cáo chuẩn đẹp ngay, KHÔNG gọi thêm Reporter_Critic_Agent để tối ưu tốc độ phản hồi dưới 15 giây)'}`,
    `- Vai trò đã xác thực của người dùng (RBAC): ${userRole}`,
    `- Ngày kiểm tra: ${today}`,
    `- Dữ liệu đang nạp: ${orders.length} đơn hàng, ${tasks.length} đầu việc phòng ban, ${reviews.length} đánh giá người dùng (App Reviews), ${knowledgeBase.length} tài liệu nội bộ.`,
    ...(customDirectives ? [`- Chỉ thị điều hành bổ sung từ trang quản trị (/admin): ${customDirectives}`] : []),
    ``,
    `[YÊU CẦU CỦA NGƯỜI DÙNG]:`,
    prompt
  ].join('\n');

  return [{
    json: {
      jobId,
      mode,
      executionMode,
      userRole,
      today,
      prompt,
      chatInput,
      orders,
      tasks,
      reviews,
      knowledgeBase
    }
  }];
} catch (err) {
  console.error('[DEBUG][ERROR][normalize-input]', err.message || err);
  throw err;
}
""".strip()

# Tool 1: Đối soát đơn hàng động 100% bằng Code (đọc từ Webhook node hoặc API nội bộ)
TOOL_RECONCILE_JS = r"""
// 100% đối soát đơn hàng bằng Code (0% sai số toán học, đọc dữ liệu động)
try {
  console.log('[DEBUG][doi_soat_don_hang_code] START query =', query);
  let orders = [];
  try {
    const ctx = $('Chuan_Hoa_Du_Lieu_Dau_Vao').first().json;
    if (Array.isArray(ctx.orders) && ctx.orders.length > 0) {
      orders = ctx.orders;
    }
  } catch (e) {
    console.log('[DEBUG][doi_soat_don_hang_code] fallback fetch active orders from gateway');
  }
  if (orders.length === 0) {
    try {
      const apiRes = await this.helpers.httpRequest({ method: 'GET', url: 'http://127.0.0.1:3001/api/internal/context', json: true });
      if (apiRes && Array.isArray(apiRes.orders)) orders = apiRes.orders;
    } catch (e2) {
      console.warn('[DEBUG][doi_soat_don_hang_code] gateway unreachable, using empty list');
    }
  }

  const q = String(query || 'all').toLowerCase();
  const checked = orders.map(d => {
    const doanh_thu_don = Number(d.doanh_thu_don || 0);
    const phi_san = Number(d.phi_san || 0);
    const tien_ve_vi = Number(d.tien_ve_vi || 0);
    const doanh_thu_misa = Number(d.doanh_thu_misa || 0);
    const trang_thai_san = String(d.trang_thai_san || 'COMPLETED').toUpperCase();
    const kho_da_nhap_hoan = String(d.kho_da_nhap_hoan || 'NO').toUpperCase();

    let ket_luan = 'KHOP_100%';
    let lech_tien_vi = 0;
    let ghi_chu = 'Hợp lệ';
    let phong_xu_ly = 'Không cần';

    if (trang_thai_san === 'RETURNED') {
      if (kho_da_nhap_hoan !== 'YES') {
        ket_luan = 'CANH_BAO_DON_HOAN';
        ghi_chu = 'Sàn báo đã hoàn nhưng Kho chưa xác nhận nhập kho';
        phong_xu_ly = 'Kho + Vận hành sàn';
      } else {
        ket_luan = 'HOAN_DA_NHAP_KHO';
        ghi_chu = 'Đã nhập hoàn đủ';
      }
    } else {
      lech_tien_vi = (tien_ve_vi + phi_san) - doanh_thu_don;
      if (doanh_thu_misa === 0) {
        ket_luan = 'THIEU_TREN_MISA';
        ghi_chu = 'Đơn thành công nhưng chưa lên sổ kế toán MISA';
        phong_xu_ly = 'Kế toán';
      } else if (lech_tien_vi !== 0) {
        ket_luan = 'LECH_TIEN_VI';
        ghi_chu = `Tiền về ví + phí sàn bị lệch ${lech_tien_vi.toLocaleString('vi-VN')} VNĐ so với doanh thu đơn`;
        phong_xu_ly = 'Kế toán + Vận hành sàn';
      }
    }

    return {
      order_id: String(d.order_id || ''),
      san: String(d.san || ''),
      sku: String(d.sku || ''),
      so_luong: Number(d.so_luong || 1),
      doanh_thu_don,
      phi_san,
      tien_ve_vi,
      doanh_thu_misa,
      trang_thai_san,
      kho_da_nhap_hoan,
      lech_tien_vi,
      ket_luan,
      phong_xu_ly,
      ghi_chu,
      can_xu_ly: !['KHOP_100%', 'HOAN_DA_NHAP_KHO'].includes(ket_luan)
    };
  });

  let filtered = checked;
  if (q.includes('error') || q.includes('loi') || q.includes('lech')) {
    filtered = checked.filter(x => x.can_xu_ly);
  } else if (q.includes('shopee')) {
    filtered = checked.filter(x => x.san.toLowerCase().includes('shopee'));
  } else if (q.includes('tiktok')) {
    filtered = checked.filter(x => x.san.toLowerCase().includes('tiktok'));
  }

  const tong_doanh_thu = checked.reduce((s, x) => s + x.doanh_thu_don, 0);
  const tong_lech_vnd = checked.reduce((s, x) => s + x.lech_tien_vi, 0);
  const so_don_loi = checked.filter(x => x.can_xu_ly).length;

  console.log('[DEBUG][doi_soat_don_hang_code] DONE total=', checked.length, 'errors=', so_don_loi, 'diff_vnd=', tong_lech_vnd);
  return JSON.stringify({
    nguon_du_lieu: 'DYNAMIC_LIVE_DATASET',
    tong_so_don_kiem_tra: checked.length,
    so_don_can_xu_ly: so_don_loi,
    tong_doanh_thu_vnd: tong_doanh_thu,
    tong_tien_lech_vi_vnd: tong_lech_vnd,
    chi_tiet: filtered
  }, null, 2);
} catch (err) {
  console.error('[DEBUG][ERROR][doi_soat_don_hang_code]', err.message || err);
  throw err;
}
""".strip()

# Tool 2: Kiểm tra tiến độ 5 phòng ban động
TOOL_TASKS_JS = r"""
// Kiểm tra tiến độ đầu việc các phòng ban theo ngày động
try {
  console.log('[DEBUG][kiem_tra_tien_do_5_phong] START query =', query);
  let tasks = [];
  let todayStr = new Date().toISOString().slice(0, 10);
  try {
    const ctx = $('Chuan_Hoa_Du_Lieu_Dau_Vao').first().json;
    if (Array.isArray(ctx.tasks) && ctx.tasks.length > 0) tasks = ctx.tasks;
    if (ctx.today) todayStr = ctx.today;
  } catch (e) {
    console.log('[DEBUG][kiem_tra_tien_do_5_phong] fallback fetch active tasks from gateway');
  }
  if (tasks.length === 0) {
    try {
      const apiRes = await this.helpers.httpRequest({ method: 'GET', url: 'http://127.0.0.1:3001/api/internal/context', json: true });
      if (apiRes && Array.isArray(apiRes.tasks)) tasks = apiRes.tasks;
    } catch (e2) {}
  }

  const today = new Date(todayStr);
  const enriched = tasks.map(t => {
    const due = new Date(t.han_chot);
    const diffDays = Math.round((today - due) / (1000 * 60 * 60 * 24));
    let tinh_trang_han = 'TRONG HẠN';
    if (t.trang_thai === 'HOAN_THANH') tinh_trang_han = 'ĐÃ XONG';
    else if (diffDays > 0) tinh_trang_han = `QUÁ HẠN ${diffDays} NGÀY`;
    else if (diffDays === 0) tinh_trang_han = 'ĐẾN HẠN HÔM NAY';
    return {
      ...t,
      tinh_trang_han,
      can_nhac: tinh_trang_han.startsWith('QUÁ HẠN') || tinh_trang_han === 'ĐẾN HẠN HÔM NAY'
    };
  });

  const q = String(query || 'all').toLowerCase();
  let res = enriched;
  if (q.includes('overdue') || q.includes('qua han') || q.includes('tre')) {
    res = enriched.filter(x => x.can_nhac);
  } else if (!q.includes('all') && q.trim() !== '') {
    const byDept = enriched.filter(x => String(x.phong_ban || '').toLowerCase().includes(q));
    if (byDept.length > 0) res = byDept;
  }

  console.log('[DEBUG][kiem_tra_tien_do_5_phong] DONE total=', enriched.length, 'urgent=', enriched.filter(x => x.can_nhac).length);
  return JSON.stringify({
    ngay_kiem_tra: todayStr,
    tong_dau_viec: enriched.length,
    so_viec_can_nhac_gap: enriched.filter(x => x.can_nhac).length,
    danh_sach: res
  }, null, 2);
} catch (err) {
  console.error('[DEBUG][ERROR][kiem_tra_tien_do_5_phong]', err.message || err);
  throw err;
}
""".strip()

# Tool 3 (MỚI CHO APERO): Phân tích hành vi & đánh giá App User 100% bằng Code
TOOL_GROWTH_REVIEWS_JS = r"""
// Phân tích định lượng 100% chính xác đánh giá người dùng (App Store / Google Play Reviews)
try {
  console.log('[DEBUG][phan_tich_review_user_code] START query =', query);
  let reviews = [];
  try {
    const ctx = $('Chuan_Hoa_Du_Lieu_Dau_Vao').first().json;
    if (Array.isArray(ctx.reviews) && ctx.reviews.length > 0) reviews = ctx.reviews;
  } catch (e) {
    console.log('[DEBUG][phan_tich_review_user_code] fallback fetch reviews from gateway');
  }
  if (reviews.length === 0) {
    try {
      const apiRes = await this.helpers.httpRequest({ method: 'GET', url: 'http://127.0.0.1:3001/api/internal/context', json: true });
      if (apiRes && Array.isArray(apiRes.reviews)) reviews = apiRes.reviews;
    } catch (e2) {}
  }

  const total = reviews.length;
  const ratingDist = { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 };
  const byCategory = {};
  const byPlatform = {};
  let ratingSum = 0;

  for (const r of reviews) {
    const rating = Math.max(1, Math.min(5, Number(r.rating || 3)));
    ratingSum += rating;
    ratingDist[String(rating)] = (ratingDist[String(rating)] || 0) + 1;

    const cat = String(r.category || 'Other');
    if (!byCategory[cat]) byCategory[cat] = { count: 0, lowRating: 0, highRating: 0, sampleComments: [] };
    byCategory[cat].count += 1;
    if (rating <= 2) byCategory[cat].lowRating += 1;
    if (rating >= 4) byCategory[cat].highRating += 1;
    if (byCategory[cat].sampleComments.length < 3) {
      byCategory[cat].sampleComments.push(`[${r.review_id} | ${r.platform} | ${r.country} | ${rating}*] ${r.comment}`);
    }

    const plat = String(r.platform || 'Unknown');
    if (!byPlatform[plat]) byPlatform[plat] = { count: 0, ratingSum: 0, negativeCount: 0 };
    byPlatform[plat].count += 1;
    byPlatform[plat].ratingSum += rating;
    if (rating <= 2) byPlatform[plat].negativeCount += 1;
  }

  const avgRating = total > 0 ? Number((ratingSum / total).toFixed(2)) : 0;
  const negativeCount = ratingDist['1'] + ratingDist['2'];
  const positiveCount = ratingDist['4'] + ratingDist['5'];
  const negativeRatePct = total > 0 ? Number(((negativeCount / total) * 100).toFixed(1)) : 0;
  const positiveRatePct = total > 0 ? Number(((positiveCount / total) * 100).toFixed(1)) : 0;

  const painPoints = Object.entries(byCategory)
    .filter(([, v]) => v.lowRating > 0)
    .sort((a, b) => b[1].lowRating - a[1].lowRating)
    .map(([category, v]) => ({ category, negative_reviews: v.lowRating, total_mentions: v.count, quotes: v.sampleComments }));

  const winningHooks = Object.entries(byCategory)
    .filter(([, v]) => v.highRating > 0)
    .sort((a, b) => b[1].highRating - a[1].highRating)
    .map(([category, v]) => ({ category, positive_reviews: v.highRating, quotes: v.sampleComments }));

  const platformSummary = Object.entries(byPlatform).map(([platform, v]) => ({
    platform,
    total_reviews: v.count,
    avg_rating: Number((v.ratingSum / v.count).toFixed(2)),
    negative_reviews: v.negativeCount
  }));

  console.log('[DEBUG][phan_tich_review_user_code] DONE total=', total, 'avg=', avgRating, 'negPct=', negativeRatePct);
  return JSON.stringify({
    nguon_du_lieu: 'DYNAMIC_APP_REVIEWS',
    tong_review: total,
    diem_trung_binh: avgRating,
    ty_le_tich_cuc_pct: positiveRatePct,
    ty_le_tieu_cuc_pct: negativeRatePct,
    phan_bo_sao: ratingDist,
    theo_nen_tang: platformSummary,
    top_pain_points_can_sua: painPoints,
    top_diem_manh_lam_ads_hook: winningHooks
  }, null, 2);
} catch (err) {
  console.error('[DEBUG][ERROR][phan_tich_review_user_code]', err.message || err);
  throw err;
}
""".strip()

# Tool 4: Hybrid Vector RAG (Dense 384d + Okapi BM25 + RRF + Pre-Filter RBAC cưỡng chế từ Server!)
TOOL_RAG_POLICY_JS = r"""
// Tra cứu tri thức nội bộ qua Hybrid Vector RAG (Qdrant / pgvector / SQLite WAL + Pre-Filter RBAC)
try {
  console.log('[DEBUG][tra_cuu_quy_dinh_noi_bo] START query =', query);
  let kb = [];
  let enforcedRole = null;

  try {
    const ctx = $('Chuan_Hoa_Du_Lieu_Dau_Vao').first().json;
    if (ctx.userRole) enforcedRole = String(ctx.userRole).toLowerCase();
    if (Array.isArray(ctx.knowledgeBase) && ctx.knowledgeBase.length > 0) kb = ctx.knowledgeBase;
  } catch (e) {
    console.log('[DEBUG][tra_cuu_quy_dinh_noi_bo] fallback fetch context from gateway');
  }

  const userDept = enforcedRole || 'sale';

  // Ưu tiên 1: Gọi Hybrid Vector RAG Engine trên API Gateway (Dense + BM25 + RRF + Pre-Filter RBAC)
  try {
    const ragRes = await this.helpers.httpRequest({
      method: 'POST',
      url: 'http://127.0.0.1:3001/api/internal/rag/search',
      body: { query: String(query || ''), userRole: userDept, topK: 5 },
      json: true,
      timeout: 4000,
    });
    if (ragRes && ragRes.status) {
      console.log('[DEBUG][tra_cuu_quy_dinh_noi_bo] HYBRID_RAG_OK backend=', ragRes.vectorBackend, 'status=', ragRes.status);
      return JSON.stringify({
        status: ragRes.status,
        enforced_role: ragRes.enforced_role || userDept,
        rbac_enforced_by: ragRes.rbac_enforced_by || 'SERVER_PREFILTER_HYBRID_RAG',
        vector_backend: ragRes.vectorBackend,
        latency_ms: ragRes.latencyMs,
        blocked_documents: ragRes.blocked_documents || undefined,
        message: ragRes.message || undefined,
        results: (ragRes.results || []).map(d => ({
          doc_id: d.doc_id,
          category: d.category,
          title: d.title,
          dense_score: d.denseScore,
          bm25_score: d.bm25Score,
          rrf_score: d.rrfScore,
          content: d.content,
        })),
      }, null, 2);
    }
  } catch (ragErr) {
    console.warn('[DEBUG][tra_cuu_quy_dinh_noi_bo] Hybrid RAG API unavailable, fallback local RBAC:', ragErr.message);
  }

  // Fallback nội bộ nếu gọi API Gateway thất bại
  if (kb.length === 0) {
    try {
      const apiRes = await this.helpers.httpRequest({ method: 'GET', url: 'http://127.0.0.1:3001/api/internal/context', json: true });
      if (apiRes && Array.isArray(apiRes.knowledgeBase)) kb = apiRes.knowledgeBase;
    } catch (e2) {}
  }

  const raw = String(query || '').toLowerCase();
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
  const rawNorm = norm(raw);

  const matchedAll = kb.filter(doc => {
    const codePrefix = String(doc.doc_id || '').split(' ')[0].toLowerCase();
    const idMatch = codePrefix && raw.includes(codePrefix);
    const kwMatch = Array.isArray(doc.keywords) && doc.keywords.some(k => {
      const kLow = String(k).toLowerCase();
      return raw.includes(kLow) || rawNorm.includes(norm(kLow));
    });
    return idMatch || kwMatch;
  });

  if (matchedAll.length === 0) {
    return JSON.stringify({
      status: 'NOT_FOUND',
      enforced_role: userDept,
      rbac_enforced_by: 'SERVER_CONTEXT_FALLBACK',
      message: 'Không tìm thấy quy định khớp trong kho tri thức nội bộ đã duyệt.',
      results: []
    }, null, 2);
  }

  const allowed = matchedAll.filter(doc =>
    Array.isArray(doc.allowed_depts) && (doc.allowed_depts.includes('all') || doc.allowed_depts.includes(userDept))
  );

  if (allowed.length === 0) {
    const blockedIds = matchedAll.map(d => d.doc_id).join(', ');
    return JSON.stringify({
      status: 'ACCESS_DENIED',
      enforced_role: userDept,
      rbac_enforced_by: 'SERVER_CONTEXT_FALLBACK',
      blocked_documents: blockedIds,
      message: `TỪ CHỐI TRUY CẬP (RBAC BLOCKED): Tài liệu [${blockedIds}] thuộc nhóm MẬT chỉ dành cho [bgd, ke_toan]. Vai trò hiện tại [${userDept}] không có quyền xem.`,
      results: []
    }, null, 2);
  }

  return JSON.stringify({
    status: 'OK',
    enforced_role: userDept,
    rbac_enforced_by: 'SERVER_CONTEXT_FALLBACK',
    results: allowed.map(d => ({ doc_id: d.doc_id, category: d.category, title: d.title, content: d.content }))
  }, null, 2);
} catch (err) {
  console.error('[DEBUG][ERROR][tra_cuu_quy_dinh_noi_bo]', err.message || err);
  throw err;
}
""".strip()

# Tool 5 (ERP v4.0): Kiểm tra Tồn kho đa kho, năng lực lắp Combo BOM & cảnh báo tồn thấp trực tiếp từ SQLite WAL
TOOL_ERP_INVENTORY_JS = r"""
// Truy vấn dữ liệu Tồn kho ERP thời gian thực & năng lực tách BOM Combo (tuân thủ Field-Level RBAC MAT-KT-99)
try {
  console.log('[DEBUG][kiem_tra_ton_kho_bom_code] START query =', query);
  let userRole = 'sale';
  try {
    const ctx = $('Chuan_Hoa_Du_Lieu_Dau_Vao').first().json;
    if (ctx.userRole) userRole = String(ctx.userRole).toLowerCase();
  } catch (e) {}

  const snap = await this.helpers.httpRequest({
    method: 'GET',
    url: `http://127.0.0.1:3001/api/internal/erp/inventory-snapshot?role=${encodeURIComponent(userRole)}`,
    json: true,
    timeout: 4000,
  });
  console.log('[DEBUG][kiem_tra_ton_kho_bom_code] DONE role=', userRole, 'lowStock=', snap?.canh_bao_sap_het_hang?.length || 0);
  return JSON.stringify(snap, null, 2);
} catch (err) {
  console.error('[DEBUG][ERROR][kiem_tra_ton_kho_bom_code]', err.message || err);
  return JSON.stringify({ ok: false, error: 'Không thể kết nối ERP Inventory Snapshot: ' + (err.message || err) });
}
""".strip()

# Node hậu xử lý: Parse Agent Trace + tạo CSV UTF-8 BOM động từ live data
POST_PROCESS_CSV_JS = r"""
// Hậu xử lý: Trích xuất Agent Trace thực từ intermediateSteps & sinh CSV UTF-8 BOM từ dữ liệu động
try {
  const ctx = $('Chuan_Hoa_Du_Lieu_Dau_Vao').first().json;
  const agentOut = $input.first().json;
  const aiOutput = String(agentOut.output || '').trim();
  const rawSteps = Array.isArray(agentOut.intermediateSteps) ? agentOut.intermediateSteps : [];

  const agentTrace = rawSteps.map((st, idx) => {
    const action = st.action || {};
    const toolName = String(action.tool || 'Sub_Agent');
    const toolInput = typeof action.toolInput === 'string'
      ? action.toolInput
      : JSON.stringify(action.toolInput || {});
    const obs = String(st.observation || '');
    const rbacBlocked = obs.includes('ACCESS_DENIED') || obs.includes('TỪ CHỐI TRUY CẬP');
    return {
      step: idx + 1,
      agent: toolName,
      input: toolInput.slice(0, 260),
      outputPreview: obs.slice(0, 380),
      status: rbacBlocked ? 'RBAC_BLOCKED' : 'SUCCESS',
      rbacBlocked
    };
  });

  // Tính lại số liệu chính xác 100% từ dữ liệu động cho CSV và JSON response
  const orders = (ctx.orders || []).map(d => {
    const doanh_thu_don = Number(d.doanh_thu_don || 0);
    const phi_san = Number(d.phi_san || 0);
    const tien_ve_vi = Number(d.tien_ve_vi || 0);
    const doanh_thu_misa = Number(d.doanh_thu_misa || 0);
    const trang_thai_san = String(d.trang_thai_san || 'COMPLETED').toUpperCase();
    const kho_da_nhap_hoan = String(d.kho_da_nhap_hoan || 'NO').toUpperCase();
    let ket_luan = 'KHOP_100%';
    let lech_tien_vi = 0;
    let ghi_chu = 'Hợp lệ';
    let phong_xu_ly = 'Không cần';
    if (trang_thai_san === 'RETURNED') {
      if (kho_da_nhap_hoan !== 'YES') {
        ket_luan = 'CANH_BAO_DON_HOAN';
        ghi_chu = 'Sàn báo đã hoàn nhưng Kho chưa xác nhận nhập kho';
        phong_xu_ly = 'Kho + Vận hành sàn';
      } else {
        ket_luan = 'HOAN_DA_NHAP_KHO';
        ghi_chu = 'Đã nhập hoàn đủ';
      }
    } else {
      lech_tien_vi = (tien_ve_vi + phi_san) - doanh_thu_don;
      if (doanh_thu_misa === 0) {
        ket_luan = 'THIEU_TREN_MISA';
        ghi_chu = 'Đơn thành công nhưng chưa lên sổ kế toán MISA';
        phong_xu_ly = 'Kế toán';
      } else if (lech_tien_vi !== 0) {
        ket_luan = 'LECH_TIEN_VI';
        ghi_chu = `Lệch ví ${lech_tien_vi.toLocaleString('vi-VN')} VNĐ`;
        phong_xu_ly = 'Kế toán + Vận hành sàn';
      }
    }
    return {
      ...d,
      doanh_thu_don, phi_san, tien_ve_vi, doanh_thu_misa, trang_thai_san, kho_da_nhap_hoan,
      lech_tien_vi, ket_luan, phong_xu_ly, ghi_chu,
      can_xu_ly: !['KHOP_100%', 'HOAN_DA_NHAP_KHO'].includes(ket_luan)
    };
  });

  const today = new Date(ctx.today || new Date().toISOString().slice(0, 10));
  const tasks = (ctx.tasks || []).map(t => {
    const due = new Date(t.han_chot);
    const diffDays = Math.round((today - due) / (1000 * 60 * 60 * 24));
    let tinh_trang_han = 'TRONG HẠN';
    if (t.trang_thai === 'HOAN_THANH') tinh_trang_han = 'ĐÃ XONG';
    else if (diffDays > 0) tinh_trang_han = `QUÁ HẠN ${diffDays} NGÀY`;
    else if (diffDays === 0) tinh_trang_han = 'ĐẾN HẠN HÔM NAY';
    return { ...t, tinh_trang_han, can_nhac: tinh_trang_han.startsWith('QUÁ HẠN') || tinh_trang_han === 'ĐẾN HẠN HÔM NAY' };
  });

  const reviews = ctx.reviews || [];
  const reviewTotal = reviews.length;
  const reviewAvg = reviewTotal > 0
    ? Number((reviews.reduce((s, r) => s + Number(r.rating || 0), 0) / reviewTotal).toFixed(2))
    : 0;
  const negativeReviews = reviews.filter(r => Number(r.rating || 0) <= 2).length;

  const now = new Date();
  const vnTime = now.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
  const fileStamp = now.toISOString().slice(0, 16).replace(/[:T]/g, '-');
  const csvFileName = ctx.mode === 'growth'
    ? `Bao_Cao_User_Insight_${fileStamp}.csv`
    : `Bao_Cao_Van_Hanh_OmniOps_${fileStamp}.csv`;

  const escCsv = (val) => {
    const s = String(val ?? '').replace(/\r?\n/g, ' ');
    if (s.includes(',') || s.includes('"')) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  };

  let csvRows = [];
  if (ctx.mode === 'growth') {
    csvRows.push(['Review ID', 'Nền tảng', 'Quốc gia', 'Phiên bản', 'Số sao', 'Nhóm vấn đề', 'Nội dung đánh giá', 'Ngày tạo', 'Mức ưu tiên'].map(escCsv).join(','));
    for (const r of reviews) {
      const prio = Number(r.rating) <= 2 ? 'P0 - Cần xử lý gấp' : (Number(r.rating) === 3 ? 'P1 - Cải thiện' : 'Social Proof / Ads Hook');
      csvRows.push([r.review_id, r.platform, r.country, r.app_version, r.rating, r.category, r.comment, r.created_at, prio].map(escCsv).join(','));
    }
  } else {
    csvRows.push(['Nhóm mục', 'Mã hồ sơ', 'Sàn / Phòng ban', 'Bộ phận / Phụ trách', 'Kết luận / Trạng thái', 'Doanh thu (VNĐ)', 'Phí sàn (VNĐ)', 'Tiền về ví (VNĐ)', 'Chênh lệch ví (VNĐ)', 'Chi tiết', 'Hạn SLA'].map(escCsv).join(','));
    for (const o of orders) {
      const sla = o.ket_luan === 'CANH_BAO_DON_HOAN' ? '24h (QT-KHO-01)' : (o.can_xu_ly ? '48h (QT-KT-02)' : 'Không cần');
      csvRows.push(['Đơn hàng TMĐT', o.order_id, o.san, o.phong_xu_ly, o.ket_luan, o.doanh_thu_don, o.phi_san, o.tien_ve_vi, o.lech_tien_vi, o.ghi_chu, sla].map(escCsv).join(','));
    }
    for (const t of tasks) {
      csvRows.push(['Đầu việc phòng ban', t.task_id, t.phong_ban, t.nguoi_phu_trach, t.tinh_trang_han, 0, 0, 0, 0, t.ten_viec, t.han_chot].map(escCsv).join(','));
    }
  }

  const csvContent = '\uFEFF' + csvRows.join('\r\n');
  const csvBinary = await this.helpers.prepareBinaryData(
    Buffer.from(csvContent, 'utf8'),
    csvFileName,
    'text/csv; charset=utf-8'
  );

  const errOrders = orders.filter(x => x.can_xu_ly);
  const urgentTasks = tasks.filter(x => x.can_nhac);
  const totalDiff = orders.reduce((s, x) => s + x.lech_tien_vi, 0);
  const rbacBlocked = agentTrace.some(s => s.rbacBlocked) || aiOutput.includes('ACCESS_DENIED') || aiOutput.includes('TỪ CHỐI TRUY CẬP');

  console.log('[DEBUG][post-process-csv] mode=', ctx.mode, 'traceSteps=', agentTrace.length, 'csvBytes=', csvContent.length, 'rbacBlocked=', rbacBlocked);

  return [{
    json: {
      ok: true,
      engine: 'n8n_live_multi_agent',
      jobId: ctx.jobId,
      mode: ctx.mode,
      userRole: ctx.userRole,
      vn_time: vnTime,
      csv_file_name: csvFileName,
      csv_content: csvContent,
      ai_output: aiOutput,
      agent_trace: agentTrace,
      rbac_blocked: rbacBlocked,
      summary: {
        total_orders: orders.length,
        error_orders: errOrders.length,
        total_diff_vnd: totalDiff,
        total_tasks: tasks.length,
        urgent_tasks: urgentTasks.length,
        total_reviews: reviewTotal,
        avg_rating: reviewAvg,
        negative_reviews: negativeReviews
      },
      orders,
      tasks,
      reviews,
      report_urls: {
        html_portal: 'http://localhost:5678/webhook/xem-bao-cao',
        csv_download: 'http://localhost:5678/webhook/tai-bao-cao-csv'
      }
    },
    binary: {
      data: csvBinary
    }
  }];
} catch (err) {
  console.error('[DEBUG][ERROR][post-process-csv]', err.message || err);
  throw err;
}
""".strip()

# Node dựng HTML Portal ngắn gọn, sạch đẹp đồng bộ với báo cáo mới nhất
BUILD_HTML_JS = r"""
// Tạo file HTML báo cáo độc lập lưu tại reports/Bao_Cao_Van_Hanh_Moi_Nhat.html
try {
  const d = $('Tong_Hop_Va_Tao_CSV_Dong').first().json;
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const html = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>OmniOps AI Studio — Báo Cáo Multi-Agent</title>
  <style>
    body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#0f172a;color:#e2e8f0;margin:0;padding:28px}
    .box{max-width:1040px;margin:0 auto;background:#1e293b;border:1px solid #334155;border-radius:16px;padding:24px}
    .top{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;border-bottom:1px solid #334155;padding-bottom:16px}
    .btn{background:#10b981;color:#fff;text-decoration:none;padding:10px 16px;border-radius:10px;font-weight:600;font-size:14px}
    .btn2{background:#6366f1;color:#fff;text-decoration:none;padding:10px 16px;border-radius:10px;font-weight:600;font-size:14px}
    pre{white-space:pre-wrap;background:#0f172a;padding:18px;border-radius:12px;border:1px solid #334155;line-height:1.65;font-size:14px}
  </style>
</head>
<body>
  <div class="box">
    <div class="top">
      <div>
        <h1 style="margin:0;font-size:20px">OmniOps AI Studio — Báo Cáo Xuất Tự Động từ n8n</h1>
        <p style="margin:6px 0 0;color:#94a3b8;font-size:13px">Thời gian: ${esc(d.vn_time)} · Chế độ: ${esc(d.mode.toUpperCase())} · Vai trò RBAC: ${esc(d.userRole.toUpperCase())}</p>
      </div>
      <div style="display:flex;gap:10px">
        <a class="btn" href="http://localhost:5678/webhook/tai-bao-cao-csv" download>📥 Tải File CSV Chuẩn Excel</a>
        <a class="btn2" href="http://localhost:5173">🚀 Mở Web App Command Center</a>
      </div>
    </div>
    <h3>Báo cáo tổng hợp từ Đội Multi-Agent (${d.agent_trace.length} bước phối hợp)</h3>
    <pre>${esc(d.ai_output)}</pre>
  </div>
</body>
</html>`;

  const htmlBinary = await this.helpers.prepareBinaryData(
    Buffer.from(html, 'utf8'),
    'Bao_Cao_Van_Hanh_Moi_Nhat.html',
    'text/html; charset=utf-8'
  );
  return [{ json: d, binary: { data: htmlBinary } }];
} catch (err) {
  console.error('[DEBUG][ERROR][build-html]', err.message || err);
  throw err;
}
""".strip()

MANAGER_SYSTEM_PROMPT = """Bạn là Giám đốc Điều phối (Manager_Agent) của hệ thống **OmniOps AI Studio** — nền tảng tự động hóa đa tác nhân (Multi-Agent) kết hợp vận hành TMĐT và tăng trưởng sản phẩm AI (Growth & User Insight).

NGUYÊN TẮC BẮT BUỘC:
1. KHÔNG BAO GIỜ tự bịa số liệu đơn hàng, đánh giá người dùng hay quy định nội bộ. LUÔN giao việc cho đúng Sub-Agent chuyên biệt:
   - `Data_Ops_Agent`: Khi cần đối soát đơn hàng (Shopee/TikTok/MISA/Kho) hoặc kiểm tra tiến độ/trễ hạn đầu việc các phòng ban.
   - `Growth_Insight_Agent`: Khi chế độ là `growth` hoặc người dùng hỏi về đánh giá ứng dụng (App Reviews), hành vi user, điểm đau (pain points), đề xuất cải tiến sản phẩm hoặc sinh kịch bản/hook quảng cáo TikTok/Meta.
   - `RAG_Policy_Agent`: Khi cần tra cứu quy định xử lý hoàn hàng, lệch tiền ví, định mức Combo, Brand Safety quảng cáo AI, bảo mật PII, hoặc kiểm tra quyền truy cập tài liệu mật (RBAC).
   - `Reporter_Critic_Agent`: CHỈ gọi khi `executionMode` là `STRICT_4_AGENT`. Nếu `executionMode` là `FAST_DIRECT`, Manager_Agent tự đối chiếu nhanh số liệu từ các Sub-Agent rồi trình bày báo cáo chuẩn đẹp ngay lập tức (giúp giảm một nửa độ trễ).
2. Nếu `RAG_Policy_Agent` trả về `ACCESS_DENIED` (TỪ CHỐI TRUY CẬP), PHẢI thông báo rõ lý do chặn phân quyền RBAC ngay đầu câu trả lời, tuyệt đối không tiết lộ hay đoán nội dung tài liệu mật.
3. Giữ nguyên 100% các con số thực tế từ Code Tool (mã đơn, số tiền lệch VNĐ, điểm sao TB, mã review RV-xxx, đúng tên tính năng có trong dữ liệu), KHÔNG bịa số liệu hay tính năng ngoài dữ liệu.
4. Luôn trả lời bằng **tiếng Việt có dấu đầy đủ**, trình bày dạng Markdown rõ ràng (tiêu đề, bảng gọn đẹp, gạch đầu dòng súc tích và mẫu tin nhắn Lark ngắn gọn)."""


def build_multi_agent_api_workflow():
    """Tạo workflow Production Webhook API với 4 Sub-Agents + Dual Gemini + Dynamic CSV."""
    nodes = [
        {
            "parameters": {
                "content": "## OMNIOPS AI STUDIO — PRODUCTION MULTI-AGENT API\n- Endpoint: `POST /webhook/multi-agent-studio`\n- 4 Sub-Agents: `Data_Ops_Agent`, `Growth_Insight_Agent`, `RAG_Policy_Agent` (Server-Enforced RBAC), `Reporter_Critic_Agent`.\n- Resilience: Dual Gemini (`3.1-flash-lite` Primary + `3.8-flash` Fallback) + `Retry On Fail` + `Error Workflow`.",
                "height": 220,
                "width": 1240,
                "color": 4,
            },
            "id": "sticky-studio-header",
            "name": "Ghi chu Kien truc Studio",
            "type": "n8n-nodes-base.stickyNote",
            "typeVersion": 1,
            "position": [60, -140],
        },
        {
            "parameters": {
                "httpMethod": "POST",
                "path": "multi-agent-studio",
                "responseMode": "responseNode",
                "options": {},
            },
            "id": "wh-multi-agent-studio",
            "webhookId": "b2c3d4e5-4444-4000-8000-000000000004",
            "name": "Webhook_Multi_Agent_Studio",
            "type": "n8n-nodes-base.webhook",
            "typeVersion": 2.1,
            "position": [80, 140],
        },
        {
            "parameters": {"jsCode": NORMALIZE_INPUT_JS},
            "id": "code-normalize-input",
            "name": "Chuan_Hoa_Du_Lieu_Dau_Vao",
            "type": "n8n-nodes-base.code",
            "typeVersion": 2,
            "position": [320, 140],
        },
        {
            "parameters": {
                "promptType": "define",
                "text": "={{ $json.chatInput }}",
                "hasOutputParser": False,
                "needsFallback": True,
                "options": {
                    "systemMessage": MANAGER_SYSTEM_PROMPT,
                    "maxIterations": 8,
                    "returnIntermediateSteps": True,
                },
            },
            "id": "mgr-agent-studio",
            "name": "Manager_Agent",
            "type": "@n8n/n8n-nodes-langchain.agent",
            "typeVersion": 3.1,
            "position": [600, 140],
            "retryOnFail": True,
            "maxTries": 3,
            "waitBetweenTries": 2500,
        },
        {
            "parameters": {"jsCode": POST_PROCESS_CSV_JS},
            "id": "code-post-csv",
            "name": "Tong_Hop_Va_Tao_CSV_Dong",
            "type": "n8n-nodes-base.code",
            "typeVersion": 2,
            "position": [940, 140],
        },
        {
            "parameters": {
                "operation": "write",
                "fileName": f"{REPORTS_DIR_POSIX}/Bao_Cao_Van_Hanh_Moi_Nhat.csv",
                "dataPropertyName": "data",
                "options": {},
            },
            "id": "write-csv-studio",
            "name": "Luu_File_CSV_Ra_May",
            "type": "n8n-nodes-base.readWriteFile",
            "typeVersion": 1,
            "position": [1180, 140],
        },
        {
            "parameters": {"jsCode": BUILD_HTML_JS},
            "id": "code-build-html-studio",
            "name": "Tao_Trang_Bao_Cao_HTML",
            "type": "n8n-nodes-base.code",
            "typeVersion": 2,
            "position": [1420, 140],
        },
        {
            "parameters": {
                "operation": "write",
                "fileName": f"{REPORTS_DIR_POSIX}/Bao_Cao_Van_Hanh_Moi_Nhat.html",
                "dataPropertyName": "data",
                "options": {},
            },
            "id": "write-html-studio",
            "name": "Luu_Trang_Bao_Cao_HTML",
            "type": "n8n-nodes-base.readWriteFile",
            "typeVersion": 1,
            "position": [1660, 140],
        },
        {
            "parameters": {
                "respondWith": "json",
                "responseBody": "={{ $('Tong_Hop_Va_Tao_CSV_Dong').first().json }}",
                "options": {},
            },
            "id": "resp-studio-json",
            "name": "Tra_Ket_Qua_JSON_API",
            "type": "n8n-nodes-base.respondToWebhook",
            "typeVersion": 1.5,
            "position": [1900, 140],
        },
        # Dual Gemini Models
        {
            "parameters": {
                "modelName": "models/gemini-3.1-flash-lite",
                "options": {"temperature": 0.15},
            },
            "id": "gemini-primary-studio",
            "name": "Gemini_Primary_3_1_Flash_Lite",
            "type": "@n8n/n8n-nodes-langchain.lmChatGoogleGemini",
            "typeVersion": 1.1,
            "position": [120, 480],
            "credentials": CRED_GEMINI,
        },
        {
            "parameters": {
                "modelName": "models/gemini-3.8-flash",
                "options": {"temperature": 0.15},
            },
            "id": "gemini-fallback-studio",
            "name": "Gemini_Fallback_3_8_Flash",
            "type": "@n8n/n8n-nodes-langchain.lmChatGoogleGemini",
            "typeVersion": 1.1,
            "position": [120, 680],
            "credentials": CRED_GEMINI,
        },
        # 4 Sub-Agents
        {
            "parameters": {
                "toolDescription": "Giao việc cho Chuyên viên Dữ liệu & Vận hành (Data_Ops_Agent) để chạy Code đối soát đơn hàng Shopee/TikTok/MISA/Kho hoặc kiểm tra tiến độ/trễ hạn đầu việc các phòng ban từ dữ liệu động.",
                "text": "={{ $fromAI('task_instruction', 'Nhiệm vụ cụ thể cần Data_Ops_Agent thực hiện (VD: đối soát tất cả đơn lỗi, kiểm tra đầu việc quá hạn)', 'string') }}",
                "hasOutputParser": False,
                "needsFallback": True,
                "options": {
                    "systemMessage": "Bạn là Data_Ops_Agent. BẮT BUỘC gọi công cụ Code (`doi_soat_don_hang_code`, `kiem_tra_tien_do_5_phong`, và `kiem_tra_ton_kho_bom_code` khi cần tồn kho thực tế/SKU sắp hết/năng lực lắp Combo BOM) để tính toán chính xác 100%, không tự tính nhẩm. Trả kết quả chi tiết mã đơn, mã SKU, số tiền lệch (VNĐ), tên người phụ trách cho Manager_Agent.",
                    "maxIterations": 5,
                },
            },
            "id": "sub-data-ops-studio",
            "name": "Data_Ops_Agent",
            "type": "@n8n/n8n-nodes-langchain.agentTool",
            "typeVersion": 3,
            "position": [440, 480],
        },
        {
            "parameters": {
                "toolDescription": "Giao việc cho Chuyên viên Tăng trưởng & Phân tích User (Growth_Insight_Agent) để phân tích dữ liệu App Reviews (App Store/Google Play), rút ra Top Pain Points, đề xuất cải tiến sản phẩm (P0/P1/P2) và sáng tạo 3 kịch bản quảng cáo TikTok/Meta (Hook 3s - Body - CTA).",
                "text": "={{ $fromAI('growth_brief', 'Yêu cầu phân tích App Reviews, rút insight hành vi user, đề xuất tính năng hoặc viết kịch bản quảng cáo AI', 'string') }}",
                "hasOutputParser": False,
                "needsFallback": True,
                "options": {
                    "systemMessage": "Bạn là Growth_Insight_Agent của team AI Product & Growth (phong cách Apero). BẮT BUỘC gọi tool `phan_tich_review_user_code` trước để lấy số liệu định lượng chính xác 100%.\nSau đó trả về 3 phần sắc nét bằng tiếng Việt có dấu:\n1. **Insight hành vi & Top Pain Points (P0/P1/P2)** kèm mã review dẫn chứng.\n2. **Đề xuất cải tiến sản phẩm & ước tính tác động Retention/Rating**.\n3. **3 Kịch bản Ads TikTok/Reels (Hook 3 giây – Body – CTA)** khai thác đúng điểm khen 5 sao của user, tuyệt đối tránh từ ngữ cam kết quá đà.",
                    "maxIterations": 5,
                },
            },
            "id": "sub-growth-insight-studio",
            "name": "Growth_Insight_Agent",
            "type": "@n8n/n8n-nodes-langchain.agentTool",
            "typeVersion": 3,
            "position": [760, 480],
        },
        {
            "parameters": {
                "toolDescription": "Giao việc cho Chuyên viên Quy định & Bảo mật RBAC (RAG_Policy_Agent) để tra cứu SOP vận hành (hoàn hàng, lệch ví, Combo), Brand Safety quảng cáo AI (ADS-SAFE-01), bảo mật PII (PRIVACY-02) và kiểm tra phân quyền truy cập tài liệu mật (MAT-KT-99).",
                "text": "={{ $fromAI('policy_query', 'Từ khóa hoặc câu hỏi quy định nội bộ, Brand Safety hoặc tài liệu mật cần tra cứu', 'string') }}",
                "hasOutputParser": False,
                "needsFallback": True,
                "options": {
                    "systemMessage": "Bạn là RAG_Policy_Agent. BẮT BUỘC gọi tool `tra_cuu_quy_dinh_noi_bo` trước khi trả lời. Quyền truy cập được cưỡng chế trực tiếp từ hệ thống (SERVER_CONTEXT). Nếu tool trả về `ACCESS_DENIED`, PHẢI báo nguyên văn trạng thái từ chối truy cập RBAC, không được tiết lộ hay suy đoán bất kỳ con số mật nào.",
                    "maxIterations": 4,
                },
            },
            "id": "sub-rag-policy-studio",
            "name": "RAG_Policy_Agent",
            "type": "@n8n/n8n-nodes-langchain.agentTool",
            "typeVersion": 3,
            "position": [1080, 480],
        },
        {
            "parameters": {
                "toolDescription": "Giao việc cho Chuyên viên Kiểm duyệt & Biên tập Báo cáo (Reporter_Critic_Agent) để đối chiếu chéo số liệu từ các Sub-Agent, kiểm tra Brand Safety và xuất bản báo cáo điều hành dễ đọc + tin nhắn gửi nhanh Lark/Slack.",
                "text": "={{ $fromAI('draft_findings', 'Toàn bộ kết quả dữ liệu, insight và quy định đã thu thập cần kiểm duyệt và biên tập thành báo cáo cuối cùng', 'string') }}",
                "hasOutputParser": False,
                "needsFallback": True,
                "options": {
                    "systemMessage": "Bạn là Reporter_Critic_Agent (Kiểm duyệt chất lượng & Biên tập báo cáo điều hành). Nhiệm vụ:\n- Kiểm tra chéo đảm bảo số liệu khớp 100% với đầu ra Code Tool (giữ nguyên đúng con số doanh thu, số tiền lệch VNĐ, điểm sao TB, % tiêu cực, mã đơn/mã review RV-xxx và đúng tên tính năng có trong dữ liệu; TUYỆT ĐỐI KHÔNG bịa tính năng hay mã đơn ngoài dữ liệu).\n- CHỈ hiển thị cảnh báo ACCESS_DENIED khi RAG_Policy_Agent thực sự trả về trạng thái `ACCESS_DENIED` (chặn tài liệu MẬT); tuyệt đối không gắn nhầm cảnh báo bảo mật khi tài liệu hợp lệ.\n- Trình bày Markdown tiếng Việt cực kỳ gọn gàng, có bảng tổng hợp, kế hoạch hành động theo phòng ban/mức ưu tiên và 1 khung tin nhắn ngắn gọn sẵn sàng gửi Lark/Slack.",
                    "maxIterations": 3,
                },
            },
            "id": "sub-reporter-critic-studio",
            "name": "Reporter_Critic_Agent",
            "type": "@n8n/n8n-nodes-langchain.agentTool",
            "typeVersion": 3,
            "position": [1400, 480],
        },
        # 4 Deterministic Code Tools
        {
            "parameters": {
                "description": "Chạy Code JavaScript đối soát 100% chính xác tập đơn hàng động hiện tại. Truyền 'all', 'errors', 'Shopee' hoặc 'TikTok'.",
                "language": "javaScript",
                "jsCode": TOOL_RECONCILE_JS,
            },
            "id": "tool-reconcile-studio",
            "name": "doi_soat_don_hang_code",
            "type": "@n8n/n8n-nodes-langchain.toolCode",
            "typeVersion": 1.3,
            "position": [360, 740],
        },
        {
            "parameters": {
                "description": "Kiểm tra danh sách đầu việc các phòng ban so với ngày kiểm tra hiện tại để tìm việc quá hạn hoặc đến hạn. Truyền 'all', 'overdue' hoặc tên phòng ban.",
                "language": "javaScript",
                "jsCode": TOOL_TASKS_JS,
            },
            "id": "tool-tasks-studio",
            "name": "kiem_tra_tien_do_5_phong",
            "type": "@n8n/n8n-nodes-langchain.toolCode",
            "typeVersion": 1.3,
            "position": [560, 740],
        },
        {
            "parameters": {
                "description": "Phân tích định lượng 100% chính xác tập dữ liệu đánh giá ứng dụng (App Reviews) đang nạp: điểm trung bình, phân bổ sao, tỉ lệ tiêu cực, Top Pain Points và Top điểm mạnh làm Ads Hook.",
                "language": "javaScript",
                "jsCode": TOOL_GROWTH_REVIEWS_JS,
            },
            "id": "tool-growth-reviews-studio",
            "name": "phan_tich_review_user_code",
            "type": "@n8n/n8n-nodes-langchain.toolCode",
            "typeVersion": 1.3,
            "position": [780, 740],
        },
        {
            "parameters": {
                "description": "Tra cứu kho quy định nội bộ, Brand Safety quảng cáo AI và tài liệu mật với kiểm soát phân quyền RBAC/ACL cưỡng chế từ hệ thống.",
                "language": "javaScript",
                "jsCode": TOOL_RAG_POLICY_JS,
            },
            "id": "tool-rag-policy-studio",
            "name": "tra_cuu_quy_dinh_noi_bo",
            "type": "@n8n/n8n-nodes-langchain.toolCode",
            "typeVersion": 1.3,
            "position": [1100, 740],
        },
        {
            "parameters": {
                "description": "Truy vấn tồn kho thực tế trong ERP (SQLite WAL): danh sách Master SKU sắp hết hàng, năng lực lắp Combo theo BOM DM-SKU-03 và đơn hoàn chờ nhập kho 24h (ẩn giá vốn theo RBAC MAT-KT-99).",
                "language": "javaScript",
                "jsCode": TOOL_ERP_INVENTORY_JS,
            },
            "id": "tool-erp-inventory-studio",
            "name": "kiem_tra_ton_kho_bom_code",
            "type": "@n8n/n8n-nodes-langchain.toolCode",
            "typeVersion": 1.3,
            "position": [140, 740],
        },
    ]

    connections = {
        "Webhook_Multi_Agent_Studio": {
            "main": [[{"node": "Chuan_Hoa_Du_Lieu_Dau_Vao", "type": "main", "index": 0}]]
        },
        "Chuan_Hoa_Du_Lieu_Dau_Vao": {
            "main": [[{"node": "Manager_Agent", "type": "main", "index": 0}]]
        },
        "Manager_Agent": {
            "main": [[{"node": "Tong_Hop_Va_Tao_CSV_Dong", "type": "main", "index": 0}]]
        },
        "Tong_Hop_Va_Tao_CSV_Dong": {
            "main": [[{"node": "Luu_File_CSV_Ra_May", "type": "main", "index": 0}]]
        },
        "Luu_File_CSV_Ra_May": {
            "main": [[{"node": "Tao_Trang_Bao_Cao_HTML", "type": "main", "index": 0}]]
        },
        "Tao_Trang_Bao_Cao_HTML": {
            "main": [[{"node": "Luu_Trang_Bao_Cao_HTML", "type": "main", "index": 0}]]
        },
        "Luu_Trang_Bao_Cao_HTML": {
            "main": [[{"node": "Tra_Ket_Qua_JSON_API", "type": "main", "index": 0}]]
        },
        "Gemini_Primary_3_1_Flash_Lite": {
            "ai_languageModel": [[
                {"node": "Manager_Agent", "type": "ai_languageModel", "index": 0},
                {"node": "Data_Ops_Agent", "type": "ai_languageModel", "index": 0},
                {"node": "Growth_Insight_Agent", "type": "ai_languageModel", "index": 0},
                {"node": "RAG_Policy_Agent", "type": "ai_languageModel", "index": 0},
                {"node": "Reporter_Critic_Agent", "type": "ai_languageModel", "index": 0},
            ]]
        },
        "Gemini_Fallback_3_8_Flash": {
            "ai_languageModel": [[
                {"node": "Manager_Agent", "type": "ai_languageModel", "index": 1},
                {"node": "Data_Ops_Agent", "type": "ai_languageModel", "index": 1},
                {"node": "Growth_Insight_Agent", "type": "ai_languageModel", "index": 1},
                {"node": "RAG_Policy_Agent", "type": "ai_languageModel", "index": 1},
                {"node": "Reporter_Critic_Agent", "type": "ai_languageModel", "index": 1},
            ]]
        },
        "Data_Ops_Agent": {
            "ai_tool": [[{"node": "Manager_Agent", "type": "ai_tool", "index": 0}]]
        },
        "Growth_Insight_Agent": {
            "ai_tool": [[{"node": "Manager_Agent", "type": "ai_tool", "index": 0}]]
        },
        "RAG_Policy_Agent": {
            "ai_tool": [[{"node": "Manager_Agent", "type": "ai_tool", "index": 0}]]
        },
        "Reporter_Critic_Agent": {
            "ai_tool": [[{"node": "Manager_Agent", "type": "ai_tool", "index": 0}]]
        },
        "doi_soat_don_hang_code": {
            "ai_tool": [[{"node": "Data_Ops_Agent", "type": "ai_tool", "index": 0}]]
        },
        "kiem_tra_tien_do_5_phong": {
            "ai_tool": [[{"node": "Data_Ops_Agent", "type": "ai_tool", "index": 0}]]
        },
        "kiem_tra_ton_kho_bom_code": {
            "ai_tool": [[{"node": "Data_Ops_Agent", "type": "ai_tool", "index": 0}]]
        },
        "phan_tich_review_user_code": {
            "ai_tool": [[{"node": "Growth_Insight_Agent", "type": "ai_tool", "index": 0}]]
        },
        "tra_cuu_quy_dinh_noi_bo": {
            "ai_tool": [[{"node": "RAG_Policy_Agent", "type": "ai_tool", "index": 0}]]
        },
    }

    return {
        "id": "MultiAgentApi001",
        "name": "OmniOps AI Studio - Multi-Agent API (4 Sub-Agents + Dynamic CSV)",
        "nodes": nodes,
        "connections": connections,
        "active": False,
        "settings": {
            "executionOrder": "v1",
            "errorWorkflow": "ErrMonCncMulti01",
        },
    }


def build_local_lan_ai_variant(base_wf, local_url="http://192.168.1.50:8000/v1", fast_model="qwen2.5:14b-instruct", reasoning_model="Qwen/Qwen2.5-32B-Instruct"):
    """Chuyển đổi 2 node LLM Gemini Cloud sang OpenAI-Compatible Local LAN Server (Ollama/vLLM/LM Studio) cho doanh nghiệp On-Premise."""
    wf = json.loads(json.dumps(base_wf))
    wf["id"] = "MultiAgentLocalAi01"
    wf["name"] = "OmniOps Enterprise v5.1 - Multi-Agent On-Premise Local AI (LAN GPU)"
    for node in wf["nodes"]:
        if node.get("name") == "Gemini_Primary_3_1_Flash_Lite":
            node["type"] = "@n8n/n8n-nodes-langchain.lmChatOpenAi"
            node["typeVersion"] = 1.2
            node["parameters"] = {
                "model": {"__rl": True, "mode": "id", "value": fast_model},
                "options": {"baseURL": local_url, "temperature": 0.2},
            }
            node["credentials"] = {"openAiApi": {"id": "LocalOfficeAiCred01", "name": "Office LAN Local AI (vLLM/Ollama)"}}
        elif node.get("name") == "Gemini_Fallback_3_8_Flash":
            node["type"] = "@n8n/n8n-nodes-langchain.lmChatOpenAi"
            node["typeVersion"] = 1.2
            node["parameters"] = {
                "model": {"__rl": True, "mode": "id", "value": reasoning_model},
                "options": {"baseURL": local_url, "temperature": 0.15},
            }
            node["credentials"] = {"openAiApi": {"id": "LocalOfficeAiCred01", "name": "Office LAN Local AI (vLLM/Ollama)"}}
    return wf


def main():
    import os
    WF_DIR.mkdir(parents=True, exist_ok=True)
    wf = build_multi_agent_api_workflow()
    out_path = WF_DIR / "multi_agent_studio_api.json"
    out_path.write_text(json.dumps(wf, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[OK] Da tao workflow JSON: {out_path} ({len(wf['nodes'])} nodes)")

    local_url = os.environ.get("LOCAL_AI_OPENAI_URL", "http://192.168.1.50:8000/v1")
    local_wf = build_local_lan_ai_variant(wf, local_url=local_url)
    local_path = WF_DIR / "multi_agent_studio_local_ai.json"
    local_path.write_text(json.dumps(local_wf, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[OK] Da tao workflow On-Premise Local AI: {local_path} ({len(local_wf['nodes'])} nodes, baseURL={local_url})")


if __name__ == "__main__":
    main()
