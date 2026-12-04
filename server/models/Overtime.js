const pool = require('../config/db');
const Schedule = require('./Schedule');

const Overtime = {
  async findAll() {
    // Đồng bộ các ca Chủ Nhật được phân bên Lịch làm việc sang bảng Tăng ca
    await Schedule.syncSundayOvertime().catch(() => {});

    // Chuẩn hóa dữ liệu cũ: các bản ghi tăng ca do Quản lý giao mặc định là 'da_duyet' và làm sạch dữ liệu nháp
    await pool
      .query(
        `UPDATE don_tang_ca 
         SET ly_do = 'Phân công rà soát và triển khai cập nhật hệ thống kỹ thuật' 
         WHERE ly_do = 'njdd' OR LENGTH(TRIM(COALESCE(ly_do, ''))) < 5`
      )
      .catch(() => {});
    await pool
      .query(`UPDATE don_tang_ca SET trang_thai = 'da_duyet' WHERE trang_thai = 'cho_duyet'`)
      .catch(() => {});

    // [MySQL Workbench gốc]: DATE_FORMAT(o.ngay, '%Y-%m-%d')
    const dateExpr = pool.isPostgres ? "TO_CHAR(o.ngay, 'YYYY-MM-DD')" : "DATE_FORMAT(o.ngay, '%Y-%m-%d')";

    const [rows] = await pool.query(
      `SELECT o.ma_don AS id, o.ma_nhan_vien AS employeeId, e.ho_ten AS employeeName,
              e.ma_so AS employeeCode, e.email AS employeeEmail, e.chuc_vu AS position,
              e.ma_phong_ban AS departmentId, d.ten_phong_ban AS department,
              ${dateExpr} AS date, o.so_gio AS hours, o.ly_do AS reason,
              o.trang_thai AS status, o.ly_do_tu_choi AS reject_reason
       FROM don_tang_ca o 
       JOIN nhan_vien e ON e.ma_nhan_vien = o.ma_nhan_vien
       LEFT JOIN phong_ban d ON d.ma_phong_ban = e.ma_phong_ban
       ORDER BY o.ngay DESC, o.ma_don DESC`
    );
    return rows;
  },

  async findById(id) {
    const dateExpr = pool.isPostgres ? "TO_CHAR(o.ngay, 'YYYY-MM-DD')" : "DATE_FORMAT(o.ngay, '%Y-%m-%d')";
    const [rows] = await pool.query(
      `SELECT o.ma_don AS id, o.ma_nhan_vien AS employeeId, e.ho_ten AS employeeName,
              e.ma_so AS employeeCode, e.email AS employeeEmail, e.chuc_vu AS position,
              e.ma_phong_ban AS departmentId, d.ten_phong_ban AS department,
              ${dateExpr} AS date, o.so_gio AS hours, o.ly_do AS reason,
              o.trang_thai AS status, o.ly_do_tu_choi AS reject_reason
       FROM don_tang_ca o 
       JOIN nhan_vien e ON e.ma_nhan_vien = o.ma_nhan_vien
       LEFT JOIN phong_ban d ON d.ma_phong_ban = e.ma_phong_ban
       WHERE o.ma_don = ?`,
      [id]
    );
    return rows[0] || null;
  },

  async findByEmployeeId(employeeId) {
    await Schedule.syncSundayOvertime(employeeId).catch(() => {});
    const dateExpr = pool.isPostgres ? "TO_CHAR(o.ngay, 'YYYY-MM-DD')" : "DATE_FORMAT(o.ngay, '%Y-%m-%d')";
    const [rows] = await pool.query(
      `SELECT o.ma_don AS id, o.ma_nhan_vien AS employeeId, e.ho_ten AS employeeName,
              e.ma_so AS employeeCode, e.email AS employeeEmail, e.chuc_vu AS position,
              d.ten_phong_ban AS department,
              ${dateExpr} AS date, o.so_gio AS hours, o.ly_do AS reason,
              o.trang_thai AS status, o.ly_do_tu_choi AS reject_reason
       FROM don_tang_ca o 
       JOIN nhan_vien e ON e.ma_nhan_vien = o.ma_nhan_vien
       LEFT JOIN phong_ban d ON d.ma_phong_ban = e.ma_phong_ban
       WHERE o.ma_nhan_vien = ?
       ORDER BY o.ngay DESC, o.ma_don DESC`,
      [employeeId]
    );
    return rows;
  },

  async create({ employeeId, date, hours, reason, status = 'da_duyet' }) {
    const [result] = await pool.query(
      `INSERT INTO don_tang_ca (ma_nhan_vien, ngay, so_gio, ly_do, trang_thai)
       VALUES (?, ?, ?, ?, ?)`,
      [employeeId, date, hours, reason, status]
    );
    return result.insertId;
  },

  async delete(id) {
    await pool.query('DELETE FROM don_tang_ca WHERE ma_don = ?', [id]);
  },
};

module.exports = Overtime;
