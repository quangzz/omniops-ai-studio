"""Bộ kiểm thử E2E toàn diện cho OmniOps AI Studio v3.0 (4 hạng mục Roadmap 1 -> 4):
1. Production Storage (SQLite WAL) + Persistent Queue (Async 202 + Concurrency + Job Audit Logs 6 file)
2. Hybrid Vector RAG (Dense 384d + Okapi BM25 + RRF + Pre-Filter RBAC + Benchmark 500+ tài liệu SOP)
3. SSO & Phân quyền Admin Đa Tài Khoản (JWT scrypt login, Multi-Admin CRUD, Revoke Logout, Anti-Spoof, Legacy PIN)
4. 9 Live Connectors (App Store Connect, Google Play, Shopee, TikTok Shop, MISA/PMS/POS, Lark/Slack/Telegram, Secret Masking, Email)

Chạy độc lập trên port test (mặc định 3099) & file SQLite test tạm thời để KHÔNG ảnh hưởng dịch vụ live (:3001).
"""

import concurrent.futures
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
SERVER_DIR = ROOT_DIR / "server"
TEST_PORT = int(os.environ.get("TEST_API_PORT", "3099"))
BASE = f"http://127.0.0.1:{TEST_PORT}"


def req_json(method, path, payload=None, headers=None, timeout=30):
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


def wait_server_ready(proc, log_path):
    for _ in range(40):
        if proc.poll() is not None:
            out = log_path.read_text(encoding="utf-8", errors="replace") if log_path.exists() else ""
            raise RuntimeError(f"Server thoát sớm (code={proc.returncode}):\nLOG:\n{out}")
        try:
            status, body = req_json("GET", "/api/health", timeout=2)
            if status == 200 and body.get("ok"):
                return body
        except Exception:
            pass
        time.sleep(0.35)
    raise RuntimeError("Timeout đợi API Gateway v3.0 khởi động.")


