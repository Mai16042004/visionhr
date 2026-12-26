const Schedule = require('../models/Schedule');
const Employee = require('../models/Employee');
const Contract = require('../models/Contract');
const User = require('../models/User');
const pool = require('../config/db');
const { getVNDateStr } = require('../utils/vnTime');
const { notifyEmployee } = require('../services/notificationService');
const { sendShiftChangeEmail } = require('../services/emailService');

// Ngày hôm nay theo múi giờ Việt Nam (YYYY-MM-DD)
function getTodayDateStr(refDate = new Date()) {
  return getVNDateStr(refDate);
}

function formatVNDate(dateStr) {
  const [y, m, d] = String(dateStr || '').slice(0, 10).split('-');
  return d && m && y ? `${d}/${m}/${y}` : dateStr;
}

// Kiểm tra hợp đồng hiệu lực của nhân viên trước khi cho phép phân ca (chặn nếu HĐ đã hết hạn hoặc phân vượt ngày hết hạn)
async function assertEmployeeContractAllowsSchedule(employeeId, startDate, endDate, todayStr) {
  const emp = await Employee.findById(Number(employeeId));
  if (!emp) {
    const err = new Error(`Không tìm thấy nhân viên ID #${employeeId}.`);
    err.status = 404;
    throw err;
  }
  if (emp.status === 'da_nghi_viec') {
    const err = new Error(`Nhân viên ${emp.name} (${emp.code}) đã nghỉ việc, không thể phân lịch làm việc.`);
    err.status = 400;
    throw err;
  }

  const effExpr = pool.isPostgres ? "TO_CHAR(ngay_hieu_luc, 'YYYY-MM-DD')" : "DATE_FORMAT(ngay_hieu_luc, '%Y-%m-%d')";
  const expExpr = pool.isPostgres ? "TO_CHAR(ngay_het_han, 'YYYY-MM-DD')" : "DATE_FORMAT(ngay_het_han, '%Y-%m-%d')";
  const [contracts] = await pool.query(
    `SELECT ma_hop_dong AS id, so_hop_dong AS contractCode, trang_thai AS status,
            ${effExpr} AS effectiveDate, ${expExpr} AS expireDate
     FROM hop_dong_lao_dong
     WHERE ma_nhan_vien = ? AND trang_thai != 'da_cham_dut'
     ORDER BY ma_hop_dong DESC`,
    [Number(employeeId)]
  );

  if (contracts.length === 0) {
    const err = new Error(
      `Nhân viên ${emp.name} (${emp.code}) chưa có hợp đồng lao động đang hiệu lực (hoặc đã thanh lý). Vui lòng tạo/gia hạn hợp đồng trước khi phân lịch.`
    );
    err.status = 400;
    throw err;
  }

  const validContract = contracts.find((c) => {
    if (c.status === 'het_han') return false;
    if (c.expireDate && c.expireDate < todayStr) return false;
    if (c.effectiveDate && startDate < c.effectiveDate) return false;
    if (c.expireDate && endDate > c.expireDate) return false;
    return true;
  });

  if (!validContract) {
    const latest = contracts[0];
    if (latest.status === 'het_han' || (latest.expireDate && latest.expireDate < todayStr)) {
      const err = new Error(
        `Hợp đồng ${latest.contractCode} của ${emp.name} (${emp.code}) đã hết hạn từ ngày ${formatVNDate(
          latest.expireDate
        )}. Không thể phân lịch làm việc cho tới khi gia hạn hợp đồng!`
      );
      err.status = 400;
      throw err;
    }
    if (latest.expireDate && endDate > latest.expireDate) {
      const err = new Error(
        `Không thể phân lịch tới ngày ${formatVNDate(endDate)} vì hợp đồng ${latest.contractCode} của ${emp.name} (${emp.code}) hết hạn vào ${formatVNDate(
          latest.expireDate
        )}. Vui lòng gia hạn hợp đồng trước!`
      );
      err.status = 400;
      throw err;
    }
    if (latest.effectiveDate && startDate < latest.effectiveDate) {
      const err = new Error(
        `Không thể phân lịch trước ngày hiệu lực hợp đồng (${formatVNDate(latest.effectiveDate)}) của ${emp.name} (${emp.code}).`
      );
      err.status = 400;
      throw err;
    }
  }

  return emp;
}

