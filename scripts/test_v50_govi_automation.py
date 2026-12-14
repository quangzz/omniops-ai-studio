"""
Kiểm thử E2E OmniOps Enterprise Automation & Local AI On-Premise v5.0:
1. /api/health trả version=5.0.0, localAi, automation (12 playbooks), connectorsCount=14
2. Local AI Hub: CRUD node LAN (Ollama/OpenAI-compatible), Probe LAN, cập nhật Air-Gapped Policy, Test Inference
3. Automation Hub: 12 Playbooks phủ 6 phòng ban, Bật/Tắt playbook, chạy Playbook từng phòng ban
4. Bảo mật RBAC MAT-KT-99 trên Playbook MẬT: vai trò Sale bị chặn, BGĐ chạy thành công
5. Event Bus & Universal Webhook Gateway: phát sự kiện `amis.stock.synced` & POST `/api/automation/webhooks/website`
6. Mở rộng 14 Connectors (bao gồm Zalo OA/ZNS, Website/CRM, Vận chuyển GHTK, Hóa đơn XML/NAS, MS Teams)
"""

import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
SERVER_DIR = os.path.join(ROOT, 'server')
PORT = 3050
BASE = f'http://127.0.0.1:{PORT}'


def req(method, path, body=None, headers=None):
    hdrs = {'Content-Type': 'application/json'}
    if headers:
        hdrs.update(headers)
    data = json.dumps(body).encode('utf-8') if body is not None else None
    r = urllib.request.Request(f'{BASE}{path}', data=data, headers=hdrs, method=method)
    try:
        with urllib.request.urlopen(r, timeout=15) as resp:
            return resp.status, json.loads(resp.read().decode('utf-8'))
    except urllib.error.HTTPError as e:
        raw = e.read().decode('utf-8', errors='replace')
        try:
            return e.code, json.loads(raw)
        except Exception:
            return e.code, {'raw': raw}


def wait_server():
    for _ in range(40):
        try:
            st, data = req('GET', '/api/health')
            if st == 200 and data.get('ok'):
                return data
        except Exception:
            pass
        time.sleep(0.3)
    raise RuntimeError('Server v5.0 không khởi động kịp trong 12s')