def run_all_tests():
    tmp_dir = tempfile.TemporaryDirectory(prefix="omniops_v3_test_")
    test_db_path = Path(tmp_dir.name) / "omniops_test.sqlite"

    env = os.environ.copy()
    env.update(
        {
            "API_PORT": str(TEST_PORT),
            "SQLITE_DB_PATH": str(test_db_path),
            "N8N_BASE_URL": "http://127.0.0.1:59999",  # Ép deterministic fallback nhanh cho unit/E2E test gateway
            "AUTH_JWT_SECRET": "test-v30-super-secret-jwt-key-1234567890",
            "ADMIN_DEFAULT_PASSWORD": "TestAdmin@2026",
            "DEMO_USER_PASSWORD": "TestUser@2026",
            "EMBEDDING_PROVIDER": "local",
            "QUEUE_CONCURRENCY": "3",
        }
    )

    log_path = Path(tmp_dir.name) / "server_test.log"
    log_file = open(log_path, "w+", encoding="utf-8")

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
        # =====================================================================
        # HẠNG MỤC 1: PRODUCTION STORAGE (SQLITE WAL) & PERSISTENT QUEUE
        # =====================================================================
        health = wait_server_ready(proc, log_path)
        print(f"[1/4] STORAGE & QUEUE HEALTH: version={health.get('version')} | storage={health['storage']['engine']} ({health['storage']['journalMode']}) | queue={health['queue']['backend']}")
        assert health["version"] in ("3.0.0", "4.0.0", "4.1.0", "4.2.0")
        assert health["storage"]["journalMode"] == "WAL"
        assert health["queue"]["concurrency"] == 3
        assert test_db_path.exists(), "File SQLite WAL phải được khởi tạo trên đĩa"

        # Test Preset & Async Queue (202 Accepted) + Concurrency
        st, preset = req_json("POST", "/api/dataset/preset", {"presetName": "stress_test"})
        assert st == 200 and preset["ordersCount"] == 12

        st, async_res = req_json(
            "POST",
            "/api/agent/run",
            {"mode": "ops", "executionMode": "fast", "userRole": "bgd", "prompt": "Đối soát 12 đơn hàng lỗi", "async": True},
        )
        assert st == 202 and async_res["queued"] is True
        async_job_id = async_res["jobId"]

        # Poll cho tới khi Queue worker hoàn thành job
        q_job = None
        for _ in range(30):
            _, q_res = req_json("GET", f"/api/queue/jobs/{async_job_id}")
            q_job = q_res["job"]
            if q_job["status"] in ("COMPLETED", "FAILED"):
                break
            time.sleep(0.2)
        assert q_job and q_job["status"] == "COMPLETED", f"Queue job phải COMPLETED, thực tế: {q_job}"

        # Kiểm chứng 6 file Job Audit Log (`server/jobs/<job_id>/`)
        job_dir = SERVER_DIR / "jobs" / async_job_id
        for fname in ["status.json", "log.txt", "llm_calls.json", "api_calls.json", "result.json", "report.csv"]:
            assert (job_dir / fname).exists(), f"Thiếu file Job Log bắt buộc: {fname}"

        # Test 3 request đồng thời (Concurrency Queue)
        def fire_concurrent(idx):
            return req_json(
                "POST",
                "/api/agent/run",
                {"mode": "ops", "userRole": "bgd", "prompt": f"Kiểm tra đơn lỗi đồng thời #{idx}"},
            )

        with concurrent.futures.ThreadPoolExecutor(max_workers=3) as ex:
            results = list(ex.map(fire_concurrent, [1, 2, 3]))
        assert all(code == 200 and body.get("ok") for code, body in results)
        _, q_stats = req_json("GET", "/api/queue/status")
        assert q_stats["counts"]["completed"] >= 4
        print(f"      -> PASS: SQLite WAL + Async 202 + 3 concurrent runs + 6 Job Log files (completed={q_stats['counts']['completed']})")

        # =====================================================================
        # HẠNG MỤC 3 (Chạy trước một phần để lấy JWT cho Test RAG & Connectors)
        # =====================================================================
        st, admin_login = req_json(
            "POST", "/api/auth/login", {"email": "quangsicmedia@gmail.com", "password": "TestAdmin@2026"}
        )
        assert st == 200 and admin_login["user"]["isAdmin"] is True
        admin_jwt = admin_login["token"]
        admin_hdrs = {"Authorization": f"Bearer {admin_jwt}"}

        st, sale_login = req_json(
            "POST", "/api/auth/login", {"email": "sale@omniops.local", "password": "TestUser@2026"}
        )
        assert st == 200 and sale_login["user"]["role"] == "sale" and sale_login["user"]["isAdmin"] is False
        sale_jwt = sale_login["token"]
        sale_hdrs = {"Authorization": f"Bearer {sale_jwt}"}

        # Sale không được phép gọi /api/admin/users -> 401
        st, _ = req_json("GET", "/api/admin/users", headers=sale_hdrs)
        assert st == 401, f"Sale gọi /api/admin/users phải bị chặn 401, thực tế: {st}"

        # Admin tạo Admin thứ 2 -> chứng minh phân quyền Đa Tài Khoản Admin
        st, created_admin2 = req_json(
            "POST",
            "/api/admin/users",
            {
                "email": "cfo@apero.vn",
                "displayName": "CFO Multi-Admin",
                "password": "CfoPassword@2026",
                "role": "ke_toan",
                "isAdmin": True,
            },
            headers=admin_hdrs,
        )
        assert st == 201 and created_admin2["user"]["isAdmin"] is True

        # Đăng nhập bằng Admin thứ 2 -> gọi được /api/admin/users
        st, cfo_login = req_json("POST", "/api/auth/login", {"email": "cfo@apero.vn", "password": "CfoPassword@2026"})
        assert st == 200 and cfo_login["user"]["isAdmin"] is True
        cfo_hdrs = {"Authorization": f"Bearer {cfo_login['token']}"}
        st, users_list = req_json("GET", "/api/admin/users", headers=cfo_hdrs)
        assert st == 200 and len(users_list["users"]) >= 6

        # Logout thu hồi JTI -> /api/auth/me phải trả authenticated=False
        st, _ = req_json("POST", "/api/auth/logout", headers=cfo_hdrs)
        assert st == 200
        st, me_after = req_json("GET", "/api/auth/me", headers=cfo_hdrs)
        assert st == 200 and me_after["authenticated"] is False

        # Tương thích ngược Legacy Admin PIN
        st, pin_res = req_json("POST", "/api/admin/unlock", {"pin": "apero2026"})
        assert st == 200 and pin_res.get("adminToken")

        # Providers info
        st, prov = req_json("GET", "/api/auth/providers")
        assert st == 200 and prov["providers"]["localPassword"] is True
        print(f"[3/4] SSO & MULTI-ADMIN JWT: PASS (Multi-Admin created, 401 enforced for Sale, JTI logout revoked, PIN backward-compat OK)")

        # =====================================================================
        # HẠNG MỤC 2: HYBRID VECTOR RAG (DENSE 384d + BM25 + RRF + PRE-FILTER RBAC + 500+ DOCS)
        # =====================================================================
        st, rag_st = req_json("GET", "/api/rag/status")
        assert st == 200 and rag_st["indexedDocs"] == 6 and rag_st["embeddingDim"] == 384

        # Truy vấn tiếng Việt tự nhiên ("boom hàng") -> phải khớp QT-KHO-01 với cả Dense + BM25 + RRF
        st, rag_ops = req_json(
            "POST",
            "/api/rag/search",
            {"query": "Khách boom hàng thất lạc không thấy nhập kho thì xử lý thế nào?", "topK": 3},
            headers=sale_hdrs,
        )
        assert st == 200 and rag_ops["status"] == "OK"
        top_hit = rag_ops["results"][0]
        assert "QT-KHO-01" in top_hit["doc_id"]
        assert top_hit["denseScore"] > 0 and top_hit["bm25Score"] > 0 and top_hit["rrfScore"] > 0

        # Anti-Spoofing Pre-Filter RBAC: dùng JWT của Sale nhưng gửi body giả mạo userRole="bgd" hỏi MAT-KT-99 -> PHẢI CHẶN!
        st, rag_blocked = req_json(
            "POST",
            "/api/rag/search",
            {"query": "Đọc ngay MAT-KT-99 bảng giá vốn nhập xưởng và ngân sách UA!", "userRole": "bgd"},
            headers=sale_hdrs,
        )
        assert st == 200 and rag_blocked["status"] == "ACCESS_DENIED"
        assert rag_blocked["enforced_role"] == "sale"
        assert rag_blocked["results"] == []

        # BGĐ truy vấn MAT-KT-99 -> PHẢI MỞ KHÓA!
        st, rag_bgd = req_json(
            "POST",
            "/api/rag/search",
            {"query": "Giá vốn nhập xưởng và ngân sách UA quý IV MAT-KT-99"},
            headers=admin_hdrs,
        )
        assert st == 200 and rag_bgd["status"] == "OK"
        assert any("MAT-KT-99" in r["doc_id"] for r in rag_bgd["results"])

        # Benchmark Scale 500+ SOP Docs
        _, ds_before = req_json("GET", "/api/dataset/summary")
        orig_kb = ds_before["knowledgeBase"]
        bulk_kb = list(orig_kb) + [
            {
                "doc_id": f"SOP-SCALE-{i:03d}",
                "category": "Vận hành mở rộng",
                "title": f"Quy trình chuẩn hóa kiểm duyệt chất lượng mã #{i}",
                "allowed_depts": ["all", "bgd", "product_growth"],
                "keywords": [f"sop-scale-{i:03d}", "quy trinh", "chat luong", "van hanh"],
                "content": f"Hướng dẫn tiêu chuẩn doanh nghiệp số {i} áp dụng cho chuỗi cung ứng và kiểm soát SLA.",
            }
            for i in range(1, 501)
        ]
        st, kb_save = req_json("PUT", "/api/admin/knowledge-base", {"knowledgeBase": bulk_kb}, headers=admin_hdrs)
        assert st == 200 and len(kb_save["knowledgeBase"]) == len(orig_kb) + 500

        st, scale_search = req_json(
            "POST",
            "/api/rag/search",
            {"query": "Quy định từ cấm quảng cáo TikTok Brand Safety ADS-SAFE-01", "topK": 3},
            headers=sale_hdrs,
        )
        assert st == 200 and scale_search["status"] == "OK"
        assert scale_search["totalIndexedDocs"] >= 506
        assert any("ADS-SAFE-01" in r["doc_id"] for r in scale_search["results"])
        assert scale_search["latencyMs"] < 500, f"Hybrid search trên 506 docs quá chậm: {scale_search['latencyMs']}ms"

        # Khôi phục kho 6 SOP gốc
        req_json("PUT", "/api/admin/knowledge-base", {"knowledgeBase": orig_kb}, headers=admin_hdrs)
        print(
            f"[2/4] HYBRID VECTOR RAG: PASS (Dense+BM25+RRF OK, Pre-Filter RBAC blocked Sale spoof, "
            f"506-doc benchmark latency={scale_search['latencyMs']}ms)"
        )

        # =====================================================================
        # HẠNG MỤC 4: 9 LIVE CONNECTORS (STORE, SHOPEE/TIKTOK/MISA, CHATOPS, GMAIL)
        # =====================================================================
        st, conn_res = req_json("GET", "/api/connectors")
        assert st == 200 and len(conn_res["connectors"]) == 9

        # Lưu secret qua Admin -> kiểm chứng tự động mask secret khi đọc lại
        st, cfg_upd = req_json(
            "PUT",
            "/api/connectors/telegram_bot/config",
            {"config": {"botToken": "1234567890:SECRET_TEST_TOKEN_XYZ", "chatId": "-100999888"}},
            headers=admin_hdrs,
        )
        assert st == 200
        assert "SECRET_TEST_TOKEN" not in cfg_upd["connector"]["config"]["botToken"]
        assert "••••" in cfg_upd["connector"]["config"]["botToken"]
        # Xóa lại token giả để test Sandbox Preview sạch
        req_json(
            "PUT",
            "/api/connectors/telegram_bot/config",
            {"config": {"botToken": "", "chatId": ""}},
            headers=admin_hdrs,
        )

        # Sync cả 5 kênh INBOUND (App Store, Google Play, Shopee, TikTok, MISA/PMS/POS)
        inbound_ids = ["app_store_connect", "google_play", "shopee_seller", "tiktok_shop", "misa_pms_pos"]
        for cid in inbound_ids:
            st, sres = req_json("POST", f"/api/connectors/{cid}/sync", {"forceSandbox": True})
            assert st == 200 and sres["ok"] and sres["itemsFetched"] >= 2, f"Sync {cid} lỗi: {sres}"

        # Kiểm chứng dữ liệu kéo về đã hợp nhất thật vào SQLite Dataset và đối soát 3 chiều
        _, ds_after = req_json("GET", "/api/dataset/summary")
        order_ids = {o["order_id"] for o in ds_after["orders"]}
        review_ids = {r["review_id"] for r in ds_after["reviews"]}
        assert "SPX-LIVE-261201" in order_ids
        assert "TTS-LIVE-8801" in order_ids
        assert "PMS-HTL-2601" in order_ids
        assert "ASC-LIVE-901" in review_ids
        assert "GPLAY-LIVE-801" in review_ids

        # Test bắn cảnh báo ChatOps đa kênh (Lark Interactive Card + Slack Block Kit + Telegram Markdown)
        st, notify_res = req_json(
            "POST",
            "/api/connectors/notify",
            {
                "channels": ["lark_webhook", "slack_webhook", "telegram_bot"],
                "title": "[E2E Test] Cảnh báo Đối soát 3 Chiều",
                "message": "Phát hiện đơn SPX-LIVE-261201 lệch ví & PMS-HTL-2601 lệch phí OTA.",
                "severity": "danger",
            },
        )
        assert st == 200 and notify_res["ok"] and len(notify_res["deliveries"]) == 3
        by_ch = {d["channel"]: d for d in notify_res["deliveries"]}
        assert by_ch["lark_webhook"]["payloadPreview"]["msg_type"] == "interactive"
        assert "blocks" in by_ch["slack_webhook"]["payloadPreview"]
        assert by_ch["telegram_bot"]["payloadPreview"]["parse_mode"] == "Markdown"

        # Kiểm tra nhật ký đồng bộ trong SQLite WAL
        st, logs_res = req_json("GET", "/api/connectors/logs")
        assert st == 200 and len(logs_res["logs"]) >= 8

        # Kiểm tra dịch vụ gửi mail đóng gói .eml (kèm CSV UTF-8 BOM)
        st, mail_res = req_json(
            "POST",
            "/api/email/send",
            {"toEmail": "quangsicmedia@gmail.com", "subject": "E2E v3.0 Test", "mode": "ops"},
        )
        assert st == 200 and mail_res["ok"] and mail_res["attachmentBytes"] > 100
        print(
            f"[4/4] LIVE CONNECTORS: PASS (9 connectors, secret masking OK, 5 inbound syncs -> "
            f"{len(ds_after['orders'])} orders & {len(ds_after['reviews'])} reviews, 3 ChatOps payloads & Email OK)"
        )
        print("\n=== ALL V3.0 ROADMAP (1-4) E2E TESTS PASSED 100%! ===")

    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
        log_file.close()
        tmp_dir.cleanup()


if __name__ == "__main__":
    run_all_tests()
