const Schedule = require('../models/Schedule');
const Employee = require('../models/Employee');
const User = require('../models/User');
const pool = require('../config/db');

// Tính ngày Thứ 2 của tuần kế tiếp (YYYY-MM-DD) theo giờ địa phương
function getNextMondayDateStr(refDate = new Date()) {
  const d = new Date(refDate);
  d.setHours(12, 0, 0, 0);
  const day = d.getDay(); // 0: CN, 1: T2 ... 6: T7
  const daysToAdd = day === 0 ? 1 : 8 - day;
  d.setDate(d.getDate() + daysToAdd);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}

function formatVNDate(dateStr) {
  const [y, m, d] = String(dateStr || '').slice(0, 10).split('-');
  return d && m && y ? `${d}/${m}/${y}` : dateStr;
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
    const { employeeId, shiftId, date, note } = req.body;
    if (!employeeId || !shiftId || !date) {
      return res.status(400).json({ message: 'Vui lòng cung cấp đầy đủ Nhân viên, Ca làm việc và Ngày làm việc.' });
    }

    const cleanDate = String(date).slice(0, 10);
    const nextMondayStr = getNextMondayDateStr();
    if (cleanDate < nextMondayStr) {
      return res.status(400).json({
        message: `Chỉ được phép phân lịch hoặc xếp thêm ca cuối tuần cho tuần kế tiếp (từ ngày ${formatVNDate(
          nextMondayStr
        )} trở đi). Không được xếp ca ngay ngày hôm nay hoặc tuần hiện tại.`,
      });
    }

    // Nếu là Quản lý bộ phận: chỉ được phân lịch cho nhân viên thuộc phòng ban mình quản lý
    if (req.user && req.user.role === 'manager') {
      const [emp, mgrDept] = await Promise.all([
        Employee.findById(Number(employeeId)),
        User.resolveManagerDepartment(req.user),
      ]);
      if (mgrDept?.departmentId && emp && Number(emp.department_id) !== Number(mgrDept.departmentId)) {
        return res.status(403).json({ message: 'Bạn chỉ được phép phân ca cho nhân viên thuộc phòng ban mình quản lý.' });
      }
    }

    await Schedule.assign({
      employeeId: Number(employeeId),
      shiftId: Number(shiftId),
      date: cleanDate,
      note,
      assignedBy: req.user ? req.user.id : null,
    });

    const [y, m, d] = cleanDate.split('-').map(Number);
    const isSunday = new Date(y, m - 1, d, 12, 0, 0).getDay() === 0;

    res.json({
      success: true,
      isOvertime: isSunday,
      message: isSunday
        ? 'Đã xếp ca làm thêm Chủ Nhật và tự động đồng bộ sang danh sách Tăng ca (OT) hưởng 200% lương!'
        : 'Phân ca làm việc thành công.',
    });
  } catch (err) {
    console.error('[ScheduleController] assignSchedule error:', err);
    res.status(500).json({ message: 'Lỗi khi phân ca: ' + err.message });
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
    const nextMondayStr = getNextMondayDateStr();

    if (cleanStart < nextMondayStr || cleanEnd < cleanStart) {
      return res.status(400).json({
        message: `Phân ca hàng loạt chỉ áp dụng cho tuần kế tiếp trở đi (từ ngày ${formatVNDate(
          nextMondayStr
        )}). Không được phân ca lùi ngày hoặc ngay trong tuần hiện tại.`,
      });
    }

    const affected = await Schedule.bulkAssign({
      employeeIds: employeeIds.map(Number),
      shiftId: Number(shiftId),
      startDate: cleanStart,
      endDate: cleanEnd,
      note,
      assignedBy: req.user ? req.user.id : null,
    });

    res.json({ success: true, message: `Phân ca tuần mới thành công (${affected} lượt phân công).` });
  } catch (err) {
    console.error('[ScheduleController] bulkAssignSchedule error:', err);
    res.status(500).json({ message: 'Lỗi khi phân ca hàng loạt: ' + err.message });
  }
}

// Xóa/hủy phân ca (chỉ cho phép hủy ca của tuần kế tiếp trở đi)
async function deleteSchedule(req, res) {
  try {
    const { id } = req.params;
    const dateExpr = pool.isPostgres ? "TO_CHAR(ngay_lam_viec, 'YYYY-MM-DD')" : "DATE_FORMAT(ngay_lam_viec, '%Y-%m-%d')";
    const [rows] = await pool.query(
      `SELECT ${dateExpr} AS date FROM lich_lam_viec WHERE id = ?`,
      [Number(id)]
    );
    const nextMondayStr = getNextMondayDateStr();
    if (rows.length > 0 && rows[0].date < nextMondayStr) {
      return res.status(400).json({
        message: `Không thể xóa ca làm việc của tuần hiện tại hoặc quá khứ (chỉ điều chỉnh lịch từ ngày ${formatVNDate(
          nextMondayStr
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
  deleteSchedule,
};
