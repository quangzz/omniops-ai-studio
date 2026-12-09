/**
 * REST API Routes cho Mô-đun Cầu nối MISA AMIS Không Cần Open API (No-API Bridge):
 * Phục vụ trình diễn trực tiếp luồng: MISA AMIS (Watch Folder CSV + Bot Playwright RPA) -> Kho WMS & CRM -> Zalo ZNS & AI Tư vấn Khách hàng.
 */

import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import {
  AMIS_WATCH_INBOX_DIR,
  answerCustomerFromAmisCache,
  generateSampleAmisExportCsv,
  getAmisBridgeOverview,
  ingestAmisRecords,
  parseAmisCsvContent,
  renderMockAmisWebPortalHtml,
  resetAmisBridgeDemoData,
  runPlaywrightRpaAmisPull,
  scanAmisWatchFolderNow,
  simulateOrderStageTransition,
} from '../connectors/amis-noapi-bridge.js';

const DEMO_ALLOWED_VIEWER_ROLES = new Set(['end_user', 'sale', 'bgd', 'ke_toan']);

export function createAmisBridgeRouter(port = 3001) {
  const router = express.Router();

  // Trang Web nội bộ AMIS (Read-Only) phục vụ Bot Playwright RPA trích xuất DOM thực tế
  router.get('/api/amis-bridge/mock-amis-portal', (_req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(renderMockAmisWebPortalHtml());
  });

  // Tổng quan toàn bộ dữ liệu Kho, Đơn hàng AMIS, Hộp thư Zalo ZNS & Lịch sử đồng bộ
  router.get('/api/amis-bridge/overview', (_req, res) => {
    try {
      res.json({ ok: true, ...getAmisBridgeOverview() });
    } catch (err) {
      res.status(500).json({ ok: false, message: `Lỗi tải dữ liệu cầu nối AMIS: ${err.message}` });
    }
  });

  // Tải file CSV mẫu chuẩn xuất khẩu từ MISA AMIS để mở bằng Excel sửa & upload thử
  router.get('/api/amis-bridge/sample-csv', (_req, res) => {
    const csv = generateSampleAmisExportCsv({ bumpStockAndNewOrder: false });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="MISA_AMIS_Export_Kho_DonHang_Mau.csv"');
    res.send(csv);
  });

  // Thả 1 file xuất MISA AMIS mới (tăng tồn kho + có thêm đơn hàng mới) vào Watch Folder & quét ngay
  router.post('/api/amis-bridge/drop-watch-folder', (_req, res) => {
    try {
      fs.mkdirSync(AMIS_WATCH_INBOX_DIR, { recursive: true });
      const fileName = `AMIS_Export_${new Date().toISOString().slice(11, 19).replace(/:/g, '')}.csv`;
      const fullPath = path.join(AMIS_WATCH_INBOX_DIR, fileName);
      fs.writeFileSync(fullPath, generateSampleAmisExportCsv({ bumpStockAndNewOrder: true }), 'utf8');

      const results = scanAmisWatchFolderNow({ skipStabilityCheck: true });
      const latest = results[results.length - 1];
      res.json({
        ok: true,
        summary: latest,
        overview: getAmisBridgeOverview(),
        message: `Watch Folder đã bắt file "${fileName}", đồng bộ Kho & Khách hàng và bắn ${latest?.znsDispatched ?? 0} tin Zalo ZNS mới!`,
      });
    } catch (err) {
      res.status(400).json({ ok: false, message: `Không thể xử lý Watch Folder: ${err.message}` });
    }
  });

  // Upload trực tiếp file CSV xuất từ MISA AMIS từ máy người dùng
  router.post('/api/amis-bridge/upload-csv', (req, res) => {
    try {
      const { csvContent, fileName = 'amis_manual_upload.csv' } = req.body || {};
      const rows = parseAmisCsvContent(csvContent);
      const summary = ingestAmisRecords(rows, {
        method: 'MANUAL_CSV_UPLOAD',
        sourceLabel: fileName,
        preSteps: [`Người vận hành tải lên file xuất MISA AMIS "${fileName}" (${rows.length} dòng)`],
      });
      res.json({
        ok: true,
        summary,
        overview: getAmisBridgeOverview(),
        message: `Đã nạp file "${fileName}": đồng bộ ${summary.skusSynced} dòng kho, ${summary.ordersSynced} đơn & gửi ${summary.znsDispatched} Zalo ZNS!`,
      });
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  });

  // Chạy Bot Playwright RPA đăng nhập trang Web AMIS Read-Only kéo dữ liệu định kỳ (có Single-Flight Mutex)
  router.post('/api/amis-bridge/run-rpa-pull', async (_req, res) => {
    try {
      const summary = await runPlaywrightRpaAmisPull({ localBaseUrl: `http://127.0.0.1:${port}` });
      res.json({
        ok: true,
        summary,
        overview: getAmisBridgeOverview(),
        message: `Bot RPA (${summary.engineUsed}) đã trích xuất dữ liệu Web AMIS thành công! (Gửi mới: ${summary.znsDispatched} ZNS · Chặn trùng: ${summary.znsDeduped} ZNS)`,
      });
    } catch (err) {
      res.status(500).json({ ok: false, message: `Lỗi chạy Bot RPA kéo dữ liệu AMIS: ${err.message}` });
    }
  });

  // Chuyển chặng đơn hàng 1-Click để demo bắn Zalo ZNS đến khách hoặc chứng minh Idempotency chặn trùng
  router.post('/api/amis-bridge/simulate-stage', (req, res) => {
    try {
      const { orderNo, nextStage } = req.body || {};
      const result = simulateOrderStageTransition({ orderNo, nextStage });
      res.json({
        ok: true,
        ...result,
        overview: getAmisBridgeOverview(),
      });
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  });

  // Khôi phục dữ liệu mẫu gốc (dọn sạch các đơn hàng & tin nhắn phát sinh sau nhiều lượt bấm thử)
  router.post('/api/amis-bridge/reset-demo', (_req, res) => {
    try {
      const summary = resetAmisBridgeDemoData();
      res.json({
        ok: true,
        summary,
        overview: getAmisBridgeOverview(),
        message: 'Đã khôi phục bộ dữ liệu mẫu chuẩn ban đầu (3 đơn hàng mẫu & tồn kho chuẩn tại 2 điểm kho)!',
      });
    } catch (err) {
      res.status(500).json({ ok: false, message: `Không thể khôi phục dữ liệu mẫu: ${err.message}` });
    }
  });

  // Cổng AI Tư vấn Tồn kho thực & Tra cứu đơn/bảo hành cho Khách hàng (khóa cứng RBAC giá vốn + Che PII công khai)
  router.post('/api/amis-bridge/customer-ask', (req, res) => {
    try {
      const { question, viewerRole } = req.body || {};
      const demoSwitchAllowed = process.env.DISABLE_DEMO_ROLE_SWITCH !== 'true';
      let effectiveRole = 'end_user';
      if (demoSwitchAllowed && viewerRole && DEMO_ALLOWED_VIEWER_ROLES.has(viewerRole)) {
        effectiveRole = viewerRole;
      } else if (req.authContext?.role) {
        effectiveRole = req.authContext.role;
      }
      const reply = answerCustomerFromAmisCache({ question, viewerRole: effectiveRole });
      res.json({ ok: true, ...reply });
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  });

  return router;
}
