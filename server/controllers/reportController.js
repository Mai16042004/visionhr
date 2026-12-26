const pool = require('../config/db');
const User = require('../models/User');
const Employee = require('../models/Employee');
const Leave = require('../models/Leave');
const { getVNMonthStr } = require('../utils/vnTime');

// Gộp dữ liệu cho các stat card + chart trên trang Dashboard
async function getDashboardOverview(req, res) {
  try {
    const isPg = pool.isPostgres;
    const sqlCurDate = isPg ? 'CURRENT_DATE' : 'CURDATE()';
    const sqlMonthCur = isPg ? 'EXTRACT(MONTH FROM CURRENT_DATE)::int' : 'MONTH(CURDATE())';
    const sqlYearCur = isPg ? 'EXTRACT(YEAR FROM CURRENT_DATE)::int' : 'YEAR(CURDATE())';
    const sqlMonthCol = (c) => (isPg ? `EXTRACT(MONTH FROM ${c})::int` : `MONTH(${c})`);
    const sqlYearCol = (c) => (isPg ? `EXTRACT(YEAR FROM ${c})::int` : `YEAR(${c})`);
    const sqlDateCol = (c) => (isPg ? `(${c})::date` : `DATE(${c})`);
    const sqlDateFmt = (c) => (isPg ? `TO_CHAR(${c}, 'YYYY-MM-DD')` : `DATE_FORMAT(${c}, '%Y-%m-%d')`);
    const sqlHourCol = (c) => (isPg ? `EXTRACT(HOUR FROM ${c})::int` : `HOUR(${c})`);
    const sqlDateDiff = (a, b) => (isPg ? `(${a}::date - ${b}::date)` : `DATEDIFF(${a}, ${b})`);
    const sqlDayOfWeek = (c) => (isPg ? `(EXTRACT(DOW FROM ${c})::int + 1)` : `DAYOFWEEK(${c})`);
    const weekStartExpr = isPg ? "date_trunc('week', CURRENT_DATE)::date" : 'DATE_SUB(CURDATE(), INTERVAL WEEKDAY(CURDATE()) DAY)';
    const weekEndExpr = isPg ? "(date_trunc('week', CURRENT_DATE)::date + 6)" : 'DATE_ADD(DATE_SUB(CURDATE(), INTERVAL WEEKDAY(CURDATE()) DAY), INTERVAL 6 DAY)';

    // PHÂN QUYỀN 1: DASHBOARD DÀNH CHO NHÂN VIÊN THƯỜNG (Cá nhân hóa 100%)
    if (req.user && req.user.role === 'employee') {
      let empId = req.user.employeeId;
      if (!empId && req.user.id) {
        const [empRows] = await pool.query('SELECT ma_nhan_vien FROM tai_khoan WHERE ma_tai_khoan = ?', [req.user.id]);
        if (empRows.length > 0) empId = empRows[0].ma_nhan_vien;
      }

      if (empId) {
        const [empInfo] = await pool.query(
          `SELECT e.ma_nhan_vien AS id, e.ho_ten AS name, e.ma_so AS code, e.chuc_vu AS position, d.ten_phong_ban AS department
           FROM nhan_vien e LEFT JOIN phong_ban d ON d.ma_phong_ban = e.ma_phong_ban
           WHERE e.ma_nhan_vien = ?`,
          [empId]
        );

        // 1. Số ngày công tháng này
        const [[workDaysRow]] = await pool.query(
          `SELECT COUNT(DISTINCT ${sqlDateCol('ngay')}) AS workDays
           FROM cham_cong
           WHERE ma_nhan_vien = ? AND ${sqlMonthCol('ngay')} = ${sqlMonthCur} AND ${sqlYearCol('ngay')} = ${sqlYearCur}
             AND (trang_thai IS NULL OR trang_thai != 'vang_mat')`,
          [empId]
        );

        // 2. Tổng giờ OT đã duyệt tháng này
        const [[otRow]] = await pool.query(
          `SELECT COALESCE(SUM(so_gio), 0) AS totalOtHours
           FROM don_tang_ca
           WHERE ma_nhan_vien = ? AND trang_thai = 'da_duyet' AND ${sqlMonthCol('ngay')} = ${sqlMonthCur} AND ${sqlYearCol('ngay')} = ${sqlYearCur}`,
          [empId]
        );

        // 3. Phép năm còn lại: dùng chung 1 nguồn với trang Nghỉ phép (quỹ theo hợp đồng, chỉ trừ "Nghỉ phép năm" đã duyệt)
        const leaveSummary = await Leave.getAnnualLeaveSummary(empId);
        const remainingLeaves = leaveSummary.remainingAnnualDays;

        // 4. Lượt chấm công hôm nay
        const [todayAttRows] = await pool.query(
          `SELECT ma_cham_cong, gio_vao, gio_ra, trang_thai, phuong_thuc,
                  CASE
                    WHEN ${sqlHourCol('gio_vao')} < 12 THEN 'Ca Sáng (08:00 - 12:00)'
                    WHEN ${sqlHourCol('gio_vao')} >= 18 THEN 'Ca Tối / Trực đêm (18:00 - 22:00)'
                    ELSE 'Ca Chiều (13:00 - 17:00)'
                  END AS shiftName
           FROM cham_cong
           WHERE ma_nhan_vien = ? AND ngay = ${sqlCurDate}
           ORDER BY ma_cham_cong DESC`,
          [empId]
        );

        // 5. Lịch phân ca tuần này (Thứ 2 đến Thứ 7)
        const [weeklySchedule] = await pool.query(
          `SELECT l.id, ${sqlDateFmt('l.ngay_lam_viec')} AS date,
                  ${sqlDayOfWeek('l.ngay_lam_viec')} AS dayOfWeek,
                  c.ten_ca AS shiftName, c.gio_bat_dau, c.gio_ket_thuc, l.ghi_chu
           FROM lich_lam_viec l
           JOIN ca_lam_viec c ON c.ma_ca = l.ma_ca
           WHERE l.ma_nhan_vien = ?
             AND l.ngay_lam_viec >= ${weekStartExpr}
             AND l.ngay_lam_viec <= ${weekEndExpr}
           ORDER BY l.ngay_lam_viec ASC`,
          [empId]
        );

        // 6. Lịch sử chấm công gần đây (5 ngày gần nhất)
        const [recentLogs] = await pool.query(
          `SELECT ma_cham_cong AS id, ${sqlDateFmt('ngay')} AS date,
                  gio_vao AS checkIn, gio_ra AS checkOut, trang_thai AS status, phuong_thuc AS method
           FROM cham_cong
           WHERE ma_nhan_vien = ?
           ORDER BY ngay DESC, gio_vao DESC LIMIT 5`,
          [empId]
        );

        return res.json({
          isPersonal: true,
          role: 'employee',
          employee: empInfo[0] || null,
          myWorkDays: workDaysRow?.workDays || 0,
          myOtHours: Number(otRow?.totalOtHours || 0),
          myRemainingLeaves: remainingLeaves,
          myAnnualLeaveQuota: leaveSummary.annualQuota,
          myTodayCheckIn: todayAttRows[0] || null,
          todayRecords: todayAttRows,
          weeklySchedule,
          recentLogs,
        });
      }

      // Nhân viên chưa liên kết hồ sơ NV vẫn trả dashboard cá nhân rỗng, không được rơi xuống thống kê toàn công ty
      return res.json({
        isPersonal: true,
        role: 'employee',
        employee: null,
        myWorkDays: 0,
        myOtHours: 0,
        myRemainingLeaves: 12,
        myTodayCheckIn: null,
        todayRecords: [],
        weeklySchedule: [],
        recentLogs: [],
      });
    }

    // PHÂN QUYỀN 2 & 3: QUẢN LÝ BỘ PHẬN (MANAGER) HOẶC TOÀN CÔNG TY (ADMIN / HR)
    let filterDeptId = null;
    let deptName = null;
    if (req.user && req.user.role === 'manager') {
      const mgrDept = await User.resolveManagerDepartment(req.user);
      if (mgrDept && mgrDept.departmentId) {
        filterDeptId = Number(mgrDept.departmentId);
        deptName = mgrDept.departmentName;
      }
    }

    let totalEmployees = 0;
    let workingToday = 0;
    let lateToday = 0;
    let departmentRows = [];

    if (filterDeptId) {
      const [[empRow]] = await pool.query(
        "SELECT COUNT(*) AS totalEmployees FROM nhan_vien WHERE trang_thai = 'dang_lam_viec' AND ma_phong_ban = ?",
        [filterDeptId]
      );
      totalEmployees = empRow.totalEmployees;

      const [[workRow]] = await pool.query(
        `SELECT COUNT(DISTINCT a.ma_nhan_vien) AS workingToday
         FROM cham_cong a
         INNER JOIN nhan_vien e ON e.ma_nhan_vien = a.ma_nhan_vien
         WHERE a.ngay = ${sqlCurDate} AND e.ma_phong_ban = ?
           AND (a.trang_thai IS NULL OR a.trang_thai != 'vang_mat')`,
        [filterDeptId]
      );
      workingToday = workRow.workingToday;

      const [[lateRow]] = await pool.query(
        `SELECT COUNT(*) AS lateToday
         FROM cham_cong a
         INNER JOIN nhan_vien e ON e.ma_nhan_vien = a.ma_nhan_vien
         WHERE a.ngay = ${sqlCurDate} AND a.trang_thai = 'di_muon' AND e.ma_phong_ban = ?`,
        [filterDeptId]
      );
      lateToday = lateRow.lateToday;

      const [deptRows] = await pool.query(
        `SELECT d.ten_phong_ban AS name, COUNT(e.ma_nhan_vien) AS value
         FROM phong_ban d
         LEFT JOIN nhan_vien e ON e.ma_phong_ban = d.ma_phong_ban AND e.trang_thai = 'dang_lam_viec'
         WHERE d.ma_phong_ban = ?
         GROUP BY d.ma_phong_ban, d.ten_phong_ban`,
        [filterDeptId]
      );
      departmentRows = deptRows;
    } else {
      const [[empRow]] = await pool.query("SELECT COUNT(*) AS totalEmployees FROM nhan_vien WHERE trang_thai = 'dang_lam_viec'");
      totalEmployees = empRow.totalEmployees;

      const [[workRow]] = await pool.query(
        `SELECT COUNT(DISTINCT ma_nhan_vien) AS workingToday FROM cham_cong WHERE ngay = ${sqlCurDate} AND (trang_thai IS NULL OR trang_thai != 'vang_mat')`
      );
      workingToday = workRow.workingToday;

      const [[lateRow]] = await pool.query(`SELECT COUNT(*) AS lateToday FROM cham_cong WHERE ngay = ${sqlCurDate} AND trang_thai = 'di_muon'`);
      lateToday = lateRow.lateToday;

      const [deptRows] = await pool.query(`
        SELECT d.ten_phong_ban AS name, COUNT(e.ma_nhan_vien) AS value
        FROM phong_ban d
        LEFT JOIN nhan_vien e ON e.ma_phong_ban = d.ma_phong_ban AND e.trang_thai = 'dang_lam_viec'
        GROUP BY d.ma_phong_ban, d.ten_phong_ban
      `);
      departmentRows = deptRows;
    }

    res.json({
      isPersonal: false,
      isManager: Boolean(filterDeptId),
      departmentName: deptName,
      totalEmployees,
      workingToday,
      absentToday: Math.max(0, totalEmployees - workingToday),
      lateToday,
      attendanceTrend: [],
      departmentBreakdown: departmentRows,
    });
  } catch (err) {
    console.error('[ReportController] dashboard-overview error:', err);
    res.status(500).json({ message: 'Lỗi khi tải dữ liệu dashboard: ' + err.message });
  }
}

