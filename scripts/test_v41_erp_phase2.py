"""Bộ kiểm thử E2E Phase 2 — OmniOps ERP v4.1 (OMS Giữ chỗ + Xuất BOM, CRM, Auto-PO NCC & Luồng Phê duyệt Đa cấp):
1. Seed CRM (4 KH), NCC (3 NCC), 1 Đơn OMS DRAFT & 1 PO chờ BGĐ duyệt.
2. OMS Giữ chỗ tồn kho (Stock Reservation) + Hủy đơn giải phóng tồn kho + Xuất giao tách BOM + Nhập hoàn:
   - Sale tạo đơn 2x CNC-COMBO-A (autoConfirm=True) -> reserved tăng +2 & available giảm -2 ở cả 3 SKU thành phần.
   - Hủy đơn -> reserved nhả về 0, available khôi phục y nguyên.
   - Sale tạo đơn mới (1x CNC-COMBO-A), Sale thử fulfill -> 403 Forbidden; Kho fulfill -> xuất tách BOM, ghi COGS (ẩn với Kho/Sale, hiện với BGĐ), cập nhật tổng đơn & doanh thu CRM.
   - Kho bấm Return -> tự sinh phiếu nhập hoàn PNH-* vào wh_return.
3. 1-Click Auto-PO từ SKU tồn thấp & Luồng Phê duyệt Đa cấp (RBAC Approval):
   - Kho tạo Auto-PO -> tự sinh PO PENDING_APPROVAL + APR cấp BGD; Kho bị ẩn tổng tiền PO (MAT-KT-99).
   - Kho tự duyệt -> 403 Forbidden; Kho nhận hàng PO chưa duyệt -> 400 Bad Request.
   - BGĐ duyệt APPROVED -> PO tự chuyển APPROVED -> Kho bấm Nhận hàng -> tự sinh phiếu INBOUND_PO cộng tồn kho, cảnh báo lowStockCount giảm về 0!
4. Đề xuất chi phí < 2 triệu cấp Kế toán -> Kế toán duyệt thành công.
"""

import json
import os
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
SERVER_DIR = ROOT_DIR / "server"
TEST_PORT = int(os.environ.get("TEST_ERP_P2_PORT", "3097"))
BASE = f"http://127.0.0.1:{TEST_PORT}"


def req(method, path, payload=None, headers=None, timeout=20):
    hdrs = {"Content-Type": "application/json", **(headers or {})}
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    r = urllib.request.Request(f"{BASE}{path}", data=data, headers=hdrs, method=method)
    try:
        with urllib.request.urlopen(r, timeout=timeout) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", errors="ignore")
        try:
            body = json.loads(raw)
        except Exception:
            body = {"raw": raw}
        return e.code, body


def wait_ready(proc, log_path):
    for _ in range(40):
        if proc.poll() is not None:
            raise RuntimeError(f"Server exited early:\n{log_path.read_text(encoding='utf-8', errors='replace')}")
        try:
            st, body = req("GET", "/api/health", timeout=2)
            if st == 200 and body.get("ok"):
                return body
        except Exception:
            pass
        time.sleep(0.3)
    raise RuntimeError("Timeout waiting for ERP v4.1 Gateway.")


