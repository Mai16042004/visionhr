const pool = require('../config/db');

/**
 * Ghi nhận nhật ký thao tác hệ thống (Audit Log) an toàn, không làm gián đoạn luồng chính nếu lỗi
 */
async function logAudit(accountId, action, moduleName) {
  try {
    await pool.query(
      'INSERT INTO nhat_ky_he_thong (ma_tai_khoan, hanh_dong, chuc_nang) VALUES (?, ?, ?)',
      [accountId || null, action, moduleName]
    );
  } catch (err) {
    console.warn(`[AuditLogger] Failed to write audit log (${moduleName}):`, err.message);
  }
}

module.exports = { logAudit };

