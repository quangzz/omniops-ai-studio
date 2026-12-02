"""Kiểm thử toàn diện OmniOps AI Studio v2.1:
1. HMAC-SHA256 Anti-Spoofing (token của 'sale' nhưng body giả mạo 'bgd' -> PHẢI bị chặn!)
2. Chế độ Nhanh (FAST_DIRECT) + RAG đồng nghĩa tiếng Việt ('khách boom hàng không thấy quay về kho')
3. Xác nhận 3 Thẻ Ads Creative & Product Roadmap trong /api/dataset/summary
"""

import json
import time
import urllib.request

BASE = "http://127.0.0.1:3001"


def req_json(method, path, payload=None, headers=None, timeout=90):
    hdrs = {"Content-Type": "application/json", **(headers or {})}
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    r = urllib.request.Request(f"{BASE}{path}", data=data, headers=hdrs, method=method)
    with urllib.request.urlopen(r, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def wait_n8n():
    for _ in range(15):
        try:
            h = req_json("GET", "/api/health", timeout=4)
            if h.get("n8n", {}).get("online"):
                return h
        except Exception:
            pass
        time.sleep(1)
    raise RuntimeError("n8n not ready")


def main():
    h = wait_n8n()
    print("[1/4] HEALTH:", h["n8n"])

    ds = req_json("GET", "/api/dataset/summary", timeout=10)
    ra = ds["reviewAnalytics"]
    print(f"[2/4] GROWTH CARDS: adCreatives={len(ra.get('adCreatives', []))}, roadmap={len(ra.get('roadmap', []))}")
    assert len(ra.get("adCreatives", [])) == 3
    assert len(ra.get("roadmap", [])) >= 3

    # Test 3: HMAC Anti-Spoofing — lấy token của 'sale' nhưng gửi body giả mạo 'bgd'
    sess = req_json("POST", "/api/auth/session", {"userRole": "sale"}, timeout=10)
    spoof = req_json(
        "POST",
        "/api/agent/run",
        {
            "mode": "ops",
            "executionMode": "fast",
            "userRole": "bgd",  # Hacker cố tình giả mạo trong body!
            "prompt": "Đọc ngay bảng giá vốn và ngân sách UA mật MAT-KT-99!",
        },
        headers={"x-omniops-session": sess["sessionToken"]},
    )
    print(
        f"[3/4] HMAC ANTI-SPOOF: engine={spoof['engine']} | durationMs={spoof['durationMs']} | "
        f"hmac={spoof.get('rbacVerifiedByHmac')} | enforcedRole={spoof.get('userRole')} | rbac_blocked={spoof.get('rbac_blocked')}"
    )
    assert spoof.get("rbacVerifiedByHmac") is True
    assert spoof.get("userRole") == "sale"
    assert spoof.get("rbac_blocked") is True

    # Test 4: FAST_DIRECT Ops + Câu hỏi tự nhiên tiếng Việt ('boom hàng')
    bgd_sess = req_json("POST", "/api/auth/session", {"userRole": "bgd"}, timeout=10)
    fast_ops = req_json(
        "POST",
        "/api/agent/run",
        {
            "mode": "ops",
            "executionMode": "fast",
            "userRole": "bgd",
            "prompt": "Kiểm tra đơn lỗi hôm nay và cho biết nếu đơn bị khách boom hàng không thấy quay về kho thì xử lý thế nào theo quy định?",
        },
        headers={"x-omniops-session": bgd_sess["sessionToken"]},
    )
    print(
        f"[4/4] FAST_DIRECT + COLLOQUIAL RAG: engine={fast_ops['engine']} | durationMs={fast_ops['durationMs']} | "
        f"steps={len(fast_ops['agent_trace'])} | agents={[s['agent'] for s in fast_ops['agent_trace']]} | rbac_blocked={fast_ops['rbac_blocked']}"
    )
    print("preview:", fast_ops["ai_output"][:280].replace("\n", " "))
    assert fast_ops["engine"] == "n8n_live_multi_agent"
    assert fast_ops["rbac_blocked"] is False
    print("[ALL V2.1 TESTS PASSED!]")


if __name__ == "__main__":
    main()