// Thống kê hiệu suất hoàn thành công việc và KPI chi tiết từng nhân viên
async function getKpiOverview(req, res) {
  try {
    let { month, departmentId } = req.query;
    const currentMonth = month || getVNMonthStr(); // Format: YYYY-MM

    if (req.user && req.user.role === 'manager') {
      const mgrDept = await User.resolveManagerDepartment(req.user);
      if (mgrDept && mgrDept.departmentId) {
        departmentId = String(mgrDept.departmentId);
      }
    }

    // 1. Lấy danh sách nhân viên đang làm việc từ RAM Cache (không kéo lại du_lieu_khuon_mat từ Neon)
    const allEmployees = await Employee.findAll();
    const employees = allEmployees
      .filter((e) => {
        if (e.status && e.status !== 'dang_lam_viec') return false;
        if (departmentId && departmentId !== 'all' && Number(e.department_id) !== Number(departmentId)) {
          return false;
        }
        return true;
      })
      .map((e) => ({
        id: e.id,
        code: e.code,
        name: e.name,
        position: e.position,
        departmentId: e.department_id,
        department: e.department,
        face_data: e.face_data,
      }));

    // 2. Lấy dữ liệu chấm công trong tháng
    const monthFilterNgay = pool.isPostgres ? "TO_CHAR(ngay, 'YYYY-MM') = ?" : "DATE_FORMAT(ngay, '%Y-%m') = ?";
    const [attendances] = await pool.query(
      `SELECT ma_nhan_vien, ngay, gio_vao, gio_ra, trang_thai
       FROM cham_cong
       WHERE ${monthFilterNgay}`,
      [currentMonth]
    );

    // 3. Lấy dữ liệu OT đã duyệt trong tháng
    const [overtimes] = await pool.query(
      `SELECT ma_nhan_vien, so_gio
       FROM don_tang_ca
       WHERE ${monthFilterNgay} AND trang_thai = 'da_duyet'`,
      [currentMonth]
    );

    // 4. Lấy lịch làm việc thực tế trong tháng từ lich_lam_viec
    const monthFilterSchedule = pool.isPostgres
      ? "TO_CHAR(ngay_lam_viec, 'YYYY-MM') = ?"
      : "DATE_FORMAT(ngay_lam_viec, '%Y-%m') = ?";
    const [schedules] = await pool.query(
      `SELECT ma_nhan_vien, ngay_lam_viec
       FROM lich_lam_viec
       WHERE ${monthFilterSchedule}`,
      [currentMonth]
    );

    // Tính toán KPI 100% từ dữ liệu chấm công, lịch ca và OT thực tế (không tạo dữ liệu giả)
    const employeeKpis = employees.map((emp) => {
      const empAtt = attendances.filter((a) => Number(a.ma_nhan_vien) === Number(emp.id));
      const empOt = overtimes.filter((o) => Number(o.ma_nhan_vien) === Number(emp.id));
      const empSched = schedules.filter((s) => Number(s.ma_nhan_vien) === Number(emp.id));

      const workingDays = new Set(
        empAtt
          .filter((a) => a.trang_thai !== 'vang_mat')
          .map((a) => (a.ngay instanceof Date ? a.ngay.toISOString().slice(0, 10) : String(a.ngay).slice(0, 10)))
      ).size;
      const scheduledDays = new Set(empSched.map((s) => (s.ngay_lam_viec instanceof Date ? s.ngay_lam_viec.toISOString().slice(0, 10) : String(s.ngay_lam_viec).slice(0, 10)))).size;
      const onTimeDays = empAtt.filter((a) => a.trang_thai === 'dung_gio').length;
      const lateDays = empAtt.filter((a) => a.trang_thai === 'di_muon').length;
      const totalOtHours = empOt.reduce((sum, o) => sum + Number(o.so_gio || 0), 0);

      const hasWorkData = workingDays > 0 || totalOtHours > 0;
      const totalTasks = Math.max(scheduledDays, workingDays);
      const completedTasks = workingDays;
      const taskCompletionRate = totalTasks > 0 ? Math.min(100, Math.round((completedTasks / totalTasks) * 100)) : 0;
      const punctualityScore = workingDays > 0 ? Math.round((onTimeDays / (onTimeDays + lateDays || 1)) * 100) : 0;
      const otBonus = Math.min(100, totalOtHours * 10);

      const overallKpi = hasWorkData
        ? Math.min(100, Math.round(taskCompletionRate * 0.55 + punctualityScore * 0.35 + otBonus * 0.1))
        : 0;

      let grade = 'N/A';
      let gradeLabel = 'Chưa có dữ liệu';
      let gradeColor = '#64748b';
      if (hasWorkData) {
        if (overallKpi >= 90) {
          grade = 'A';
          gradeLabel = 'Xuất sắc';
          gradeColor = '#16a34a';
        } else if (overallKpi >= 80) {
          grade = 'B';
          gradeLabel = 'Tốt';
          gradeColor = '#2563eb';
        } else if (overallKpi >= 65) {
          grade = 'C';
          gradeLabel = 'Đạt yêu cầu';
          gradeColor = '#d97706';
        } else {
          grade = 'D';
          gradeLabel = 'Cần cải thiện';
          gradeColor = '#dc2626';
        }
      }

      let avatar = null;
      if (emp.face_data) {
        try {
          const parsed = typeof emp.face_data === 'string' ? JSON.parse(emp.face_data) : emp.face_data;
          avatar = parsed.image || null;
        } catch {}
      }

      return {
        id: emp.id,
        code: emp.code,
        name: emp.name,
        position: emp.position || 'Nhân viên',
        department: emp.department || 'Chưa phân bổ',
        departmentId: emp.departmentId,
        avatar,
        totalTasks,
        completedTasks,
        inProgressTasks: Math.max(0, totalTasks - completedTasks),
        taskCompletionRate,
        workingDays,
        onTimeDays,
        lateDays,
        punctualityScore,
        totalOtHours,
        overallKpi,
        grade,
        gradeLabel,
        gradeColor,
      };
    });

    const totalEmployees = employeeKpis.length;
    const evaluated = employeeKpis.filter((k) => k.grade !== 'N/A');
    const avgKpi = evaluated.length > 0 ? Math.round(evaluated.reduce((acc, k) => acc + k.overallKpi, 0) / evaluated.length) : 0;
    const avgTaskCompletion = evaluated.length > 0 ? Math.round(evaluated.reduce((acc, k) => acc + k.taskCompletionRate, 0) / evaluated.length) : 0;
    const gradeCounts = {
      A: employeeKpis.filter((k) => k.grade === 'A').length,
      B: employeeKpis.filter((k) => k.grade === 'B').length,
      C: employeeKpis.filter((k) => k.grade === 'C').length,
      D: employeeKpis.filter((k) => k.grade === 'D').length,
    };

    res.json({
      month: currentMonth,
      totalEmployees,
      avgKpi,
      avgTaskCompletion,
      gradeCounts,
      employeeKpis,
    });
  } catch (err) {
    console.error('[ReportController] kpi-overview error:', err);
    res.status(500).json({ message: 'Lỗi khi tính toán thống kê KPI: ' + err.message });
  }
}

module.exports = {
  getDashboardOverview,
  getKpiOverview,
};
