const pool = require('../config/db');
const Schedule = require('./Schedule');
const { calculateEmployeePayroll } = require('../services/payrollService');
const { getVNMonthStr } = require('../utils/vnTime');

const PAYROLL_SELECT_COLS = `
  p.ma_bang_luong AS id, p.ma_nhan_vien AS employeeId,
  e.ma_so AS employeeCode, e.ho_ten AS employeeName, e.chuc_vu AS position,
  d.ma_phong_ban AS departmentId, d.ten_phong_ban AS departmentName,
  p.thang AS month, p.luong_co_ban AS baseSalary,
  p.so_ngay_cong AS workDays, p.so_gio_ot AS otHours,
  p.luong_tang_ca AS otPay, p.khau_tru_bhxh AS insuranceDeduction,
  p.phu_cap AS allowance, p.luong_thuc_nhan AS netSalary
`;

const Payroll = {
  /**
   * Tính toán và đồng bộ bảng lương tự động từ dữ liệu:
   * - Hợp đồng lao động (mức lương cơ bản)
   * - Chấm công quét mặt Kiosk AI (số ngày công thực tế)
   * - Đơn xin nghỉ phép đã duyệt
   * - Đơn tăng ca OT đã duyệt + Ca Chủ Nhật trên lịch làm việc (ngày thường 150%, Chủ Nhật 200%)
   * - Khấu trừ 10.5% BHXH, BHYT, BHTN theo luật lao động
   */
  async calculateAndSync(targetMonth) {
    const month = targetMonth || getVNMonthStr();
    const standardDays = 26; // Chuẩn 26 ngày công/tháng (theo Điều 105 Bộ luật Lao động 2019)

    // Đồng bộ các ca Chủ Nhật trên Lịch làm việc vào bảng don_tang_ca trước khi tính lương
    await Schedule.syncSundayOvertime().catch(() => {});

    // 1. Lấy tất cả nhân viên đang làm việc kèm hợp đồng hiệu lực mới nhất và phòng ban
    const [rawEmployees] = await pool.query(`
      SELECT e.ma_nhan_vien, e.ma_so, e.ho_ten, e.chuc_vu, e.ma_phong_ban,
             hd.ma_hop_dong, hd.loai_hop_dong, hd.luong_co_ban, hd.luong_dong_bao_hiem,
             hd.phan_tram_luong, hd.so_cong_chuan, d.ten_phong_ban
      FROM nhan_vien e
      LEFT JOIN hop_dong_lao_dong hd ON hd.ma_nhan_vien = e.ma_nhan_vien AND hd.trang_thai IN ('hieu_luc', 'sap_het_han')
      LEFT JOIN phong_ban d ON d.ma_phong_ban = e.ma_phong_ban
      WHERE e.trang_thai = 'dang_lam_viec'
      ORDER BY e.ma_phong_ban, e.ma_nhan_vien, hd.ma_hop_dong DESC
    `);

    const empMap = new Map();
    for (const row of rawEmployees) {
      if (!empMap.has(row.ma_nhan_vien)) {
        empMap.set(row.ma_nhan_vien, row);
      }
    }
    const employees = Array.from(empMap.values());

    // 2. Lấy số ngày công từ bảng cham_cong trong tháng
    // [MySQL Workbench gốc]: COUNT(DISTINCT DATE(ngay)) / DATE_FORMAT(ngay, '%Y-%m')
    const monthFilterNgay = pool.isPostgres ? "TO_CHAR(ngay, 'YYYY-MM') = ?" : "DATE_FORMAT(ngay, '%Y-%m') = ?";
    const dateExpr = pool.isPostgres ? 'ngay::date' : 'DATE(ngay)';
    const [attRows] = await pool.query(
      `
      SELECT ma_nhan_vien, COUNT(DISTINCT ${dateExpr}) as workDays
      FROM cham_cong
      WHERE ${monthFilterNgay} AND (trang_thai IS NULL OR trang_thai != 'vang_mat')
      GROUP BY ma_nhan_vien
    `,
      [month]
    );
    const attMap = new Map();
    attRows.forEach((r) => attMap.set(r.ma_nhan_vien, Number(r.workDays || 0)));

    // 3. Lấy số ngày nghỉ trong tháng: chỉ cộng công hưởng lương cho đơn "Nghỉ phép năm" (trừ quỹ 12 phép/năm),
    // còn "Nghỉ không lương / Chế độ khác" không cộng ngày công; nếu nghỉ không lương >= 14 ngày/tháng thì không trích BHXH tháng đó.
    const leaveDaysExpr = pool.isPostgres ? 'SUM((den_ngay::date - tu_ngay::date) + 1)' : 'SUM(DATEDIFF(den_ngay, tu_ngay) + 1)';
    const monthFilterTuNgay = pool.isPostgres ? "TO_CHAR(tu_ngay, 'YYYY-MM') = ?" : "DATE_FORMAT(tu_ngay, '%Y-%m') = ?";
    const [leaveRows] = await pool.query(
      `
      SELECT ma_nhan_vien, loai_phep AS type, ${leaveDaysExpr} AS leaveDays
      FROM don_nghi_phep
      WHERE trang_thai = 'da_duyet' AND ${monthFilterTuNgay}
      GROUP BY ma_nhan_vien, loai_phep
    `,
      [month]
    );
    const leaveMap = new Map();
    const unpaidLeaveMap = new Map();
    leaveRows.forEach((r) => {
      const t = String(r.type || '').toLowerCase();
      const days = Number(r.leaveDays || 0);
      const isPaidAnnual =
        t.includes('phép năm') ||
        (!t.includes('không lương') && !t.includes('thai sản') && !t.includes('chế độ') && !t.includes('việc riêng') && !t.includes('bệnh'));
      if (isPaidAnnual) {
        leaveMap.set(r.ma_nhan_vien, (leaveMap.get(r.ma_nhan_vien) || 0) + days);
      } else {
        unpaidLeaveMap.set(r.ma_nhan_vien, (unpaidLeaveMap.get(r.ma_nhan_vien) || 0) + days);
      }
    });

    // 4. Lấy tổng số giờ tăng ca (da_duyet) trong tháng (Ngày thường x1.5, Chủ Nhật x2.0 theo Điều 98 BLLĐ 2019)
    // [MySQL Workbench gốc]: DAYOFWEEK(ngay) = 1 (CN)
    const isSundaySql = pool.isPostgres ? 'EXTRACT(DOW FROM ngay) = 0' : 'DAYOFWEEK(ngay) = 1';
    const [otRows] = await pool.query(
      `
      SELECT ma_nhan_vien,
             SUM(so_gio) AS totalOtHours,
             SUM(CASE WHEN ${isSundaySql} THEN so_gio * 2.0 ELSE so_gio * 1.5 END) AS weightedOtHours
      FROM don_tang_ca
      WHERE trang_thai = 'da_duyet' AND ${monthFilterNgay}
      GROUP BY ma_nhan_vien
    `,
      [month]
    );
    const otMap = new Map();
    const weightedOtMap = new Map();
    otRows.forEach((r) => {
      otMap.set(r.ma_nhan_vien, Number(r.totalOtHours || 0));
      weightedOtMap.set(r.ma_nhan_vien, Number(r.weightedOtHours || 0));
    });

    // 5. Tính toán chi tiết cho từng nhân viên
    const upsertPayrollSql = pool.isPostgres
      ? `
        INSERT INTO bang_luong (ma_nhan_vien, thang, luong_co_ban, luong_tang_ca, luong_thuc_nhan, so_ngay_cong, so_gio_ot, khau_tru_bhxh, phu_cap)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (ma_nhan_vien, thang) DO UPDATE SET
          luong_co_ban = EXCLUDED.luong_co_ban,
          luong_tang_ca = EXCLUDED.luong_tang_ca,
          luong_thuc_nhan = EXCLUDED.luong_thuc_nhan,
          so_ngay_cong = EXCLUDED.so_ngay_cong,
          so_gio_ot = EXCLUDED.so_gio_ot,
          khau_tru_bhxh = EXCLUDED.khau_tru_bhxh,
          phu_cap = EXCLUDED.phu_cap
      `
      : `
        INSERT INTO bang_luong (ma_nhan_vien, thang, luong_co_ban, luong_tang_ca, luong_thuc_nhan, so_ngay_cong, so_gio_ot, khau_tru_bhxh, phu_cap)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          luong_co_ban = VALUES(luong_co_ban),
          luong_tang_ca = VALUES(luong_tang_ca),
          luong_thuc_nhan = VALUES(luong_thuc_nhan),
          so_ngay_cong = VALUES(so_ngay_cong),
          so_gio_ot = VALUES(so_gio_ot),
          khau_tru_bhxh = VALUES(khau_tru_bhxh),
          phu_cap = VALUES(phu_cap)
      `;

    for (const emp of employees) {
      const empStandardDays = Number(emp.so_cong_chuan) || standardDays;
      const baseSalary = Number(emp.luong_co_ban) || (emp.chuc_vu === 'Trưởng phòng' ? 25000000 : 16000000);
      const salaryPercentage = emp.phan_tram_luong !== null && emp.phan_tram_luong !== undefined ? Number(emp.phan_tram_luong) : 100;
      const unpaidDays = unpaidLeaveMap.get(emp.ma_nhan_vien) || 0;
      const insuranceSalary =
        emp.loai_hop_dong === 'thoi_vu' || unpaidDays >= 14
          ? 0
          : emp.luong_dong_bao_hiem !== null && emp.luong_dong_bao_hiem !== undefined
            ? Number(emp.luong_dong_bao_hiem)
            : null;
      const rawDays = attMap.get(emp.ma_nhan_vien) || 0;
      const leaveDays = leaveMap.get(emp.ma_nhan_vien) || 0;
      const actualWorkDays = Math.min(empStandardDays, rawDays + leaveDays);

      const otHours = otMap.get(emp.ma_nhan_vien) || 0;
      const weightedOtHours = weightedOtMap.get(emp.ma_nhan_vien) || 0;

      const { effectiveBaseSalary, otPay, insuranceDeduction, allowance, netSalary } = calculateEmployeePayroll({
        baseSalary,
        actualWorkDays,
        standardDays: empStandardDays,
        weightedOtHours,
        position: emp.chuc_vu,
        insuranceSalary,
        salaryPercentage,
      });

      await pool.query(
        upsertPayrollSql,
        [
          emp.ma_nhan_vien,
          month,
          effectiveBaseSalary,
          otPay,
          netSalary,
          actualWorkDays,
          otHours,
          insuranceDeduction,
          allowance,
        ]
      );
    }
  },

  // Lấy dữ liệu chi tiết để gửi Phiếu lương qua Email (kèm email nhân viên + tách giờ OT ngày thường / Chủ Nhật)
  async findForPayslip({ ids, month, departmentId }) {
    let sql = `
      SELECT ${PAYROLL_SELECT_COLS}, e.email AS employeeEmail
      FROM bang_luong p
      JOIN nhan_vien e ON e.ma_nhan_vien = p.ma_nhan_vien
      LEFT JOIN phong_ban d ON d.ma_phong_ban = e.ma_phong_ban
      WHERE 1=1
    `;
    const params = [];
    if (ids && ids.length) {
      sql += ' AND p.ma_bang_luong IN (?)';
      params.push(ids);
    }
    if (month) {
      sql += ' AND p.thang = ?';
      params.push(month);
    }
    if (departmentId) {
      sql += ' AND e.ma_phong_ban = ?';
      params.push(departmentId);
    }
    sql += ' ORDER BY e.ma_phong_ban ASC, e.ma_nhan_vien ASC';

    const [rows] = await pool.query(sql, params);
    if (rows.length === 0) return rows;

    const empIds = [...new Set(rows.map((r) => r.employeeId))];
    const months = [...new Set(rows.map((r) => r.month))];
    const ymExpr = pool.isPostgres ? "TO_CHAR(ngay, 'YYYY-MM')" : "DATE_FORMAT(ngay, '%Y-%m')";
    const sundayExpr = pool.isPostgres ? 'EXTRACT(DOW FROM ngay) = 0' : 'DAYOFWEEK(ngay) = 1';
    const [otRows] = await pool.query(
      `SELECT ma_nhan_vien AS employeeId, ${ymExpr} AS month,
              SUM(CASE WHEN ${sundayExpr} THEN so_gio ELSE 0 END) AS sundayHours,
              SUM(CASE WHEN NOT (${sundayExpr}) THEN so_gio ELSE 0 END) AS normalHours
       FROM don_tang_ca
       WHERE trang_thai = 'da_duyet' AND ma_nhan_vien IN (?) AND ${ymExpr} IN (?)
       GROUP BY ma_nhan_vien, ${ymExpr}`,
      [empIds, months]
    );
    const otMap = new Map(otRows.map((r) => [`${r.employeeId}_${r.month}`, r]));

    return rows.map((r) => {
      const ot = otMap.get(`${r.employeeId}_${r.month}`);
      return {
        ...r,
        otNormalHours: Number(ot?.normalHours || 0),
        otSundayHours: Number(ot?.sundayHours || 0),
      };
    });
  },

  async findAll(month, departmentId) {
    let sql = `
      SELECT ${PAYROLL_SELECT_COLS}
      FROM bang_luong p
      JOIN nhan_vien e ON e.ma_nhan_vien = p.ma_nhan_vien
      LEFT JOIN phong_ban d ON d.ma_phong_ban = e.ma_phong_ban
      WHERE 1=1
    `;
    const params = [];

    if (month) {
      sql += ` AND p.thang = ?`;
      params.push(month);
    }
    if (departmentId) {
      sql += ` AND e.ma_phong_ban = ?`;
      params.push(departmentId);
    }

    sql += ` ORDER BY p.thang DESC, e.ma_phong_ban ASC, e.ma_nhan_vien ASC`;

    const [rows] = await pool.query(sql, params);
    return rows;
  },
};

module.exports = Payroll;
