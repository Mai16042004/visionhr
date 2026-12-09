const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const Attendance = require('../models/Attendance');
const Employee = require('../models/Employee');
const User = require('../models/User');
const { processFaceCheckIn } = require('../services/attendanceService');
const { seedAndSyncDemoData } = require('../services/demoDataSeeder');
const { logAudit } = require('../utils/auditLogger');

// Lấy danh sách bản ghi chấm công theo quyền (Nhân viên chỉ xem của mình, Quản lý xem theo phòng ban)
async function getAttendanceRecords(req, res) {
  try {
    let filterEmployeeId = null;
    let filterDepartmentId = null;

    // Nếu là tài khoản nhân viên thường, chỉ cho phép xem chấm công của chính người đó
    if (req.user && req.user.role === 'employee') {
      filterEmployeeId = req.user.employeeId || null;
      if (!filterEmployeeId && req.user.id) {
        const emp = await Employee.findByAccountId(req.user.id);
        filterEmployeeId = emp?.id || null;
      }
      if (!filterEmployeeId) {
        return res.json([]);
      }
    } else if (req.user && req.user.role === 'manager') {
      // Nếu là Quản lý bộ phận, chỉ xem chấm công của nhân viên thuộc bộ phận mình quản lý
      const mgrDept = await User.resolveManagerDepartment(req.user);
      if (mgrDept && mgrDept.departmentId) {
        filterDepartmentId = mgrDept.departmentId;
      }
      if (req.query.employeeId) {
        filterEmployeeId = Number(req.query.employeeId);
      }
    } else if (req.query.employeeId) {
      filterEmployeeId = Number(req.query.employeeId);
    }

    const records = await Attendance.findAll(filterEmployeeId, filterDepartmentId);
    res.json(records);
  } catch (err) {
    console.error('[AttendanceController] getAttendanceRecords error:', err);
    res.status(500).json({ message: 'Lỗi khi lấy dữ liệu chấm công: ' + err.message });
  }
}

// Lấy chi tiết một bản ghi chấm công kèm ảnh snapshot đối chiếu
async function getAttendanceById(req, res) {
  try {
    const record = await Attendance.findById(req.params.id);
    if (!record) return res.status(404).json({ message: 'Không tìm thấy bản ghi chấm công.' });

    // Bảo mật: Nhân viên thường không được xem chấm công của nhân viên khác
    if (req.user && req.user.role === 'employee' && req.user.employeeId && Number(record.employeeId) !== Number(req.user.employeeId)) {
      return res.status(403).json({ message: 'Bạn không có quyền xem bản ghi chấm công của nhân viên khác.' });
    }

    // Quản lý bộ phận chỉ được xem chấm công thuộc bộ phận mình
    if (req.user && req.user.role === 'manager') {
      const mgrDept = await User.resolveManagerDepartment(req.user);
      if (mgrDept && mgrDept.departmentId && record.departmentId && Number(record.departmentId) !== Number(mgrDept.departmentId)) {
        return res.status(403).json({ message: 'Bạn chỉ có quyền xem dữ liệu chấm công của bộ phận mình phụ trách.' });
      }
    }

    res.json(record);
  } catch (err) {
    console.error('[AttendanceController] getAttendanceById error:', err);
    res.status(500).json({ message: 'Lỗi khi lấy chi tiết chấm công: ' + err.message });
  }
}

// Tiếp nhận ảnh từ Kiosk/nhân viên và thực hiện chấm công nhận diện khuôn mặt AI
async function faceCheckIn(req, res) {
  try {
    let currentUser = null;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      try {
        currentUser = jwt.verify(authHeader.split(' ')[1], process.env.JWT_SECRET);
      } catch {}
    }

    const { imageBase64, secondImageBase64, actionType, shiftMode, employeeCode, employeeId } = req.body;
    const targetCodeOrId =
      currentUser && currentUser.role === 'employee' && (currentUser.employeeCode || currentUser.employeeId)
        ? currentUser.employeeCode || currentUser.employeeId
        : employeeCode || employeeId || null;

    const result = await processFaceCheckIn(imageBase64, actionType || 'auto', shiftMode || 'auto', secondImageBase64, targetCodeOrId);

    if (currentUser && currentUser.role === 'employee' && currentUser.employeeId) {
      if (Number(result.employeeId) !== Number(currentUser.employeeId)) {
        return res.status(403).json({
          message: `Cảnh báo bảo mật: Khuôn mặt nhận diện (${result.employeeName}) không trùng khớp với tài khoản nhân viên đang đăng nhập!`,
          isMismatch: true,
        });
      }
    }

    res.json(result);
  } catch (err) {
    res.status(400).json({
      message: err.message,
      ...(err.ambiguous ? { ambiguous: true } : {}),
    });
  }
}

