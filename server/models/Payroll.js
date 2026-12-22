const pool = require('../config/db');
const Schedule = require('./Schedule');
const { calculateEmployeePayroll } = require('../services/payrollService');
const {
  getLaborPolicy,
  getHolidaySet,
  enumerateWorkingDatesInMonth,
  classifyLeaveType,
} = require('../services/laborPolicyService');
const { getVNMonthStr } = require('../utils/vnTime');

let decimalWorkDaysEnsured = false;

async function ensureDecimalWorkDaysColumn() {
  if (decimalWorkDaysEnsured) return;
  try {
    if (pool.isPostgres) {
      await pool.query('ALTER TABLE bang_luong ALTER COLUMN so_ngay_cong TYPE NUMERIC(5,1)');
    } else {
      await pool.query('ALTER TABLE bang_luong MODIFY COLUMN so_ngay_cong DECIMAL(5,1) DEFAULT 0');
    }
    decimalWorkDaysEnsured = true;
  } catch (err) {
    console.warn('[Payroll.ensureDecimalWorkDaysColumn] warning:', err.message);
    decimalWorkDaysEnsured = true;
  }
}

function computeShiftWorkUnit(shiftStart, shiftEnd, shiftName = '') {
  const nameLower = String(shiftName || '').toLowerCase();
  if (nameLower.includes('hành chính')) return 1.0;
  if (shiftStart && shiftEnd) {
    const [sh, sm] = String(shiftStart).split(':').map(Number);
    const [eh, em] = String(shiftEnd).split(':').map(Number);
    if (Number.isFinite(sh) && Number.isFinite(eh)) {
      let mins = eh * 60 + (em || 0) - (sh * 60 + (sm || 0));
      if (mins <= 0) mins += 24 * 60;
      // Trừ 60 phút nghỉ trưa nếu ca vắt qua khung 12:00 - 13:00
      if (sh < 12 && eh >= 14) mins -= 60;
      const hours = mins / 60;
      return hours <= 5.5 ? 0.5 : 1.0;
    }
  }
  if (nameLower.includes('sáng') || nameLower.includes('chiều') || nameLower.includes('tối')) {
    return 0.5;
  }
  return 1.0;
}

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
    await ensureDecimalWorkDaysColumn();
    const [policy, holidaySet] = await Promise.all([getLaborPolicy(), getHolidaySet()]);
    const standardDays = Number(policy.internalRules?.standardWorkDaysPerMonth || 26);
    const weekdayMul = Number(policy.overtimeRates?.weekdayMultiplier || 1.5);
    const weekendMul = Number(policy.overtimeRates?.weekendMultiplier || 2.0);
    const holidayMul = Number(policy.overtimeRates?.holidayMultiplier || 3.0);
    const unpaidThreshold = Number(policy.insurance?.unpaidThresholdWorkingDays || 14);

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

    // 2. Lấy chi tiết từng ngày đi làm từ cham_cong + ca làm việc để tính đúng hệ số công (Ca Hành chính 8h = 1.0 công, Ca gãy 4h = 0.5 công)
    const monthFilterNgay = pool.isPostgres ? "TO_CHAR(a.ngay, 'YYYY-MM') = ?" : "DATE_FORMAT(a.ngay, '%Y-%m') = ?";
    const dateFmtA = pool.isPostgres ? "TO_CHAR(a.ngay, 'YYYY-MM-DD')" : "DATE_FORMAT(a.ngay, '%Y-%m-%d')";
    const dateColA = pool.isPostgres ? 'a.ngay::date' : 'DATE(a.ngay)';
    const dateColL = pool.isPostgres ? 'l.ngay_lam_viec::date' : 'DATE(l.ngay_lam_viec)';
    const [attRows] = await pool.query(
      `
      SELECT a.ma_nhan_vien, ${dateFmtA} AS workDate,
             ca.ten_ca AS shiftName, ca.gio_bat_dau AS shiftStart, ca.gio_ket_thuc AS shiftEnd
      FROM cham_cong a
      LEFT JOIN lich_lam_viec l ON l.ma_nhan_vien = a.ma_nhan_vien AND ${dateColL} = ${dateColA}
      LEFT JOIN ca_lam_viec ca ON ca.ma_ca = l.ma_ca
      WHERE ${monthFilterNgay} AND (a.trang_thai IS NULL OR a.trang_thai != 'vang_mat')
    `,
      [month]
    );

    const attDatesByEmp = new Map(); // empId -> Map<dateStr, workUnit (0.5 or 1.0)>
    for (const r of attRows) {
      if (!attDatesByEmp.has(r.ma_nhan_vien)) attDatesByEmp.set(r.ma_nhan_vien, new Map());
      const unit = computeShiftWorkUnit(r.shiftStart, r.shiftEnd, r.shiftName);
      const dayMap = attDatesByEmp.get(r.ma_nhan_vien);
      // Nếu 1 ngày làm 2 ca gãy -> cộng dồn tối đa 1.0 công
      const prev = dayMap.get(r.workDate) || 0;
      dayMap.set(r.workDate, Math.min(1.0, prev + unit));
    }

    // 3. Lấy đơn nghỉ phép đã duyệt giao với tháng đang tính (tách 4 loại chuẩn, KHÔNG tính trùng ngày đã đi làm & loại Chủ Nhật/Lễ)
    const [myYear, myMonth] = month.split('-').map(Number);
    const lastDayOfMonth = new Date(myYear, myMonth, 0).getDate();
    const monthStartStr = `${month}-01`;
    const monthEndStr = `${month}-${String(lastDayOfMonth).padStart(2, '0')}`;
    const fromFmt = pool.isPostgres ? "TO_CHAR(tu_ngay, 'YYYY-MM-DD')" : "DATE_FORMAT(tu_ngay, '%Y-%m-%d')";
    const toFmt = pool.isPostgres ? "TO_CHAR(den_ngay, 'YYYY-MM-DD')" : "DATE_FORMAT(den_ngay, '%Y-%m-%d')";
    const fromCol = pool.isPostgres ? 'tu_ngay::date' : 'DATE(tu_ngay)';
    const toCol = pool.isPostgres ? 'den_ngay::date' : 'DATE(den_ngay)';

    const [leaveRows] = await pool.query(
      `
      SELECT ma_nhan_vien, loai_phep AS type, ${fromFmt} AS fromDate, ${toFmt} AS toDate
      FROM don_nghi_phep
      WHERE trang_thai = 'da_duyet' AND ${fromCol} <= ? AND ${toCol} >= ?
    `,
      [monthEndStr, monthStartStr]
    );

    const paidLeaveDatesByEmp = new Map(); // empId -> Set<dateStr>
    const unpaidDatesByEmp = new Map(); // empId -> Set<dateStr>
    const maternityDatesByEmp = new Map(); // empId -> Set<dateStr>

    for (const r of leaveRows) {
      const workingDates = enumerateWorkingDatesInMonth(r.fromDate, r.toDate, month, holidaySet);
      const cat = classifyLeaveType(r.type);
      const isMaternity = String(r.type || '').toLowerCase().includes('thai sản');
      for (const ds of workingDates) {
        if (cat === 'annual_paid' || cat === 'special_paid') {
          if (!paidLeaveDatesByEmp.has(r.ma_nhan_vien)) paidLeaveDatesByEmp.set(r.ma_nhan_vien, new Set());
          paidLeaveDatesByEmp.get(r.ma_nhan_vien).add(ds);
        } else {
          if (!unpaidDatesByEmp.has(r.ma_nhan_vien)) unpaidDatesByEmp.set(r.ma_nhan_vien, new Set());
          unpaidDatesByEmp.get(r.ma_nhan_vien).add(ds);
          if (isMaternity) {
            if (!maternityDatesByEmp.has(r.ma_nhan_vien)) maternityDatesByEmp.set(r.ma_nhan_vien, new Set());
            maternityDatesByEmp.get(r.ma_nhan_vien).add(ds);
          }
        }
      }
    }

    // Các ngày nghỉ Lễ hưởng nguyên lương rơi vào tháng này (trừ Chủ Nhật)
    const monthPaidHolidays = (policy.holidays || [])
      .filter((h) => h.paid !== false && h.date.startsWith(`${month}-`))
      .filter((h) => {
        const [y, m, d] = h.date.split('-').map(Number);
        return new Date(y, m - 1, d, 12, 0, 0).getDay() !== 0;
      })
      .map((h) => h.date);

    // 4. Lấy chi tiết đơn tăng ca (da_duyet) trong tháng (Ngày thường x1.5, Chủ Nhật x2.0, Ngày Lễ x3.0 theo Điều 98 BLLĐ 2019)
    const monthFilterOt = pool.isPostgres ? "TO_CHAR(ngay, 'YYYY-MM') = ?" : "DATE_FORMAT(ngay, '%Y-%m') = ?";
    const otDateFmt = pool.isPostgres ? "TO_CHAR(ngay, 'YYYY-MM-DD')" : "DATE_FORMAT(ngay, '%Y-%m-%d')";
    const [otRows] = await pool.query(
      `
      SELECT ma_nhan_vien, ${otDateFmt} AS otDate, so_gio AS hours
      FROM don_tang_ca
      WHERE trang_thai = 'da_duyet' AND ${monthFilterOt}
    `,
      [month]
    );
    const otMap = new Map();
    const weightedOtMap = new Map();
    for (const r of otRows) {
      const hrs = Number(r.hours || 0);
      const isHoliday = holidaySet.has(r.otDate);
      const [y, m, d] = String(r.otDate || '').split('-').map(Number);
      const isSunday = y && m && d ? new Date(y, m - 1, d, 12, 0, 0).getDay() === 0 : false;
      const mul = isHoliday ? holidayMul : isSunday ? weekendMul : weekdayMul;
      otMap.set(r.ma_nhan_vien, (otMap.get(r.ma_nhan_vien) || 0) + hrs);
      weightedOtMap.set(r.ma_nhan_vien, (weightedOtMap.get(r.ma_nhan_vien) || 0) + hrs * mul);
    }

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

      const dayMap = attDatesByEmp.get(emp.ma_nhan_vien) || new Map();
      const paidLeaveSet = paidLeaveDatesByEmp.get(emp.ma_nhan_vien) || new Set();
      const unpaidSet = unpaidDatesByEmp.get(emp.ma_nhan_vien) || new Set();
      const maternitySet = maternityDatesByEmp.get(emp.ma_nhan_vien) || new Set();

      // 1) Công đi làm thực tế (Ca Hành chính = 1.0, Ca gãy 4h = 0.5)
      let workedDays = 0;
      let holidayWorkedBonusHours = 0;
      for (const [dateStr, unit] of dayMap.entries()) {
        workedDays += unit;
        // Nếu nhân viên đi làm đúng ngày Lễ -> hưởng lương x3 (100% đã tính trong công + 200% cộng vào OT)
        if (holidaySet.has(dateStr)) {
          holidayWorkedBonusHours += unit * 8 * Math.max(0, holidayMul - 1);
        }
      }

      // 2) Công nghỉ phép năm & việc riêng hưởng lương (KHÔNG cộng trùng ngày đã đi làm)
      let paidLeaveDays = 0;
      for (const ds of paidLeaveSet) {
        if (!dayMap.has(ds)) paidLeaveDays += 1;
      }

      // 3) Công nghỉ Lễ hưởng nguyên lương (chỉ cộng nếu nhân viên có chấm công/hoạt động trong tháng và chưa tính trùng ngày đi làm)
      let paidHolidayDays = 0;
      if (workedDays > 0 || paidLeaveDays > 0) {
        for (const hDate of monthPaidHolidays) {
          if (!dayMap.has(hDate) && !paidLeaveSet.has(hDate) && !unpaidSet.has(hDate)) {
            paidHolidayDays += 1;
          }
        }
      }

      const actualWorkDays = Math.min(empStandardDays, Math.round((workedDays + paidLeaveDays + paidHolidayDays) * 10) / 10);

      // Quy tắc Bảo hiểm (Luật BHXH 2024): nghỉ không lương / BHXH >= 14 ngày làm việc/tháng -> chỉ miễn 8% BHXH & 1% BHTN (giữ BHYT 1.5%, trừ thai sản/thời vụ/thử việc)
      const unpaidDays = unpaidSet.size;
      const isNoInsuranceContract = emp.loai_hop_dong === 'thoi_vu' || emp.loai_hop_dong === 'thu_viec';
      const exemptSocialUnemployment = unpaidDays >= unpaidThreshold;
      const exemptBhyt = isNoInsuranceContract || maternitySet.size >= unpaidThreshold || (exemptSocialUnemployment && Boolean(policy.insurance?.exemptBhytOnUnpaidThreshold));
      const insuranceSalary =
        emp.luong_dong_bao_hiem !== null && emp.luong_dong_bao_hiem !== undefined
          ? Number(emp.luong_dong_bao_hiem)
          : null;

      const otHours = (otMap.get(emp.ma_nhan_vien) || 0) + (holidayWorkedBonusHours > 0 ? Math.round((holidayWorkedBonusHours / Math.max(1, holidayMul - 1)) * 10) / 10 : 0);
      const weightedOtHours = (weightedOtMap.get(emp.ma_nhan_vien) || 0) + holidayWorkedBonusHours;

      const { effectiveBaseSalary, otPay, insuranceDeduction, allowance, netSalary } = calculateEmployeePayroll({
        baseSalary,
        actualWorkDays,
        standardDays: empStandardDays,
        weightedOtHours,
        position: emp.chuc_vu,
        insuranceSalary,
        salaryPercentage,
        insuranceRates: policy.insurance,
        exemptSocialUnemployment,
        exemptBhyt,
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