// Lấy lịch làm việc của chính nhân viên đang đăng nhập
async function getMySchedule(req, res) {
  try {
    let employee = null;
    if (req.user && req.user.employeeId) {
      employee = await Employee.findById(req.user.employeeId);
    }
    if (!employee && req.user && req.user.id) {
      employee = await Employee.findByAccountId(req.user.id);
    }
    if (!employee) {
      return res.status(404).json({ message: 'Tài khoản chưa được liên kết với hồ sơ nhân viên.' });
    }

    const { startDate, endDate } = req.query;
    const schedules = await Schedule.findByEmployeeId(employee.id, startDate, endDate);
    res.json({
      employee: {
        id: employee.id,
        code: employee.code,
        name: employee.name,
        position: employee.position,
        department: employee.department,
      },
      schedules,
    });
  } catch (err) {
    console.error('[ScheduleController] getMySchedule error:', err);
    res.status(500).json({ message: 'Lỗi khi tải lịch làm việc cá nhân: ' + err.message });
  }
}

// Lấy danh sách lịch phân ca (cho Manager / HR / Admin)
async function getSchedules(req, res) {
  try {
    let { departmentId, startDate, endDate, employeeId } = req.query;

    if (req.user && req.user.role === 'employee') {
      let myEmpId = req.user.employeeId || null;
      if (!myEmpId && req.user.id) {
        const emp = await Employee.findByAccountId(req.user.id);
        myEmpId = emp?.id || null;
      }
      if (!myEmpId) return res.json([]);
      employeeId = myEmpId;
      departmentId = undefined;
    } else if (req.user && req.user.role === 'manager') {
      const mgrDept = await User.resolveManagerDepartment(req.user);
      if (mgrDept && mgrDept.departmentId) {
        departmentId = mgrDept.departmentId;
      }
    }

    const schedules = await Schedule.findAll({
      departmentId: departmentId ? Number(departmentId) : undefined,
      startDate,
      endDate,
      employeeId: employeeId ? Number(employeeId) : undefined,
    });

    res.json(schedules);
  } catch (err) {
    console.error('[ScheduleController] getSchedules error:', err);
    res.status(500).json({ message: 'Lỗi khi tải lịch làm việc: ' + err.message });
  }
}

