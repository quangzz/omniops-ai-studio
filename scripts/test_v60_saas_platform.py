"""
Kiểm thử E2E Toàn diện OmniOps SaaS Enterprise v6.0 (4 Gói):
1. Gói 1 (Multi-Tenant & Onboarding 3 bước):
   - /api/health trả version=6.0.0 và thông số SaaS Multi-Tenant
   - SuperAdmin onboard doanh nghiệp mới (tạo Tenant + Admin riêng + tự sinh Playbook ngành mẫu)
   - Admin thường bị chặn 403 trên Cổng SuperAdmin SaaS
   - Cô lập chéo Tenant: Admin của Tenant mới chỉ thấy user thuộc Tenant mình & bị chặn 403 khi đụng user Tenant khác
2. Gói 2 (Gói Cước, Quota & Feature Flags):
   - Cưỡng chế 402 QUOTA_EXCEEDED khi vượt maxCustomPlaybooks hoặc maxPlaybookRunsPerMonth
   - Cưỡng chế 403 FEATURE_LOCKED khi tắt Feature Flag custom_playbooks
   - Nâng gói sang Enterprise & mở lại quyền hoạt động bình thường
3. Gói 3 (Trình tạo Playbook Tự động hóa No-Code):
   - Tạo Custom Playbook với Condition min_amount_vnd & Prompt chứa biến động {{tenant_name}}, {{low_stock_count}}, {{revenue_vnd}}
   - Chạy dưới ngưỡng -> SKIPPED_CONDITION; chạy đạt ngưỡng -> SUCCESS & nội suy đúng số liệu ERP
   - Chặn xóa Playbook hệ thống lõi (400), xóa thành công Playbook tự tạo (200)
4. Gói 4 (Hạ tầng Thương mại):
   - Xác minh bộ file Docker Compose (https + named-tunnel + healthcheck), Caddyfile, scripts deploy & migrate 31 bảng
"""

import json
import os
import subprocess
import tempfile
import time
import urllib.error
import urllib.request

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
SERVER_DIR = os.path.join(ROOT, 'server')
PORT = 3060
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
            st, d = req('GET', '/api/health')
            if st == 200 and d.get('ok'):
                return d
        except Exception:
            pass
        time.sleep(0.3)
    raise RuntimeError('Server v6.0 không khởi động kịp')


def login(email, password):
    st, d = req('POST', '/api/auth/login', {'email': email, 'password': password})
    assert st == 200 and d.get('ok'), f'Login failed for {email}: {st} {d}'
    return {'Authorization': f"Bearer {d['token']}"}, d['user']


