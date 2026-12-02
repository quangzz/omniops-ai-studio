"""
Kiểm thử toàn diện 3 kịch bản LIVE trên Backend <-> n8n Multi-Agent:
1. Ops Full Mode (Đối soát đơn hàng + đầu việc 5 phòng + SOP)
2. Growth Insight Mode (18 App Reviews + Product Roadmap + 3 Kịch bản TikTok Ads chuẩn Brand Safety)
3. Gửi Email đính kèm CSV thật (.eml package verification)
"""

import json
import urllib.request

BASE = "http://127.0.0.1:3001"


def call_api(method, path, payload=None, timeout=90):
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(
        f"{BASE}{path}",
        data=data,
        headers={"Content-Type": "application/json"},
        method=method,
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def main():
    print("=== [1/3] LIVE OPS MULTI-AGENT RUN ===")
    ops = call_api(
        "POST",
        "/api/agent/run",
        {
            "mode": "ops",
            "userRole": "bgd",
            "prompt": "Kiểm tra toàn bộ đơn hàng lỗi và đầu việc quá hạn 5 phòng ban, đối chiếu quy định QT-KHO-01 và QT-KT-02 rồi lập báo cáo Ban Giám đốc.",
        },
    )
    print(f"engine={ops['engine']} | jobId={ops['jobId']} | durationMs={ops['durationMs']} | steps={len(ops['agent_trace'])}")
    print("agents called:", [s["agent"] for s in ops["agent_trace"]])
    print("output preview:", ops["ai_output"][:220].replace("\n", " "))

    print("\n=== [2/3] LIVE GROWTH & ADS AI MULTI-AGENT RUN ===")
    growth = call_api(
        "POST",
        "/api/agent/run",
        {
            "mode": "growth",
            "userRole": "product_growth",
            "prompt": "Phân tích toàn bộ 18 App Reviews để rút Top Pain Points (P0/P1/P2), đề xuất cải tiến sản phẩm và viết 3 kịch bản quảng cáo TikTok tuân thủ Brand Safety ADS-SAFE-01.",
        },
    )
    print(f"engine={growth['engine']} | jobId={growth['jobId']} | durationMs={growth['durationMs']} | steps={len(growth['agent_trace'])}")
    print("agents called:", [s["agent"] for s in growth["agent_trace"]])
    print("output preview:", growth["ai_output"][:220].replace("\n", " "))

    print("\n=== [3/3] TEST EMAIL CSV DISPATCH ===")
    mail = call_api(
        "POST",
        "/api/email/send",
        {
            "toEmail": "quangsicmedia@gmail.com",
            "subject": "[Test E2E] Báo cáo Growth Insight OmniOps AI Studio",
            "note": "Gửi kèm file CSV kiểm thử tự động.",
            "jobId": growth["jobId"],
            "mode": "growth",
        },
    )
    print(f"ok={mail['ok']} | mode={mail['deliveryMode']} | attachment={mail['attachmentName']} ({mail['attachmentBytes']} bytes)")
    print("emlDownloadUrl:", mail.get("emlDownloadUrl"))

    print("\n=== ANALYTICS SUMMARY ===")
    ana = call_api("GET", "/api/analytics", timeout=10)
    print(json.dumps(ana["kpis"], ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