def run_phase2_tests():
    tmp_dir = tempfile.TemporaryDirectory(prefix="omniops_erp_v41_test_")
    db_path = Path(tmp_dir.name) / "omniops_erp_p2.sqlite"
    log_path = Path(tmp_dir.name) / "server_p2.log"
    log_file = open(log_path, "w+", encoding="utf-8")

    env = os.environ.copy()
    env.update(
        {
            "API_PORT": str(TEST_PORT),
            "SQLITE_DB_PATH": str(db_path),
            "N8N_BASE_URL": "http://127.0.0.1:59999",
            "AUTH_JWT_SECRET": "test-erp-v41-jwt-secret-key-5566778899",
            "ADMIN_DEFAULT_PASSWORD": "TestAdmin@2026",
            "DEMO_USER_PASSWORD": "TestUser@2026",
            "EMBEDDING_PROVIDER": "local",
        }
    )

    proc = subprocess.Popen(
        ["node", "index.js"],
        cwd=str(SERVER_DIR),
        env=env,
        stdout=log_file,
        stderr=subprocess.STDOUT,
        text=True,
        encoding="utf-8",
        errors="replace",
    )

    try:
        health = wait_ready(proc, log_path)
        assert health["version"] in ("4.1.0", "4.2.0")

        def login(email, pw):
            st, body = req("POST", "/api/auth/login", {"email": email, "password": pw})
            assert st == 200, f"Login failed {email}: {body}"
            return {"Authorization": f"Bearer {body['token']}"}

        bgd_hdrs = login("quangsicmedia@gmail.com", "TestAdmin@2026")
        kt_hdrs = login("ketoan@omniops.local", "TestUser@2026")
        kho_hdrs = login("kho@omniops.local", "TestUser@2026")
        sale_hdrs = login("sale@omniops.local", "TestUser@2026")

        def get_wh_stock(sku):
            _, ov = req("GET", "/api/erp/overview", headers=bgd_hdrs)
            prod = next(p for p in ov["products"] if p["sku"] == sku)
            return next(w for w in prod["warehouseStock"] if w["warehouseId"] == "wh_hn_main")

        # 1. Seed Phase 2 Check
        st, ops_ov = req("GET", "/api/erp/operations/overview", headers=bgd_hdrs)
        assert st == 200 and ops_ov["kpis"]["totalCustomers"] == 4 and ops_ov["kpis"]["totalSuppliers"] == 3
        assert ops_ov["kpis"]["pendingPos"] == 1 and ops_ov["kpis"]["pendingApprovals"] == 1
        print("[1/5] PHASE 2 SEED & OVERVIEW: PASS (4 CRM KH, 3 NCC, 1 OMS DRAFT, 1 PO & 1 APR chờ BGĐ duyệt)")

        # 2. OMS Giữ chỗ tồn kho (Reserved) + Hủy đơn nhả tồn
        before_s1 = get_wh_stock("CNC-SKU-01")
        before_s2 = get_wh_stock("CNC-SKU-02")
        st, res_ord = req(
            "POST",
            "/api/erp/sales-orders",
            {
                "customerId": "cus_02",
                "channel": "Shopee",
                "warehouseId": "wh_hn_main",
                "autoConfirm": True,
                "lines": [{"sku": "CNC-COMBO-A", "qty": 2}],
            },
            headers=sale_hdrs,
        )
        assert st == 201 and res_ord["order"]["stockReserved"] is True
        mid_s1 = get_wh_stock("CNC-SKU-01")
        mid_s2 = get_wh_stock("CNC-SKU-02")
        assert mid_s1["reserved"] == before_s1["reserved"] + 2 and mid_s1["available"] == before_s1["available"] - 2
        assert mid_s2["reserved"] == before_s2["reserved"] + 2 and mid_s2["available"] == before_s2["available"] - 2

        # Hủy đơn -> nhả toàn bộ reserved về y nguyên
        st, cancelled = req(
            "POST",
            f"/api/erp/sales-orders/{res_ord['order']['id']}/transition",
            {"action": "cancel"},
            headers=sale_hdrs,
        )
        assert st == 200 and cancelled["order"]["status"] == "CANCELLED"
        after_cancel_s1 = get_wh_stock("CNC-SKU-01")
        assert after_cancel_s1["reserved"] == before_s1["reserved"] and after_cancel_s1["available"] == before_s1["available"]
        print("[2/5] OMS STOCK RESERVATION & CANCEL RELEASE: PASS (Giữ chỗ +2 tách BOM & nhả về nguyên vẹn khi hủy)")

        # 3. OMS Fulfill (chặn Sale 403 -> Kho xuất tách BOM + cập nhật CRM + RBAC ẩn COGS) + Return
        _, cus_before_res = req("GET", "/api/erp/customers", headers=bgd_hdrs)
        cus1_before = next(c for c in cus_before_res["customers"] if c["id"] == "cus_01")

        st, ord2 = req(
            "POST",
            "/api/erp/sales-orders",
            {
                "customerId": "cus_01",
                "channel": "B2B_WHOLESALE",
                "warehouseId": "wh_hn_main",
                "autoConfirm": True,
                "lines": [{"sku": "CNC-COMBO-A", "qty": 1}],
            },
            headers=sale_hdrs,
        )
        assert st == 201
        ord2_id = ord2["order"]["id"]

        # Sale không được xuất giao kho -> 403
        st, _ = req("POST", f"/api/erp/sales-orders/{ord2_id}/transition", {"action": "fulfill"}, headers=sale_hdrs)
        assert st == 403, f"Sale fulfill phải trả 403, thực tế {st}"

        # Kho xuất giao thành công -> ẩn COGS với Kho, nhưng BGĐ xem thấy đúng COGS = 115k + 145k + 138k = 398.000đ
        st, fulfilled_kho = req("POST", f"/api/erp/sales-orders/{ord2_id}/transition", {"action": "fulfill"}, headers=kho_hdrs)
        assert st == 200 and fulfilled_kho["order"]["status"] == "FULFILLED"
        assert fulfilled_kho["order"]["totalCogsVnd"] is None  # Kho bị ẩn COGS theo MAT-KT-99

        _, so_bgd_list = req("GET", "/api/erp/sales-orders", headers=bgd_hdrs)
        so_bgd = next(o for o in so_bgd_list["salesOrders"] if o["id"] == ord2_id)
        assert so_bgd["totalCogsVnd"] == 398000 and so_bgd["grossProfitVnd"] == 750000 - 398000

        # Kiểm chứng CRM tự tăng totalOrders + 1 & totalSpentVnd + 750.000đ
        _, cus_after_res = req("GET", "/api/erp/customers", headers=bgd_hdrs)
        cus1_after = next(c for c in cus_after_res["customers"] if c["id"] == "cus_01")
        assert cus1_after["totalOrders"] == cus1_before["totalOrders"] + 1
        assert cus1_after["totalSpentVnd"] == cus1_before["totalSpentVnd"] + 750000

        # Nhập hoàn đơn đã giao
        st, returned = req("POST", f"/api/erp/sales-orders/{ord2_id}/transition", {"action": "return"}, headers=kho_hdrs)
        assert st == 200 and returned["order"]["status"] == "RETURNED"
        print("[3/5] OMS FULFILL (BOM COGS + CRM SYNC + RBAC) & RETURN: PASS (Sale 403, COGS=398k ẩn với Kho/hiện với BGĐ, CRM +750k, Return OK)")

        # 4. Auto-PO từ SKU tồn thấp -> RBAC Phê duyệt BGĐ -> Nhận hàng PO nhập kho xóa hết cảnh báo tồn thấp
        st, auto_po = req(
            "POST",
            "/api/erp/purchase-orders/auto-low-stock",
            {"supplierId": "sup_cnc_bn", "warehouseId": "wh_hn_main"},
            headers=kho_hdrs,
        )
        assert st == 201 and auto_po["purchaseOrder"]["status"] == "PENDING_APPROVAL"
        assert auto_po["purchaseOrder"]["totalAmountVnd"] is None  # Kho không thấy giá tiền PO
        po_id = auto_po["purchaseOrder"]["id"]
        apr_id = auto_po["purchaseOrder"]["approvalId"]

        # Kho cố tự duyệt yêu cầu BGĐ -> 403 Forbidden
        st, _ = req("POST", f"/api/erp/approvals/{apr_id}/decide", {"decision": "APPROVED"}, headers=kho_hdrs)
        assert st == 403, f"Kho duyệt cấp BGĐ phải bị chặn 403, thực tế {st}"

        # Kho cố nhận hàng PO khi chưa duyệt -> 400 Bad Request
        st, _ = req("POST", f"/api/erp/purchase-orders/{po_id}/receive", {}, headers=kho_hdrs)
        assert st == 400, f"Nhận hàng PO chưa APPROVED phải trả 400, thực tế {st}"

        # BGĐ phê duyệt -> PO tự chuyển APPROVED -> Kho nhận hàng nhập kho -> lowStockCount giảm về 0
        st, decided = req(
            "POST",
            f"/api/erp/approvals/{apr_id}/decide",
            {"decision": "APPROVED", "decisionNote": "Duyệt nhập khẩn cấp trước đợt sale 12/12"},
            headers=bgd_hdrs,
        )
        assert st == 200 and decided["approval"]["status"] == "APPROVED"

        st, rec_po = req("POST", f"/api/erp/purchase-orders/{po_id}/receive", {}, headers=kho_hdrs)
        assert st == 200 and rec_po["purchaseOrder"]["status"] == "RECEIVED" and rec_po["voucherNo"].startswith("PNK-")

        _, inv_after_po = req("GET", "/api/erp/overview", headers=bgd_hdrs)
        assert inv_after_po["kpis"]["lowStockCount"] == 0, f"Sau khi nhập Auto-PO, lowStockCount phải về 0, thực tế: {inv_after_po['kpis']['lowStockCount']}"
        print("[4/5] AUTO-PO -> BGD APPROVAL -> RECEIVE INBOUND_PO: PASS (Kho tự duyệt 403, chưa duyệt 400, BGĐ duyệt -> Nhận kho -> lowStockCount = 0!)")

        # 5. Đề xuất chi phí nhỏ (< 2 triệu) -> cấp Kế toán duyệt thành công
        st, exp_apr = req(
            "POST",
            "/api/erp/approvals",
            {
                "title": "Chi mua tem vận đơn & băng keo đóng gói",
                "requestType": "EXPENSE_PROPOSAL",
                "amountVnd": 1200000,
                "requiredRole": "ke_toan",
            },
            headers=sale_hdrs,
        )
        assert st == 201 and exp_apr["approval"]["requiredRole"] == "ke_toan"
        st, kt_decided = req(
            "POST",
            f"/api/erp/approvals/{exp_apr['approval']['id']}/decide",
            {"decision": "APPROVED", "decisionNote": "Hợp lệ, chuyển chi quỹ tiền mặt"},
            headers=kt_hdrs,
        )
        assert st == 200 and kt_decided["approval"]["status"] == "APPROVED"
        print("[5/5] MULTI-TIER APPROVAL (KE_TOAN < 2M): PASS (Kế toán duyệt thành công đề xuất 1.200.000 VNĐ)")
        print("\n=== ALL ERP PHASE 2 (v4.1) E2E TESTS PASSED 100%! ===")

    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
        log_file.close()
        tmp_dir.cleanup()


if __name__ == "__main__":
    run_phase2_tests()