def main():
    tmp_db = os.path.join(tempfile.gettempdir(), f'omniops_v60_saas_{int(time.time())}.sqlite')
    log_path = os.path.join(tempfile.gettempdir(), 'omniops_v60_server.log')
    env = os.environ.copy()
    env['API_PORT'] = str(PORT)
    env['SQLITE_DB_PATH'] = tmp_db
    env['N8N_BASE_URL'] = 'http://127.0.0.1:59999'

    log_fp = open(log_path, 'w', encoding='utf-8')
    proc = subprocess.Popen(['node', 'index.js'], cwd=SERVER_DIR, env=env, stdout=log_fp, stderr=log_fp)

    try:
        health = wait_server()
        assert health.get('version') == '6.0.0', f"Expected 6.0.0, got {health.get('version')}"
        assert health.get('saas', {}).get('totalTenants', 0) >= 2, f'Thiếu tenant mặc định: {health}'

        super_hdr, _ = login('superadmin@omniops.vn', 'SuperAdmin@2026')
        admin_hdr, _ = login('admin@omniops.vn', 'Admin@2026')

        # 1. Gói 1: Cổng SuperAdmin chặn Admin thường 403 & Onboarding doanh nghiệp mới 3 bước
        st_blk, _ = req('GET', '/api/saas/control-plane', headers=admin_hdr)
        assert st_blk == 403, f'Admin thường phải bị chặn 403 trên SaaS Control Plane, nhận {st_blk}'

        st_onb, onb = req('POST', '/api/saas/tenants/onboard', {
            'name': 'Công ty TNHH An Thịnh Retail',
            'slug': 'an-thinh-retail',
            'industry': 'retail_ecom',
            'planId': 'starter',
            'brandColor': '#0d9488',
            'customDomain': 'erp.anthinh.vn',
            'adminEmail': 'admin@anthinh.vn',
            'adminName': 'Giám đốc An Thịnh',
            'adminPassword': 'AnThinh@2026',
        }, headers=super_hdr)
        assert st_onb == 201 and onb['ok'], f'Onboarding thất bại: {st_onb} {onb}'
        new_tid = onb['tenant']['id']
        assert onb['seededPlaybooksCount'] == 1 and onb['createdAdmin']['email'] == 'admin@anthinh.vn'

        # Cô lập chéo Tenant: Admin của An Thịnh chỉ thấy user thuộc An Thịnh & bị chặn sửa user HQ
        at_hdr, at_user = login('admin@anthinh.vn', 'AnThinh@2026')
        assert at_user['tenantId'] == new_tid
        st_u, at_users = req('GET', '/api/admin/users', headers=at_hdr)
        assert st_u == 200 and all(u['tenantId'] == new_tid for u in at_users['users']), f'Rò rỉ user chéo tenant: {at_users}'
        st_cross, _ = req('PUT', '/api/admin/users/usr_omni_sale_b2b', {'role': 'kho'}, headers=at_hdr)
        assert st_cross == 403, f'Admin tenant khác sửa user HQ phải bị chặn 403, nhận {st_cross}'
        print('[PASS 1/5] Package 1 Multi-Tenant Onboarding (3-step + auto Admin + industry playbook + tenant isolation) OK')

        # 2. Gói 2: Cưỡng chế Quota (402) & Feature Flag (403)
        st_q, _ = req('PUT', f'/api/saas/tenants/{new_tid}', {
            'quotaOverrides': {'maxCustomPlaybooks': 1, 'maxPlaybookRunsPerMonth': 1},
        }, headers=super_hdr)
        assert st_q == 200

        # Đã có sẵn 1 playbook mẫu ngành -> tạo cái thứ 2 phải bị chặn 402 QUOTA_EXCEEDED
        st_q_blk, q_err = req('POST', '/api/automation/playbooks', {
            'name': 'Luồng vượt hạn mức Starter',
            'department': 'sales',
            'triggerType': 'MANUAL',
            'channels': ['web_workspace'],
            'condition': {'type': 'always'},
            'promptTemplate': 'Test quota {{tenant_name}}',
        }, headers=at_hdr)
        assert st_q_blk == 402, f'Vượt maxCustomPlaybooks phải trả 402, nhận {st_q_blk} {q_err}'

        # Tắt Feature Flag custom_playbooks -> bị chặn 403 FEATURE_LOCKED
        req('PUT', f'/api/saas/tenants/{new_tid}', {
            'featureOverrides': {'custom_playbooks': False},
            'quotaOverrides': {'maxCustomPlaybooks': 10, 'maxPlaybookRunsPerMonth': 1},
        }, headers=super_hdr)
        st_f_blk, f_err = req('POST', '/api/automation/playbooks', {
            'name': 'Luồng bị khóa Feature Flag',
            'department': 'sales',
            'triggerType': 'MANUAL',
            'channels': ['web_workspace'],
            'condition': {'type': 'always'},
            'promptTemplate': 'Test feature lock',
        }, headers=at_hdr)
        assert st_f_blk == 403, f'Tắt Feature Flag phải trả 403, nhận {st_f_blk} {f_err}'

        # Chạy Playbook lần 1 (OK) -> chạy lần 2 bị chặn 402 QUOTA_EXCEEDED
        st_r1, _ = req('POST', '/api/automation/playbooks/pb_sales_b2b_quote/run', {}, headers=at_hdr)
        assert st_r1 == 200
        st_r2, _ = req('POST', '/api/automation/playbooks/pb_sales_b2b_quote/run', {}, headers=at_hdr)
        assert st_r2 == 402, f'Vượt maxPlaybookRunsPerMonth phải trả 402, nhận {st_r2}'
        print('[PASS 2/5] Package 2 SaaS Plans, Quota Enforcement (402) & Feature Flag Lock (403) OK')

        # 3. Gói 3: Nâng cấp Tenant lên Enterprise -> Tạo & Chạy Playbook No-Code với Condition + {{variables}}
        st_up, _ = req('PUT', f'/api/saas/tenants/{new_tid}', {
            'planId': 'enterprise',
            'featureOverrides': {'custom_playbooks': True},
            'quotaOverrides': {'maxCustomPlaybooks': 100, 'maxPlaybookRunsPerMonth': 50000},
        }, headers=super_hdr)
        assert st_up == 200

        st_mk, created_pb = req('POST', '/api/automation/playbooks', {
            'name': 'Cảnh báo Đơn hàng Lớn No-Code',
            'department': 'sales',
            'triggerType': 'EVENT',
            'eventTopic': 'quote.requested',
            'securityLevel': 'INTERNAL',
            'channels': ['web_workspace', 'lark_webhook'],
            'condition': {'type': 'min_amount_vnd', 'thresholdVnd': 500000000},
            'promptTemplate': 'Xin chào {{tenant_name}}! Sắp hết {{low_stock_count}} SKU · Doanh thu {{revenue_vnd}}.',
        }, headers=at_hdr)
        assert st_mk == 201 and created_pb['playbook']['isCustom'] is True
        pb_id = created_pb['playbook']['id']

        # Chạy với amountVnd < 500M -> SKIPPED_CONDITION
        st_skip, run_skip = req('POST', f'/api/automation/playbooks/{pb_id}/run', {'context': {'amountVnd': 2000000}}, headers=at_hdr)
        assert st_skip == 200 and run_skip['status'] == 'SKIPPED_CONDITION', f'Phải SKIPPED_CONDITION, nhận {run_skip}'

        # Chạy với amountVnd >= 500M -> SUCCESS & nội suy đúng {{tenant_name}}
        st_ok, run_ok = req('POST', f'/api/automation/playbooks/{pb_id}/run', {'context': {'amountVnd': 750000000}}, headers=at_hdr)
        assert st_ok == 200 and run_ok['status'] == 'SUCCESS' and 'An Thịnh Retail' in run_ok['summary'], f'Sai kết quả No-Code: {run_ok}'

        # Chặn xóa Playbook hệ thống lõi (400), xóa thành công Playbook tự tạo (200)
        st_del_sys, _ = req('DELETE', '/api/automation/playbooks/pb_sales_b2b_quote', headers=at_hdr)
        assert st_del_sys == 400
        st_del_custom, _ = req('DELETE', f'/api/automation/playbooks/{pb_id}', headers=at_hdr)
        assert st_del_custom == 200
        print('[PASS 3/5] Package 3 No-Code Playbook Builder (Condition Skip/Pass + {{vars}} + System Guard) OK')

        # 4. SuperAdmin dọn xóa Tenant thử nghiệm & kiểm tra chặn xóa Tenant gốc HQ
        st_del_hq, _ = req('DELETE', '/api/saas/tenants/tenant_omniops_hq', headers=super_hdr)
        assert st_del_hq == 400
        st_del_t, _ = req('DELETE', f'/api/saas/tenants/{new_tid}', headers=super_hdr)
        assert st_del_t == 200
        print('[PASS 4/5] SuperAdmin SaaS Tenant lifecycle & root HQ protection OK')

        # 5. Gói 4: Kiểm tra bộ file hạ tầng thương mại & Migrate 31 bảng PostgreSQL
        for rel in [
            'docker-compose.yml',
            'deploy/Caddyfile',
            'deploy/deploy-production.sh',
            'scripts/deploy-production.ps1',
            '.env.production.example',
            'docs/SAAS_PRODUCTION_DEPLOY_GUIDE.md',
        ]:
            assert os.path.exists(os.path.join(ROOT, rel)), f'Thiếu file hạ tầng Gói 4: {rel}'
        with open(os.path.join(ROOT, 'docker-compose.yml'), 'r', encoding='utf-8') as f:
            dc = f.read()
        assert 'profiles: ["https"]' in dc and 'profiles: ["named-tunnel"]' in dc and 'healthcheck:' in dc
        mig_env = os.environ.copy()
        mig_env['SQLITE_DB_PATH'] = tmp_db
        mig_out = subprocess.check_output(
            ['node', os.path.join(ROOT, 'scripts', 'migrate_sqlite_to_postgres.js'), '--dry-run'],
            cwd=ROOT,
            env=mig_env,
        ).decode('utf-8', errors='replace')
        assert '31 bảng ERP' in mig_out and 'tenants' in mig_out and 'tenant_usage_monthly' in mig_out
        print('[PASS 5/5] Package 4 Commercial Infra (Docker Compose HTTPS + Named Tunnel + 31-table PG migrate) OK')

        print('\n=== ALL 5/5 OMNIOPS SAAS v6.0 (ALL 4 PACKAGES) TESTS PASSED 100% ===')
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
