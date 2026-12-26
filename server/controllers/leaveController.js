const Leave = require('../models/Leave');
const Employee = require('../models/Employee');
const User = require('../models/User');
const pool = require('../config/db');
const { getVNDateStr, getVNYear } = require('../utils/vnTime');
const { notifyEmployee, notifyManagersAndHR } = require('../services/notificationService');
const {
  getLaborPolicy,
  getHolidaySet,
  countWorkingDays,
  classifyLeaveType,
} = require('../services/laborPolicyService');

function getTodayDateStr(refDate = new Date()) {
  return getVNDateStr(refDate);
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
        year: getVNYear(),
        annualQuota: 12,
        usedAnnualDays: 0,
        pendingAnnualDays: 0,
        remainingAnnualDays: 12,
        usedUnpaidDays: 0,
        hasActiveContract: false,
      });
    }
    const year = req.query.year ? Number(req.query.year) : getVNYear();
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

    const isHrOrAdmin = req.user && (req.user.role === 'admin' || req.user.role === 'hr');
    const isRetroactive = Boolean(isHrOrAdmin && req.body?.isRetroactive);
    const verificationProof = String(req.body?.verificationProof || '').trim();
    const [policy, holidaySet] = await Promise.all([getLaborPolicy(), getHolidaySet()]);

    const todayStr = getTodayDateStr();
    if (fromDate < todayStr) {
      if (!isRetroactive) {
        return res.status(400).json({
          message: 'Không thể chọn ngày bắt đầu nghỉ trong quá khứ. Trường hợp nghỉ đột xuất cần HR/Admin bật chế độ "Ghi nhận nghỉ hồi tố" kèm căn cứ xác minh.',
        });
      }
      if (!verificationProof) {
        return res.status(400).json({
          message: 'Vui lòng nhập căn cứ xác minh (VD: Giấy khám bệnh, xác nhận của Trưởng phòng...) khi ghi nhận nghỉ hồi tố.',
        });
      }
    }

    if (!reason || !String(reason).trim()) {
      return res.status(400).json({ message: 'Vui lòng nhập lý do xin nghỉ phép.' });
    }

    const finalReason = isRetroactive && verificationProof
      ? `${String(reason).trim()} [Hồi tố — Căn cứ xác minh: ${verificationProof}]`
      : String(reason).trim();

    const employeeId =
      isHrOrAdmin && req.body?.employeeId
        ? Number(req.body.employeeId)
        : await resolveEmployeeIdForUser(req.user);
    if (!employeeId) {
      return res.status(400).json({ message: 'Tài khoản chưa được liên kết với hồ sơ nhân viên nên không thể tạo đơn nghỉ phép.' });
    }

    // Chặn gửi đơn nghỉ phép trùng ngày với đơn đang chờ duyệt hoặc đã duyệt
    const fromCol = pool.isPostgres ? 'tu_ngay::date' : 'DATE(tu_ngay)';
    const toCol = pool.isPostgres ? 'den_ngay::date' : 'DATE(den_ngay)';
    const [overlapRows] = await pool.query(
      `SELECT ma_don FROM don_nghi_phep
       WHERE ma_nhan_vien = ?
         AND trang_thai IN ('cho_duyet', 'da_duyet')
         AND ${fromCol} <= ? AND ${toCol} >= ?
       LIMIT 1`,
      [employeeId, toDate, fromDate]
    );
    if (overlapRows.length > 0) {
      return res.status(400).json({
        message: 'Nhân viên đã có đơn nghỉ phép (chờ duyệt hoặc đã duyệt) trùng với khoảng ngày này.',
      });
    }

    // Tính số ngày làm việc thực tế (tự động loại trừ Chủ Nhật & Ngày nghỉ Lễ theo Điều 112 BLLĐ 2019)
    const requestedDays = countWorkingDays(fromDate, toDate, holidaySet);
    if (requestedDays <= 0) {
      return res.status(400).json({
        message: 'Khoảng thời gian chọn chỉ rơi vào Chủ Nhật hoặc Ngày nghỉ Lễ (vốn đã được nghỉ hưởng nguyên lương), không cần tạo đơn xin nghỉ phép.',
      });
    }

    const advanceDays = diffCalendarDays(todayStr, fromDate);
    const leaveCategory = classifyLeaveType(type);
    const proofImage = typeof req.body?.proofImage === 'string' && req.body.proofImage.trim() ? req.body.proofImage.trim() : null;

    if (leaveCategory === 'special_paid' || leaveCategory === 'social_insurance') {
      if (!proofImage) {
        return res.status(400).json({
          message:
            leaveCategory === 'social_insurance'
              ? 'Vui lòng đính kèm ảnh minh chứng (Giấy ra viện / Giấy chứng nhận nghỉ việc hưởng BHXH).'
              : 'Vui lòng đính kèm ảnh minh chứng cho đơn Nghỉ việc riêng hưởng lương (Thiệp cưới / Giấy báo hỷ / Giấy xác nhận tang chế...).',
        });
      }
    }

    if (leaveCategory === 'annual_paid') {
      // Quy chế nội bộ công ty VisionHR: nghỉ 1-2 ngày báo trước >= 1 ngày; >= 3 ngày báo trước >= 3 ngày (chỉ miễn khi HR/Admin ghi nhận nghỉ hồi tố có căn cứ xác minh)
      if (!isRetroactive) {
        const minNoticeShort = Number(policy.internalRules?.noticeShortLeaveDays ?? 1);
        const minNoticeLong = Number(policy.internalRules?.noticeLongLeaveDays ?? 3);
        const minNoticeDays = requestedDays >= 3 ? minNoticeLong : minNoticeShort;
        if (advanceDays < minNoticeDays) {
          return res.status(400).json({
            message: `Theo Quy chế nội bộ công ty, đơn "Nghỉ phép năm" ${requestedDays} ngày làm việc cần gửi trước tối thiểu ${minNoticeDays} ngày so với ngày bắt đầu nghỉ!`,
          });
        }
      }

      const targetYear = Number(fromDate.slice(0, 4)) || getVNYear();
      const summary = await Leave.getAnnualLeaveSummary(employeeId, targetYear);
      if (summary.annualQuota <= 0) {
        return res.status(400).json({
          message: `Hợp đồng hiện tại (${summary.contractType || 'Thử việc / Thực tập'}) có 0 ngày phép năm. Vui lòng chọn "Nghỉ không hưởng lương" hoặc "Nghỉ việc riêng hưởng lương".`,
        });
      }
      if (requestedDays > summary.remainingAnnualDays) {
        return res.status(400).json({
          message: `Quỹ phép năm ${targetYear} theo hợp đồng chỉ còn ${summary.remainingAnnualDays}/${summary.annualQuota} ngày làm việc (đã dùng ${summary.usedAnnualDays} ngày). Vui lòng giảm số ngày hoặc chọn "Nghỉ không hưởng lương".`,
        });
      }
    }

    const id = await Leave.create({ ...req.body, reason: finalReason, type, fromDate, toDate, employeeId, proofImage });

    // Thông báo cho HR / Quản lý phòng ban biết có đơn nghỉ phép mới (kèm nhắc duyệt trước 3-5 ngày)
    Employee.findById(employeeId)
      .then((emp) => {
        if (!emp) return;
        const urgencyNote =
          advanceDays >= 0 && advanceDays <= 5
            ? ` (Cần duyệt sớm trước 3–5 ngày — còn ${advanceDays} ngày tới ngày nghỉ!)`
            : ' (Lưu ý: xét duyệt trước ngày nghỉ 3–5 ngày theo quy chế)';
        return notifyManagersAndHR(emp.department_id, {
          title: 'Đơn xin nghỉ phép mới chờ duyệt',
          message: `${emp.name} (${emp.code}) gửi đơn "${type}" từ ${fromDate} đến ${toDate} (${requestedDays} ngày làm việc).${urgencyNote}`,
          type: 'leave',
          link: '/leave',
          excludeUserId: req.user?.id,
        });
      })
      .catch(() => {});

    res.status(201).json({ id, requestedDays, leaveCategory });
  } catch (err) {
    res.status(400).json({ message: 'Không thể tạo đơn nghỉ phép.', error: err.message });
  }
}

