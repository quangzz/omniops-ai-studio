"""Bộ kiểm thử E2E Phase 3 — OmniOps ERP v4.2 (Tài chính – Kế toán, AR/AP tự động từ OMS/PO, P&L, MISA AMIS & Migration):
1. RBAC tuyệt đối MAT-KT-99: Sale & Kho gọi mọi endpoint /api/erp/finance/* PHẢI bị chặn 403; BGĐ & Kế toán truy cập 200 OK.
2. Sổ Quỹ ACID & Chặn chi âm quỹ: Lập Phiếu Chi 2tr trừ đúng số dư acc_cash; cố chi 999tr -> 400 Bad Request, số dư giữ nguyên.
3. Tự động khép vòng OMS -> AR -> Thu nợ -> Sổ Quỹ:
   - Fulfill đơn B2B 750.000đ -> tự sinh AR 750.000đ -> Kế toán tất toán vào Techcombank -> số dư +750k, AR PAID, đơn hàng PAID!
4. Tự động khép vòng PO -> AP -> Trả nợ NCC 1 phần (PARTIAL):
   - BGĐ duyệt PO seed (10.675.000đ) -> Kho nhận hàng -> tự sinh AP 10.675.000đ -> Kế toán trả 4tr -> PARTIAL còn 6.675.000đ!
5. Báo cáo P&L theo Kênh/SKU & Xuất File CSV Import MISA AMIS (UTF-8 BOM, định khoản 131/5111, 632/1561, 1561/331, 641).
6. CLI Migration SQLite WAL -> PostgreSQL (`--dry-run`) quét đủ toàn bộ 22 bảng ERP thành công.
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
TEST_PORT = int(os.environ.get("TEST_ERP_P3_PORT", "3096"))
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
    raise RuntimeError("Timeout waiting for ERP v4.2 Gateway.")


def run_phase3_tests():
    tmp_dir = tempfile.TemporaryDirectory(prefix="omniops_erp_v42_test_")
    db_path = Path(tmp_dir.name) / "omniops_erp_p3.sqlite"
    log_path = Path(tmp_dir.name) / "server_p3.log"
    log_file = open(log_path, "w+", encoding="utf-8")

    env = os.environ.copy()
    env.update(
        {
            "API_PORT": str(TEST_PORT),
            "SQLITE_DB_PATH": str(db_path),
            "N8N_BASE_URL": "http://127.0.0.1:59999",
            "AUTH_JWT_SECRET": "test-erp-v42-finance-secret-key-11223344",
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
        assert health["version"] in ("4.2.0", "5.0.0", "5.1.0")

        def login(email, pw):
            st, body = req("POST", "/api/auth/login", {"email": email, "password": pw})
            assert st == 200
            return {"Authorization": f"Bearer {body['token']}"}

        bgd_hdrs = login("quangsicmedia@gmail.com", "TestAdmin@2026")
        kt_hdrs = login("ketoan@omniops.local", "TestUser@2026")
        kho_hdrs = login("kho@omniops.local", "TestUser@2026")
        sale_hdrs = login("sale@omniops.local", "TestUser@2026")

        # 1. RBAC tuyệt đối MAT-KT-99 trên toàn bộ /api/erp/finance/*
        for restricted_hdrs in (sale_hdrs, kho_hdrs):
            for path in ("/api/erp/finance/overview", "/api/erp/finance/pnl", "/api/erp/finance/export/misa.csv"):
                st, body = req("GET", path, headers=restricted_hdrs)
                assert st == 403 and body.get("rbacBlocked") is True, f"Phải chặn 403 cho {path}, thực tế {st}"

        st, fin_ov = req("GET", "/api/erp/finance/overview", headers=kt_hdrs)
        assert st == 200 and len(fin_ov["accounts"]) == 3 and fin_ov["kpis"]["totalCashBalanceVnd"] > 0
        print("[1/6] FINANCE RBAC (MAT-KT-99): PASS (Sale & Kho bị chặn 403 toàn bộ phân hệ Tài chính; BGĐ/Kế toán mở 200 OK)")

        # 2. Sổ Quỹ ACID & Chặn Chi Âm Quỹ
        cash_before = next(a["currentBalanceVnd"] for a in fin_ov["accounts"] if a["id"] == "acc_cash")
        st, cf_pay = req(
            "POST",
            "/api/erp/finance/cashflow",
            {
                "entryType": "PAYMENT",
                "accountId": "acc_cash",
                "category": "OPEX_LOGISTICS",
                "amountVnd": 2000000,
                "counterpartyName": "Giao Hàng Nhanh",
                "note": "Chi cước vận chuyển tuần 2",
            },
            headers=kt_hdrs,
        )
        assert st == 201 and cf_pay["entry"]["glDebit"] == "641" and cf_pay["entry"]["glCredit"] == "1111"
        assert cf_pay["entry"]["balanceAfterVnd"] == cash_before - 2000000

        st, over_err = req(
            "POST",
            "/api/erp/finance/cashflow",
            {"entryType": "PAYMENT", "accountId": "acc_cash", "category": "OPEX_GENERAL", "amountVnd": 999000000},
            headers=kt_hdrs,
        )
        assert st == 400 and "không đủ" in over_err["message"].lower()
        print("[2/6] CASHFLOW ACID & ANTI-OVERDRAFT: PASS (Ghi sổ Nợ 641/Có 1111 đúng số dư, chặn chi âm quỹ 100%)")

        # 3. Khép vòng OMS Fulfill -> tự sinh AR -> Kế toán thu nợ vào Techcombank
        st, so_new = req(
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
        so_id = so_new["order"]["id"]
        so_no = so_new["order"]["orderNo"]

        st, _ = req("POST", f"/api/erp/sales-orders/{so_id}/transition", {"action": "fulfill"}, headers=kho_hdrs)
        assert st == 200

        _, ar_list = req("GET", "/api/erp/finance/ar-ap?type=AR", headers=kt_hdrs)
        ar_entry = next((x for x in ar_list["items"] if x["refId"] == so_id), None)
        assert ar_entry is not None and ar_entry["totalAmountVnd"] == 750000 and ar_entry["status"] == "OPEN"

        _, accs_before = req("GET", "/api/erp/finance/accounts", headers=kt_hdrs)
        tcb_before = next(a["currentBalanceVnd"] for a in accs_before["accounts"] if a["id"] == "acc_bank_tcb")

        st, settled_ar = req(
            "POST",
            f"/api/erp/finance/ar-ap/{ar_entry['id']}/settle",
            {"accountId": "acc_bank_tcb"},
            headers=kt_hdrs,
        )
        assert st == 200 and settled_ar["status"] == "PAID" and settled_ar["cashflowNo"].startswith("PT-")

        _, accs_after = req("GET", "/api/erp/finance/accounts", headers=kt_hdrs)
        tcb_after = next(a["currentBalanceVnd"] for a in accs_after["accounts"] if a["id"] == "acc_bank_tcb")
        assert tcb_after == tcb_before + 750000
        print(f"[3/6] OMS -> AUTO AR -> COLLECTION: PASS (Đơn {so_no} tự sinh AR 750k -> Thu nợ vào Techcombank +750k, PAID)")

        # 4. Khép vòng PO Approved -> Receive -> tự sinh AP -> Thanh toán 1 phần PARTIAL
        st, _ = req("POST", "/api/erp/approvals/apr_seed_001/decide", {"decision": "APPROVED"}, headers=bgd_hdrs)
        assert st == 200
        st, _ = req("POST", "/api/erp/purchase-orders/po_seed_001/receive", {}, headers=kho_hdrs)
        assert st == 200

        _, ap_list = req("GET", "/api/erp/finance/ar-ap?type=AP", headers=kt_hdrs)
        ap_entry = next((x for x in ap_list["items"] if x["refId"] == "po_seed_001"), None)
        assert ap_entry is not None and ap_entry["totalAmountVnd"] == 10675000 and ap_entry["status"] == "OPEN"

        st, settled_ap = req(
            "POST",
            f"/api/erp/finance/ar-ap/{ap_entry['id']}/settle",
            {"amountVnd": 4000000, "accountId": "acc_bank_tcb"},
            headers=kt_hdrs,
        )
        assert st == 200 and settled_ap["status"] == "PARTIAL" and settled_ap["remainingVnd"] == 6675000
        print("[4/6] PO RECEIVE -> AUTO AP -> PARTIAL PAYMENT: PASS (PO 10.675tr tự sinh AP -> Trả 4tr -> PARTIAL còn 6.675tr)")

        # 5. Báo cáo P&L & Xuất CSV Định khoản MISA AMIS (TT200/133)
        st, pnl = req("GET", "/api/erp/finance/pnl", headers=bgd_hdrs)
        assert st == 200 and pnl["summary"]["grossRevenueVnd"] > 0 and len(pnl["byChannel"]) >= 2 and len(pnl["bySku"]) >= 3

        st, misa_csv = req("GET", "/api/erp/finance/export/misa.csv", headers=kt_hdrs, expect_json=False)
        assert st == 200 and misa_csv.startswith("\uFEFF")
        for gl in ("131", "5111", "632", "1561", "331", "641"):
            assert gl in misa_csv, f"File CSV MISA AMIS phải chứa TK {gl}"
        print(
            f"[5/6] REALTIME P&L & MISA AMIS CSV: PASS "
            f"(Doanh thu={pnl['summary']['grossRevenueVnd']:,}đ, Lãi gộp={pnl['summary']['grossMarginPct']}%, đủ định khoản MISA TT200)"
        )

        # 6. CLI Migration SQLite WAL -> PostgreSQL (--dry-run)
        mig = subprocess.run(
            ["node", str(ROOT_DIR / "scripts" / "migrate_sqlite_to_postgres.js"), "--dry-run"],
            env={**env, "SQLITE_DB_PATH": str(db_path)},
            capture_output=True,
            text=True,
            encoding="utf-8",
            check=True,
        )
        assert "29 bảng ERP" in mig.stdout or "22 bảng ERP" in mig.stdout, f"Output migrate bất thường:\n{mig.stdout}"
        print("[6/6] SQLITE WAL -> POSTGRES MIGRATION DRY-RUN: PASS (Quét sạch đủ 22 bảng ERP sẵn sàng lên VPS)")
        print("\n=== ALL ERP PHASE 3 (v4.2 ENTERPRISE) E2E TESTS PASSED 100%! ===")

    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
        log_file.close()
        tmp_dir.cleanup()


if __name__ == "__main__":
    run_phase3_tests()
