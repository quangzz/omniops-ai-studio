"""
Đọc chi tiết timeline từng bước thực thi của Exec #4 và #2 (không in credential/key).
"""
import json
import sqlite3
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

db_path = r"C:\Users\Admin\.gemini\antigravity\scratch\n8n-lab\.n8n_local\.n8n\database.sqlite"
conn = sqlite3.connect("file:" + db_path + "?mode=ro", uri=True)
cur = conn.cursor()

for eid in [4, 2, 3, 1]:
    row = cur.execute("SELECT data FROM execution_data WHERE executionId = ?", (eid,)).fetchone()
    if not row:
        continue
    arr = json.loads(row[0])
    # n8n lưu execution_data dạng flatted JSON array
    print(f"\n[DEBUG][exec-trace] === EXEC #{eid} (flatted len={len(arr)}) ===")
    # Tìm các node names xuất hiện trong flatted array và các lỗi / kết quả tool
    for idx, val in enumerate(arr):
        if isinstance(val, str):
            low = val.lower()
            if any(k in low for k in [
                "manager_agent", "data_ops_agent", "rag_policy_agent", "reporter_critic_agent",
                "doi_soat_don_hang", "kiem_tra_tien_do", "tra_cuu_quy_dinh",
                "503", "404", "429", "400", "401", "error", "sp261130002", "qt-kho-01"
            ]):
                if "google_api_key" in low or "aizasy" in low:
                    continue
                preview = val.replace("\n", " ")[:180]
                print(f"  [{idx}] {preview}")

conn.close()
