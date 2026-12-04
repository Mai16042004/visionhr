const Leave = require('../models/Leave');
const User = require('../models/User');

async function getLeaveRequests(req, res) {
  try {
    let requests = await Leave.findAll();
    if (req.user && req.user.role === 'employee') {
      if (req.user.employeeId) {
        requests = requests.filter((r) => Number(r.employeeId) === Number(req.user.employeeId));
      }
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
    const fromDate = req.body?.fromDate ?? req.body?.startDate;
    const toDate = req.body?.toDate ?? req.body?.endDate;
    const reason = req.body?.reason;
    if (!fromDate || !toDate) {
      return res.status(400).json({ message: 'Vui lòng chọn đầy đủ ngày bắt đầu và ngày kết thúc.' });
    }
    if (new Date(toDate) < new Date(fromDate)) {
      return res.status(400).json({ message: 'Ngày kết thúc không được nhỏ hơn ngày bắt đầu.' });
    }
    if (!reason || !String(reason).trim()) {
      return res.status(400).json({ message: 'Vui lòng nhập lý do xin nghỉ phép.' });
    }
    const employeeId = req.user.employeeId || req.user.id;
    const id = await Leave.create({ ...req.body, fromDate, toDate, employeeId });
    res.status(201).json({ id });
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

module.exports = { getLeaveRequests, createLeaveRequest, approveLeaveRequest, rejectLeaveRequest };