async function assertManagerOwnsLeaveRequest(req, leaveId) {
  if (!req.user || req.user.role !== 'manager') return;
  const mgrDept = await User.resolveManagerDepartment(req.user);
  if (!mgrDept?.departmentId) return;
  const [rows] = await pool.query(
    `SELECT e.ma_phong_ban AS departmentId
     FROM don_nghi_phep l
     JOIN nhan_vien e ON e.ma_nhan_vien = l.ma_nhan_vien
     WHERE l.ma_don = ? LIMIT 1`,
    [leaveId]
  );
  if (rows.length > 0 && Number(rows[0].departmentId) !== Number(mgrDept.departmentId)) {
    const err = new Error('Bạn chỉ có quyền xử lý đơn nghỉ phép của nhân viên thuộc bộ phận mình quản lý.');
    err.status = 403;
    throw err;
  }
}

async function approveLeaveRequest(req, res) {
  try {
    await assertManagerOwnsLeaveRequest(req, req.params.id);
    const toFmt = pool.isPostgres ? "TO_CHAR(den_ngay, 'YYYY-MM-DD')" : "DATE_FORMAT(den_ngay, '%Y-%m-%d')";
    const [leaveRows] = await pool.query(
      `SELECT ma_nhan_vien AS employeeId, loai_phep AS type, ${toFmt} AS toDate FROM don_nghi_phep WHERE ma_don = ? LIMIT 1`,
      [req.params.id]
    );
    const todayStr = getTodayDateStr();
    if (req.user?.role === 'manager' && leaveRows[0]?.toDate && leaveRows[0].toDate < todayStr) {
      return res.status(400).json({
        message: 'Đơn nghỉ phép này đã quá ngày nghỉ thực tế. Chỉ Phòng Nhân sự (HR) / Admin mới có quyền đối soát hoặc đóng đơn quá hạn!',
      });
    }
    await Leave.approve(req.params.id);
    if (leaveRows[0]?.employeeId) {
      notifyEmployee(Number(leaveRows[0].employeeId), {
        title: 'Đơn nghỉ phép đã được duyệt',
        message: `Đơn "${leaveRows[0].type || 'Nghỉ phép'}" của bạn đã được ${req.user?.name || 'Quản lý / HR'} phê duyệt.`,
        type: 'leave',
        link: '/leave',
        excludeUserId: req.user?.id,
      }).catch(() => {});
    }
    res.json({ message: 'Đã duyệt đơn nghỉ phép.' });
  } catch (err) {
    res.status(err.status || 500).json({ message: err.status ? err.message : 'Không thể duyệt đơn nghỉ phép.', error: err.message });
  }
}

