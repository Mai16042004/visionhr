const pool = require('../config/db');
const { getVNYear } = require('../utils/vnTime');
const {
  getLaborPolicy,
  getHolidaySet,
  countWorkingDays,
  classifyLeaveType,
} = require('../services/laborPolicyService');

let proofColumnReady = false;
async function ensureProofColumn() {
  if (proofColumnReady) return;
  try {
    if (pool.isPostgres) {
      await pool.query('ALTER TABLE don_nghi_phep ADD COLUMN IF NOT EXISTS anh_minh_chung TEXT');
    } else {
      const [cols] = await pool.query("SHOW COLUMNS FROM don_nghi_phep LIKE 'anh_minh_chung'");
      if (!cols || cols.length === 0) {
        await pool.query('ALTER TABLE don_nghi_phep ADD COLUMN anh_minh_chung LONGTEXT NULL');
      }
    }
    proofColumnReady = true;
  } catch (err) {
    console.warn('[Leave] ensureProofColumn warning:', err.message);
  }
}

const Leave = {
  async findAll() {
    await ensureProofColumn();
    const [rows] = await pool.query(
      `SELECT l.ma_don AS id, l.ma_nhan_vien AS employeeId, e.ho_ten AS employeeName,
              e.ma_so AS employeeCode, e.ma_phong_ban AS departmentId, d.ten_phong_ban AS department,
              l.loai_phep AS type, l.tu_ngay AS fromDate, l.den_ngay AS toDate,
              l.ly_do AS reason, l.trang_thai AS status, l.ly_do_tu_choi AS reject_reason,
              l.anh_minh_chung AS proofImage
       FROM don_nghi_phep l
       JOIN nhan_vien e ON e.ma_nhan_vien = l.ma_nhan_vien
       LEFT JOIN phong_ban d ON d.ma_phong_ban = e.ma_phong_ban
       ORDER BY l.ngay_tao DESC`
    );
    return rows;
  },

  async findById(id) {
    await ensureProofColumn();
    const [rows] = await pool.query(
      `SELECT l.ma_don AS id, l.ma_nhan_vien AS employeeId, e.ho_ten AS employeeName,
              e.ma_phong_ban AS departmentId, l.loai_phep AS type,
              l.tu_ngay AS fromDate, l.den_ngay AS toDate,
              l.ly_do AS reason, l.trang_thai AS status, l.ly_do_tu_choi AS reject_reason,
              l.anh_minh_chung AS proofImage
       FROM don_nghi_phep l
       JOIN nhan_vien e ON e.ma_nhan_vien = l.ma_nhan_vien
       WHERE l.ma_don = ? LIMIT 1`,
      [id]
    );
    return rows[0] || null;
  },

  async findByEmployeeId(employeeId) {
    await ensureProofColumn();
    const [rows] = await pool.query(
      `SELECT l.ma_don AS id, l.ma_nhan_vien AS employeeId, e.ho_ten AS employeeName,
              l.loai_phep AS type, l.tu_ngay AS fromDate, l.den_ngay AS toDate,
              l.ly_do AS reason, l.trang_thai AS status, l.ly_do_tu_choi AS reject_reason,
              l.anh_minh_chung AS proofImage,
              l.ngay_tao AS createdAt
       FROM don_nghi_phep l JOIN nhan_vien e ON e.ma_nhan_vien = l.ma_nhan_vien
       WHERE l.ma_nhan_vien = ?
       ORDER BY l.ngay_tao DESC`,
      [employeeId]
    );
    return rows;
  },

  async create({ employeeId, type, fromDate, toDate, reason, proofImage = null }) {
    await ensureProofColumn();
    const [result] = await pool.query(
      `INSERT INTO don_nghi_phep (ma_nhan_vien, loai_phep, tu_ngay, den_ngay, ly_do, anh_minh_chung, trang_thai)
       VALUES (?, ?, ?, ?, ?, ?, 'cho_duyet')`,
      [employeeId, type, fromDate, toDate, reason, proofImage || null]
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
    const [policy, holidaySet] = await Promise.all([getLaborPolicy(), getHolidaySet()]);

    // 1. Lấy ngày vào làm & hợp đồng hiệu lực mới nhất
    const [empRows] = await pool.query(
      'SELECT ngay_vao_lam AS joinDate FROM nhan_vien WHERE ma_nhan_vien = ? LIMIT 1',
      [employeeId]
    );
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
    const isProbation = activeContract?.contractType === 'thu_viec';

    // Quỹ phép chuẩn theo hợp đồng (mặc định 12 ngày/năm theo Điều 113 BLLĐ 2019; thử việc mặc định 0)
    const rawContractQuota = Number(activeContract?.annualLeaveDays);
    const baseQuota = isProbation
      ? Math.max(0, Number.isFinite(rawContractQuota) ? rawContractQuota : Number(policy.annualLeave?.probationDefaultDays || 0))
      : Number.isFinite(rawContractQuota) && rawContractQuota > 0
        ? rawContractQuota
        : Number(policy.annualLeave?.normalDays || 12);

    // Tính thâm niên (+1 ngày mỗi 5 năm theo Điều 114 BLLĐ) — giữ nguyên quỹ phép theo Hợp đồng (12 ngày/năm), không cắt còn 1 ngày khi mới ký HĐ cuối năm
    let seniorityBonus = 0;
    const proratedMonths = 12;
    let annualQuota = baseQuota;

    const joinRaw = empRows[0]?.joinDate;
    if (joinRaw && baseQuota > 0) {
      const joinStr = joinRaw instanceof Date ? joinRaw.toISOString().slice(0, 10) : String(joinRaw).slice(0, 10);
      const [jy] = joinStr.split('-').map(Number);
      if (jy && jy < year) {
        const yearsWorked = year - jy;
        const step = Math.max(1, Number(policy.annualLeave?.seniorityYearsPerExtraDay || 5));
        seniorityBonus = Math.floor(yearsWorked / step);
        annualQuota = baseQuota + seniorityBonus;
      }
    }

    // 2. Thống kê các đơn nghỉ trong năm (loại trừ Chủ Nhật & Ngày nghỉ Lễ theo Điều 112 BLLĐ)
    const yearExpr = pool.isPostgres ? 'EXTRACT(YEAR FROM tu_ngay)' : 'YEAR(tu_ngay)';
    const fromFmt = pool.isPostgres ? "TO_CHAR(tu_ngay, 'YYYY-MM-DD')" : "DATE_FORMAT(tu_ngay, '%Y-%m-%d')";
    const toFmt = pool.isPostgres ? "TO_CHAR(den_ngay, 'YYYY-MM-DD')" : "DATE_FORMAT(den_ngay, '%Y-%m-%d')";
    const [leaveRows] = await pool.query(
      `SELECT loai_phep AS type, trang_thai AS status, ${fromFmt} AS fromDate, ${toFmt} AS toDate
       FROM don_nghi_phep
       WHERE ma_nhan_vien = ? AND ${yearExpr} = ?`,
      [employeeId, year]
    );

    let usedAnnualDays = 0;
    let pendingAnnualDays = 0;
    let usedSpecialPaidDays = 0;
    let usedUnpaidDays = 0;
    let usedSocialInsuranceDays = 0;

    for (const row of leaveRows) {
      const workingDays = countWorkingDays(row.fromDate, row.toDate, holidaySet);
      const category = classifyLeaveType(row.type);

      if (category === 'annual_paid') {
        if (row.status === 'da_duyet') usedAnnualDays += workingDays;
        else if (row.status === 'cho_duyet') pendingAnnualDays += workingDays;
      } else if (category === 'special_paid') {
        if (row.status === 'da_duyet') usedSpecialPaidDays += workingDays;
      } else if (category === 'social_insurance') {
        if (row.status === 'da_duyet') usedSocialInsuranceDays += workingDays;
      } else if (row.status === 'da_duyet') {
        usedUnpaidDays += workingDays;
      }
    }

    const remainingAnnualDays = Math.max(0, annualQuota - usedAnnualDays);

    return {
      year,
      baseQuota,
      seniorityBonus,
      proratedMonths,
      annualQuota,
      usedAnnualDays,
      pendingAnnualDays,
      remainingAnnualDays,
      usedSpecialPaidDays,
      usedUnpaidDays,
      usedSocialInsuranceDays,
      contractCode: activeContract?.contractCode || null,
      contractType: activeContract?.contractType || null,
      hasActiveContract: Boolean(activeContract),
    };
  },
};

module.exports = Leave;