// Chấm công bù / điều chỉnh thủ công bởi Quản lý, HR hoặc Admin (khi mất điện/mạng)
async function createManualAttendance(req, res) {
  try {
    const { employeeId, employeeIds, date, checkIn, checkOut, status, reason } = req.body;
    const targetIds = Array.isArray(employeeIds) && employeeIds.length > 0
      ? [...new Set(employeeIds.map(Number).filter((n) => Number.isFinite(n) && n > 0))]
      : (employeeId ? [Number(employeeId)] : []);

    if (targetIds.length === 0 || !date) {
      return res.status(400).json({ message: 'Vui lòng chọn ít nhất một nhân viên và ngày chấm công.' });
    }
    if (checkIn && checkOut && String(checkOut) <= String(checkIn)) {
      return res.status(400).json({ message: 'Giờ ra (Check-out) phải sau Giờ vào (Check-in).' });
    }

    // Phân quyền: Manager chỉ được chấm công bù cho nhân viên thuộc bộ phận mình
    if (req.user && req.user.role === 'manager') {
      const mgrDept = await User.resolveManagerDepartment(req.user);
      if (mgrDept && mgrDept.departmentId) {
        const [empRows] = await pool.query(
          'SELECT ma_nhan_vien, ma_phong_ban FROM nhan_vien WHERE ma_nhan_vien IN (?)',
          [targetIds]
        );
        const invalid = empRows.some((r) => Number(r.ma_phong_ban) !== Number(mgrDept.departmentId));
        if (invalid) {
          return res.status(403).json({ message: 'Bạn chỉ có quyền chấm công bù cho nhân viên thuộc bộ phận mình quản lý.' });
        }
      }
    }

    const records = [];
    for (const empId of targetIds) {
      const rec = await Attendance.createManual({
        employeeId: empId,
        date,
        checkIn: checkIn || null,
        checkOut: checkOut || null,
        status: status || 'dung_gio',
        method: 'thu_cong',
      });
      records.push(rec);
    }

    // Ghi nhật ký hệ thống (Audit Log)
    const actionDesc = targetIds.length === 1
      ? `Chấm công bù thủ công cho Nhân viên ID #${targetIds[0]} ngày ${date} (Vào: ${checkIn || '--'}, Ra: ${checkOut || '--'}, Trạng thái: ${status || 'dung_gio'}, Lý do: ${reason || 'Sự cố mất điện/mất mạng'})`
      : `Chấm công bù thủ công hàng loạt cho ${targetIds.length} nhân viên ngày ${date} (Vào: ${checkIn || '--'}, Ra: ${checkOut || '--'}, Trạng thái: ${status || 'dung_gio'}, Lý do: ${reason || 'Sự cố mất điện/mất mạng'})`;
    await logAudit(req.user ? req.user.id : null, actionDesc, 'Chấm công');

    res.status(201).json({
      success: true,
      count: records.length,
      message: targetIds.length === 1
        ? 'Ghi nhận chấm công bù thủ công thành công!'
        : `Đã ghi nhận chấm công bù hàng loạt cho ${records.length} nhân viên!`,
      record: records[0],
      records,
    });
  } catch (err) {
    console.error('[AttendanceController] createManualAttendance error:', err);
    res.status(500).json({ message: 'Lỗi khi tạo chấm công bù: ' + err.message });
  }
}

// Đồng bộ dữ liệu chấm công mẫu đến thời điểm hiện tại phục vụ kiểm thử
async function seedDemoAttendanceData(req, res) {
  try {
    const daysBack = Number(req.body?.daysBack) || 30;
    const summary = await seedAndSyncDemoData({ daysBack, force: true });
    res.json({
      message: `Đã đồng bộ dữ liệu nhân sự, tài khoản quản lý bộ phận và chấm công tự động đến ngày hôm nay (${summary.today})!`,
      summary,
    });
  } catch (err) {
    console.error('[AttendanceController] seedDemoAttendanceData error:', err);
    res.status(500).json({ message: 'Lỗi khi đổ dữ liệu mẫu: ' + err.message });
  }
}

// Lấy danh sách nhân viên đang làm việc và trạng thái đã đăng ký khuôn mặt cho màn hình Kiosk
async function getKioskEmployees(req, res) {
  try {
    // [MySQL Workbench gốc]: CAST(SUBSTRING(e.ma_so, 3) AS UNSIGNED)
    const orderByCode = pool.isPostgres
      ? "NULLIF(REGEXP_REPLACE(e.ma_so, '[^0-9]', '', 'g'), '')::int ASC NULLS LAST"
      : 'CAST(SUBSTRING(e.ma_so, 3) AS UNSIGNED) ASC';

    const [rows] = await pool.query(
      `SELECT e.ma_nhan_vien AS id, e.ma_so AS code, e.ho_ten AS name,
              e.chuc_vu AS position, e.trang_thai AS status,
              e.du_lieu_khuon_mat AS face_data,
              d.ten_phong_ban AS department
       FROM nhan_vien e
       LEFT JOIN phong_ban d ON d.ma_phong_ban = e.ma_phong_ban
       WHERE e.trang_thai IS NULL OR e.trang_thai != 'da_nghi_viec'
       ORDER BY ${orderByCode}, e.ma_so ASC, e.ho_ten ASC`
    );

    const safeList = rows.map((row) => {
      let hasFace = false;
      if (row.face_data) {
        try {
          const parsed = typeof row.face_data === 'string' ? JSON.parse(row.face_data) : row.face_data;
          hasFace = Boolean(parsed && parsed.image);
        } catch {
          hasFace = false;
        }
      }
      return {
        id: row.id,
        code: row.code,
        name: row.name,
        position: row.position,
        department: row.department,
        hasFace,
      };
    });

    res.json(safeList);
  } catch (err) {
    console.error('[AttendanceController] getKioskEmployees error:', err);
    res.status(500).json({ message: 'Lỗi khi tải danh sách nhân viên Kiosk: ' + err.message });
  }
}

module.exports = {
  getKioskEmployees,
  getAttendanceRecords,
  getAttendanceById,
  faceCheckIn,
  createManualAttendance,
  seedDemoAttendanceData,
};
