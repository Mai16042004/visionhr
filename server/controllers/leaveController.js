const Leave = require('../models/Leave');
const Employee = require('../models/Employee');
const User = require('../models/User');

function getTodayDateStr(refDate = new Date()) {
  const d = new Date(refDate);
  d.setHours(12, 0, 0, 0);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}

function diffCalendarDays(startStr, endStr) {
  const [y1, m1, d1] = String(startStr).slice(0, 10).split('-').map(Number);
  const [y2, m2, d2] = String(endStr).slice(0, 10).split('-').map(Number);
  const t1 = Date.UTC(y1, (m1 || 1) - 1, d1 || 1);
  const t2 = Date.UTC(y2, (m2 || 1) - 1, d2 || 1);
  return Math.round((t2 - t1) / (1000 * 3600 * 24));
}

async function resolveEmployeeIdForUser(user) {
  if (!user) return null;
  if (user.employeeId) return Number(user.employeeId);
  if (user.id) {
    const emp = await Employee.findByAccountId(user.id);
    return emp?.id || null;
  }
  return null;
}

async function getMyLeaveQuota(req, res) {
  try {
    const employeeId = req.query.employeeId
      ? Number(req.query.employeeId)
      : await resolveEmployeeIdForUser(req.user);
    if (!employeeId) {
      return res.json({
        year: new Date().getFullYear(),
        annualQuota: 12,
        usedAnnualDays: 0,
        pendingAnnualDays: 0,
        remainingAnnualDays: 12,
        usedUnpaidDays: 0,
        hasActiveContract: false,
      });
    }
    const year = req.query.year ? Number(req.query.year) : new Date().getFullYear();
    const summary = await Leave.getAnnualLeaveSummary(employeeId, year);
    res.json(summary);
  } catch (err) {
    res.status(500).json({ message: 'Không thể lấy quỹ phép năm theo hợp đồng.', error: err.message });
  }
}

async function getLeaveRequests(req, res) {
  try {
    let requests = await Leave.findAll();
    if (req.user && req.user.role === 'employee') {
      const myEmpId = await resolveEmployeeIdForUser(req.user);
      if (!myEmpId) return res.json([]);
      requests = requests.filter((r) => Number(r.employeeId) === Number(myEmpId));
    } else if (req.user && req.user.role === 'manager') {
      const mgrDept = await User.resolveManagerDepartment(req.user);
      if (mgrDept && mgrDept.departmentId) {
        requests = requests.filter((r) => Number(r.departmentId) === Number(mgrDept.departmentId));
      }
    }
    res.json(requests);
  } catch (err) {
    res.status(500).json({ message: 'Không thể tải danh sách đơn nghỉ phép.', error: err.message });
  }
}

async function createLeaveRequest(req, res) {
  try {
    const fromDate = String(req.body?.fromDate ?? req.body?.startDate ?? '').slice(0, 10);
    const toDate = String(req.body?.toDate ?? req.body?.endDate ?? '').slice(0, 10);
    const type = String(req.body?.type || 'Nghỉ phép năm').trim();
    const reason = req.body?.reason;

    if (!fromDate || !toDate) {
      return res.status(400).json({ message: 'Vui lòng chọn đầy đủ ngày bắt đầu và ngày kết thúc.' });
    }
    if (toDate < fromDate) {
      return res.status(400).json({ message: 'Ngày kết thúc không được nhỏ hơn ngày bắt đầu.' });
    }

    const todayStr = getTodayDateStr();
    if (fromDate < todayStr) {
      return res.status(400).json({ message: 'Không thể tạo đơn nghỉ phép cho ngày trong quá khứ.' });
    }

    if (!reason || !String(reason).trim()) {
      return res.status(400).json({ message: 'Vui lòng nhập lý do xin nghỉ phép.' });
    }

    const employeeId = await resolveEmployeeIdForUser(req.user);
    if (!employeeId) {
      return res.status(400).json({ message: 'Tài khoản chưa được liên kết với hồ sơ nhân viên nên không thể tạo đơn nghỉ phép.' });
    }

    const requestedDays = diffCalendarDays(fromDate, toDate) + 1;
    const advanceDays = diffCalendarDays(todayStr, fromDate);
    const isAnnualPaid = type === 'Nghỉ phép năm' || type.toLowerCase().includes('phép năm');

    if (isAnnualPaid) {
      // Quy chuẩn nội quy theo Điều 113 BLLĐ 2019: 1-2 ngày báo trước >= 1 ngày; >= 3 ngày báo trước >= 3 ngày
      const minNoticeDays = requestedDays >= 3 ? 3 : 1;
      if (advanceDays < minNoticeDays) {
        return res.status(400).json({
          message: `Đơn "Nghỉ phép năm" ${requestedDays} ngày cần gửi trước tối thiểu ${minNoticeDays} ngày so với ngày bắt đầu nghỉ!`,
        });
      }

      const targetYear = Number(fromDate.slice(0, 4)) || new Date().getFullYear();
      const summary = await Leave.getAnnualLeaveSummary(employeeId, targetYear);
      if (summary.annualQuota <= 0) {
        return res.status(400).json({
          message: `Hợp đồng hiện tại (${summary.contractType || 'Thử việc / Thực tập'}) có 0 ngày phép năm. Vui lòng chọn "Nghỉ không lương / Chế độ khác".`,
        });
      }
      if (requestedDays > summary.remainingAnnualDays) {
        return res.status(400).json({
          message: `Quỹ phép năm ${targetYear} theo hợp đồng chỉ còn ${summary.remainingAnnualDays}/${summary.annualQuota} ngày (đã dùng ${summary.usedAnnualDays} ngày). Vui lòng giảm số ngày hoặc chọn "Nghỉ không lương / Chế độ khác".`,
        });
      }
    }

    const id = await Leave.create({ ...req.body, type, fromDate, toDate, employeeId });
    res.status(201).json({ id, requestedDays });
  } catch (err) {
    res.status(400).json({ message: 'Không thể tạo đơn nghỉ phép.', error: err.message });
  }
}

async function approveLeaveRequest(req, res) {
  try {
    await Leave.approve(req.params.id);
    res.json({ message: 'Đã duyệt đơn nghỉ phép.' });
  } catch (err) {
    res.status(500).json({ message: 'Không thể duyệt đơn nghỉ phép.', error: err.message });
  }
}

async function rejectLeaveRequest(req, res) {
  try {
    const { reason } = req.body || {};
    await Leave.reject(req.params.id, reason);
    res.json({ message: 'Đã từ chối đơn nghỉ phép.' });
  } catch (err) {
    res.status(500).json({ message: 'Không thể từ chối đơn nghỉ phép.', error: err.message });
  }
}

module.exports = {
  getLeaveRequests,
  getMyLeaveQuota,
  createLeaveRequest,
  approveLeaveRequest,
  rejectLeaveRequest,
};
