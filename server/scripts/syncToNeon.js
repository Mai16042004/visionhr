/**
 * Script đồng bộ 100% dữ liệu từ Local MySQL Workbench -> Neon PostgreSQL
 * - Không sửa hay xóa bất kỳ dữ liệu nào bên Local MySQL Workbench.
 * - Cách dùng:
 *   1. Thêm NEON_DATABASE_URL="postgresql://..." (hoặc DATABASE_URL) vào server/.env
 *   2. Chạy: node scripts/syncToNeon.js (tại thư mục visionhr/server)
 */
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const { Client: PgClient } = require('pg');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const TABLE_PK = {
  phong_ban: 'ma_phong_ban',
  nhan_vien: 'ma_nhan_vien',
  tai_khoan: 'ma_tai_khoan',
  ca_lam_viec: 'ma_ca',
  cham_cong: 'ma_cham_cong',
  don_nghi_phep: 'ma_don',
  don_tang_ca: 'ma_don',
  bang_luong: 'ma_bang_luong',
  lich_lam_viec: 'id',
  hop_dong_lao_dong: 'ma_hop_dong',
  nhat_ky_he_thong: 'ma_nhat_ky',
  nhat_ky_email: 'ma_nhat_ky',
};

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
];

async function sync() {
  const neonUrl = (process.env.NEON_DATABASE_URL || process.env.DATABASE_URL || '').trim();
  if (!neonUrl) {
    console.error('LỖI: Chưa tìm thấy NEON_DATABASE_URL hoặc DATABASE_URL trong server/.env');
    process.exit(1);
  }

  console.log('--- BẮT ĐẦU ĐỒNG BỘ DỮ LIỆU TỪ LOCAL MYSQL WORKBENCH -> NEON POSTGRESQL ---');

  // 1. Kết nối Local MySQL Workbench (Chỉ đọc SELECT)
  const localConn = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || 'Mai12345',
    database: process.env.DB_NAME || 'visionhr',
    dateStrings: true,
  });
  console.log('✓ Kết nối Local MySQL Workbench thành công.');

  // 2. Kết nối Neon PostgreSQL
  const pgClient = new PgClient({
    connectionString: neonUrl,
    ssl: { rejectUnauthorized: false },
  });
  await pgClient.connect();
  await pgClient.query("SET TIME ZONE 'Asia/Ho_Chi_Minh'");
  console.log('✓ Kết nối Neon PostgreSQL thành công.');

  // 3. Khởi tạo lại 12 bảng chuẩn PostgreSQL từ database/schema_neon.sql
  const schemaPath = path.resolve(__dirname, '../../database/schema_neon.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  await pgClient.query(schemaSql);
  console.log('✓ Đã tạo đủ 12 bảng trên Neon theo database/schema_neon.sql.');

  // Lưu lại ma_truong_phong của phong_ban để cập nhật sau khi chèn nhan_vien (tránh vòng lặp FK)
  const deptManagersToUpdate = [];

  for (const table of ORDERED_TABLES) {
    const [rows] = await localConn.query(`SELECT * FROM \`${table}\``);
    if (rows.length === 0) {
      console.log(`   - Bảng ${table}: 0 dòng.`);
      continue;
    }

    const columns = Object.keys(rows[0]);
    const colList = columns.map((c) => `"${c}"`).join(', ');
    const BATCH_SIZE = table === 'nhan_vien' || table === 'cham_cong' ? 10 : 250;

    for (let start = 0; start < rows.length; start += BATCH_SIZE) {
      const batch = rows.slice(start, start + BATCH_SIZE);
      const values = [];
      const rowPlaceholders = [];
      let pIdx = 1;

      for (const row of batch) {
        const ph = [];
        for (const col of columns) {
          let val = row[col];
          if (table === 'phong_ban' && col === 'ma_truong_phong' && val !== null) {
            deptManagersToUpdate.push({ ma_phong_ban: row.ma_phong_ban, ma_truong_phong: val });
            val = null;
          } else if (col === 'du_lieu_khuon_mat' && val !== null) {
            val = typeof val === 'string' ? val : JSON.stringify(val);
          } else if (val !== null && typeof val === 'object' && !(val instanceof Date)) {
            val = JSON.stringify(val);
          }
          values.push(val);
          ph.push(`$${pIdx++}`);
        }
        rowPlaceholders.push(`(${ph.join(', ')})`);
      }

      const insertSql = `INSERT INTO "${table}" (${colList}) VALUES ${rowPlaceholders.join(', ')}`;
      await pgClient.query(insertSql, values);
    }

    console.log(`   ✓ Đã đồng bộ ${rows.length} dòng vào bảng ${table}.`);
  }

  // Cập nhật lại khóa ngoại ma_truong_phong cho phong_ban
  for (const dm of deptManagersToUpdate) {
    await pgClient.query('UPDATE phong_ban SET ma_truong_phong = $1 WHERE ma_phong_ban = $2', [
      dm.ma_truong_phong,
      dm.ma_phong_ban,
    ]);
  }
  if (deptManagersToUpdate.length > 0) {
    console.log(`✓ Đã khôi phục ${deptManagersToUpdate.length} trưởng phòng cho bảng phong_ban.`);
  }

  // 4. Đồng bộ lại SEQUENCE (AUTO_INCREMENT) cho tất cả 12 bảng trên Neon
  for (const table of ORDERED_TABLES) {
    const pk = TABLE_PK[table];
    await pgClient.query(
      `SELECT setval(pg_get_serial_sequence('${table}', '${pk}'), COALESCE((SELECT MAX("${pk}") FROM "${table}"), 1), true)`
    );
  }
  console.log('✓ Đã đồng bộ sequence AUTO_INCREMENT cho toàn bộ 12 bảng trên Neon.');
  console.log('===================================================================');
  console.log('✓ HOÀN TẤT! Dữ liệu MySQL Workbench của bạn vẫn được giữ nguyên 100%.');
  console.log('===================================================================');

  await localConn.end();
  await pgClient.end();
}

sync().catch((err) => {
  console.error('LỖI ĐỒNG BỘ SANG NEON:', err);
  process.exit(1);
});
