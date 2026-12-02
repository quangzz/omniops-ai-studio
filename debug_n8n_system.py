"""
Công cụ kiểm tra chẩn đoán toàn bộ hệ thống n8n-lab (SQLite workflows, executions, lỗi chi tiết).
TUYỆT ĐỐI không in thông tin nhạy cảm (API keys / credentials).
"""
import glob
import json
import os
import sqlite3
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

ROOT = r"C:\Users\Admin\.gemini\antigravity\scratch\n8n-lab\.n8n_local"
dbs = []
for r, ds, fs in os.walk(ROOT):
    for fn in fs:
        if fn.endswith(".sqlite"):
            dbs.append(os.path.join(r, fn))
print("[DEBUG][n8n-system] SQLite DBs:", dbs)

if not dbs:
    print("[DEBUG][n8n-system] Không tìm thấy database.sqlite!")
    sys.exit(1)

conn = sqlite3.connect("file:" + dbs[0] + "?mode=ro", uri=True)
cur = conn.cursor()

print("\n[DEBUG][n8n-system] === DANH SÁCH WORKFLOW ===")
for wf_id, name, active, nodes_json, settings_json in cur.execute(
    "SELECT id, name, active, nodes, settings FROM workflow_entity"
):
    nodes = json.loads(nodes_json)
    print(f"WF {wf_id} | {name} | active={active} | nodes={len(nodes)} | settings={settings_json}")
    for n in nodes:
        ntype = n.get("type", "")
        if any(k in ntype.lower() for k in ["gemini", "agent", "toolcode", "chat"]):
            p = n.get("parameters", {})
            creds = list((n.get("credentials") or {}).keys())
            print(
                f"  - NODE {n['name']} | type={ntype} v{n.get('typeVersion')} | "
                f"retryOnFail={n.get('retryOnFail')} maxTries={n.get('maxTries')} wait={n.get('waitBetweenTries')} | "
                f"model={p.get('modelName')} | fallback={p.get('needsFallback')} | creds={creds}"
            )

print("\n[DEBUG][n8n-system] === 10 LƯỢT CHẠY GẦN NHẤT ===")
exec_rows = list(
    cur.execute(
        "SELECT id, workflowId, status, mode, startedAt, stoppedAt FROM execution_entity ORDER BY id DESC LIMIT 10"
    )
)
for row in exec_rows:
    print(" ", row)

print("\n[DEBUG][n8n-system] === CHI TIẾT LỖI CỦA 3 LƯỢT CHẠY MỚI NHẤT ===")
for row in exec_rows[:3]:
    eid = row[0]
    data_row = cur.execute(
        "SELECT data FROM execution_data WHERE executionId = ?", (eid,)
    ).fetchone()
    if not data_row:
        continue
    raw = data_row[0]
    # Tìm các chuỗi error message / model / status code mà không dump credential
    import re
    msgs = re.findall(r"(?:Error fetching from|\[4\d\d[^\]]*\]|\[5\d\d[^\]]*\]|Service unavailable[^\"]{0,120}|models/gemini-[a-zA-Z0-9\.-]+)", raw)
    unique_msgs = list(dict.fromkeys(msgs))
    print(f"  Exec #{eid} ({row[2]}): {unique_msgs[:12]}")

conn.close()