async function rejectLeaveRequest(req, res) {
  try {
    await assertManagerOwnsLeaveRequest(req, req.params.id);
    const { reason } = req.body || {};
    if (!reason || !String(reason).trim()) {
      return res.status(400).json({ message: 'Vui lòng nhập lý do từ chối đơn nghỉ phép.' });
    }
    const [leaveRows] = await pool.query(
      'SELECT ma_nhan_vien AS employeeId, loai_phep AS type FROM don_nghi_phep WHERE ma_don = ? LIMIT 1',
      [req.params.id]
    );
    await Leave.reject(req.params.id, String(reason).trim());
    if (leaveRows[0]?.employeeId) {
      notifyEmployee(Number(leaveRows[0].employeeId), {
        title: 'Đơn nghỉ phép bị từ chối',
        message: `Đơn "${leaveRows[0].type || 'Nghỉ phép'}" của bạn bị từ chối: ${String(reason).trim()}.`,
        type: 'leave',
        link: '/leave',
        excludeUserId: req.user?.id,
      }).catch(() => {});
    }
    res.json({ message: 'Đã từ chối đơn nghỉ phép.' });
  } catch (err) {
    res.status(err.status || 500).json({ message: err.status ? err.message : 'Không thể từ chối đơn nghỉ phép.', error: err.message });
  }
}

