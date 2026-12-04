const Payroll = require('../models/Payroll');
const User = require('../models/User');
const { sendPayslipEmails } = require('../services/emailService');

async function getPayrolls(req, res) {
  try {
    const month = req.query.month || new Date().toISOString().slice(0, 7);
    let filterDeptId = req.query.departmentId ? Number(req.query.departmentId) : null;

    // PHÂN QUYỀN BẢO MẬT:
    // - Quản lý bộ phận (manager): CHỈ ĐƯỢC PHÉP xem bảng lương của phòng ban mình phụ trách!
    // - Chỉ Admin và HR mới được quyền quản lý bảng lương toàn công ty hoặc lọc từng phòng ban khác.
    if (req.user && req.user.role === 'manager') {
      const mgrDept = await User.resolveManagerDepartment(req.user);
      if (mgrDept && mgrDept.departmentId) {
        filterDeptId = mgrDept.departmentId;
      } else {
        return res.json([]);
      }
    }

    let payrolls = await Payroll.findAll(month, filterDeptId);

    // Nếu tháng đó chưa có dữ liệu, tự động tính toán đồng bộ ngay từ Kiosk AI & Hợp đồng
    if (!payrolls || payrolls.length === 0) {
      await Payroll.calculateAndSync(month);
      payrolls = await Payroll.findAll(month, filterDeptId);
    }

    res.json(payrolls);
  } catch (err) {
    console.error('[PayrollController] getPayrolls error:', err);
    res.status(500).json({ message: 'Lỗi khi lấy bảng lương: ' + err.message });
  }
}

async function calculatePayroll(req, res) {
  try {
    const month = req.body.month || new Date().toISOString().slice(0, 7);
    let filterDeptId = req.body.departmentId ? Number(req.body.departmentId) : null;

    if (req.user && req.user.role === 'manager') {
      const mgrDept = await User.resolveManagerDepartment(req.user);
      if (mgrDept && mgrDept.departmentId) {
        filterDeptId = mgrDept.departmentId;
      }
    }

    await Payroll.calculateAndSync(month);
    const payrolls = await Payroll.findAll(month, filterDeptId);
    res.json({ message: `Đã tự động tính toán bảng lương tháng ${month} từ dữ liệu Kiosk AI thành công!`, data: payrolls });
  } catch (err) {
    console.error('[PayrollController] calculatePayroll error:', err);
    res.status(500).json({ message: 'Lỗi khi tính bảng lương: ' + err.message });
  }
}

// Gửi Phiếu lương về Email cá nhân của nhân viên (1 người hoặc cả kỳ lương)
async function sendPayslips(req, res) {
  try {
    const month = req.body.month || new Date().toISOString().slice(0, 7);
    const ids = Array.isArray(req.body.ids) ? req.body.ids.map(Number).filter(Boolean) : [];
    let filterDeptId = req.body.departmentId ? Number(req.body.departmentId) : null;

    // Quản lý bộ phận chỉ được gửi phiếu lương cho nhân viên thuộc phòng ban mình
    if (req.user && req.user.role === 'manager') {
      const mgrDept = await User.resolveManagerDepartment(req.user);
      if (!mgrDept || !mgrDept.departmentId) {
        return res.status(403).json({ message: 'Không xác định được phòng ban bạn phụ trách.' });
      }
      filterDeptId = mgrDept.departmentId;
    }

    let slips = await Payroll.findForPayslip({ ids, month, departmentId: filterDeptId });
    if (slips.length === 0 && ids.length === 0) {
      await Payroll.calculateAndSync(month);
      slips = await Payroll.findForPayslip({ month, departmentId: filterDeptId });
    }
    if (slips.length === 0) {
      return res.status(404).json({ message: 'Không có phiếu lương nào để gửi trong kỳ đã chọn.' });
    }

    const sentBy =
      req.user?.role === 'manager' ? 'Quản lý bộ phận' : req.user?.role === 'hr' ? 'Phòng Nhân sự' : 'Ban Quản trị';
    const { isConfigured, results } = await sendPayslipEmails(slips, { sentBy });

    const sent = results.filter((r) => r.success).length;
    const skipped = results.filter((r) => r.skipped);
    const failed = results.filter((r) => !r.success && !r.skipped);

    const parts = [`Đã gửi ${sent}/${results.length} phiếu lương tháng ${month} về email cá nhân.`];
    if (skipped.length) parts.push(`${skipped.length} nhân viên chưa có email: ${skipped.map((r) => r.employeeName).join(', ')}.`);
    if (failed.length) parts.push(`${failed.length} email gửi lỗi: ${failed[0].message}`);
    if (!isConfigured) parts.push('(Chưa cấu hình SMTP thật nên thư chỉ gửi vào hộp thư thử nghiệm Ethereal.)');

    res.status(sent > 0 || failed.length === 0 ? 200 : 502).json({
      success: sent > 0,
      isConfigured,
      total: results.length,
      sent,
      skipped: skipped.length,
      failed: failed.length,
      message: parts.join(' '),
      results: results.map((r) => ({
        employeeId: r.employeeId,
        employeeName: r.employeeName,
        to: r.to,
        success: r.success,
        skipped: Boolean(r.skipped),
        message: r.message,
        previewUrl: r.previewUrl || null,
      })),
    });
  } catch (err) {
    console.error('[PayrollController] sendPayslips error:', err);
    res.status(500).json({ message: 'Lỗi khi gửi phiếu lương qua email: ' + err.message });
  }
}

module.exports = { getPayrolls, calculatePayroll, sendPayslips };