// Phân ca cho một ngày cụ thể (chỉ cho phép xếp lịch / thêm ca từ tuần kế tiếp trở đi)
async function assignSchedule(req, res) {
  try {
    const { employeeId, shiftId, date, note, customOtHours } = req.body;
    if (!employeeId || !shiftId || !date) {
      return res.status(400).json({ message: 'Vui lòng cung cấp đầy đủ Nhân viên, Ca làm việc và Ngày làm việc.' });
    }

    const cleanDate = String(date).slice(0, 10);
    const todayStr = getTodayDateStr();
    if (cleanDate < todayStr) {
      return res.status(400).json({
        message: `Không thể sửa đổi hoặc phân ca cho ngày trong quá khứ (chỉ điều chỉnh từ hôm nay ${formatVNDate(
          todayStr
        )} trở đi).`,
      });
    }

    const emp = await assertEmployeeContractAllowsSchedule(employeeId, cleanDate, cleanDate, todayStr);

    // Nếu là Quản lý bộ phận: chỉ được phân lịch cho nhân viên thuộc phòng ban mình quản lý
    if (req.user && req.user.role === 'manager') {
      const mgrDept = await User.resolveManagerDepartment(req.user);
      if (mgrDept?.departmentId && emp && Number(emp.department_id) !== Number(mgrDept.departmentId)) {
        return res.status(403).json({ message: 'Bạn chỉ được phép phân ca cho nhân viên thuộc phòng ban mình quản lý.' });
      }
    }

    await Schedule.assign({
      employeeId: Number(employeeId),
      shiftId: Number(shiftId),
      date: cleanDate,
      note,
      customOtHours,
      assignedBy: req.user ? req.user.id : null,
    });

    const [y, m, d] = cleanDate.split('-').map(Number);
    const isSunday = new Date(y, m - 1, d, 12, 0, 0).getDay() === 0;

    notifyEmployee(Number(employeeId), {
      title: isSunday ? 'Phân công ca Chủ Nhật (OT 200%)' : 'Cập nhật ca làm việc',
      message: `Lịch làm việc ngày ${formatVNDate(cleanDate)} của bạn vừa được ${req.user?.name || 'Quản lý / HR'} cập nhật.`,
      type: 'attendance',
      link: '/my-schedule',
      excludeUserId: req.user?.id,
    }).catch(() => {});

    // Tự động gửi Email thông báo đổi ca / tăng ca Chủ Nhật (chạy ngầm để không làm chậm thao tác lưu)
    if (emp?.email) {
      pool
        .query('SELECT ten_ca, gio_bat_dau, gio_ket_thuc FROM ca_lam_viec WHERE ma_ca = ? LIMIT 1', [Number(shiftId)])
        .then(([sRows]) => {
          const sh = sRows[0];
          const otHoursNum = Number(customOtHours) === 2 ? 2 : 4;
          const rangeMatch = String(note || '').match(/(\d{2}:\d{2}\s*-\s*\d{2}:\d{2})/);
          const otRange = rangeMatch
            ? rangeMatch[1].replace(/\s+/g, ' ')
            : otHoursNum === 2
              ? '08:00 - 10:00'
              : '08:00 - 12:00';
          const shiftName = isSunday ? `Tăng ca Chủ Nhật (+${otHoursNum} giờ)` : sh?.ten_ca || `Ca #${shiftId}`;
          const shiftTime = isSunday
            ? otRange
            : sh?.gio_bat_dau && sh?.gio_ket_thuc
              ? `${String(sh.gio_bat_dau).slice(0, 5)} - ${String(sh.gio_ket_thuc).slice(0, 5)}`
              : '';
          return sendShiftChangeEmail({
            to: emp.email,
            employeeName: emp.name,
            employeeCode: emp.code,
            dateLabel: formatVNDate(cleanDate),
            shiftName,
            shiftTime,
            note,
            changedBy: req.user?.name || 'Quản lý / Phòng Nhân sự',
            isSunday,
            reqOrigin: req.headers.origin,
          });
        })
        .catch(() => {});
    }

    res.json({
      success: true,
      isOvertime: isSunday,
      message: isSunday
        ? 'Đã xếp ca làm thêm Chủ Nhật và tự động đồng bộ sang danh sách Tăng ca (OT) hưởng 200% lương!'
        : 'Phân ca làm việc thành công.',
    });
  } catch (err) {
    console.error('[ScheduleController] assignSchedule error:', err);
    res.status(err.status || 500).json({ message: err.status ? err.message : 'Lỗi khi phân ca: ' + err.message });
  }
}

