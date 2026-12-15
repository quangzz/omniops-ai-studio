/**
 * Công cụ CLI di chuyển toàn bộ dữ liệu OmniOps ERP v4.2 từ SQLite WAL (`data/omniops.sqlite`)
 * sang cụm PostgreSQL Production (`DATABASE_URL`).
 *
 * Cách dùng:
 *   node scripts/migrate_sqlite_to_postgres.js --dry-run
 *   DATABASE_URL=postgres://omniops:pass@127.0.0.1:5432/omniops node scripts/migrate_sqlite_to_postgres.js
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { createRequire } from 'node:module';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const requireFromServer = createRequire(path.join(ROOT_DIR, 'server', 'package.json'));

const SQLITE_PATH = process.env.SQLITE_DB_PATH || path.join(ROOT_DIR, 'data', 'omniops.sqlite');
const DRY_RUN = process.argv.includes('--dry-run');

// Toàn bộ 31 bảng nghiệp vụ ERP, SaaS Multi-Tenant, AMIS Bridge, Local AI & Automation v6.0 cần migrate sang PostgreSQL
const ERP_TABLES = [
  'tenants',
  'tenant_usage_monthly',
  'users',
  'admin_config',
  'knowledge_docs',
  'connector_configs',
  'local_ai_nodes',
  'local_ai_settings',
  'automation_playbooks',
  'automation_runs',
  'amis_sku_mappings',
  'customer_zns_outbox',
  'amis_bridge_runs',
  'warehouses',
  'products',
  'product_bom_items',
  'inventory_balances',
  'stock_vouchers',
  'stock_voucher_lines',
  'stock_ledger',
  'customers',
  'suppliers',
  'sales_orders',
  'sales_order_lines',
  'purchase_orders',
  'purchase_order_lines',
  'approval_requests',
  'finance_accounts',
  'cashflow_entries',
  'ar_ap_ledgers',
  'erp_audit_logs',
];

function mapSqliteTypeToPg(sqliteType) {
  const t = String(sqliteType || 'TEXT').toUpperCase();
  if (t.includes('INT')) return 'BIGINT';
  if (t.includes('REAL') || t.includes('FLOA') || t.includes('DOUB')) return 'DOUBLE PRECISION';
  return 'TEXT';
}

async function main() {
  const sqlite = new DatabaseSync(SQLITE_PATH);
  console.log(`[MIGRATE] Đang đọc SQLite WAL: ${SQLITE_PATH} (dryRun=${DRY_RUN})`);

  const inventory = [];
  for (const table of ERP_TABLES) {
    const exists = sqlite.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name=?`).get(table);
    if (!exists) continue;
    const cols = sqlite.prepare(`PRAGMA table_info(${table})`).all();
    const rows = sqlite.prepare(`SELECT * FROM ${table}`).all();
    inventory.push({ table, cols, rows });
  }

  const totalRows = inventory.reduce((s, item) => s + item.rows.length, 0);
  console.log(`[MIGRATE] Tìm thấy ${inventory.length} bảng ERP, tổng ${totalRows} bản ghi sẵn sàng migrate.`);
  for (const item of inventory) {
    console.log(`  - ${item.table.padEnd(24)} : ${String(item.rows.length).padStart(5)} dòng (${item.cols.length} cột)`);
  }

  if (DRY_RUN) {
    console.log('[MIGRATE] Chế độ --dry-run hoàn tất thành công (chưa ghi vào PostgreSQL).');
    return;
  }

  const databaseUrl = String(process.env.DATABASE_URL || '').trim();
  if (!databaseUrl) {
    throw new Error('Thiếu biến môi trường DATABASE_URL để kết nối PostgreSQL đích (hoặc thêm cờ --dry-run để kiểm tra).');
  }

  const pg = requireFromServer('pg');
  const pool = new pg.Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 5000 });
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    // Kích hoạt sẵn pgvector extension trên PostgreSQL 16 nếu có hỗ trợ
    await client.query('CREATE EXTENSION IF NOT EXISTS vector;').catch(() => {});
    let migratedTotal = 0;

    for (const { table, cols, rows } of inventory) {
      const colDefs = cols.map((c) => `"${c.name}" ${mapSqliteTypeToPg(c.type)}`);
      const pkCols = cols.filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk).map((c) => `"${c.name}"`);
      const pkClause = pkCols.length > 0 ? `, PRIMARY KEY (${pkCols.join(', ')})` : '';
      await client.query(`CREATE TABLE IF NOT EXISTS "erp_${table}" (${colDefs.join(', ')}${pkClause});`);

      const colNames = cols.map((c) => `"${c.name}"`).join(', ');
      const placeholders = cols.map((_, idx) => `$${idx + 1}`).join(', ');
      const insertSql = `INSERT INTO "erp_${table}" (${colNames}) VALUES (${placeholders}) ON CONFLICT DO NOTHING`;

      for (const row of rows) {
        const values = cols.map((c) => row[c.name] ?? null);
        const res = await client.query(insertSql, values);
        migratedTotal += res.rowCount || 0;
      }
    }

    await client.query('COMMIT');
    console.log(`[MIGRATE] Hoàn tất di chuyển thành công ${migratedTotal} bản ghi sang PostgreSQL!`);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error('[MIGRATE][ERROR]', err.message);
  process.exit(1);
});
