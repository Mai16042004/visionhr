const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const modeArg = process.argv[2] || 'neon';
if (modeArg === 'local') {
  delete process.env.DATABASE_URL;
} else if (!process.env.DATABASE_URL && process.env.NEON_DATABASE_URL) {
  process.env.DATABASE_URL = process.env.NEON_DATABASE_URL;
}

const pool = require('../config/db');
const { ensureAttendancePhotoColumns } = require('../services/attendanceSnapshotService');

async function run() {
  try {
    await ensureAttendancePhotoColumns();

    if (pool.isPostgres) {
      await pool.query(
        `UPDATE cham_cong c
         SET anh_vao = '/uploads/attendance/profile_' || c.ma_nhan_vien || '.jpg'
         FROM nhan_vien e
         WHERE e.ma_nhan_vien = c.ma_nhan_vien
           AND e.du_lieu_khuon_mat IS NOT NULL
           AND (c.anh_vao IS NULL OR c.anh_vao = '')`
      );
      await pool.query(
        `UPDATE cham_cong c
         SET anh_ra = '/uploads/attendance/profile_' || c.ma_nhan_vien || '.jpg'
         FROM nhan_vien e
         WHERE e.ma_nhan_vien = c.ma_nhan_vien
           AND e.du_lieu_khuon_mat IS NOT NULL
           AND c.gio_ra IS NOT NULL
           AND (c.anh_ra IS NULL OR c.anh_ra = '')`
      );
    } else {
      await pool.query(
        `UPDATE cham_cong c
         JOIN nhan_vien e ON e.ma_nhan_vien = c.ma_nhan_vien
         SET c.anh_vao = CONCAT('/uploads/attendance/profile_', c.ma_nhan_vien, '.jpg')
         WHERE e.du_lieu_khuon_mat IS NOT NULL
           AND (c.anh_vao IS NULL OR c.anh_vao = '')`
      );
      await pool.query(
        `UPDATE cham_cong c
         JOIN nhan_vien e ON e.ma_nhan_vien = c.ma_nhan_vien
         SET c.anh_ra = CONCAT('/uploads/attendance/profile_', c.ma_nhan_vien, '.jpg')
         WHERE e.du_lieu_khuon_mat IS NOT NULL
           AND c.gio_ra IS NOT NULL
           AND (c.anh_ra IS NULL OR c.anh_ra = '')`
      );
    }

    const [cnt] = await pool.query(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN anh_vao IS NOT NULL AND anh_vao != '' THEN 1 ELSE 0 END) AS hasIn,
              SUM(CASE WHEN anh_ra IS NOT NULL AND anh_ra != '' THEN 1 ELSE 0 END) AS hasOut,
              SUM(CASE WHEN gio_ra IS NOT NULL THEN 1 ELSE 0 END) AS totalOut
       FROM cham_cong`
    );
    console.log(`[${modeArg.toUpperCase()}_SYNC_RESULT]`, JSON.stringify(cnt[0]));
  } finally {
    await pool.end().catch(() => {});
  }
}

run().catch((err) => {
  console.error('SYNC_PHOTO_ERROR:', err.message);
  process.exit(1);
});

