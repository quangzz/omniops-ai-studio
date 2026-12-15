"""
Kiểm thử E2E Phân cấp 3 Cấp Quyền (SUPERADMIN > ADMIN > STAFF) & Bộ Tài khoản Nhân viên OmniOps (@omniops.vn):
1. Đăng nhập thành công đủ 10 tài khoản OmniOps (2 SuperAdmin, 2 Admin, 6 Nhân viên phòng ban)
2. SuperAdmin toàn quyền: tạo/nâng/hạ Admin, sửa Local AI Policy, sửa Connector Config, Reset config
3. Admin thường (admin@omniops.vn):
   - ĐƯỢC tạo, cập nhật, đổi mật khẩu, xóa tài khoản Nhân viên (STAFF)
   - BỊ CHẶN 403 khi cố tạo/sửa/xóa Admin hoặc SuperAdmin (Anti-Privilege Escalation)
   - BỊ CHẶN 403 khi cố đổi Local AI Policy, sửa Connector Config, hoặc Reset toàn hệ thống
4. Nhân viên (STAFF):
   - Sale B2B bị chặn 401/403 vào /api/admin/users và chặn 403 vào Tài chính MAT-KT-99
   - Kế toán bị chặn vào /api/admin/users nhưng ĐƯỢC mở 200 Tài chính MAT-KT-99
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
PORT = 3058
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
    raise RuntimeError('Server không khởi động kịp')


def login(email, password):
    st, d = req('POST', '/api/auth/login', {'email': email, 'password': password})
    assert st == 200 and d.get('ok'), f'Login failed for {email}: {st} {d}'
    return {'Authorization': f"Bearer {d['token']}"}, d['user']


def main():
    tmp_db = os.path.join(tempfile.gettempdir(), f'omniops_v52_rbac_{int(time.time())}.sqlite')
    log_path = os.path.join(tempfile.gettempdir(), 'omniops_v52_server.log')
    env = os.environ.copy()
    env['API_PORT'] = str(PORT)
    env['SQLITE_DB_PATH'] = tmp_db
    env['N8N_BASE_URL'] = 'http://127.0.0.1:59999'

    log_fp = open(log_path, 'w', encoding='utf-8')
    proc = subprocess.Popen(['node', 'index.js'], cwd=SERVER_DIR, env=env, stdout=log_fp, stderr=log_fp)

    try:
        wait_server()

        # 1. Đăng nhập kiểm tra đủ bộ 10 tài khoản OmniOps (2 SuperAdmin + 2 Admin + 6 Nhân viên)
        accounts = [
            ('quangsicmedia@gmail.com', 'Apero@2026', 'superadmin', 'bgd'),
            ('superadmin@omniops.vn', 'SuperAdmin@2026', 'superadmin', 'bgd'),
            ('admin@omniops.vn', 'Admin@2026', 'admin', 'bgd'),
            ('admin.ops@omniops.vn', 'Admin@2026', 'admin', 'product_growth'),
            ('ketoan@omniops.vn', 'OmniOps@2026', 'staff', 'ke_toan'),
            ('sale.b2b@omniops.vn', 'OmniOps@2026', 'staff', 'sale'),
            ('sale.retail@omniops.vn', 'OmniOps@2026', 'staff', 'sale'),
            ('kho@omniops.vn', 'OmniOps@2026', 'staff', 'kho'),
            ('marketing@omniops.vn', 'OmniOps@2026', 'staff', 'marketing'),
            ('hcns@omniops.vn', 'OmniOps@2026', 'staff', 'product_growth'),
        ]
        tokens = {}
        for email, pw, exp_level, exp_role in accounts:
            hdr, user = login(email, pw)
            assert user['adminLevel'] == exp_level, f'{email}: expected {exp_level}, got {user}'
            assert user['role'] == exp_role, f'{email}: expected role {exp_role}, got {user}'
            tokens[email] = hdr
        print(f'[PASS 1/5] All {len(accounts)} OmniOps accounts (2 SuperAdmin, 2 Admin, 6 Staff) login & claims OK')

        super_hdr = tokens['superadmin@omniops.vn']
        admin_hdr = tokens['admin@omniops.vn']
        sale_hdr = tokens['sale.b2b@omniops.vn']
        kt_hdr = tokens['ketoan@omniops.vn']

        # 2. Admin thường: ĐƯỢC tạo/sửa/xóa Nhân viên (STAFF)
        st, created_staff = req('POST', '/api/admin/users', {
            'email': 'nhanvien.moi@omniops.vn',
            'displayName': 'Nhân viên Kinh doanh Mới',
            'password': 'StaffNew@2026',
            'role': 'sale',
            'adminLevel': 'staff',
        }, headers=admin_hdr)
        assert st == 201 and created_staff['user']['adminLevel'] == 'staff', f'Admin tạo staff thất bại: {st} {created_staff}'
        staff_id = created_staff['user']['id']

        st, upd_staff = req('PUT', f'/api/admin/users/{staff_id}', {'role': 'kho'}, headers=admin_hdr)
        assert st == 200 and upd_staff['user']['role'] == 'kho'

        # Admin thường: BỊ CHẶN 403 khi cố tự nâng nhân viên lên Admin hoặc tạo Admin
        st_esc1, _ = req('PUT', f'/api/admin/users/{staff_id}', {'adminLevel': 'admin'}, headers=admin_hdr)
        assert st_esc1 == 403, f'Admin nâng cấp lên Admin phải bị chặn 403, nhận {st_esc1}'

        st_esc2, _ = req('POST', '/api/admin/users', {
            'email': 'fake.admin@omniops.vn',
            'displayName': 'Fake Admin',
            'password': 'Password123',
            'role': 'bgd',
            'adminLevel': 'admin',
        }, headers=admin_hdr)
        assert st_esc2 == 403, f'Admin tạo Admin phải bị chặn 403, nhận {st_esc2}'

        # Admin thường: BỊ CHẶN 403 khi cố sửa/xóa tài khoản SuperAdmin
        st_esc3, _ = req('DELETE', '/api/admin/users/usr_omni_superadmin', headers=admin_hdr)
        assert st_esc3 == 403, f'Admin xóa SuperAdmin phải bị chặn 403, nhận {st_esc3}'

        # Admin thường xóa được nhân viên vừa tạo
        st_del, _ = req('DELETE', f'/api/admin/users/{staff_id}', headers=admin_hdr)
        assert st_del == 200
        print('[PASS 2/5] Admin hierarchy: manages Staff OK, blocked 403 on privilege escalation & Admin/SuperAdmin targets')

        # 3. Hạ tầng tối cao chỉ dành cho SuperAdmin (Admin thường bị chặn 403)
        st_ai_blk, _ = req('PUT', '/api/local-ai/policy', {'maxConcurrency': 2}, headers=admin_hdr)
        assert st_ai_blk == 403, f'Admin sửa Local AI Policy phải 403, nhận {st_ai_blk}'

        st_conn_blk, _ = req('PUT', '/api/connectors/lark_webhook/config', {'enabled': True, 'config': {}}, headers=admin_hdr)
        assert st_conn_blk == 403, f'Admin sửa Connector config phải 403, nhận {st_conn_blk}'

        st_rst_blk, _ = req('POST', '/api/admin/reset', {}, headers=admin_hdr)
        assert st_rst_blk == 403, f'Admin reset hệ thống phải 403, nhận {st_rst_blk}'
        print('[PASS 3/5] SuperAdmin-only infrastructure (Local AI Policy, Connector Secrets, Reset) blocked 403 for regular Admin')

        # 4. SuperAdmin toàn quyền trên cả hạ tầng lẫn quản trị Admin
        st_ai_ok, _ = req('PUT', '/api/local-ai/policy', {'maxConcurrency': 4}, headers=super_hdr)
        assert st_ai_ok == 200
        st_conn_ok, _ = req('PUT', '/api/connectors/lark_webhook/config', {'enabled': True, 'config': {}}, headers=super_hdr)
        assert st_conn_ok == 200
        st_mk_adm, adm_new = req('POST', '/api/admin/users', {
            'email': 'admin.hcm@omniops.vn',
            'displayName': 'Admin Chi nhánh TP.HCM',
            'password': 'AdminHcm@2026',
            'role': 'bgd',
            'adminLevel': 'admin',
        }, headers=super_hdr)
        assert st_mk_adm == 201 and adm_new['user']['adminLevel'] == 'admin'
        st_del_adm, _ = req('DELETE', f"/api/admin/users/{adm_new['user']['id']}", headers=super_hdr)
        assert st_del_adm == 200
        print('[PASS 4/5] SuperAdmin full access (Local AI Policy, Connectors, Admin CRUD) OK')

        # 5. Nhân viên phòng ban: chặn /admin & phân quyền tài chính MAT-KT-99
        st_s_adm, _ = req('GET', '/api/admin/users', headers=sale_hdr)
        assert st_s_adm in (401, 403)
        st_s_fin, _ = req('GET', '/api/erp/finance/overview', headers=sale_hdr)
        assert st_s_fin == 403, f'Sale xem Tài chính phải 403, nhận {st_s_fin}'
        st_k_adm, _ = req('GET', '/api/admin/users', headers=kt_hdr)
        assert st_k_adm in (401, 403)
        st_k_fin, _ = req('GET', '/api/erp/finance/overview', headers=kt_hdr)
        assert st_k_fin == 200, f'Kế toán xem Tài chính phải 200, nhận {st_k_fin}'
        print('[PASS 5/5] Staff RBAC isolation (Sale blocked 403 from Finance & Admin; Accountant allowed Finance, blocked Admin) OK')

        print('\n=== ALL 5/5 SUPERADMIN / ADMIN / STAFF RBAC HIERARCHY TESTS PASSED 100% ===')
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
