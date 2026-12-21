/**
 * Script sao lưu ngược 100% dữ liệu từ Neon PostgreSQL -> Local MySQL Workbench
 * - An toàn tuyệt đối: Tải toàn bộ dữ liệu từ Neon thành công TRƯỚC rồi mới ghi vào Local MySQL
 *   (nếu Neon lỗi mạng hoặc hết quota, dữ liệu Local MySQL KHÔNG bị chạm tới).
 * - Cách dùng:
 *   1. Đảm bảo NEON_DATABASE_URL trong server/.env đang trỏ tới Neon muốn kéo (hoặc truyền URL làm tham số thứ 1)
 *   2. Chạy: node scripts/syncFromNeonToMysql.js (tại thư mục visionhr/server)
 */
const path = require('path');
const mysql = require('mysql2/promise');
const { Client: PgClient } = require('pg');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const ORDERED_TABLES = [
  'phong_ban',
  'nhan_vien',
  'tai_khoan',
  'ca_lam_viec',
  'hop_dong_lao_dong',
  'cham_cong',
  'don_nghi_phep',
  'don_tang_ca',
  'bang_luong',
  'lich_lam_viec',
  'nhat_ky_he_thong',
  'nhat_ky_email',
  'thong_bao',
];

function formatValueForMysql(val, colName) {
  if (val === null || val === undefined) return null;
  if (val instanceof Date) {
    // Chuyển Date sang giờ Việt Nam (UTC+7)
    const vn = new Date(val.getTime() + 7 * 60 * 60 * 1000);
    const yyyy = vn.getUTCFullYear();
    const mm = String(vn.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(vn.getUTCDate()).padStart(2, '0');
    const hh = String(vn.getUTCHours()).padStart(2, '0');
    const mi = String(vn.getUTCMinutes()).padStart(2, '0');
    const ss = String(vn.getUTCSeconds()).padStart(2, '0');
    // Các cột kiểu DATE thuần
    if (
      colName === 'ngay' ||
      colName === 'ngay_sinh' ||
      colName === 'ngay_vao_lam' ||
      colName === 'ngay_lam_viec' ||
      colName === 'ngay_ky' ||
      colName === 'ngay_hieu_luc' ||
      colName === 'ngay_het_han' ||
      colName === 'tu_ngay' ||
      colName === 'den_ngay'
    ) {
      return `${yyyy}-${mm}-${dd}`;
    }
    return `${yyyy}-${mm}-${dd} ${hh}:${mi}:${ss}`;
  }
  if (typeof val === 'boolean') {
    return val ? 1 : 0;
  }
  if (typeof val === 'object') {
    return JSON.stringify(val);
  }
  return val;
}

async function syncFromNeon() {
  const neonUrl = (process.argv[2] || process.env.NEON_DATABASE_URL || process.env.DATABASE_URL || '').trim();
  if (!neonUrl) {
    console.error('LỖI: Chưa có chuỗi kết nối Neon (NEON_DATABASE_URL trong server/.env hoặc tham số dòng lệnh).');
    process.exit(1);
  }

  console.log('--- BẮT ĐẦU SAO LƯU DỮ LIỆU TỪ NEON POSTGRESQL -> LOCAL MYSQL WORKBENCH ---');

  // 1. Kết nối Neon PostgreSQL và TẢI TOÀN BỘ DỮ LIỆU TRƯỚC (an toàn: lỗi Neon sẽ không làm mất MySQL)
  const pgClient = new PgClient({
    connectionString: neonUrl,
    ssl: { rejectUnauthorized: false },
  });
  await pgClient.connect();
  await pgClient.query("SET TIME ZONE 'Asia/Ho_Chi_Minh'");
  console.log('✓ Kết nối Neon PostgreSQL thành công.');

  const snapshot = {};
  for (const table of ORDERED_TABLES) {
    const check = await pgClient.query(
      `SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = $1) AS exists`,
      [table]
    );
    if (!check.rows[0]?.exists) {
      console.log(`   - Bỏ qua bảng ${table} (chưa có trên Neon).`);
      continue;
    }
    const res = await pgClient.query(`SELECT * FROM "${table}"`);
    snapshot[table] = res.rows;
    console.log(`   ✓ Đã tải ${res.rows.length} dòng từ Neon: ${table}`);
  }
  await pgClient.end();

  // 2. Chỉ sau khi tải xong 100% từ Neon mới mở Local MySQL để ghi
  const localConn = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || 'Mai12345',
    database: process.env.DB_NAME || 'visionhr',
    dateStrings: true,
  });
  console.log('✓ Kết nối Local MySQL Workbench thành công.');

  await localConn.query('SET FOREIGN_KEY_CHECKS = 0');
  try {
    for (const table of ORDERED_TABLES) {
      if (!snapshot[table]) continue;

      // Kiểm tra bảng có tồn tại bên MySQL không và lấy danh sách cột hợp lệ bên MySQL
      const [mysqlCols] = await localConn.query(
        `SELECT COLUMN_NAME FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ?`,
        [table]
      );
      if (mysqlCols.length === 0) {
        console.log(`   - Bỏ qua bảng ${table} (chưa có trên Local MySQL).`);
        continue;
      }
      const validCols = new Set(mysqlCols.map((c) => c.COLUMN_NAME));
      const rows = snapshot[table];

      await localConn.query(`DELETE FROM \`${table}\``);
      if (rows.length === 0) {
        console.log(`   - Bảng ${table}: 0 dòng.`);
        continue;
      }

      const cols = Object.keys(rows[0]).filter((c) => validCols.has(c));
      const colList = cols.map((c) => `\`${c}\``).join(', ');
      const placeholders = cols.map(() => '?').join(', ');
      const insertSql = `INSERT INTO \`${table}\` (${colList}) VALUES (${placeholders})`;

      for (const row of rows) {
        const values = cols.map((c) => formatValueForMysql(row[c], c));
        await localConn.query(insertSql, values);
      }

      console.log(`   ✓ Đã ghi ${rows.length} dòng vào Local MySQL: ${table}`);
    }
  } finally {
    await localConn.query('SET FOREIGN_KEY_CHECKS = 1');
    await localConn.end();
  }

  console.log('===================================================================');
  console.log('✓ HOÀN TẤT SAO LƯU! Toàn bộ dữ liệu từ Neon đã lưu về MySQL Workbench.');
  console.log('===================================================================');
}

syncFromNeon().catch((err) => {
  console.error('LỖI KÉO DỮ LIỆU TỪ NEON:', err.message || err);
  process.exit(1);
});

