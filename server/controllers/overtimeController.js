const Overtime = require('../models/Overtime');
const Employee = require('../models/Employee');
const Attendance = require('../models/Attendance');
const User = require('../models/User');
const pool = require('../config/db');
const { sendOvertimeAssignmentEmail } = require('../services/emailService');
const { notifyEmployee, notifyManagersAndHR } = require('../services/notificationService');
const { getVNDateStr } = require('../utils/vnTime');

async function getOvertimeRequests(req, res) {
  try {
    // Nếu là nhân viên thường: chỉ xem lịch phân công tăng ca của chính mình
    if (req.user && req.user.role === 'employee') {
      let empId = req.user.employeeId;
      if (!empId && req.user.id) {
        const emp = await Employee.findByAccountId(req.user.id);
        empId = emp?.id;
      }
      if (!empId) return res.json([]);
      const myRequests = await Overtime.findByEmployeeId(empId);
      return res.json(myRequests);
    }

    let requests = await Overtime.findAll();
    if (req.user && req.user.role === 'manager') {
      const mgrDept = await User.resolveManagerDepartment(req.user);
      if (mgrDept && mgrDept.departmentId) {
        requests = requests.filter((r) => Number(r.departmentId) === Number(mgrDept.departmentId));
      }
    }
    res.json(requests);
  } catch (err) {
    console.error('[OvertimeController] getOvertimeRequests error:', err);
    res.status(500).json({ message: 'Lỗi khi tải danh sách tăng ca: ' + err.message });
  }
}

async function createOvertimeRequest(req, res) {
  try {
    // Chỉ Quản lý / HR / Admin mới được phép phân công tăng ca cho nhân viên
    if (req.user && req.user.role === 'employee') {
      return res.status(403).json({
        message: 'Chỉ Quản lý bộ phận / HR mới có quyền ban hành lệnh phân công tăng ca cho nhân viên.',
      });
    }

    const { employeeId, date, hours, reason, otTimeRange } = req.body;
    if (!employeeId) {
      return res.status(400).json({ message: 'Vui lòng chọn nhân viên nhận phân công tăng ca.' });
    }
    if (!date) {
      return res.status(400).json({ message: 'Vui lòng chọn ngày tăng ca.' });
    }
    const parsedHours = Number(hours);
    if (parsedHours !== 2 && parsedHours !== 4) {
      return res.status(400).json({ message: 'Thời lượng tăng ca chỉ áp dụng theo khung 2 giờ hoặc 4 giờ.' });
    }

    const emp = await Employee.findById(Number(employeeId));
    if (!emp) {
      return res.status(404).json({ message: 'Không tìm thấy nhân viên được chọn.' });
    }
    if (emp.status === 'da_nghi_viec') {
      return res.status(400).json({ message: `Nhân viên ${emp.name} (${emp.code}) đã nghỉ việc, không thể phân công tăng ca.` });
    }

    // Nếu là Quản lý bộ phận, chỉ được giao việc tăng ca cho nhân viên thuộc phòng ban của mình
    if (req.user && req.user.role === 'manager') {
      const mgrDept = await User.resolveManagerDepartment(req.user);
      if (mgrDept && mgrDept.departmentId && Number(emp.department_id) !== Number(mgrDept.departmentId)) {
        return res.status(403).json({
          message: 'Bạn chỉ được phép phân công tăng ca cho nhân viên thuộc bộ phận mình quản lý.',
        });
      }
    }

    // Kiểm tra trùng lệnh phân công tăng ca trong cùng một ngày cho cùng nhân viên
    const cleanDate = String(date).slice(0, 10);
    const [existingOt] = await pool.query(
      "SELECT ma_don AS id FROM don_tang_ca WHERE ma_nhan_vien = ? AND ngay = ? AND trang_thai != 'tu_choi' LIMIT 1",
      [Number(employeeId), cleanDate]
    );
    if (existingOt.length > 0) {
      return res.status(400).json({
        message: `Nhân viên ${emp.name} (${emp.code}) đã có lịch phân công tăng ca trong ngày ${cleanDate}. Vui lòng kiểm tra lại để tránh trùng lặp.`,
      });
    }

    const baseReason = (reason || '').trim() || 'Thực hiện công việc tăng ca theo phân công của Quản lý bộ phận';
    const cleanRange = String(otTimeRange || '').trim();
    const cleanReason = cleanRange && !baseReason.includes(cleanRange)
      ? `[Khung giờ OT: ${cleanRange}] ${baseReason}`
      : baseReason;

    // Do Quản lý trực tiếp giao việc tăng ca nên trạng thái mặc định là 'da_duyet' (Đã phân công)
    const id = await Overtime.create({
      employeeId: Number(employeeId),
      date,
      hours: Number(hours),
      reason: cleanReason,
      status: 'da_duyet',
    });
    Attendance.invalidateCache();

    notifyEmployee(Number(employeeId), {
      title: 'Lệnh phân công tăng ca (OT) mới',
      message: `Bạn được phân công tăng ca ${Number(hours)} giờ ngày ${cleanDate}: ${cleanReason}.`,
      type: 'attendance',
      link: '/overtime',
      excludeUserId: req.user?.id,
    }).catch(() => {});

    // Tự động gửi Email thông báo lệnh phân công tăng ca về hòm thư của nhân viên
    let emailDelivery = null;
    const recipientEmail = emp.email || emp.accountEmail;
    const assignedBy = req.user?.name
      ? `${req.user.name} (${req.user.role === 'manager' ? 'Quản lý bộ phận' : req.user.role === 'hr' ? 'Quản lý Nhân sự' : 'Ban Quản trị'})`
      : 'Ban Quản lý bộ phận';

    if (recipientEmail) {
      emailDelivery = await sendOvertimeAssignmentEmail({
        to: recipientEmail,
        employeeName: emp.name,
        employeeCode: emp.code,
        department: emp.department || 'Phòng ban',
        date,
        hours: Number(hours),
        timeRange: cleanRange,
        reason: cleanReason,
        assignedBy,
        reqOrigin: req.headers.origin,
      });
    }

    const baseMsg = `Đã phân công tăng ca cho nhân viên ${emp.name} (${emp.code}).`;
    const mailNote = !recipientEmail
      ? ' (Nhân viên chưa có email nên chưa gửi thư thông báo.)'
      : emailDelivery?.success
        ? ` ${emailDelivery.message || 'Đã gửi email thông báo thành công!'}`
        : ` Lệnh OT đã lưu nhưng chưa gửi được email: ${emailDelivery?.message || 'Lỗi cấu hình email.'}`;

    res.status(201).json({
      id,
      message: `${baseMsg}${mailNote}`,
      emailDelivery,
    });
  } catch (err) {
    console.error('[OvertimeController] createOvertimeRequest error:', err);
    res.status(500).json({ message: 'Lỗi khi phân công tăng ca: ' + err.message });
  }
}