// Phân ca hàng loạt theo khoảng ngày (chỉ áp dụng từ tuần kế tiếp trở đi)
async function bulkAssignSchedule(req, res) {
  try {
    const { employeeIds, shiftId, startDate, endDate, note } = req.body;
    if (!employeeIds || !employeeIds.length || !shiftId || !startDate || !endDate) {
      return res.status(400).json({ message: 'Vui lòng chọn danh sách nhân viên, ca làm việc và khoảng ngày bắt đầu - kết thúc.' });
    }

    const cleanStart = String(startDate).slice(0, 10);
    const cleanEnd = String(endDate).slice(0, 10);
    const todayStr = getTodayDateStr();

    if (cleanStart < todayStr || cleanEnd < cleanStart) {
      return res.status(400).json({
        message: `Điều chỉnh ca theo khoảng ngày chỉ áp dụng từ hôm nay (${formatVNDate(
          todayStr
        )}) trở đi và Ngày kết thúc phải sau Ngày bắt đầu.`,
      });
    }

    for (const empId of employeeIds) {
      await assertEmployeeContractAllowsSchedule(empId, cleanStart, cleanEnd, todayStr);
    }

    const affected = await Schedule.bulkAssign({
      employeeIds: employeeIds.map(Number),
      shiftId: Number(shiftId),
      startDate: cleanStart,
      endDate: cleanEnd,
      note,
      assignedBy: req.user ? req.user.id : null,
    });

    const uniqueEmpIds = Array.from(new Set(employeeIds.map(Number)));
    Promise.all(
      uniqueEmpIds.map((empId) =>
        notifyEmployee(empId, {
          title: 'Cập nhật lịch làm việc theo đợt',
          message: `Bạn vừa được phân ca làm việc từ ngày ${formatVNDate(cleanStart)} đến ${formatVNDate(cleanEnd)}.`,
          type: 'attendance',
          link: '/my-schedule',
          excludeUserId: req.user?.id,
        })
      )
    ).catch(() => {});

    // Gửi 1 email tổng hợp duy nhất cho mỗi nhân viên trong đợt đổi ca (không spam từng ngày)
    pool
      .query('SELECT ten_ca, gio_bat_dau, gio_ket_thuc FROM ca_lam_viec WHERE ma_ca = ? LIMIT 1', [Number(shiftId)])
      .then(async ([sRows]) => {
        const sh = sRows[0];
        const shiftName = sh?.ten_ca || `Ca #${shiftId}`;
        const shiftTime =
          sh?.gio_bat_dau && sh?.gio_ket_thuc
            ? `${String(sh.gio_bat_dau).slice(0, 5)} - ${String(sh.gio_ket_thuc).slice(0, 5)}`
            : '';
        const dateLabel = `${formatVNDate(cleanStart)} – ${formatVNDate(cleanEnd)}`;
        const allEmps = await Employee.findAll().catch(() => []);
        const empById = new Map(allEmps.map((item) => [Number(item.id), item]));
        for (const empId of uniqueEmpIds) {
          const e = empById.get(Number(empId)) || (await Employee.findById(empId).catch(() => null));
          if (e?.email) {
            await sendShiftChangeEmail({
              to: e.email,
              employeeName: e.name,
              employeeCode: e.code,
              dateLabel,
              shiftName,
              shiftTime,
              note,
              changedBy: req.user?.name || 'Quản lý / Phòng Nhân sự',
              isSunday: false,
              reqOrigin: req.headers.origin,
            }).catch(() => {});
          }
        }
      })
      .catch(() => {});

    res.json({ success: true, message: `Đã cập nhật phân công ca theo khoảng ngày (${affected} lượt ca).` });
  } catch (err) {
    console.error('[ScheduleController] bulkAssignSchedule error:', err);
    res.status(err.status || 500).json({ message: err.status ? err.message : 'Lỗi khi phân ca hàng loạt: ' + err.message });
  }
}

