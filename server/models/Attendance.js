const pool = require('../config/db');
const Employee = require('./Employee');
const { saveAttendanceSnapshot, getAttendanceSnapshot } = require('../services/attendanceSnapshotService');
const { getVNParts } = require('../utils/vnTime');

// Bộ đệm RAM ngắn hạn cho danh sách chấm công (giảm >90% lưu lượng đọc Neon)
const ATTENDANCE_CACHE_TTL_MS = 15 * 60 * 1000; // 15 phút (tự xóa ngay khi có lượt chấm công mới)
const _attendanceListCache = new Map();

function invalidateAttendanceCache() {
  _attendanceListCache.clear();
}

// Hỗ trợ chuyển đổi hàm ngày/giờ giữa MySQL Workbench (CURDATE, CURTIME, HOUR) và Neon PostgreSQL
const SQL_CURDATE = pool.isPostgres ? 'CURRENT_DATE' : 'CURDATE()';
const SQL_CURTIME = pool.isPostgres ? 'LOCALTIME(0)' : 'CURTIME()';
const sqlDateFmt = (col) => (pool.isPostgres ? `TO_CHAR(${col}, 'YYYY-MM-DD')` : `DATE_FORMAT(${col}, '%Y-%m-%d')`);
const sqlTimeHM = (col) => (pool.isPostgres ? `TO_CHAR(${col}, 'HH24:MI')` : `TIME_FORMAT(${col}, '%H:%i')`);
const sqlDateCol = (col) => (pool.isPostgres ? `(${col})::date` : `DATE(${col})`);
const sqlHour = (col) => (pool.isPostgres ? `EXTRACT(HOUR FROM ${col})::int` : `HOUR(${col})`);
const sqlDiffMinutesFromIn = (col) =>
  pool.isPostgres ? `FLOOR(EXTRACT(EPOCH FROM (LOCALTIME(0) - ${col})) / 60)::int` : `TIMESTAMPDIFF(MINUTE, ${col}, CURTIME())`;

function parseAvatarFromFaceData(rawFaceData) {
  if (!rawFaceData) return null;
  try {
    const parsed = typeof rawFaceData === 'string' ? JSON.parse(rawFaceData) : rawFaceData;
    return parsed && parsed.image ? parsed.image : null;
  } catch {
    return null;
  }
}

function attachSnapshot(row, avatarByEmpId = null) {
  if (!row) return null;
  const snapshot = getAttendanceSnapshot(row.id);
  const fallbackImg = avatarByEmpId
    ? avatarByEmpId.get(Number(row.employeeId)) || null
    : parseAvatarFromFaceData(row.face_data);

  // Ưu tiên ảnh có sẵn (khi xem chi tiết findById), hoặc trả URL nhẹ /uploads/attendance/... để trình duyệt tự cache thay vì kéo Base64 nặng hàng loạt từ Neon
  const hasCheckedOut = Boolean(row.checkOut || row.gio_ra);
  const lazyInUrl = row.has_anh_vao ? `/uploads/attendance/att_${row.id}_check_in_0.jpg` : null;
  const lazyOutUrl = hasCheckedOut && row.has_anh_ra ? `/uploads/attendance/att_${row.id}_check_out_0.jpg` : null;
  const inImg = row.anh_vao || snapshot?.inImage || lazyInUrl || fallbackImg;
  const outImg = hasCheckedOut ? (row.anh_ra || snapshot?.outImage || lazyOutUrl || null) : null;
  const snapshotImage = inImg || outImg || fallbackImg;

  const { face_data, has_anh_vao, has_anh_ra, ...cleanRow } = row;
  return {
    ...cleanRow,
    avatar: fallbackImg,
    snapshotImage,
    inImage: inImg,
    outImage: outImg,
    hasRealSnapshot: Boolean(
      row.anh_vao ||
        (hasCheckedOut && row.anh_ra) ||
        row.has_anh_vao ||
        (hasCheckedOut && row.has_anh_ra) ||
        snapshot?.inImage ||
        (hasCheckedOut && snapshot?.outImage)
    ),
  };
}

function buildAttendanceResult({
  id = null,
  action,
  message,
  checkIn = null,
  checkOut = null,
  status = null,
  shiftName = '',
  imageBase64 = null,
  employeeId = null,
  employeeName = '',
}) {
  // Chỉ lưu snapshot mới khi thực sự ghi nhận lượt Vào hoặc lượt Ra hợp lệ, không ghi đè ảnh cũ khi quét lại
  if (imageBase64 && id && (action === 'check_in' || action === 'check_out')) {
    saveAttendanceSnapshot(id, {
      imageBase64,
      action,
      shiftName,
      employeeId,
      employeeName,
    });
  }
  if (action === 'check_in' || action === 'check_out') {
    invalidateAttendanceCache();
  }
  return {
    id,
    action,
    message,
    checkIn,
    checkOut,
    status,
    shiftName,
    snapshotImage: imageBase64,
  };
}

function isSundayDateStr(dateStr) {
  const clean = String(dateStr || '').slice(0, 10);
  const [y, m, d] = clean.split('-').map(Number);
  if (!y || !m || !d) return false;
  return new Date(y, m - 1, d, 12, 0, 0).getDay() === 0;
}

function addHoursToHHMM(startHHMM, hours) {
  const [h, m] = String(startHHMM || '08:00').split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return '12:00';
  const totalMin = (h * 60 + m + Math.round(Number(hours || 0) * 60)) % 1440;
  return `${String(Math.floor(totalMin / 60)).padStart(2, '0')}:${String(totalMin % 60).padStart(2, '0')}`;
}

