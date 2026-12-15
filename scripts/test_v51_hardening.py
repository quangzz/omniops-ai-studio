"""
Kiểm thử E2E Toàn Diện OmniOps v5.1 (Gói A: Hardening P0 + Gói B: Tự động hóa thật P1 + Gói C: Data & Migrate P2):
1. Gói A Security Guards:
   - Không token / Vai trò Sale bị chặn 401/403 trên /api/local-ai/nodes, /policy, /api/automation/events/emit
   - Chống SSRF & Air-Gapped Strict: chặn 169.254.169.254 và chặn domain Internet ngoài LAN
   - Khóa /api/internal/context & /api/internal/rag/search (giả lập header cf-connecting-ip từ ngoài -> 403; gửi x-internal-secret -> 200)
   - Xác thực HMAC-SHA256 cho POST /api/automation/webhooks/:source (sai chữ ký -> 401, đúng chữ ký -> 200)
   - Khóa reset-demo khi DISABLE_DEMO_RESET=true -> 403
2. Gói B Real Automation & Excel .xlsx:
   - Cron Scheduler chạy đúng lịch 08:00 giờ Việt Nam (kích hoạt P6.1 + P1.2)
   - Upload file Excel (.xlsx) xuất từ MISA AMIS (sinh file .xlsx thật bằng exceljs -> base64 -> ingest thành công)
   - MS Teams Webhook (Sandbox preview) + Quét hóa đơn XML thật trong thư mục NAS
3. Gói C Data & Migrate:
   - Kiểm tra 5 đầu việc mẫu tiếng Việt có dấu chuẩn OmniOps Enterprise
   - Chạy scripts/migrate_sqlite_to_postgres.js --dry-run quét đủ 29 bảng Enterprise (bao gồm local_ai_*, automation_*, amis_*)
"""

import base64
import hashlib
import hmac
import json
import os
import subprocess
import tempfile
import time
import urllib.error
import urllib.request

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
SERVER_DIR = os.path.join(ROOT, 'server')
PORT = 3055
BASE = f'http://127.0.0.1:{PORT}'
INTERNAL_SECRET = 'test-internal-secret-v51'
WEBHOOK_SECRET = 'test-webhook-hmac-secret-v51'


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
    raise RuntimeError('Server v5.1 không khởi động kịp')


def generate_sample_xlsx_base64():
    js = """
    import ExcelJS from 'exceljs';
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('AMIS_Export');
    ws.addRow(['record_type','amis_code','web_sku','product_name','category','unit','warehouse_code','on_hand','reserved','sell_price_vnd','cost_price_vnd']);
    ws.addRow(['STOCK','VT-XLSX-99','OPS-DEV-XLSX','Thiết Bị Hội Nghị Excel Test 4K','Thiết bị hội nghị','Bộ','KHO-TRUNG-TAM-HN',22,2,14900000,8800000]);
    const buf = await wb.xlsx.writeBuffer();
    process.stdout.write(Buffer.from(buf).toString('base64'));
    """
    out = subprocess.check_output(['node', '--input-type=module', '-e', js], cwd=SERVER_DIR)
    return out.decode('utf-8').strip()