def main():
    tmp_db = os.path.join(tempfile.gettempdir(), f'omniops_v50_test_{int(time.time())}.sqlite')
    log_path = os.path.join(tempfile.gettempdir(), 'omniops_v50_server.log')
    env = os.environ.copy()
    env['API_PORT'] = str(PORT)
    env['SQLITE_DB_PATH'] = tmp_db
    env['N8N_BASE_URL'] = 'http://127.0.0.1:59999'

    log_fp = open(log_path, 'w', encoding='utf-8')
    proc = subprocess.Popen(['node', 'index.js'], cwd=SERVER_DIR, env=env, stdout=log_fp, stderr=log_fp)

    try:
        # 1. Health v5.0 / v5.1
        health = wait_server()
        assert health.get('version') in ('5.0.0', '5.1.0'), f"Sai version: {health.get('version')}"
        assert health.get('connectorsCount') == 14, f"Cần 14 connectors, nhận: {health.get('connectorsCount')}"
        assert health.get('automation', {}).get('totalPlaybooks') == 12, 'Thiếu 12 Playbooks'
        assert health.get('localAi', {}).get('totalNodes') >= 2, 'Thiếu node Local AI mặc định'
        print('[PASS 1/6] /api/health v5.1.0 | 14 Connectors | 12 Playbooks | Local AI Router ready')

        st, bgd_sess = req('POST', '/api/auth/session', {'userRole': 'bgd'})
        bgd_hdr = {'x-omniops-session': bgd_sess['sessionToken']}

        # 2. Local AI Hub CRUD + Policy + Test Inference
        st, ov = req('GET', '/api/local-ai/overview')
        assert st == 200 and ov['policy']['airGappedStrict'] is True
        st, added = req('POST', '/api/local-ai/nodes', {
            'nodeId': 'govi-test-node',
            'name': 'GPU Test Office Govi',
            'protocol': 'openai_compatible',
            'baseUrl': 'http://127.0.0.1:59998/v1',
            'tier': 'fast',
            'defaultModel': 'qwen2.5:14b-instruct',
            'embeddingModel': 'bge-m3',
        }, headers=bgd_hdr)
        assert st == 200 and added['node']['nodeId'] == 'govi-test-node'
        st, probed = req('POST', '/api/local-ai/nodes/govi-test-node/probe', {}, headers=bgd_hdr)
        assert st == 200 and probed['node']['lastStatus'] == 'OFFLINE'
        st, pol = req('PUT', '/api/local-ai/policy', {'maxConcurrency': 4, 'airGappedStrict': True}, headers=bgd_hdr)
        assert st == 200 and pol['policy']['maxConcurrency'] == 4
        st, test_inf = req('POST', '/api/local-ai/test', {'nodeId': 'govi-test-node', 'prompt': 'Xin chào Govi'}, headers=bgd_hdr)
        assert st == 200 and test_inf['ok'] and test_inf['blockedCloudByAirGap'] is True
        st, deleted = req('DELETE', '/api/local-ai/nodes/govi-test-node', headers=bgd_hdr)
        assert st == 200 and deleted['deletedId'] == 'govi-test-node'
        print('[PASS 2/6] Local AI Hub: CRUD + Probe LAN + Policy Air-Gapped + Test Fallback OK')

        # 3. Automation Hub: 6 phòng ban & chạy Playbook thật
        st, auto_ov = req('GET', '/api/automation/overview')
        assert st == 200 and len(auto_ov['departments']) == 6 and len(auto_ov['playbooks']) == 12
        st, run_sales = req('POST', '/api/automation/playbooks/pb_sales_b2b_quote/run', {'userRole': 'sale'})
        assert st == 200 and run_sales['ok'] and run_sales['status'] == 'SUCCESS'
        st, toggled = req('PUT', '/api/automation/playbooks/pb_hr_sop_rag', {'enabled': False}, headers=bgd_hdr)
        assert st == 200 and toggled['playbook']['enabled'] is False
        req('PUT', '/api/automation/playbooks/pb_hr_sop_rag', {'enabled': True}, headers=bgd_hdr)
        print('[PASS 3/6] Automation Hub: 6 departments, 12 playbooks, toggle & manual run OK')

        # 4. RBAC Air-Gap trên Playbook tài chính mật MAT-KT-99
        st, sale_sess = req('POST', '/api/auth/session', {'userRole': 'sale'})
        sale_hdr = {'x-omniops-session': sale_sess['sessionToken']}
        st, blocked = req('POST', '/api/automation/playbooks/pb_fin_3way_reconcile/run', {}, headers=sale_hdr)
        assert st == 200 and blocked['status'] == 'RBAC_BLOCKED' and blocked['ok'] is False

        st, bgd_sess = req('POST', '/api/auth/session', {'userRole': 'bgd'})
        bgd_hdr = {'x-omniops-session': bgd_sess['sessionToken']}
        st, allowed = req('POST', '/api/automation/playbooks/pb_exec_morning_brief/run', {}, headers=bgd_hdr)
        assert st == 200 and allowed['status'] == 'SUCCESS' and allowed['ok'] is True
        print('[PASS 4/6] RBAC MAT-KT-99 enforced on secret playbooks (Sale blocked, BGĐ allowed)')

        # 5. Event Bus & Universal Webhook Gateway
        st, ev = req('POST', '/api/automation/events/emit', {'eventTopic': 'amis.stock.synced'}, headers=bgd_hdr)
        assert st == 200 and ev['matchedPlaybooks'] == 2 and len(ev['triggeredRuns']) == 2
        st, wh = req('POST', '/api/automation/webhooks/website', {'customer': 'Công ty B2B Test', 'qty': 25})
        assert st == 200 and wh['mappedTopic'] == 'quote.requested' and wh['triggeredCount'] >= 1
        print('[PASS 5/6] Event Bus (2 playbooks triggered) & Inbound Webhook Gateway OK')

        # 6. 14 Enterprise Connectors Sync
        st, conns = req('GET', '/api/connectors')
        ids = {c['connectorId'] for c in conns['connectors']}
        for required_id in ['zalo_oa_zns', 'website_crm_webhook', 'shipping_logistics', 'einvoice_xml_nas', 'msteams_office365']:
            assert required_id in ids, f'Thiếu connector mới: {required_id}'
        st, sync_res = req('POST', '/api/connectors/website_crm_webhook/sync', {'forceSandbox': True})
        assert st == 200 and sync_res['ok'] and sync_res['itemsFetched'] > 0
        print('[PASS 6/6] 14 Enterprise Connectors (Zalo/Website-CRM/GHTK/XML-NAS/Teams) sync OK')

        print('\n=== ALL 6/6 OMNIOPS v5.0 ENTERPRISE TESTS PASSED ===')
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except Exception:
            proc.kill()
        log_fp.close()
        for suffix in ['', '-wal', '-shm']:
            p = tmp_db + suffix
            if os.path.exists(p):
                try:
                    os.remove(p)
                except Exception:
                    pass


if __name__ == '__main__':
    main()