function resolveOtShiftInfo({ dateStr, baseShiftName, scheduleNote = '', otRow = null }) {
  const isSunday = isSundayDateStr(dateStr);
  const combinedText = `${otRow?.reason || ''} ${scheduleNote || ''}`;
  const rangeMatch = combinedText.match(/(\d{2}:\d{2})\s*-\s*(\d{2}:\d{2})/);
  const otHours = otRow
    ? Number(otRow.hours || 0) === 2 ? 2 : 4
    : /\+2\s*(?:h|giờ)/i.test(combinedText)
      ? 2
      : 4;

  if (isSunday && (otRow || scheduleNote || baseShiftName)) {
    const startTime = rangeMatch ? rangeMatch[1] : '08:00';
    const endTime = rangeMatch ? rangeMatch[2] : addHoursToHHMM(startTime, otHours);
    const range = `${startTime} - ${endTime}`;
    return {
      shiftName: `Tăng ca CN (+${otHours}h OT: ${range})`,
      startTime,
      endTime,
      isSundayOt: true,
      hasOt: true,
    };
  }

  if (!isSunday && otRow) {
    const startTime = rangeMatch ? rangeMatch[1] : '17:00';
    const endTime = rangeMatch ? rangeMatch[2] : addHoursToHHMM(startTime, otHours);
    const range = `${startTime} - ${endTime}`;
    const cleanBase = baseShiftName || 'Ca Hành chính (08:00 - 17:00)';
    return {
      shiftName: `${cleanBase} + OT +${otHours}h (${range})`,
      startTime,
      endTime,
      isSundayOt: false,
      hasOt: true,
    };
  }

  return {
    shiftName: baseShiftName || 'Ca Hành chính (08:00 - 17:00)',
    startTime: null,
    endTime: null,
    isSundayOt: false,
    hasOt: false,
  };
}

const SHIFT_NAME_SELECT = `
  COALESCE(
    (SELECT c.ten_ca FROM lich_lam_viec l JOIN ca_lam_viec c ON c.ma_ca = l.ma_ca WHERE l.ma_nhan_vien = a.ma_nhan_vien AND ${sqlDateCol('l.ngay_lam_viec')} = ${sqlDateCol('a.ngay')} LIMIT 1),
    CASE
      WHEN (${sqlHour('a.gio_vao')} < 12 AND (a.gio_ra IS NULL OR ${sqlHour('a.gio_ra')} >= 14)) THEN 'Ca Hành chính (08:00 - 17:00)'
      WHEN (${sqlHour('a.gio_vao')} < 12 AND ${sqlHour('a.gio_ra')} < 13) THEN 'Ca Sáng (08:00 - 12:00)'
      WHEN ${sqlHour('a.gio_vao')} >= 18 THEN 'Ca Tối / Trực đêm (18:00 - 22:00)'
      ELSE 'Ca Chiều (13:00 - 17:00)'
    END
  ) AS shiftName,
  (SELECT l.ghi_chu FROM lich_lam_viec l WHERE l.ma_nhan_vien = a.ma_nhan_vien AND ${sqlDateCol('l.ngay_lam_viec')} = ${sqlDateCol('a.ngay')} LIMIT 1) AS scheduleNote
`;