// Hủy đơn nghỉ phép khi đang chờ duyệt (Nhân viên tự hủy đơn mình; Admin/HR/Manager hủy đơn thuộc phạm vi)
async function cancelLeaveRequest(req, res) {
  try {
    const leave = await Leave.findById(req.params.id);
    if (!leave) {
      return res.status(404).json({ message: 'Không tìm thấy đơn nghỉ phép.' });
    }
    if (leave.status !== 'cho_duyet') {
      return res.status(400).json({
        message: 'Chỉ có thể hủy đơn đang ở trạng thái Chờ duyệt. Đơn đã duyệt cần dùng chức năng Thu hồi của Quản lý/HR.',
      });
    }

    if (req.user?.role === 'employee') {
      const myEmpId = await resolveEmployeeIdForUser(req.user);
      if (!myEmpId || Number(leave.employeeId) !== Number(myEmpId)) {
        return res.status(403).json({ message: 'Bạn chỉ được phép hủy đơn nghỉ phép của chính mình.' });
      }
    } else {
      await assertManagerOwnsLeaveRequest(req, req.params.id);
    }

    await Leave.delete(req.params.id);
    res.json({ message: 'Đã hủy đơn nghỉ phép thành công.' });
  } catch (err) {
    res.status(err.status || 500).json({ message: err.status ? err.message : 'Không thể hủy đơn nghỉ phép.', error: err.message });
  }
}

// Thu hồi đơn nghỉ phép đã lỡ duyệt (chuyển sang từ chối để hoàn quỹ phép & không tính lương ngày đó)
async function revokeLeaveRequest(req, res) {
  try {
    await assertManagerOwnsLeaveRequest(req, req.params.id);
    const leave = await Leave.findById(req.params.id);
    if (!leave) {
      return res.status(404).json({ message: 'Không tìm thấy đơn nghỉ phép.' });
    }
    if (leave.status !== 'da_duyet') {
      return res.status(400).json({ message: 'Chỉ có thể thu hồi đơn đang ở trạng thái Đã duyệt.' });
    }

    const rawReason = String(req.body?.reason || '').trim();
    const revokeReason = rawReason ? `[Thu hồi] ${rawReason}` : '[Thu hồi] Lý do nghỉ không hợp lệ / điều chỉnh bởi Quản lý';
    await Leave.reject(req.params.id, revokeReason);

    if (leave.employeeId) {
      notifyEmployee(Number(leave.employeeId), {
        title: 'Đơn nghỉ phép đã bị thu hồi',
        message: `Đơn "${leave.type || 'Nghỉ phép'}" của bạn đã bị ${req.user?.name || 'Quản lý / HR'} thu hồi (${revokeReason}).`,
        type: 'leave',
        link: '/leave',
        excludeUserId: req.user?.id,
      }).catch(() => {});
    }
    res.json({ message: 'Đã thu hồi đơn nghỉ phép và hoàn lại quỹ phép năm tương ứng.' });
  } catch (err) {
    res.status(err.status || 500).json({ message: err.status ? err.message : 'Không thể thu hồi đơn nghỉ phép.', error: err.message });
  }
}

module.exports = {
  getLeaveRequests,
  getMyLeaveQuota,
  createLeaveRequest,
  approveLeaveRequest,
  rejectLeaveRequest,
  cancelLeaveRequest,
  revokeLeaveRequest,
};
