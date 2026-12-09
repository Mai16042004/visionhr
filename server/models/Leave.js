const pool = require('../config/db');
const { getVNYear } = require('../utils/vnTime');

const Leave = {
  async findAll() {
    const [rows] = await pool.query(
      `SELECT l.ma_don AS id, l.ma_nhan_vien AS employeeId, e.ho_ten AS employeeName,
              e.ma_so AS employeeCode, e.ma_phong_ban AS departmentId, d.ten_phong_ban AS department,
              l.loai_phep AS type, l.tu_ngay AS fromDate, l.den_ngay AS toDate,
              l.ly_do AS reason, l.trang_thai AS status, l.ly_do_tu_choi AS reject_reason
       FROM don_nghi_phep l
       JOIN nhan_vien e ON e.ma_nhan_vien = l.ma_nhan_vien
       LEFT JOIN phong_ban d ON d.ma_phong_ban = e.ma_phong_ban
       ORDER BY l.ngay_tao DESC`
    );
    return rows;
  },

  async findById(id) {
    const [rows] = await pool.query(
      `SELECT l.ma_don AS id, l.ma_nhan_vien AS employeeId, e.ho_ten AS employeeName,
              e.ma_phong_ban AS departmentId, l.loai_phep AS type,
              l.tu_ngay AS fromDate, l.den_ngay AS toDate,
              l.ly_do AS reason, l.trang_thai AS status, l.ly_do_tu_choi AS reject_reason
       FROM don_nghi_phep l
       JOIN nhan_vien e ON e.ma_nhan_vien = l.ma_nhan_vien
       WHERE l.ma_don = ? LIMIT 1`,
      [id]
    );
    return rows[0] || null;
  },

  async findByEmployeeId(employeeId) {
    const [rows] = await pool.query(
      `SELECT l.ma_don AS id, l.ma_nhan_vien AS employeeId, e.ho_ten AS employeeName,
              l.loai_phep AS type, l.tu_ngay AS fromDate, l.den_ngay AS toDate,
              l.ly_do AS reason, l.trang_thai AS status, l.ly_do_tu_choi AS reject_reason,
              l.ngay_tao AS createdAt
       FROM don_nghi_phep l JOIN nhan_vien e ON e.ma_nhan_vien = l.ma_nhan_vien
       WHERE l.ma_nhan_vien = ?
       ORDER BY l.ngay_tao DESC`,
      [employeeId]
    );
    return rows;
  },

  async create({ employeeId, type, fromDate, toDate, reason }) {
    const [result] = await pool.query(
      `INSERT INTO don_nghi_phep (ma_nhan_vien, loai_phep, tu_ngay, den_ngay, ly_do, trang_thai)
       VALUES (?, ?, ?, ?, ?, 'cho_duyet')`,
      [employeeId, type, fromDate, toDate, reason]
    );
    return result.insertId;
  },

  async approve(id) {
    await pool.query("UPDATE don_nghi_phep SET trang_thai = 'da_duyet' WHERE ma_don = ?", [id]);
  },

  async reject(id, reason) {
    await pool.query(
      "UPDATE don_nghi_phep SET trang_thai = 'tu_choi', ly_do_tu_choi = ? WHERE ma_don = ?",
      [reason || null, id]
    );
  },

  async delete(id) {
    await pool.query('DELETE FROM don_nghi_phep WHERE ma_don = ?', [id]);
  },

  async getAnnualLeaveSummary(employeeId, targetYear = getVNYear()) {
    const year = Number(targetYear) || getVNYear();

    // 1. Lấy quỹ phép năm từ Hợp đồng hiệu lực mới nhất của nhân viên (mặc định 12 ngày/năm theo Điều 113 BLLĐ)
    const [contractRows] = await pool.query(
      `SELECT so_hop_dong AS contractCode, loai_hop_dong AS contractType,
              so_ngay_phep_nam AS annualLeaveDays, trang_thai AS status
       FROM hop_dong_lao_dong
       WHERE ma_nhan_vien = ? AND trang_thai != 'da_cham_dut'
       ORDER BY ma_hop_dong DESC
       LIMIT 1`,
      [employeeId]
    );
    const activeContract = contractRows[0] || null;
    // Quỹ phép <= 0 hoặc không hợp lệ (dữ liệu cũ / hợp đồng thử việc seed bằng 0) -> áp dụng mặc định 12 ngày
    const contractQuota = Number(activeContract?.annualLeaveDays);
    const annualQuota = Number.isFinite(contractQuota) && contractQuota > 0 ? contractQuota : 12;

    // 2. Thống kê các đơn nghỉ trong năm (phân tách Phép năm hưởng lương và Nghỉ không lương / Chế độ khác)
    const yearExpr = pool.isPostgres ? 'EXTRACT(YEAR FROM tu_ngay)' : 'YEAR(tu_ngay)';
    const daysExpr = pool.isPostgres ? '((den_ngay::date - tu_ngay::date) + 1)' : '(DATEDIFF(den_ngay, tu_ngay) + 1)';
    const [leaveRows] = await pool.query(
      `SELECT loai_phep AS type, trang_thai AS status, ${daysExpr} AS days
       FROM don_nghi_phep
       WHERE ma_nhan_vien = ? AND ${yearExpr} = ?`,
      [employeeId, year]
    );

    let usedAnnualDays = 0;
    let pendingAnnualDays = 0;
    let usedUnpaidDays = 0;

    for (const row of leaveRows) {
      const days = Math.max(0, Number(row.days || 0));
      const t = String(row.type || '').toLowerCase();
      const isAnnualPaid = t.includes('phép năm') || (!t.includes('không lương') && !t.includes('thai sản') && !t.includes('chế độ') && !t.includes('việc riêng') && !t.includes('bệnh'));

      if (isAnnualPaid) {
        if (row.status === 'da_duyet') usedAnnualDays += days;
        else if (row.status === 'cho_duyet') pendingAnnualDays += days;
      } else if (row.status === 'da_duyet') {
        usedUnpaidDays += days;
      }
    }

    const remainingAnnualDays = Math.max(0, annualQuota - usedAnnualDays);

    return {
      year,
      annualQuota,
      usedAnnualDays,
      pendingAnnualDays,
      remainingAnnualDays,
      usedUnpaidDays,
      contractCode: activeContract?.contractCode || null,
      contractType: activeContract?.contractType || null,
      hasActiveContract: Boolean(activeContract),
    };
  },
};

module.exports = Leave;