// Đồng bộ phân công tự động từ toàn bộ Hợp đồng đang hiệu lực
async function syncSchedulesFromContracts(req, res) {
  try {
    await Contract.ensureShiftColumn();
    let filterDeptId = req.body?.departmentId ? Number(req.body.departmentId) : null;
    if (req.user && req.user.role === 'manager') {
      const mgrDept = await User.resolveManagerDepartment(req.user);
      if (mgrDept?.departmentId) filterDeptId = mgrDept.departmentId;
    }

    const defaultShift = await Schedule.resolveDefaultShift(null);
    if (!defaultShift) {
      return res.status(400).json({ message: 'Chưa có danh mục ca làm việc để đồng bộ.' });
    }

    const effExpr = pool.isPostgres ? "TO_CHAR(c.ngay_hieu_luc, 'YYYY-MM-DD')" : "DATE_FORMAT(c.ngay_hieu_luc, '%Y-%m-%d')";
    const expExpr = pool.isPostgres ? "TO_CHAR(c.ngay_het_han, 'YYYY-MM-DD')" : "DATE_FORMAT(c.ngay_het_han, '%Y-%m-%d')";
    let sql = `
      SELECT c.ma_hop_dong AS id, c.so_hop_dong AS contractCode, c.ma_nhan_vien AS employeeId,
             c.ma_ca AS shiftId, ${effExpr} AS effectiveDate, ${expExpr} AS expireDate
      FROM hop_dong_lao_dong c
      JOIN nhan_vien e ON e.ma_nhan_vien = c.ma_nhan_vien
      WHERE c.trang_thai IN ('hieu_luc', 'sap_het_han')
        AND (e.trang_thai IS NULL OR e.trang_thai != 'da_nghi_viec')
    `;
    const params = [];
    if (filterDeptId) {
      sql += ' AND e.ma_phong_ban = ?';
      params.push(filterDeptId);
    }
    sql += ' ORDER BY c.ma_hop_dong ASC';

    const [contracts] = await pool.query(sql, params);
    let syncedContracts = 0;
    let totalScheduledDays = 0;

    for (const c of contracts) {
      const shiftIdToUse = c.shiftId || defaultShift.id;
      if (!c.shiftId) {
        await pool.query('UPDATE hop_dong_lao_dong SET ma_ca = ? WHERE ma_hop_dong = ?', [shiftIdToUse, c.id]);
      }
      const resAssign = await Schedule.assignForContract({
        employeeId: c.employeeId,
        shiftId: shiftIdToUse,
        startDate: c.effectiveDate,
        endDate: c.expireDate || null,
        contractCode: c.contractCode,
        assignedBy: req.user?.id || null,
      });
      syncedContracts++;
      totalScheduledDays += resAssign.scheduledDays;
    }

    res.json({
      success: true,
      syncedContracts,
      totalScheduledDays,
      message: `Đã tự động đồng bộ lịch làm việc cho ${syncedContracts} hợp đồng hiệu lực (${totalScheduledDays} ngày công T2–T7)!`,
    });
  } catch (err) {
    console.error('[ScheduleController] syncSchedulesFromContracts error:', err);
    res.status(500).json({ message: 'Lỗi khi đồng bộ lịch từ hợp đồng: ' + err.message });
  }
}

// Xóa/hủy phân ca (chỉ cho phép hủy ca từ hôm nay trở đi)
async function deleteSchedule(req, res) {
  try {
    const { id } = req.params;
    const dateExpr = pool.isPostgres ? "TO_CHAR(ngay_lam_viec, 'YYYY-MM-DD')" : "DATE_FORMAT(ngay_lam_viec, '%Y-%m-%d')";
    const [rows] = await pool.query(
      `SELECT ${dateExpr} AS date FROM lich_lam_viec WHERE id = ?`,
      [Number(id)]
    );
    const todayStr = getTodayDateStr();
    if (rows.length > 0 && rows[0].date < todayStr) {
      return res.status(400).json({
        message: `Không thể xóa ca làm việc trong quá khứ (chỉ điều chỉnh từ hôm nay ${formatVNDate(
          todayStr
        )} trở đi).`,
      });
    }

    await Schedule.deleteById(Number(id));
    res.json({ success: true, message: 'Đã hủy phân ca làm việc.' });
  } catch (err) {
    console.error('[ScheduleController] deleteSchedule error:', err);
    res.status(500).json({ message: 'Lỗi khi xóa phân ca: ' + err.message });
  }
}

module.exports = {
  getMySchedule,
  getSchedules,
  assignSchedule,
  bulkAssignSchedule,
  syncSchedulesFromContracts,
  deleteSchedule,
};
