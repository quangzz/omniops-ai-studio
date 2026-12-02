"""Chờ tối đa 40s để Watchdog khởi động đủ 3 dịch vụ (n8n, Express, Cloudflare Tunnel) và đồng bộ GitHub Gist, sau đó kiểm chứng thông tuyến."""

import json
import time
import urllib.request
from pathlib import Path

GIST_URL = "https://api.github.com/gists/8e01bc0a78127c53023fab33bbd86528"
TUNNEL_FILE = Path(r"C:\Users\Admin\.gemini\antigravity\scratch\n8n-lab\backend-service\current-tunnel-url.txt")


def get_json(url, timeout=6):
    req = urllib.request.Request(url, headers={"User-Agent": "OmniOps-Verifier"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def main():
    for attempt in range(1, 21):
        try:
            gist = get_json(f"{GIST_URL}?_t={int(time.time())}", timeout=6)
            content = json.loads(gist["files"]["omniops-tunnel.json"]["content"])
            live_url = content.get("apiBaseUrl", "").strip()
            local_url = TUNNEL_FILE.read_text(encoding="utf-8").strip() if TUNNEL_FILE.exists() else ""

            if live_url and live_url == local_url:
                health = get_json(f"{live_url}/api/health", timeout=6)
                if health.get("ok") and health.get("n8n", {}).get("online"):
                    print(f"[PASS attempt={attempt}] ZERO-TOUCH SYNC VERIFIED!")
                    print("  Live Gist Tunnel URL:", live_url)
                    print("  Updated At          :", content.get("updatedAt"))
                    print("  Backend & n8n Health:", json.dumps(health, ensure_ascii=False))
                    return
        except Exception as e:
            if attempt % 5 == 0:
                print(f"[WAIT attempt={attempt}] {e}")
        time.sleep(2)
    raise RuntimeError("Watchdog services or Gist sync did not finish within 40s")


if __name__ == "__main__":
    main()