async function notifyOvertimeByEmail(req, res) {
  try {
    const record = await Overtime.findById(req.params.id);
    if (!record) {
      return res.status(404).json({ message: 'Không tìm thấy bản ghi phân công tăng ca.' });
    }

    const toEmail = req.body?.to || record.employeeEmail;
    if (!toEmail) {
      return res.status(400).json({ message: 'Nhân viên này chưa có địa chỉ email để gửi thông báo.' });
    }

    const assignedBy = req.user?.name
      ? `${req.user.name} (${req.user.role === 'manager' ? 'Quản lý bộ phận' : 'Ban Quản trị'})`
      : 'Quản lý bộ phận';

    const emailRes = await sendOvertimeAssignmentEmail({
      to: toEmail,
      employeeName: record.employeeName,
      employeeCode: record.employeeCode,
      department: record.department || 'Phòng ban',
      date: record.date,
      hours: record.hours,
      reason: record.reason,
      assignedBy,
      reqOrigin: req.headers.origin,
    });

    res.status(emailRes.success ? 200 : 400).json(emailRes);
  } catch (err) {
    console.error('[OvertimeController] notifyOvertimeByEmail error:', err);
    res.status(500).json({ message: 'Lỗi khi gửi email thông báo tăng ca: ' + err.message });
  }
}

async function deleteOvertimeRequest(req, res) {
  try {
    if (req.user && req.user.role === 'manager') {
      const record = await Overtime.findById(req.params.id);
      if (record) {
        const mgrDept = await User.resolveManagerDepartment(req.user);
        if (mgrDept?.departmentId && Number(record.departmentId) !== Number(mgrDept.departmentId)) {
          return res.status(403).json({
            message: 'Bạn chỉ được phép xóa phân công tăng ca của nhân viên thuộc bộ phận mình quản lý.',
          });
        }
      }
    }
    await Overtime.delete(req.params.id);
    Attendance.invalidateCache();
    res.json({ message: 'Đã xóa lệnh phân công tăng ca.' });
  } catch (err) {
    res.status(500).json({ message: 'Lỗi khi xóa phân công tăng ca: ' + err.message });
  }
}

