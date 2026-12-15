/**
 * Express Router cho Nền tảng SaaS Multi-Tenant, Onboarding Doanh nghiệp, Gói Cước & Quota (OmniOps v6.0):
 * - GET    /api/saas/current          -> Không gian Tenant hiện hành + gói cước + quota + danh sách chuyển đổi (nếu SuperAdmin)
 * - GET    /api/saas/plans            -> Danh mục 3 gói cước thương mại & 5 mẫu ngành nghề Onboarding
 * - GET    /api/saas/control-plane    -> Cổng SuperAdmin SaaS: MRR/ARR, toàn bộ Tenants, Quota & Trạng thái Hạ tầng
 * - POST   /api/saas/tenants/onboard  -> Onboarding 3 bước tạo doanh nghiệp mới + Admin riêng + Playbook mẫu ngành
 * - PUT    /api/saas/tenants/:id      -> Nâng/hạ gói, khóa/mở Tenant, bật/tắt Feature Flags, đặt Quota Override
 * - DELETE /api/saas/tenants/:id      -> Xóa Tenant (chặn xóa Tenant gốc)
 */

import express from 'express';
import { requireSuperAdminAuth } from '../auth/sso-service.js';
import { createCustomPlaybook } from '../automation/playbook-engine.js';
import { INDUSTRY_TEMPLATES, SAAS_FEATURE_LABELS, SAAS_PLANS } from '../saas/plan-catalog.js';
import {
  deleteTenant,
  getSaasControlPlaneOverview,
  getTenantById,
  listTenants,
  onboardNewTenant,
  updateTenant,
} from '../saas/tenant-service.js';
import { trackEvent } from '../analytics-store.js';

export function createSaasRouter() {
  const router = express.Router();

  /** Thông tin Không gian doanh nghiệp (Tenant) hiện đang làm việc */
  router.get('/api/saas/current', (req, res) => {
    try {
      const activeTenant = getTenantById(req.tenantId);
      const isRealUser = req.auth?.tokenType === 'user_jwt';
      const canSwitchTenants = Boolean(req.auth?.isSuperAdmin || !isRealUser);
      const availableTenants = canSwitchTenants
        ? listTenants().map((t) => ({
            id: t.id,
            slug: t.slug,
            name: t.name,
            planId: t.planId,
            planName: t.planName,
            brandColor: t.brandColor,
            status: t.status,
            industryLabel: t.industryLabel,
          }))
        : [
            {
              id: activeTenant.id,
              slug: activeTenant.slug,
              name: activeTenant.name,
              planId: activeTenant.planId,
              planName: activeTenant.planName,
              brandColor: activeTenant.brandColor,
              status: activeTenant.status,
              industryLabel: activeTenant.industryLabel,
            },
          ];

      res.json({
        ok: true,
        tenant: activeTenant,
        canSwitchTenants,
        availableTenants,
        featureLabels: SAAS_FEATURE_LABELS,
      });
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  /** Danh mục 3 gói cước thương mại & 5 mẫu ngành nghề Onboarding */
  router.get('/api/saas/plans', (_req, res) => {
    res.json({
      ok: true,
      plans: Object.values(SAAS_PLANS),
      featureLabels: SAAS_FEATURE_LABELS,
      industryTemplates: INDUSTRY_TEMPLATES.map((t) => ({
        id: t.id,
        label: t.label,
        summary: t.summary,
        defaultColor: t.defaultColor,
        starterPlaybooksCount: t.starterPlaybooks.length,
      })),
    });
  });

  /** Cổng SuperAdmin SaaS Control Plane (MRR/ARR, toàn bộ Tenants, Quota & Hạ tầng) */
  router.get('/api/saas/control-plane', requireSuperAdminAuth, (req, res) => {
    try {
      res.json(getSaasControlPlaneOverview(req.tenantId));
    } catch (err) {
      res.status(500).json({ ok: false, message: err.message });
    }
  });

  /** Onboarding Doanh nghiệp mới 3 bước (chỉ SuperAdmin) */
  router.post('/api/saas/tenants/onboard', requireSuperAdminAuth, (req, res) => {
    try {
      const result = onboardNewTenant(req.body || {}, req.auth, createCustomPlaybook);
      trackEvent('saas_tenant_onboarded', {
        tenantId: result.tenant.id,
        planId: result.tenant.planId,
        industry: result.tenant.industry,
        by: req.auth?.email,
      });
      res.status(201).json({
        ok: true,
        ...result,
        controlPlane: getSaasControlPlaneOverview(req.tenantId),
        message: `Đã khởi tạo không gian "${result.tenant.name}" (Gói ${result.tenant.planName}${
          result.createdAdmin ? ` · Admin: ${result.createdAdmin.email}` : ''
        }${result.seededPlaybooksCount > 0 ? ` · ${result.seededPlaybooksCount} Playbook ngành` : ''})!`,
      });
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  });

  /** Cập nhật gói cước, Feature Flags, Quota Override hoặc trạng thái Tenant (chỉ SuperAdmin) */
  router.put('/api/saas/tenants/:id', requireSuperAdminAuth, (req, res) => {
    try {
      const updated = updateTenant(req.params.id, req.body || {});
      trackEvent('saas_tenant_updated', { tenantId: updated.id, planId: updated.planId, status: updated.status });
      res.json({
        ok: true,
        tenant: updated,
        controlPlane: getSaasControlPlaneOverview(req.tenantId),
        message: `Đã cập nhật doanh nghiệp "${updated.name}" (Gói ${updated.planName} · ${updated.status}).`,
      });
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  });

  /** Xóa Tenant (chặn xóa Tenant gốc) */
  router.delete('/api/saas/tenants/:id', requireSuperAdminAuth, (req, res) => {
    try {
      const deleted = deleteTenant(req.params.id);
      trackEvent('saas_tenant_deleted', { tenantId: deleted.deletedId, by: req.auth?.email });
      res.json({
        ok: true,
        ...deleted,
        controlPlane: getSaasControlPlaneOverview(req.tenantId),
        message: `Đã xóa không gian "${deleted.deletedName}".`,
      });
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  });

  return router;
}