const Attendance = {
  invalidateCache: invalidateAttendanceCache,

  // Lấy toàn bộ bản ghi chấm công (có thể lọc theo nhân viên hoặc phòng ban)
  async findAll(filterEmployeeId = null, filterDepartmentId = null) {
    const cacheKey = `${filterEmployeeId || 'all'}:${filterDepartmentId || 'all'}`;
    const now = Date.now();
    const cached = _attendanceListCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return cached.data;
    }

    let sql = `
      SELECT a.ma_cham_cong AS id, a.ma_nhan_vien AS employeeId,
             e.ho_ten AS employeeName, e.ma_so AS employeeCode,
             e.ma_phong_ban AS departmentId,
             d.ten_phong_ban AS department, e.chuc_vu AS position,
             ${sqlDateFmt('a.ngay')} AS date,
             a.gio_vao AS checkIn, a.gio_ra AS checkOut,
             a.trang_thai AS status, a.phuong_thuc AS method,
             (a.anh_vao IS NOT NULL AND a.anh_vao != '') AS has_anh_vao,
             (a.anh_ra IS NOT NULL AND a.anh_ra != '') AS has_anh_ra,
             ${SHIFT_NAME_SELECT}
      FROM cham_cong a
      JOIN nhan_vien e ON e.ma_nhan_vien = a.ma_nhan_vien
      LEFT JOIN phong_ban d ON d.ma_phong_ban = e.ma_phong_ban
    `;
    const conditions = [];
    const params = [];

    if (filterEmployeeId) {
      conditions.push('a.ma_nhan_vien = ?');
      params.push(filterEmployeeId);
    }
    if (filterDepartmentId) {
      conditions.push('e.ma_phong_ban = ?');
      params.push(filterDepartmentId);
    }
    if (conditions.length > 0) {
      sql += ' WHERE ' + conditions.join(' AND ');
    }
    sql += ' ORDER BY a.ngay DESC, a.gio_vao DESC';

    // Dùng chung bảng avatar đã cache từ Employee.getAvatarMap() + ghép lệnh OT đã duyệt để hiển thị đúng ca tăng ca
    const otQuery = filterEmployeeId
      ? pool.query(
          `SELECT ma_nhan_vien AS employeeId, ${sqlDateFmt('ngay')} AS date, so_gio AS hours, ly_do AS reason
           FROM don_tang_ca WHERE trang_thai = 'da_duyet' AND ma_nhan_vien = ?`,
          [filterEmployeeId]
        )
      : pool.query(
          `SELECT ma_nhan_vien AS employeeId, ${sqlDateFmt('ngay')} AS date, so_gio AS hours, ly_do AS reason
           FROM don_tang_ca WHERE trang_thai = 'da_duyet'`
        );

    const [[rows], [otRows], avatarByEmpId] = await Promise.all([
      pool.query(sql, params),
      otQuery,
      Employee.getAvatarMap(),
    ]);

    const otMap = new Map();
    for (const ot of otRows || []) {
      otMap.set(`${ot.employeeId}_${String(ot.date || '').slice(0, 10)}`, ot);
    }

    const result = rows.map((r) => {
      const otRow = otMap.get(`${r.employeeId}_${String(r.date || '').slice(0, 10)}`) || null;
      const resolved = resolveOtShiftInfo({
        dateStr: r.date,
        baseShiftName: r.shiftName,
        scheduleNote: r.scheduleNote,
        otRow,
      });
      const enriched = { ...r, shiftName: resolved.shiftName };
      delete enriched.scheduleNote;
      return attachSnapshot(enriched, avatarByEmpId);
    });
    if (_attendanceListCache.size >= 30) {
      _attendanceListCache.clear();
    }
    _attendanceListCache.set(cacheKey, { data: result, expiresAt: now + ATTENDANCE_CACHE_TTL_MS });
    return result;
  },

  // Lấy chi tiết một bản ghi chấm công theo mã chấm công
  async findById(id) {
    const [rows] = await pool.query(
      `SELECT a.ma_cham_cong AS id, a.ma_nhan_vien AS employeeId,
              e.ho_ten AS employeeName, e.ma_so AS employeeCode,
              d.ten_phong_ban AS department, e.chuc_vu AS position,
              e.du_lieu_khuon_mat AS face_data,
              ${sqlDateFmt('a.ngay')} AS date,
              a.gio_vao AS checkIn, a.gio_ra AS checkOut,
              a.trang_thai AS status, a.phuong_thuc AS method,
              a.anh_vao, a.anh_ra,
              ${SHIFT_NAME_SELECT}
       FROM cham_cong a
       JOIN nhan_vien e ON e.ma_nhan_vien = a.ma_nhan_vien
       LEFT JOIN phong_ban d ON d.ma_phong_ban = e.ma_phong_ban
       WHERE a.ma_cham_cong = ? LIMIT 1`,
      [id]
    );
    const rec = rows[0];
    if (!rec) return null;
    const [otRows] = await pool.query(
      `SELECT so_gio AS hours, ly_do AS reason FROM don_tang_ca
       WHERE ma_nhan_vien = ? AND ${sqlDateCol('ngay')} = ? AND trang_thai = 'da_duyet' LIMIT 1`,
      [rec.employeeId, String(rec.date || '').slice(0, 10)]
    );
    const resolved = resolveOtShiftInfo({
      dateStr: rec.date,
      baseShiftName: rec.shiftName,
      scheduleNote: rec.scheduleNote,
      otRow: otRows[0] || null,
    });
    const enriched = { ...rec, shiftName: resolved.shiftName };
    delete enriched.scheduleNote;
    return attachSnapshot(enriched);
  },

  // Lấy lịch sử chấm công của một nhân viên cụ thể
  async findByEmployeeId(employeeId) {
    return this.findAll(employeeId);
  },

  // Ghi nhận lượt Check-in / Check-out theo múi giờ VN, lịch phân ca, đơn OT và giới hạn giờ mở/đóng ca
  async recordCheckIn({
    employeeId,
    method = 'nhan_dien_khuon_mat',
    actionType = 'auto',
    shiftMode = 'auto',
    imageBase64 = null,
    employeeName = '',
  }) {
    const vnNow = getVNParts();
    const currentHour = vnNow.hour;
    const currentMinute = vnNow.minute;
    const currentTotalMin = vnNow.totalMinutes;

    // 0. Lấy lịch phân ca thực tế hôm nay của nhân viên từ bảng lich_lam_viec
    const [rawScheduledTodayRows] = await pool.query(
      `SELECT l.id, l.ma_ca AS shiftId, l.ghi_chu AS note, c.ten_ca AS shiftName,
              ${sqlTimeHM('c.gio_bat_dau')} AS startTime,
              ${sqlTimeHM('c.gio_ket_thuc')} AS endTime
       FROM lich_lam_viec l
       JOIN ca_lam_viec c ON c.ma_ca = l.ma_ca
       WHERE l.ma_nhan_vien = ? AND ${sqlDateCol('l.ngay_lam_viec')} = ${SQL_CURDATE}
       ORDER BY c.gio_bat_dau ASC`,
      [employeeId]
    );

    const [approvedOtTodayRows] = await pool.query(
      `SELECT ma_don, so_gio AS hours, ly_do AS reason FROM don_tang_ca
       WHERE ma_nhan_vien = ? AND ${sqlDateCol('ngay')} = ${SQL_CURDATE} AND trang_thai = 'da_duyet'`,
      [employeeId]
    );
    const hasApprovedOtToday = Boolean(approvedOtTodayRows && approvedOtTodayRows.length > 0);
    const primaryOtToday = hasApprovedOtToday ? approvedOtTodayRows[0] : null;
    const approvedOtMinutes = Math.round(
      (approvedOtTodayRows || []).reduce((sum, r) => sum + Number(r.hours || 0), 0) * 60
    );

    const dayOfWeek = vnNow.dayOfWeek; // 0 = Chủ Nhật
    const todayDateStr = vnNow.dateStr;
    if (dayOfWeek === 0) {
      if ((!rawScheduledTodayRows || rawScheduledTodayRows.length === 0) && !hasApprovedOtToday) {
        const err = new Error(
          'Hôm nay (Chủ Nhật) là ngày nghỉ theo quy định công ty. Bạn không có lịch phân ca làm việc hôm nay. Vui lòng liên hệ Quản lý nếu cần làm việc ngoài giờ / tăng ca!'
        );
        err.statusCode = 403;
        err.isSundayRestDay = true;
        throw err;
      }
    }

    // Chuẩn hóa lịch ca hôm nay theo lệnh Tăng ca (OT) được duyệt:
    // - Chủ Nhật OT: hiển thị đúng "Tăng ca CN (+4h OT: 08:00 - 12:00)" & giờ vào/ra theo khung OT (KHÔNG hiện Ca Hành chính 08:00 - 17:00)
    // - Ngày thường có OT: hiển thị đầy đủ "Ca Hành chính (08:00 - 17:00) + OT +2h (17:00 - 19:00)" & mở rộng giờ tan ca đến giờ kết thúc OT
    let scheduledTodayRows = (rawScheduledTodayRows || []).map((row) => {
      const baseLabel = row.shiftName && row.shiftName.includes('(')
        ? row.shiftName
        : row.startTime && row.endTime
          ? `${row.shiftName} (${row.startTime} - ${row.endTime})`
          : row.shiftName;
      const resolved = resolveOtShiftInfo({
        dateStr: todayDateStr,
        baseShiftName: baseLabel,
        scheduleNote: row.note,
        otRow: primaryOtToday,
      });
      if (resolved.isSundayOt) {
        return {
          ...row,
          shiftName: resolved.shiftName,
          startTime: resolved.startTime,
          endTime: resolved.endTime,
        };
      }
      if (resolved.hasOt) {
        return {
          ...row,
          shiftName: resolved.shiftName,
          endTime: resolved.endTime > (row.endTime || '17:00') ? resolved.endTime : row.endTime,
        };
      }
      return row;
    });

    if (dayOfWeek === 0 && scheduledTodayRows.length === 0 && primaryOtToday) {
      const resolved = resolveOtShiftInfo({
        dateStr: todayDateStr,
        baseShiftName: '',
        scheduleNote: '',
        otRow: primaryOtToday,
      });
      scheduledTodayRows = [
        {
          id: 0,
          shiftId: 0,
          shiftName: resolved.shiftName,
          startTime: resolved.startTime,
          endTime: resolved.endTime,
        },
      ];
    }

    // Helper phân tích ca được phân công thực tế trong ngày (nếu có)
    const parseTimeToMin = (tStr, fallbackMin) => {
      if (!tStr || !tStr.includes(':')) return fallbackMin;
      const [hh, mm] = tStr.split(':').map(Number);
      return hh * 60 + (mm || 0);
    };
    const formatShiftLabel = (s) => {
      if (!s || !s.shiftName) return null;
      if (s.shiftName.includes('(')) return s.shiftName;
      if (s.startTime && s.endTime) return `${s.shiftName} (${s.startTime} - ${s.endTime})`;
      return s.shiftName;
    };
    const formatMinToHHMM = (totalMin) => {
      const m = ((totalMin % 1440) + 1440) % 1440;
      const hh = String(Math.floor(m / 60)).padStart(2, '0');
      const mm = String(m % 60).padStart(2, '0');
      return `${hh}:${mm}`;
    };
    // Chỉ mở cổng điểm danh vào ca trước giờ bắt đầu tối đa 60 phút (cho phép đúng giờ đến +15 phút)
    const checkTooEarly = (shiftStartMin, shiftName) => {
      const openMin = shiftStartMin - 60;
      if (currentTotalMin < openMin) {
        return buildAttendanceResult({
          action: 'rejected',
          message: `Chưa đến giờ ${shiftName} (mở từ ${formatMinToHHMM(openMin)}).`,
          shiftName,
        });
      }
      return null;
    };
    // Chặn điểm danh Vào ca khi đã hết giờ làm việc của ca (trừ trường hợp có đơn Tăng ca được duyệt)
    const checkTooLate = (shiftEndMin, shiftName) => {
      const effectiveCloseMin = hasApprovedOtToday
        ? Math.min(23 * 60 + 59, shiftEndMin + Math.max(60, approvedOtMinutes))
        : shiftEndMin;
      if (currentTotalMin > effectiveCloseMin) {
        return buildAttendanceResult({
          action: 'rejected',
          message: `Đã hết giờ vào ${shiftName} (kết thúc ${formatMinToHHMM(shiftEndMin)}). Vui lòng gửi Yêu cầu bù công nếu quên chấm.`,
          shiftName,
        });
      }
      return null;
    };
    // Khóa khung giờ quét Ra ca (Check-out): tối đa +3 tiếng sau giờ tan ca nếu không có OT (hoặc +số giờ OT + 1 tiếng nếu có OT duyệt)
    const checkCheckoutTooLate = (shiftEndMin, shiftName) => {
      const maxCheckoutMin = hasApprovedOtToday
        ? Math.min(23 * 60 + 59, shiftEndMin + Math.max(180, approvedOtMinutes + 60))
        : Math.min(23 * 60 + 59, shiftEndMin + 180);
      if (currentTotalMin > maxCheckoutMin) {
        return buildAttendanceResult({
          action: 'rejected',
          message: `Đã quá giờ quét ra (tối đa ${formatMinToHHMM(maxCheckoutMin)}). Vui lòng gửi Yêu cầu bù công nếu quên chấm ra.`,
          shiftName,
        });
      }
      return null;
    };
    const buildExistingResult = (rec, action, shiftName, message) =>
      buildAttendanceResult({
        id: rec.ma_cham_cong,
        action,
        message,
        checkIn: rec.gio_vao,
        checkOut: rec.gio_ra,
        status: rec.trang_thai,
        shiftName,
        imageBase64,
        employeeId,
        employeeName,
      });
    const insertCheckIn = async (statusVal, shiftName, msgFn) => {
      const [ins] = await pool.query(
        `INSERT INTO cham_cong (ma_nhan_vien, ngay, gio_vao, trang_thai, phuong_thuc)
         VALUES (?, ${SQL_CURDATE}, ${SQL_CURTIME}, ?, ?)`,
        [employeeId, statusVal, method]
      );
      const [rec] = await pool.query('SELECT gio_vao FROM cham_cong WHERE ma_cham_cong = ?', [ins.insertId]);
      const formattedIn = (rec[0]?.gio_vao || '').slice(0, 5);
      const statusLabel = statusVal === 'dung_gio' ? 'Đúng giờ' : 'Đi muộn';
      return buildAttendanceResult({
        id: ins.insertId,
        action: 'check_in',
        message: msgFn(formattedIn, statusLabel),
        checkIn: rec[0]?.gio_vao,
        checkOut: null,
        status: statusVal,
        shiftName,
        imageBase64,
        employeeId,
        employeeName,
      });
    };
    const updateCheckOut = async (rec, shiftName, msgFn) => {
      await pool.query(`UPDATE cham_cong SET gio_ra = ${SQL_CURTIME} WHERE ma_cham_cong = ?`, [rec.ma_cham_cong]);
      const [upd] = await pool.query('SELECT gio_ra FROM cham_cong WHERE ma_cham_cong = ?', [rec.ma_cham_cong]);
      const formattedOut = (upd[0]?.gio_ra || '').slice(0, 5);
      return buildAttendanceResult({
        id: rec.ma_cham_cong,
        action: 'check_out',
        message: msgFn(formattedOut),
        checkIn: rec.gio_vao,
        checkOut: upd[0]?.gio_ra,
        status: rec.trang_thai,
        shiftName,
        imageBase64,
        employeeId,
        employeeName,
      });
    };

    const morningAssignedShift = (scheduledTodayRows || []).find((s) => parseTimeToMin(s.startTime, 480) < 12 * 60);
    const afternoonOrEveningShifts = (scheduledTodayRows || []).filter((s) => parseTimeToMin(s.startTime, 780) >= 12 * 60);
    const afternoonAssignedShift =
      afternoonOrEveningShifts.find((s) => {
        const st = parseTimeToMin(s.startTime, 780);
        const en = parseTimeToMin(s.endTime, 1020);
        return currentTotalMin >= st - 60 && currentTotalMin <= en;
      }) ||
      afternoonOrEveningShifts.find((s) => currentTotalMin < parseTimeToMin(s.startTime, 780) - 60) ||
      afternoonOrEveningShifts[afternoonOrEveningShifts.length - 1] ||
      null;

    // 1. Lấy danh sách các bản ghi chấm công trong ngày của nhân viên
    const [existingToday] = await pool.query(
      `SELECT ma_cham_cong, gio_vao, gio_ra, trang_thai,
              ${sqlDiffMinutesFromIn('gio_vao')} AS diffMinutes,
              ${sqlHour('gio_vao')} AS inHour
       FROM cham_cong
       WHERE ma_nhan_vien = ? AND ${sqlDateCol('ngay')} = ${SQL_CURDATE}
       ORDER BY ma_cham_cong ASC`,
      [employeeId]
    );

    const morningRecord = existingToday.find((r) => Number(r.inHour) < 12);
    const afternoonRecord = existingToday.find((r) => Number(r.inHour) >= 12);

    // =========================================================================
    // XỬ LÝ 1: CA SÁNG - VÀO (morning_in) [08:00 - 12:00, ân hạn 15 phút: <= 08:15 đúng giờ]
    // =========================================================================
    if (shiftMode === 'morning_in') {
      const isFullDayScheduled = Boolean(
        morningAssignedShift &&
          (String(morningAssignedShift.shiftName || '').toLowerCase().includes('hành chính') ||
            parseTimeToMin(morningAssignedShift.endTime, 1020) > 13 * 60)
      );
      if (isFullDayScheduled) {
        const assignedLabel = formatShiftLabel(morningAssignedShift) || 'Ca Hành chính (08:00 - 17:00)';
        return buildAttendanceResult({
          action: 'rejected',
          message: `Hôm nay bạn có lịch ${assignedLabel}, vui lòng chuyển sang chế độ Tự động để chấm công!`,
          shiftName: assignedLabel,
        });
      }

      const shiftName = 'Ca Sáng (08:00 - 12:00)';

      const earlyMorning = checkTooEarly(8 * 60, shiftName);
      if (earlyMorning) return earlyMorning;

      // Nếu đã qua 12:00 trưa thì chặn không cho vào ca sáng nữa
      if (currentTotalMin >= 12 * 60) {
        return buildAttendanceResult({
          action: 'rejected',
          message: 'Đã hết thời gian Ca Sáng (08:00 - 12:00). Vui lòng chuyển sang Ca Chiều (13:00 - 17:00) để điểm danh!',
          shiftName,
        });
      }

      if (morningRecord) {
        const formattedIn = (morningRecord.gio_vao || '').slice(0, 5);
        const statusText = morningRecord.trang_thai === 'dung_gio' ? 'Đúng giờ' : 'Đi muộn';
        return buildExistingResult(
          morningRecord,
          'already_checked_in',
          shiftName,
          `Bạn đã điểm danh Vào Ca Sáng lúc ${formattedIn} (${statusText}) rồi! Sau 12:00 mới được phép quét ra ca sáng.`
        );
      }

      const statusMorning = currentTotalMin > 8 * 60 + 15 ? 'di_muon' : 'dung_gio';
      return insertCheckIn(
        statusMorning,
        shiftName,
        (formattedIn, statusLabel) => `Vào Ca Sáng thành công lúc ${formattedIn} (${statusLabel}). Chúc bạn làm việc hiệu quả!`
      );
    }

    // =========================================================================
    // XỬ LÝ 2: CA SÁNG - RA NGHỈ TRƯA (morning_out) [từ 12:00]
    // =========================================================================
    if (shiftMode === 'morning_out') {
      const shiftName = 'Ca Sáng (08:00 - 12:00)';
      if (!morningRecord) {
        return buildAttendanceResult({
          action: 'not_checked_in_yet',
          message: 'Hôm nay bạn chưa có lượt Vào Ca Sáng nên không thể ghi nhận Ra ca sáng!',
          shiftName,
        });
      }

      if (morningRecord.gio_ra) {
        const formattedOut = (morningRecord.gio_ra || '').slice(0, 5);
        return buildExistingResult(
          morningRecord,
          'already_completed',
          shiftName,
          `Bạn đã ghi nhận Ra Ca Sáng lúc ${formattedOut} rồi! Ca Chiều bắt đầu lúc 13:00.`
        );
      }

      return updateCheckOut(
        morningRecord,
        shiftName,
        (formattedOut) => `Ghi nhận Ra Ca Sáng thành công lúc ${formattedOut}. Ca Chiều bắt đầu lúc 13:00!`
      );
    }

    // =========================================================================
    // XỬ LÝ 3: CA CHIỀU - VÀO (afternoon_in) [13:00 - 17:00, ân hạn 15 phút: <= 13:15 đúng giờ]
    // =========================================================================
    if (shiftMode === 'afternoon_in') {
      const isFullDayScheduled = Boolean(
        morningAssignedShift &&
          !afternoonAssignedShift &&
          (String(morningAssignedShift.shiftName || '').toLowerCase().includes('hành chính') ||
            parseTimeToMin(morningAssignedShift.endTime, 1020) > 13 * 60)
      );
      if (isFullDayScheduled) {
        const assignedLabel = formatShiftLabel(morningAssignedShift) || 'Ca Hành chính (08:00 - 17:00)';
        return buildAttendanceResult({
          action: 'rejected',
          message: `Hôm nay bạn có lịch ${assignedLabel}, vui lòng chuyển sang chế độ Tự động để chấm công!`,
          shiftName: assignedLabel,
        });
      }

      const shiftName = 'Ca Chiều (13:00 - 17:00)';

      if (currentTotalMin < 12 * 60) {
        return buildAttendanceResult({
          action: 'rejected',
          message: 'Hiện tại đang trong thời gian Ca Sáng (08:00 - 12:00). Ca Chiều bắt đầu từ 13:00 (mở điểm danh từ 12:00)!',
          shiftName,
        });
      }

      if (afternoonRecord) {
        const formattedIn = (afternoonRecord.gio_vao || '').slice(0, 5);
        const statusText = afternoonRecord.trang_thai === 'dung_gio' ? 'Đúng giờ' : 'Đi muộn';
        return buildExistingResult(
          afternoonRecord,
          'already_checked_in',
          shiftName,
          `Bạn đã điểm danh Vào Ca Chiều lúc ${formattedIn} (${statusText}) rồi! Sau 17:00 mới được phép quét ra ca chiều.`
        );
      }

      const lateAfternoonIn = checkTooLate(17 * 60, shiftName);
      if (lateAfternoonIn) return lateAfternoonIn;

      const statusAfternoon = currentTotalMin > 13 * 60 + 15 ? 'di_muon' : 'dung_gio';
      return insertCheckIn(
        statusAfternoon,
        shiftName,
        (formattedIn, statusLabel) => `Vào Ca Chiều thành công lúc ${formattedIn} (${statusLabel}). Chúc bạn làm việc hiệu quả!`
      );
    }

    // =========================================================================
    // XỬ LÝ 4: CA CHIỀU / HÀNH CHÍNH - RA TAN SỞ (afternoon_out)
    // =========================================================================
    if (shiftMode === 'afternoon_out') {
      const targetRecord = afternoonRecord || morningRecord;
      const shiftName = afternoonRecord
        ? formatShiftLabel(afternoonAssignedShift) || 'Ca Chiều (13:00 - 17:00)'
        : formatShiftLabel(morningAssignedShift) || 'Ca Hành chính (08:00 - 17:00)';

      if (!targetRecord) {
        return buildAttendanceResult({
          action: 'not_checked_in_yet',
          message: 'Hôm nay bạn chưa có lượt Vào ca nên không thể ghi nhận Giờ Ra tan sở!',
          shiftName,
        });
      }

      if (targetRecord.gio_ra) {
        const formattedOut = (targetRecord.gio_ra || '').slice(0, 5);
        return buildExistingResult(
          targetRecord,
          'already_completed',
          shiftName,
          `Bạn đã ghi nhận Ra ${shiftName} lúc ${formattedOut} rồi! Tạm biệt và hẹn gặp lại!`
        );
      }

      return updateCheckOut(
        targetRecord,
        shiftName,
        (formattedOut) => `Ghi nhận Ra ${shiftName} (tan sở) thành công lúc ${formattedOut}. Tạm biệt và hẹn gặp lại!`
      );
    }

    // =========================================================================
    // XỬ LÝ 5: CHẾ ĐỘ TỰ ĐỘNG THEO THỜI GIAN THỰC & LỊCH PHÂN CA (shiftMode === 'auto')
    // =========================================================================
    const isAfternoon = currentTotalMin >= 12 * 60; // từ 12:00 trở đi

    if (isAfternoon) {
      // Nếu nhân viên hôm nay CHỈ được phân Ca Sáng (ví dụ Chủ Nhật làm Ca Sáng 08:00 - 12:00)
      const isOnlyMorningScheduled = Boolean(morningAssignedShift && !afternoonAssignedShift && parseTimeToMin(morningAssignedShift.endTime, 1020) <= 13 * 60);
      const fullDayOrMorningLabel = formatShiftLabel(morningAssignedShift) || 'Ca Hành chính (08:00 - 17:00)';
      const morningShiftEndMin = morningAssignedShift ? parseTimeToMin(morningAssignedShift.endTime, 17 * 60) : 17 * 60;

      // Trường hợp 1a: Nhân viên chỉ có lịch Ca Sáng (kết thúc 12:00) và quét ra sau 12:00
      if (isOnlyMorningScheduled && morningRecord && !morningRecord.gio_ra) {
        const lateOut = checkCheckoutTooLate(morningShiftEndMin, fullDayOrMorningLabel);
        if (lateOut) return lateOut;
        return updateCheckOut(
          morningRecord,
          fullDayOrMorningLabel,
          (formattedOut) => `Ghi nhận Ra ${fullDayOrMorningLabel} thành công lúc ${formattedOut}. Tạm biệt và hẹn gặp lại!`
        );
      }

      if (isOnlyMorningScheduled && morningRecord && morningRecord.gio_ra) {
        const formattedIn = (morningRecord.gio_vao || '').slice(0, 5);
        const formattedOut = (morningRecord.gio_ra || '').slice(0, 5);
        return buildExistingResult(
          morningRecord,
          'already_completed',
          fullDayOrMorningLabel,
          `Hôm nay bạn đã hoàn thành điểm danh ${fullDayOrMorningLabel} (Vào: ${formattedIn} - Ra: ${formattedOut}).`
        );
      }

      // Trường hợp 1b: Nhân viên làm Ca Hành chính (đã có lượt vào sáng morningRecord và chưa có giờ ra)
      if (morningRecord && !morningRecord.gio_ra && (actionType === 'check_out' || currentTotalMin >= Math.max(12 * 60, morningShiftEndMin - 60))) {
        const lateOut = checkCheckoutTooLate(morningShiftEndMin, fullDayOrMorningLabel);
        if (lateOut) return lateOut;
        const isEarly = currentTotalMin < morningShiftEndMin;
        const earlyMins = isEarly ? morningShiftEndMin - currentTotalMin : 0;
        const earlyNote = isEarly ? ` (Về sớm ${earlyMins} phút)` : ' (Đúng giờ)';
        return updateCheckOut(
          morningRecord,
          fullDayOrMorningLabel,
          (formattedOut) => `Ghi nhận Ra ${fullDayOrMorningLabel} (tan sở) thành công lúc ${formattedOut}${earlyNote}. Tạm biệt và hẹn gặp lại!`
        );
      }

      // Đã có đủ cả giờ vào và giờ ra Ca Hành chính hôm nay (và không có lịch ca chiều/tối tiếp theo)
      if (
        morningRecord &&
        morningRecord.gio_ra &&
        actionType !== 'check_in' &&
        !afternoonRecord &&
        !afternoonAssignedShift &&
        currentTotalMin >= 16 * 60
      ) {
        const formattedIn = (morningRecord.gio_vao || '').slice(0, 5);
        const formattedOut = (morningRecord.gio_ra || '').slice(0, 5);
        return buildExistingResult(
          morningRecord,
          'already_completed',
          fullDayOrMorningLabel,
          `Hôm nay bạn đã hoàn thành điểm danh ${fullDayOrMorningLabel} (Vào: ${formattedIn} - Ra: ${formattedOut}).`
        );
      }

      // Ưu tiên hiển thị ĐÚNG ca đã phân trong lich_lam_viec (ví dụ Ca Hành chính 08:00 - 17:00), không đoán nhầm thành Ca Chiều
      const activeScheduledShift = afternoonAssignedShift || morningAssignedShift;
      const shiftName = formatShiftLabel(activeScheduledShift) || 'Ca Hành chính (08:00 - 17:00)';
      const aftStartMin = afternoonAssignedShift
        ? parseTimeToMin(afternoonAssignedShift.startTime, 13 * 60)
        : morningAssignedShift
          ? parseTimeToMin(morningAssignedShift.startTime, 8 * 60)
          : 13 * 60;
      const aftEndMin = activeScheduledShift ? parseTimeToMin(activeScheduledShift.endTime, 17 * 60) : 17 * 60;
      const aftEndStr = activeScheduledShift?.endTime || '17:00';
      const statusAfternoon = currentTotalMin > aftStartMin + 15 ? 'di_muon' : 'dung_gio';

      // 1. Chưa có lượt vào chiều/tối
      if (!afternoonRecord) {
        if (actionType === 'check_out') {
          return buildAttendanceResult({
            action: 'not_checked_in_yet',
            message: `Bạn chưa có lượt Chấm công Vào ${shiftName} hôm nay nên không thể ghi nhận Giờ Ra!`,
            shiftName,
          });
        }

        // Nếu hôm nay nhân viên CHỈ có lịch Ca Sáng (<= 13:00), không có ca chiều/tối và không có đơn OT -> chặn check-in ngoài lịch
        if (
          scheduledTodayRows.length > 0 &&
          !afternoonAssignedShift &&
          morningAssignedShift &&
          parseTimeToMin(morningAssignedShift.endTime, 1020) <= 13 * 60 &&
          !hasApprovedOtToday
        ) {
          return buildAttendanceResult({
            action: 'rejected',
            message: `Hôm nay bạn chỉ có lịch ${formatShiftLabel(morningAssignedShift)} (đã kết thúc lúc ${morningAssignedShift.endTime}), không có lịch làm việc buổi chiều/tối!`,
            shiftName: formatShiftLabel(morningAssignedShift),
          });
        }

        const earlyAft = checkTooEarly(aftStartMin, shiftName);
        if (earlyAft) return earlyAft;

        const lateAft = checkTooLate(aftEndMin, shiftName);
        if (lateAft) return lateAft;

        return insertCheckIn(
          statusAfternoon,
          shiftName,
          (formattedIn, statusLabel) => `Ghi nhận Vào ${shiftName} thành công lúc ${formattedIn} (${statusLabel}).`
        );
      }

      // 2. Đã có giờ vào chiều/tối -> xác định ca khớp với giờ vào ban đầu để tính giờ tan ca chính xác
      const recordInMin = parseTimeToMin((afternoonRecord.gio_vao || '').slice(0, 5), aftStartMin);
      const matchedExistingShift =
        afternoonOrEveningShifts.find((s) => {
          const st = parseTimeToMin(s.startTime, 780);
          const en = parseTimeToMin(s.endTime, 1020);
          return recordInMin >= st - 60 && recordInMin <= en;
        }) || afternoonAssignedShift;
      const existingShiftName = formatShiftLabel(matchedExistingShift) || 'Ca Chiều (13:00 - 17:00)';
      const existingEndMin = matchedExistingShift ? parseTimeToMin(matchedExistingShift.endTime, 17 * 60) : 17 * 60;
      const existingEndStr = matchedExistingShift?.endTime || '17:00';

      const formattedIn = (afternoonRecord.gio_vao || '').slice(0, 5);
      const statusText = afternoonRecord.trang_thai === 'dung_gio' ? 'Đúng giờ' : 'Đi muộn';

      if (afternoonRecord.gio_ra && actionType !== 'check_out') {
        return buildExistingResult(
          afternoonRecord,
          'already_completed',
          existingShiftName,
          `Hôm nay bạn đã hoàn thành điểm danh ${existingShiftName} (Vào: ${formattedIn} - Ra: ${(afternoonRecord.gio_ra || '').slice(0, 5)}).`
        );
      }

      if (actionType === 'check_out' || currentTotalMin >= existingEndMin) {
        return updateCheckOut(
          afternoonRecord,
          existingShiftName,
          (formattedOut) => `Ghi nhận Ra ${existingShiftName} (tan sở) thành công lúc ${formattedOut}. Tạm biệt và hẹn gặp lại!`
        );
      }

      return buildExistingResult(
        afternoonRecord,
        'already_checked_in',
        existingShiftName,
        `Bạn đã điểm danh Vào ${existingShiftName} lúc ${formattedIn} (${statusText}) rồi! Từ ${existingEndStr} mới cần quét ra ca.`
      );
    }

    // =========================================================================
    // BUỔI SÁNG TỰ ĐỘNG (currentTotalMin < 12 * 60) — KHỚP CHÍNH XÁC CA ĐƯỢC PHÂN LỊCH
    // =========================================================================
    const shiftName = formatShiftLabel(morningAssignedShift) || 'Ca Hành chính (08:00 - 17:00)';
    const morningStartMin = morningAssignedShift ? parseTimeToMin(morningAssignedShift.startTime, 8 * 60) : 8 * 60;
    const morningEndMin = morningAssignedShift ? parseTimeToMin(morningAssignedShift.endTime, 17 * 60) : 17 * 60;
    const morningEndStr = morningAssignedShift?.endTime || '17:00';
    const statusMorning = currentTotalMin > morningStartMin + 15 ? 'di_muon' : 'dung_gio';

    // 1. Chưa có lượt vào sáng
    if (!morningRecord) {
      if (actionType === 'check_out') {
        return buildAttendanceResult({
          action: 'not_checked_in_yet',
          message: `Bạn chưa có lượt Chấm công Vào ${shiftName} hôm nay nên không thể ghi nhận Giờ Ra!`,
          shiftName,
        });
      }

      const earlyAutoMorning = checkTooEarly(morningStartMin, shiftName);
      if (earlyAutoMorning) return earlyAutoMorning;

      const lateAutoMorning = checkTooLate(morningEndMin, shiftName);
      if (lateAutoMorning) return lateAutoMorning;

      return insertCheckIn(
        statusMorning,
        shiftName,
        (formattedIn, statusLabel) => `Check-in Vào ${shiftName} thành công lúc ${formattedIn} (${statusLabel}). Chúc bạn làm việc hiệu quả!`
      );
    }

    // 2. Đã có giờ vào sáng
    const formattedIn = (morningRecord.gio_vao || '').slice(0, 5);
    const statusText = morningRecord.trang_thai === 'dung_gio' ? 'Đúng giờ' : 'Đi muộn';

    if (morningRecord.gio_ra && actionType !== 'check_out') {
      return buildExistingResult(
        morningRecord,
        'already_completed',
        shiftName,
        `Bạn đã hoàn thành điểm danh ${shiftName} (Vào: ${formattedIn} - Ra: ${(morningRecord.gio_ra || '').slice(0, 5)}).`
      );
    }

    if (actionType === 'check_out' || currentTotalMin >= morningEndMin) {
      return updateCheckOut(
        morningRecord,
        shiftName,
        (formattedOut) => `Ghi nhận Giờ Ra ${shiftName} thành công lúc ${formattedOut}.`
      );
    }

    const checkoutHint = morningEndMin <= 13 * 60
      ? `Từ ${morningEndStr} mới cần quét ra ca.`
      : `Buổi chiều từ ${morningEndStr} mới cần quét ra về.`;

    return buildExistingResult(
      morningRecord,
      'already_checked_in',
      shiftName,
      `Bạn đã điểm danh Vào ${shiftName} lúc ${formattedIn} (${statusText}) rồi! ${checkoutHint}`
    );
  },

  // Phương thức Chấm công bù / Điều chỉnh thủ công (Dành cho Admin / HR khi mất điện, mạng hoặc sự cố)
  async createManual({ employeeId, date, checkIn, checkOut, status = 'dung_gio', method = 'thu_cong' }) {
    const [existing] = await pool.query(
      `SELECT ma_cham_cong FROM cham_cong WHERE ma_nhan_vien = ? AND ${sqlDateCol('ngay')} = ${sqlDateCol('?')} ORDER BY ma_cham_cong ASC LIMIT 1`,
      [employeeId, date]
    );
    if (existing.length > 0) {
      const existingId = existing[0].ma_cham_cong;
      await pool.query(
        `UPDATE cham_cong
         SET gio_vao = COALESCE(?, gio_vao),
             gio_ra = COALESCE(?, gio_ra),
             trang_thai = ?,
             phuong_thuc = ?
         WHERE ma_cham_cong = ?`,
        [checkIn || null, checkOut || null, status, method, existingId]
      );
      invalidateAttendanceCache();
      return { id: existingId, employeeId, date, checkIn, checkOut, status, method, updated: true };
    }

    const [result] = await pool.query(
      `INSERT INTO cham_cong (ma_nhan_vien, ngay, gio_vao, gio_ra, trang_thai, phuong_thuc)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [employeeId, date, checkIn || null, checkOut || null, status, method]
    );
    invalidateAttendanceCache();
    return this.findById(result.insertId);
  },
};

module.exports = Attendance;
