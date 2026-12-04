const express = require('express');
const pool = require('../config/db');
const auth = require('../middleware/authMiddleware');
const role = require('../middleware/roleMiddleware');

const router = express.Router();

router.use(auth);

// 1. Lấy danh sách Nhật ký thao tác hệ thống (Audit Trail)
router.get('/', role(['admin', 'hr', 'manager']), async (req, res) => {
  try {
    let sql = `
      SELECT al.ma_nhat_ky AS id, u.ho_ten AS user, u.vai_tro AS userRole,
             al.hanh_dong AS action, al.chuc_nang AS module, al.ngay_tao AS timestamp
      FROM nhat_ky_he_thong al 
      LEFT JOIN tai_khoan u ON u.ma_tai_khoan = al.ma_tai_khoan
    `;
    const params = [];

    // Nếu là Manager, chỉ xem nhật ký hoạt động của chính tài khoản mình
    if (req.user && req.user.role === 'manager') {
      sql += ' WHERE al.ma_tai_khoan = ?';
      params.push(req.user.id);
    }

    sql += ' ORDER BY al.ngay_tao DESC LIMIT 200';

    const [rows] = await pool.query(sql, params);
    res.json(rows);
  } catch (err) {
    console.error('[AuditLogRoutes] Error fetching audit logs:', err);
    res.status(500).json({ message: 'Lỗi khi tải nhật ký hệ thống: ' + err.message });
  }
});

// 2. Lấy danh sách Nhật ký gửi Email (Email Delivery Logs)
router.get('/emails', role(['admin', 'hr']), async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT ma_nhat_ky AS id, nguoi_nhan AS recipient, tieu_de AS subject,
             noi_dung AS preview, loai_email AS type, trang_thai AS status,
             loi AS error, ngay_gui AS sentAt
      FROM nhat_ky_email
      ORDER BY ngay_gui DESC LIMIT 200
    `);
    res.json(rows);
  } catch (err) {
    console.error('[AuditLogRoutes] Error fetching email logs:', err);
    res.status(500).json({ message: 'Lỗi khi tải nhật ký email: ' + err.message });
  }
});

module.exports = router;