async function respondOvertimeRequest(req, res) {
  try {
    const record = await Overtime.findById(req.params.id);
    if (!record) {
      return res.status(404).json({ message: 'Không tìm thấy lệnh phân công tăng ca.' });
    }

    let empId = req.user?.employeeId ? Number(req.user.employeeId) : null;
    if (!empId && req.user?.id) {
      const emp = await Employee.findByAccountId(req.user.id);
      empId = emp?.id ? Number(emp.id) : null;
    }
    if (!empId || Number(record.employeeId) !== empId) {
      return res.status(403).json({ message: 'Bạn chỉ có thể phản hồi lệnh tăng ca được phân công cho chính mình.' });
    }

    if (record.status === 'tu_choi') {
      return res.status(400).json({ message: 'Lệnh tăng ca này đã được báo bận / hủy trước đó.' });
    }

    const todayStr = getVNDateStr();
    const recordDate = String(record.date || '').slice(0, 10);
    if (recordDate && recordDate < todayStr) {
      return res.status(400).json({ message: 'Không thể thay đổi phản hồi cho lệnh tăng ca đã qua ngày thực hiện.' });
    }

    const action = String(req.body?.action || '').trim().toLowerCase();
    const note = String(req.body?.reason || '').trim();

    if (action === 'confirm') {
      const currentReason = String(record.reason || '');
      const updatedReason = currentReason.includes('[NV đã xác nhận]')
        ? currentReason
        : `${currentReason} [NV đã xác nhận]`;
      await pool.query('UPDATE don_tang_ca SET ly_do = ? WHERE ma_don = ?', [updatedReason, Number(record.id)]);

      notifyManagersAndHR(record.departmentId, {
        title: `NV xác nhận tham gia tăng ca (${recordDate})`,
        message: `${record.employeeName} (${record.employeeCode || ''}) đã xác nhận tham gia lệnh OT +${record.hours}h ngày ${recordDate}.`,
        type: 'attendance',
        link: '/overtime',
        excludeUserId: req.user?.id,
      }).catch(() => {});

      return res.json({ message: 'Đã xác nhận tham gia lệnh tăng ca thành công!' });
    }

    if (action === 'decline') {
      if (note.length < 5) {
        return res.status(400).json({ message: 'Vui lòng nhập rõ lý do bận / không thể tăng ca (tối thiểu 5 ký tự) để Quản lý bố trí người thay thế.' });
      }
      const updatedReason = `${String(record.reason || '')} [NV báo bận: ${note}]`;
      await pool.query(
        "UPDATE don_tang_ca SET trang_thai = 'tu_choi', ly_do = ? WHERE ma_don = ?",
        [updatedReason, Number(record.id)]
      );

      notifyManagersAndHR(record.departmentId, {
        title: `NV báo bận / từ chối tăng ca (${recordDate})`,
        message: `${record.employeeName} (${record.employeeCode || ''}) báo bận không thể tham gia lệnh OT +${record.hours}h ngày ${recordDate}. Lý do: ${note}. Vui lòng sắp xếp nhân sự thay thế nếu cần.`,
        type: 'attendance',
        link: '/overtime',
        excludeUserId: req.user?.id,
      }).catch(() => {});

      return res.json({ message: 'Đã gửi phản hồi báo bận tới Quản lý & HR theo đúng quy định đồng thuận tăng ca (Điều 107 BLLĐ 2019).' });
    }

    return res.status(400).json({ message: 'Hành động không hợp lệ (chỉ hỗ trợ confirm hoặc decline).' });
  } catch (err) {
    console.error('[OvertimeController] respondOvertimeRequest error:', err);
    res.status(500).json({ message: 'Lỗi khi phản hồi lệnh tăng ca: ' + err.message });
  }
}

module.exports = {
  getOvertimeRequests,
  createOvertimeRequest,
  notifyOvertimeByEmail,
  deleteOvertimeRequest,
  respondOvertimeRequest,
};