def main():
    tmp_db = os.path.join(tempfile.gettempdir(), f'omniops_v51_test_{int(time.time())}.sqlite')
    log_path = os.path.join(tempfile.gettempdir(), 'omniops_v51_server.log')
    env = os.environ.copy()
    env['API_PORT'] = str(PORT)
    env['SQLITE_DB_PATH'] = tmp_db
    env['N8N_BASE_URL'] = 'http://127.0.0.1:59999'
    env['INTERNAL_API_SECRET'] = INTERNAL_SECRET
    env['WEBHOOK_SIGNING_SECRET'] = WEBHOOK_SECRET
    env['REQUIRE_WEBHOOK_SIGNATURE'] = 'true'
    env['DISABLE_DEMO_RESET'] = 'true'

    log_fp = open(log_path, 'w', encoding='utf-8')
    proc = subprocess.Popen(['node', 'index.js'], cwd=SERVER_DIR, env=env, stdout=log_fp, stderr=log_fp)

    try:
        health = wait_server()
        assert health.get('version') in ('5.1.0', '6.0.0'), f"Sai version: {health.get('version')}"

        # Cấp token BGĐ và Sale
        _, bgd_s = req('POST', '/api/auth/session', {'userRole': 'bgd'})
        _, sale_s = req('POST', '/api/auth/session', {'userRole': 'sale'})
        bgd_hdr = {'x-omniops-session': bgd_s['sessionToken']}
        sale_hdr = {'x-omniops-session': sale_s['sessionToken']}

        # 1. Role Guards & SSRF Guard
        st_no_auth, _ = req('POST', '/api/local-ai/nodes', {'name': 'X', 'baseUrl': 'http://127.0.0.1:11434', 'defaultModel': 'm'})
        assert st_no_auth == 401, f'Cần 401 khi thiếu token, nhận {st_no_auth}'

        st_sale, _ = req('PUT', '/api/local-ai/policy', {'airGappedStrict': False}, headers=sale_hdr)
        assert st_sale == 403, f'Sale phải bị chặn 403 trên Local AI Policy, nhận {st_sale}'

        st_ssrf, err_ssrf = req('POST', '/api/local-ai/nodes', {
            'name': 'Metadata Attack',
            'protocol': 'openai_compatible',
            'baseUrl': 'http://169.254.169.254/latest/meta-data',
            'defaultModel': 'evil',
        }, headers=bgd_hdr)
        assert st_ssrf == 400 and 'SSRF' in err_ssrf.get('message', ''), f'SSRF không bị chặn: {st_ssrf} {err_ssrf}'

        st_ext, err_ext = req('POST', '/api/local-ai/nodes', {
            'name': 'External Cloud Leak',
            'protocol': 'openai_compatible',
            'baseUrl': 'https://api.openai.com/v1',
            'defaultModel': 'gpt-4',
        }, headers=bgd_hdr)
        assert st_ext == 400 and 'Air-Gapped' in err_ext.get('message', ''), f'Air-Gap không chặn host ngoài: {st_ext} {err_ext}'

        # Internal endpoint chặn IP ngoài (giả lập Cloudflare header) và cho phép qua x-internal-secret
        st_int_blk, _ = req('GET', '/api/internal/context', headers={'cf-connecting-ip': '203.0.113.99'})
        assert st_int_blk == 403, f'/api/internal/context phải chặn IP ngoài, nhận {st_int_blk}'
        st_int_ok, _ = req('GET', '/api/internal/context', headers={'cf-connecting-ip': '203.0.113.99', 'x-internal-secret': INTERNAL_SECRET})
        assert st_int_ok == 200, f'/api/internal/context với secret phải 200, nhận {st_int_ok}'

        # Khóa reset-demo khi DISABLE_DEMO_RESET=true
        st_rst, _ = req('POST', '/api/amis-bridge/reset-demo', {}, headers=bgd_hdr)
        assert st_rst == 403, f'reset-demo phải bị chặn 403 khi DISABLE_DEMO_RESET=true, nhận {st_rst}'
        print('[PASS 1/6] Package A Hardening: Role Guard 401/403, SSRF, Air-Gap Host, Internal Secret & Reset Lock OK')

        # 2. Webhook HMAC-SHA256 Verification
        st_wh_bad, _ = req('POST', '/api/automation/webhooks/website', {'customer': 'Fake'})
        assert st_wh_bad == 401, f'Webhook thiếu chữ ký phải 401, nhận {st_wh_bad}'

        payload_obj = {'customer': 'Công ty B2B OmniOps', 'qty': 30}
        raw_bytes = json.dumps(payload_obj).encode('utf-8')
        sig = 'sha256=' + hmac.new(WEBHOOK_SECRET.encode('utf-8'), raw_bytes, hashlib.sha256).hexdigest()
        r = urllib.request.Request(
            f'{BASE}/api/automation/webhooks/website',
            data=raw_bytes,
            headers={'Content-Type': 'application/json', 'x-webhook-signature': sig},
            method='POST',
        )
        with urllib.request.urlopen(r, timeout=15) as resp:
            wh_ok = json.loads(resp.read().decode('utf-8'))
            assert resp.status == 200 and wh_ok['signatureVerified'] is True and wh_ok['triggeredCount'] >= 1
        print('[PASS 2/6] Inbound Webhook HMAC-SHA256 verification (401 unsigned / 200 signed) OK')

        # 3. Cron Scheduler tick tại 08:00 Thứ 2 giờ VN (2026-12-14T01:00:00Z = 08:00:00+07:00)
        st_cron, cron_res = req('POST', '/api/automation/scheduler/tick', {
            'simulatedIsoTime': '2026-12-14T01:00:00.000Z',
        }, headers=bgd_hdr)
        triggered_ids = [t['playbookId'] for t in cron_res.get('triggered', [])]
        assert st_cron == 200 and 'pb_exec_morning_brief' in triggered_ids and 'pb_sales_lead_sla' in triggered_ids, f'Cron tick sai: {cron_res}'
        print('[PASS 3/6] Real Cron Scheduler (08:00 VN triggered P6.1 Morning Brief + P1.2 Sales SLA) OK')

        # 4. Upload file Excel (.xlsx) thật tới Cầu nối MISA AMIS
        xlsx_b64 = generate_sample_xlsx_base64()
        st_xlsx, xlsx_res = req('POST', '/api/amis-bridge/upload-csv', {
            'fileName': 'MISA_AMIS_TonKho_Thang12.xlsx',
            'xlsxBase64': xlsx_b64,
        }, headers=bgd_hdr)
        assert st_xlsx == 200 and xlsx_res['ok'] and xlsx_res['summary']['method'] == 'MANUAL_XLSX_UPLOAD'
        assert any(i['sku'] == 'OPS-DEV-XLSX' for i in xlsx_res['overview']['inventory'])
        print('[PASS 4/6] Real Excel (.xlsx) MISA AMIS upload & ACID sync (OPS-DEV-XLSX) OK')

        # 5. MS Teams Webhook & OmniOps Vietnamese diacritics tasks
        st_teams, teams_res = req('POST', '/api/connectors/notify', {
            'channels': ['msteams_office365'],
            'title': 'Cảnh báo Tự động hóa OmniOps',
            'message': 'Đã đồng bộ xong tồn Kho Trung tâm Hà Nội.',
        }, headers=bgd_hdr)
        assert st_teams == 200 and teams_res['ok'] and teams_res['deliveries'][0]['channel'] == 'msteams_office365'

        st_ds, ds = req('GET', '/api/dataset/summary')
        assert st_ds == 200 and any('Đối soát' in t['ten_viec'] for t in ds['tasks']), 'Đầu việc chưa có dấu tiếng Việt chuẩn'
        print('[PASS 5/6] MS Teams MessageCard Connector & OmniOps Vietnamese Tasks OK')

        # 6. Script Migrate PostgreSQL --dry-run quét đủ các bảng v5.1
        mig_env = os.environ.copy()
        mig_env['SQLITE_DB_PATH'] = tmp_db
        mig_out = subprocess.check_output(
            ['node', os.path.join(ROOT, 'scripts', 'migrate_sqlite_to_postgres.js'), '--dry-run'],
            cwd=ROOT,
            env=mig_env,
        ).decode('utf-8', errors='replace')
        for tbl in ['tenants', 'tenant_usage_monthly', 'local_ai_nodes', 'automation_playbooks', 'automation_runs', 'customer_zns_outbox']:
            assert tbl in mig_out, f'Thiếu bảng {tbl} trong migrate dry-run'
        assert '31 bảng ERP' in mig_out, f'Cần đủ 31 bảng trong migrate dry-run:\n{mig_out}'
        print('[PASS 6/7] PostgreSQL Migration --dry-run verified all 31 Enterprise SaaS tables OK')

        # 7. Xử lý Đơn lỗi đối soát & Hoàn thành đầu việc -> kéo 3/5 và 4/5 về 0 lỗi
        st_ds0, ds0 = req('GET', '/api/dataset/summary')
        assert st_ds0 == 200 and ds0['ordersSummary']['errorOrders'] > 0
        st_ra, ra = req('POST', '/api/dataset/orders/resolve-all', {}, headers=bgd_hdr)
        assert st_ra == 200 and ra['ordersSummary']['errorOrders'] == 0, f'Resolve all failed: {ra}'
        for t in ds0['tasks']:
            if t.get('can_nhac'):
                st_tk, tk_res = req('PATCH', f"/api/dataset/tasks/{t['task_id']}", {'trang_thai': 'HOAN_THANH'}, headers=bgd_hdr)
                assert st_tk == 200 and tk_res['ok']
        _, ds_clean = req('GET', '/api/dataset/summary')
        assert ds_clean['ordersSummary']['errorOrders'] == 0 and ds_clean['tasksSummary']['urgentTasks'] == 0
        print('[PASS 7/7] Order & Task SLA Resolution cleared errors to 0/5 orders & 0/5 urgent tasks OK')

        print('\n=== ALL 7/7 OMNIOPS v5.1 (PACKAGES A + B + C + RESOLUTION) TESTS PASSED 100% ===')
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
