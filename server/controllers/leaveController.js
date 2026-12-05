const Leave = require('../models/Leave');
const Employee = require('../models/Employee');
const User = require('../models/User');

async function getLeaveRequests(req, res) {
  try {
    let requests = await Leave.findAll();
    if (req.user && req.user.role === 'employee') {
      let myEmpId = req.user.employeeId || null;
      if (!myEmpId && req.user.id) {
        const emp = await Employee.findByAccountId(req.user.id);
        myEmpId = emp?.id || null;
      }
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
    let employeeId = req.user.employeeId;
    if (!employeeId && req.user.id) {
      const emp = await Employee.findByAccountId(req.user.id);
      employeeId = emp?.id || null;
    }
    if (!employeeId) {
      return res.status(400).json({ message: 'Tài khoản chưa được liên kết với hồ sơ nhân viên nên không thể tạo đơn nghỉ phép.' });
    }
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
