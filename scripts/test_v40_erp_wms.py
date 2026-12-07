"""Bộ kiểm thử E2E Phase 1 — OmniOps ERP v4.0 (Kho vận WMS, Master SKU/BOM, Sổ cái kép, Field-Level RBAC & Đồng bộ Đơn TMĐT):
1. Seed chuẩn 3 kho, 10 Master SKU (CNC & AP), 9 định mức BOM (DM-SKU-03), tồn đầu kỳ & Sổ cái bất biến.
2. Field-Level RBAC (MAT-KT-99): Sale & Kho PHẢI bị ẩn hoàn toàn giá vốn / giá trị tồn kho (cả JSON và CSV Excel); BGĐ & Kế toán xem đủ.
3. Phân quyền ghi chứng từ: Sale lập phiếu kho -> 403 Forbidden; Kho & BGĐ lập thành công.
4. Tự động tách BOM Combo (DM-SKU-03): Xuất 2 x CNC-COMBO-A -> trừ đúng 2x CNC-SKU-01, 2x CNC-SKU-02, 2x CNC-SKU-03 và ghi 3 dòng OUTBOUND_BOM.
5. ACID & Chặn xuất âm kho: Xuất vượt tồn -> 400 Bad Request, tồn kho nguyên vẹn không đổi.
6. Giá vốn Bình quân Gia quyền (Moving Weighted Average): Nhập lô mới giá mới -> cập nhật avg_unit_cost_vnd chính xác từng đồng.
7. Khép vòng Đơn hàng TMĐT <-> Kho (QT-KHO-01): Đồng bộ 1-click đơn RETURNED -> sinh phiếu PNH-*, tăng tồn kho hoàn, tự cập nhật kho_da_nhap_hoan = YES.
8. AI ERP Snapshot (/api/internal/erp/inventory-snapshot) & Cảnh báo tồn thấp ChatOps (/api/erp/alerts/dispatch).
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
TEST_PORT = int(os.environ.get("TEST_ERP_PORT", "3098"))
BASE = f"http://127.0.0.1:{TEST_PORT}"


def req(method, path, payload=None, headers=None, expect_json=True, timeout=20):
    hdrs = {"Content-Type": "application/json", **(headers or {})}
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    r = urllib.request.Request(f"{BASE}{path}", data=data, headers=hdrs, method=method)
    try:
        with urllib.request.urlopen(r, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8")
            return resp.status, (json.loads(raw) if expect_json else raw)
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", errors="ignore")
        try:
            body = json.loads(raw) if expect_json else raw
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
    raise RuntimeError("Timeout waiting for ERP Gateway.")


def run_erp_tests():
    tmp_dir = tempfile.TemporaryDirectory(prefix="omniops_erp_v4_test_")
    db_path = Path(tmp_dir.name) / "omniops_erp_test.sqlite"
    log_path = Path(tmp_dir.name) / "server_erp.log"
    log_file = open(log_path, "w+", encoding="utf-8")

    env = os.environ.copy()
    env.update(
        {
            "API_PORT": str(TEST_PORT),
            "SQLITE_DB_PATH": str(db_path),
            "N8N_BASE_URL": "http://127.0.0.1:59999",
            "AUTH_JWT_SECRET": "test-erp-v40-jwt-secret-key-987654321",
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
        assert health["version"] in ("4.0.0", "4.1.0", "4.2.0")

        # Đăng nhập 4 vai trò thật bằng JWT
        def login(email, pw):
            st, body = req("POST", "/api/auth/login", {"email": email, "password": pw})
            assert st == 200, f"Login failed for {email}: {body}"
            return {"Authorization": f"Bearer {body['token']}"}

        bgd_hdrs = login("quangsicmedia@gmail.com", "TestAdmin@2026")
        kt_hdrs = login("ketoan@omniops.local", "TestUser@2026")
        kho_hdrs = login("kho@omniops.local", "TestUser@2026")
        sale_hdrs = login("sale@omniops.local", "TestUser@2026")

        # 1. Seed & Field-Level RBAC (MAT-KT-99)
        st, ov_bgd = req("GET", "/api/erp/overview", headers=bgd_hdrs)
        assert st == 200 and ov_bgd["canViewCost"] is True
        assert ov_bgd["kpis"]["totalWarehouses"] == 3
        assert ov_bgd["kpis"]["totalMasterSkus"] == 7
        assert ov_bgd["kpis"]["totalComboSkus"] == 3
        assert ov_bgd["kpis"]["totalInventoryValueVnd"] > 0
        assert ov_bgd["kpis"]["lowStockCount"] >= 2  # CNC-SKU-02 & AP-PRO-03

        st, ov_kt = req("GET", "/api/erp/overview", headers=kt_hdrs)
        assert st == 200 and ov_kt["canViewCost"] is True and ov_kt["kpis"]["totalInventoryValueVnd"] > 0

        for role_name, hdrs in [("kho", kho_hdrs), ("sale", sale_hdrs)]:
            st, ov_restricted = req("GET", "/api/erp/overview", headers=hdrs)
            assert st == 200 and ov_restricted["canViewCost"] is False
            assert ov_restricted["kpis"]["totalInventoryValueVnd"] is None
            assert all(p["costPriceVnd"] is None and p["costMaskedByRbac"] is True for p in ov_restricted["products"])
            st_csv, csv_text = req("GET", "/api/erp/inventory/ledger.csv", headers=hdrs, expect_json=False)
            assert st_csv == 200 and "Đơn giá vốn" not in csv_text, f"CSV cho {role_name} KHÔNG được lộ cột giá vốn!"

        st_csv_bgd, csv_bgd = req("GET", "/api/erp/inventory/ledger.csv", headers=bgd_hdrs, expect_json=False)
        assert st_csv_bgd == 200 and "Đơn giá vốn (VNĐ)" in csv_bgd
        print("[1/6] ERP SEED & FIELD-LEVEL RBAC (MAT-KT-99): PASS (BGĐ/Kế toán xem đủ giá vốn; Kho/Sale bị mask 100% ở JSON & CSV)")

        # 2. Phân quyền lập chứng từ kho (Sale bị chặn 403)
        st, denied = req(
            "POST",
            "/api/erp/vouchers",
            {"voucherType": "OUTBOUND_ORDER", "warehouseId": "wh_hn_main", "lines": [{"sku": "CNC-SKU-01", "qty": 1}]},
            headers=sale_hdrs,
        )
        assert st == 403, f"Sale lập phiếu kho phải trả 403, thực tế: {st}"

        # 3. Xuất bán tự động tách BOM Combo (2 x CNC-COMBO-A -> trừ 2x CNC-SKU-01, 2x CNC-SKU-02, 2x CNC-SKU-03)
        prod_before = {p["sku"]: p for p in ov_bgd["products"]}
        hn_before = lambda s: next(w["onHand"] for w in prod_before[s]["warehouseStock"] if w["warehouseId"] == "wh_hn_main")
        s1_before, s2_before, s3_before = hn_before("CNC-SKU-01"), hn_before("CNC-SKU-02"), hn_before("CNC-SKU-03")

        st, vch_bom = req(
            "POST",
            "/api/erp/vouchers",
            {
                "voucherType": "OUTBOUND_ORDER",
                "warehouseId": "wh_hn_main",
                "refId": "TEST-COMBO-001",
                "lines": [{"sku": "CNC-COMBO-A", "qty": 2}],
            },
            headers=kho_hdrs,
        )
        assert st == 201 and vch_bom["voucher"]["bomExplodedCount"] == 1
        assert len(vch_bom["voucher"]["lines"]) == 3
        assert vch_bom["voucher"]["totalCostVnd"] is None  # Kho không được xem giá vốn COGS

        _, ov_after_bom = req("GET", "/api/erp/overview", headers=bgd_hdrs)
        prod_after = {p["sku"]: p for p in ov_after_bom["products"]}
        hn_after = lambda s: next(w["onHand"] for w in prod_after[s]["warehouseStock"] if w["warehouseId"] == "wh_hn_main")
        assert hn_after("CNC-SKU-01") == s1_before - 2
        assert hn_after("CNC-SKU-02") == s2_before - 2
        assert hn_after("CNC-SKU-03") == s3_before - 2
        print(f"[2/6] BOM EXPLOSION (DM-SKU-03): PASS (Xuất 2x CNC-COMBO-A -> trừ chính xác -2 cho 3 SKU lẻ, Sale bị chặn 403)")

        # 4. ACID & Chặn xuất âm kho
        st, neg_err = req(
            "POST",
            "/api/erp/vouchers",
            {
                "voucherType": "OUTBOUND_ORDER",
                "warehouseId": "wh_hn_main",
                "lines": [{"sku": "CNC-COMBO-A", "qty": 500}],
            },
            headers=bgd_hdrs,
        )
        assert st == 400 and "âm kho" in neg_err["message"].lower()
        _, ov_after_rollback = req("GET", "/api/erp/overview", headers=bgd_hdrs)
        p_roll = {p["sku"]: p for p in ov_after_rollback["products"]}
        assert next(w["onHand"] for w in p_roll["CNC-SKU-01"]["warehouseStock"] if w["warehouseId"] == "wh_hn_main") == s1_before - 2
        print("[3/6] ACID ROLLBACK & ANTI-NEGATIVE STOCK: PASS (Chặn xuất vượt tồn 100% và rollback nguyên vẹn)")

        # 5. Giá vốn Bình quân Gia quyền (Moving Weighted Average)
        cur_qty = s1_before - 2  # 40 cái @ 115.000đ
        expected_avg = round((cur_qty * 115000 + 10 * 165000) / (cur_qty + 10))
        st, vch_in = req(
            "POST",
            "/api/erp/vouchers",
            {
                "voucherType": "INBOUND_PO",
                "warehouseId": "wh_hn_main",
                "supplierName": "Xưởng CNC Bắc Ninh",
                "lines": [{"sku": "CNC-SKU-01", "qty": 10, "unitCostVnd": 165000}],
            },
            headers=bgd_hdrs,
        )
        assert st == 201 and vch_in["voucher"]["totalCostVnd"] == 1650000
        _, ov_cost = req("GET", "/api/erp/overview", headers=bgd_hdrs)
        sku1_cost = next(p for p in ov_cost["products"] if p["sku"] == "CNC-SKU-01")["costPriceVnd"]
        assert sku1_cost == expected_avg, f"Kỳ vọng giá vốn BQ {expected_avg}, thực tế {sku1_cost}"
        print(f"[4/6] MOVING WEIGHTED AVG COST: PASS (40×115k + 10×165k -> {sku1_cost:,} VNĐ chính xác từng đồng)")

        # 6. Khép vòng Đơn hàng TMĐT <-> Kho (1-Click Nhập hoàn QT-KHO-01 + Xuất đơn COMPLETED)
        _, ds_before = req("GET", "/api/dataset/summary")
        err_before = ds_before["ordersSummary"]["errorOrders"]
        st, sync_ret = req(
            "POST",
            "/api/erp/vouchers/from-orders",
            {"action": "return_inbound"},
            headers=kho_hdrs,
        )
        assert st == 200 and sync_ret["processedCount"] >= 1
        _, ds_after = req("GET", "/api/dataset/summary")
        assert ds_after["ordersSummary"]["errorOrders"] < err_before
        tt04 = next(o for o in ds_after["orders"] if o["order_id"] == "TT261130004")
        assert tt04["kho_da_nhap_hoan"] == "YES" and tt04["ket_luan"] == "HOAN_DA_NHAP_KHO"

        st, sync_out = req(
            "POST",
            "/api/erp/vouchers/from-orders",
            {"action": "outbound_completed"},
            headers=kho_hdrs,
        )
        assert st == 200 and sync_out["processedCount"] >= 1
        # Gọi lại lần 2 -> chống xuất trùng (processedCount == 0)
        st, sync_out_dup = req(
            "POST",
            "/api/erp/vouchers/from-orders",
            {"action": "outbound_completed"},
            headers=kho_hdrs,
        )
        assert st == 200 and sync_out_dup["processedCount"] == 0
        print(
            f"[5/6] ORDER <-> WMS 1-CLICK SYNC (QT-KHO-01): PASS "
            f"(Nhập hoàn {sync_ret['processedCount']} đơn giảm lỗi đối soát {err_before}->{ds_after['ordersSummary']['errorOrders']}, chống xuất trùng OK)"
        )

        # 7. AI ERP Snapshot & ChatOps Low-Stock Alert
        st, snap_sale = req("GET", "/api/internal/erp/inventory-snapshot?role=sale")
        assert st == 200 and snap_sale["duoc_xem_gia_von_mat_kt_99"] is False
        assert snap_sale["tong_quan"]["totalInventoryValueVnd"] is None

        st, snap_bgd = req("GET", "/api/internal/erp/inventory-snapshot?role=bgd")
        assert st == 200 and snap_bgd["duoc_xem_gia_von_mat_kt_99"] is True
        assert snap_bgd["tong_quan"]["totalInventoryValueVnd"] > 0

        st, alert_res = req("POST", "/api/erp/alerts/dispatch", {}, headers=kho_hdrs)
        assert st == 200 and alert_res["ok"] is True and len(alert_res["deliveries"]) == 3
        print(f"[6/6] AI ERP SNAPSHOT & CHATOPS ALERTS: PASS (Snapshot RBAC chuẩn + bắn cảnh báo {alert_res['alertsCount']} SKU tới 3 kênh)")
        print("\n=== ALL ERP PHASE 1 (v4.0) E2E TESTS PASSED 100%! ===")

    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
        log_file.close()
        tmp_dir.cleanup()


if __name__ == "__main__":
    run_erp_tests()
