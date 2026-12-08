const express = require('express');
const pool = require('../config/db');
const auth = require('../middleware/authMiddleware');
const role = require('../middleware/roleMiddleware');

const router = express.Router();
router.use(auth);

async function resolveManagerDeptId(user) {
  if (!user || user.role !== 'manager') return null;
  if (user.departmentId || user.department) return Number(user.departmentId || user.department);
  try {
    const [rows] = await pool.query(
      `SELECT COALESCE(e.ma_phong_ban, d.ma_phong_ban) AS deptId
       FROM tai_khoan u
       LEFT JOIN nhan_vien e ON e.ma_nhan_vien = u.ma_nhan_vien
       LEFT JOIN phong_ban d ON d.ma_truong_phong = u.ma_nhan_vien
       WHERE u.ma_tai_khoan = ? LIMIT 1`,
      [user.id]
    );
    return rows[0]?.deptId ? Number(rows[0].deptId) : null;
  } catch {
    return null;
  }
}

// GET all shifts
router.get('/', async (req, res) => {
  try {
    const managerDeptId = await resolveManagerDeptId(req.user);
    let sql = `
      SELECT s.ma_ca AS id, s.ten_ca AS name, s.gio_bat_dau AS startTime, s.gio_ket_thuc AS endTime,
             s.ma_phong_ban AS departmentId, d.ten_phong_ban AS department
      FROM ca_lam_viec s
      LEFT JOIN phong_ban d ON d.ma_phong_ban = s.ma_phong_ban
    `;
    const params = [];
    if (managerDeptId) {
      sql += ' WHERE (s.ma_phong_ban IS NULL OR s.ma_phong_ban = ?)';
      params.push(managerDeptId);
    }
    sql += ' ORDER BY s.ma_ca DESC';
    const [rows] = await pool.query(sql, params);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET single shift
router.get('/:id', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT s.ma_ca AS id, s.ten_ca AS name, s.gio_bat_dau AS startTime, s.gio_ket_thuc AS endTime,
              s.ma_phong_ban AS departmentId, d.ten_phong_ban AS department
       FROM ca_lam_viec s LEFT JOIN phong_ban d ON d.ma_phong_ban = s.ma_phong_ban
       WHERE s.ma_ca = ? LIMIT 1`,
      [req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ message: 'Không tìm thấy ca làm việc.' });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// CREATE shift
router.post('/', role(['admin', 'hr', 'manager']), async (req, res) => {
  try {
    const name = (req.body.name || req.body.ten_ca || '').trim();
    const startTime = req.body.startTime || req.body.start_time || req.body.gio_bat_dau;
    const endTime = req.body.endTime || req.body.end_time || req.body.gio_ket_thuc;
    let departmentId =
      req.body.departmentId !== undefined
        ? req.body.departmentId
        : req.body.department_id !== undefined
        ? req.body.department_id
        : null;

    if (!name || !startTime || !endTime) {
      return res.status(400).json({ message: 'Tên ca, giờ bắt đầu và giờ kết thúc là bắt buộc.' });
    }
    if (String(startTime).slice(0, 5) === String(endTime).slice(0, 5)) {
      return res.status(400).json({ message: 'Giờ kết thúc ca không được trùng với giờ bắt đầu.' });
    }

    // Nếu là Manager, bắt buộc gán ca làm việc cho bộ phận mình quản lý
    if (req.user?.role === 'manager') {
      const mgrDept = await resolveManagerDeptId(req.user);
      if (mgrDept) departmentId = mgrDept;
    }

    const finalDeptId = departmentId ? Number(departmentId) : null;

    // Kiểm tra trùng tên ca làm việc
    const [dupShift] = await pool.query(
      'SELECT ma_ca FROM ca_lam_viec WHERE LOWER(TRIM(ten_ca)) = LOWER(?) LIMIT 1',
      [name]
    );
    if (dupShift.length > 0) {
      return res.status(400).json({ message: `Ca làm việc "${name}" đã tồn tại trên hệ thống.` });
    }

    const [result] = await pool.query(
      'INSERT INTO ca_lam_viec (ten_ca, gio_bat_dau, gio_ket_thuc, ma_phong_ban) VALUES (?, ?, ?, ?)',
      [name, startTime, endTime, finalDeptId]
    );
    res.status(201).json({
      id: result.insertId,
      name,
      startTime,
      endTime,
      departmentId: finalDeptId,
    });
  } catch (err) {
    res.status(500).json({ message: 'Không thể tạo ca làm việc: ' + err.message });
  }
});

// UPDATE shift
router.put('/:id', role(['admin', 'hr', 'manager']), async (req, res) => {
  try {
    const name = (req.body.name || req.body.ten_ca || '').trim();
    const startTime = req.body.startTime || req.body.start_time || req.body.gio_bat_dau;
    const endTime = req.body.endTime || req.body.end_time || req.body.gio_ket_thuc;
    let departmentId =
      req.body.departmentId !== undefined
        ? req.body.departmentId
        : req.body.department_id !== undefined
        ? req.body.department_id
        : null;

    if (!name || !startTime || !endTime) {
      return res.status(400).json({ message: 'Tên ca, giờ bắt đầu và giờ kết thúc là bắt buộc.' });
    }
    if (String(startTime).slice(0, 5) === String(endTime).slice(0, 5)) {
      return res.status(400).json({ message: 'Giờ kết thúc ca không được trùng với giờ bắt đầu.' });
    }

    if (req.user?.role === 'manager') {
      const mgrDept = await resolveManagerDeptId(req.user);
      if (mgrDept) departmentId = mgrDept;
    }

    const finalDeptId = departmentId ? Number(departmentId) : null;

    // Kiểm tra trùng tên ca làm việc (trừ chính ca đang sửa)
    const [dupShift] = await pool.query(
      'SELECT ma_ca FROM ca_lam_viec WHERE LOWER(TRIM(ten_ca)) = LOWER(?) AND ma_ca != ? LIMIT 1',
      [name, req.params.id]
    );
    if (dupShift.length > 0) {
      return res.status(400).json({ message: `Ca làm việc "${name}" đã tồn tại trên hệ thống.` });
    }

    await pool.query(
      'UPDATE ca_lam_viec SET ten_ca=?, gio_bat_dau=?, gio_ket_thuc=?, ma_phong_ban=? WHERE ma_ca=?',
      [name, startTime, endTime, finalDeptId, req.params.id]
    );
    res.json({ id: Number(req.params.id), name, startTime, endTime, departmentId: finalDeptId });
  } catch (err) {
    res.status(500).json({ message: 'Không thể cập nhật ca làm việc: ' + err.message });
  }
});

// DELETE shift
router.delete('/:id', role(['admin', 'hr', 'manager']), async (req, res) => {
  try {
    await pool.query('DELETE FROM ca_lam_viec WHERE ma_ca = ?', [req.params.id]);
    res.json({ message: 'Đã xóa ca làm việc.' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
