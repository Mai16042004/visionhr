const pool = require('../config/db');

let tableReady = false;
let ensurePromise = null;

async function ensureNotificationTable() {
  if (tableReady) return;
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      if (pool.isPostgres) {
        await pool.query(`
          CREATE TABLE IF NOT EXISTS thong_bao (
            id SERIAL PRIMARY KEY,
            ma_tai_khoan_nhan INT NOT NULL,
            tieu_de VARCHAR(255) NOT NULL,
            noi_dung TEXT NOT NULL,
            loai VARCHAR(40) DEFAULT 'system',
            duong_dan VARCHAR(255) DEFAULT '/dashboard',
            da_doc BOOLEAN DEFAULT FALSE,
            ngay_tao TIMESTAMP DEFAULT CURRENT_TIMESTAMP
          )
        `);
      } else {
        await pool.query(`
          CREATE TABLE IF NOT EXISTS thong_bao (
            id INT AUTO_INCREMENT PRIMARY KEY,
            ma_tai_khoan_nhan INT NOT NULL,
            tieu_de VARCHAR(255) NOT NULL,
            noi_dung TEXT NOT NULL,
            loai VARCHAR(40) DEFAULT 'system',
            duong_dan VARCHAR(255) DEFAULT '/dashboard',
            da_doc TINYINT(1) DEFAULT 0,
            ngay_tao TIMESTAMP DEFAULT CURRENT_TIMESTAMP
          ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        `);
      }
      tableReady = true;
    } catch (err) {
      console.error('[NotificationService] ensureNotificationTable error:', err.message);
    } finally {
      ensurePromise = null;
    }
  })();
  return ensurePromise;
}

async function createForUsers(userIds, { title, message, type = 'system', link = '/dashboard' }) {
  try {
    const uniqueIds = Array.from(new Set((userIds || []).map(Number).filter((n) => Number.isFinite(n) && n > 0)));
    if (uniqueIds.length === 0) return;
    await ensureNotificationTable();
    for (const uid of uniqueIds) {
      await pool.query(
        'INSERT INTO thong_bao (ma_tai_khoan_nhan, tieu_de, noi_dung, loai, duong_dan) VALUES (?, ?, ?, ?, ?)',
        [uid, String(title).slice(0, 250), String(message), type, link]
      );
    }
  } catch (err) {
    console.error('[NotificationService] createForUsers error:', err.message);
  }
}

async function notifyEmployee(employeeId, { title, message, type = 'system', link = '/my-profile', excludeUserId = null }) {
  try {
    if (!employeeId) return;
    const [rows] = await pool.query(
      'SELECT ma_tai_khoan AS id FROM tai_khoan WHERE ma_nhan_vien = ?',
      [Number(employeeId)]
    );
    const ids = rows.map((r) => Number(r.id)).filter((id) => !excludeUserId || id !== Number(excludeUserId));
    await createForUsers(ids, { title, message, type, link });
  } catch (err) {
    console.error('[NotificationService] notifyEmployee error:', err.message);
  }
}

async function notifyManagersAndHR(departmentId, { title, message, type = 'account', link = '/employees', excludeUserId = null }) {
  try {
    const targetIds = new Set();
    // 1. Tất cả Admin & HR
    const [adminHr] = await pool.query(
      "SELECT ma_tai_khoan AS id FROM tai_khoan WHERE vai_tro IN ('admin', 'hr')"
    );
    for (const r of adminHr) targetIds.add(Number(r.id));

    // 2. Trưởng phòng (Manager) của đúng phòng ban đó (nếu có)
    if (departmentId) {
      const [mgrRows] = await pool.query(
        `SELECT DISTINCT u.ma_tai_khoan AS id
         FROM tai_khoan u
         LEFT JOIN nhan_vien e ON e.ma_nhan_vien = u.ma_nhan_vien
         LEFT JOIN phong_ban d ON d.ma_truong_phong = u.ma_nhan_vien
         WHERE u.vai_tro = 'manager'
           AND (e.ma_phong_ban = ? OR d.ma_phong_ban = ?)`,
        [Number(departmentId), Number(departmentId)]
      );
      for (const r of mgrRows) targetIds.add(Number(r.id));
    }

    if (excludeUserId) {
      targetIds.delete(Number(excludeUserId));
    }

    await createForUsers(Array.from(targetIds), { title, message, type, link });
  } catch (err) {
    console.error('[NotificationService] notifyManagersAndHR error:', err.message);
  }
}

async function getUserNotifications(userId, limit = 40) {
  await ensureNotificationTable();
  const [rows] = await pool.query(
    `SELECT id, tieu_de AS title, noi_dung AS message, loai AS type,
            duong_dan AS link, da_doc AS read, ngay_tao AS createdAt
     FROM thong_bao
     WHERE ma_tai_khoan_nhan = ?
     ORDER BY id DESC
     LIMIT ?`,
    [Number(userId), Number(limit)]
  );
  return rows.map((r) => ({
    id: `db-${r.id}`,
    dbId: r.id,
    title: r.title,
    message: r.message,
    type: r.type || 'system',
    link: r.link || '/dashboard',
    read: Boolean(r.read),
    createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt || new Date().toISOString()),
  }));
}

async function markNotificationRead(userId, dbId) {
  await ensureNotificationTable();
  const val = pool.isPostgres ? true : 1;
  await pool.query(
    'UPDATE thong_bao SET da_doc = ? WHERE id = ? AND ma_tai_khoan_nhan = ?',
    [val, Number(dbId), Number(userId)]
  );
}

async function markAllNotificationsRead(userId) {
  await ensureNotificationTable();
  const val = pool.isPostgres ? true : 1;
  await pool.query(
    'UPDATE thong_bao SET da_doc = ? WHERE ma_tai_khoan_nhan = ?',
    [val, Number(userId)]
  );
}

async function deleteNotification(userId, dbId) {
  await ensureNotificationTable();
  await pool.query(
    'DELETE FROM thong_bao WHERE id = ? AND ma_tai_khoan_nhan = ?',
    [Number(dbId), Number(userId)]
  );
}

async function createNotification({ userId, title, message, type = 'system', link = '/dashboard' }) {
  if (!userId) return;
  await createForUsers([Number(userId)], { title, message, type, link });
}

module.exports = {
  ensureNotificationTable,
  createNotification,
  notifyEmployee,
  notifyManagersAndHR,
  getUserNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  deleteNotification,
};

