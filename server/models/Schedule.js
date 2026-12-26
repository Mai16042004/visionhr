const pool = require('../config/db');
const { getHolidaySet } = require('../services/laborPolicyService');

function computeShiftHours(startTimeStr, endTimeStr) {
  if (!startTimeStr || !endTimeStr) return 4;
  const [sh, sm] = String(startTimeStr).split(':').map(Number);
  const [eh, em] = String(endTimeStr).split(':').map(Number);
  if (Number.isNaN(sh) || Number.isNaN(eh)) return 4;
  const startMin = sh * 60 + (sm || 0);
  const endMin = eh * 60 + (em || 0);
  let hours = (endMin - startMin) / 60;
  if (hours <= 0) hours += 24;
  // Trừ 1 tiếng nghỉ trưa (12:00 - 13:00) đối với ca hành chính cả ngày
  if (startMin <= 12 * 60 && endMin >= 13 * 60 && hours > 5) {
    hours -= 1;
  }
  return Math.max(0.5, Math.round(hours * 2) / 2);
}

function isSundayDateStr(dateStr) {
  if (!dateStr) return false;
  const [y, m, d] = String(dateStr).slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return false;
  return new Date(y, m - 1, d, 12, 0, 0).getDay() === 0;
}

const Schedule = {
  // Đồng bộ các ca làm việc xếp vào Chủ Nhật sang bảng Tăng ca (don_tang_ca) để tính lương OT 200%
  async syncSundayOvertime(employeeId = null, dateStr = null, customOtHours = null) {
    try {
      const dateFmt = pool.isPostgres ? "TO_CHAR(l.ngay_lam_viec, 'YYYY-MM-DD')" : "DATE_FORMAT(l.ngay_lam_viec, '%Y-%m-%d')";
      const startFmt = pool.isPostgres ? "TO_CHAR(c.gio_bat_dau, 'HH24:MI')" : "TIME_FORMAT(c.gio_bat_dau, '%H:%i')";
      const endFmt = pool.isPostgres ? "TO_CHAR(c.gio_ket_thuc, 'HH24:MI')" : "TIME_FORMAT(c.gio_ket_thuc, '%H:%i')";
      const isSundayCond = pool.isPostgres ? 'EXTRACT(DOW FROM l.ngay_lam_viec) = 0' : 'DAYOFWEEK(l.ngay_lam_viec) = 1';

      let sql = `
        SELECT l.ma_nhan_vien AS employeeId,
               ${dateFmt} AS date,
               l.ghi_chu AS note,
               c.ten_ca AS shiftName,
               ${startFmt} AS startTime,
               ${endFmt} AS endTime
        FROM lich_lam_viec l
        JOIN ca_lam_viec c ON c.ma_ca = l.ma_ca
        WHERE ${isSundayCond}
      `;
      const params = [];
      if (employeeId) {
        sql += ' AND l.ma_nhan_vien = ?';
        params.push(employeeId);
      }
      if (dateStr) {
        sql += ' AND l.ngay_lam_viec = ?';
        params.push(dateStr);
      }

      const [sundayRows] = await pool.query(sql, params);

      // Gom nhóm theo nhân viên + ngày Chủ Nhật (phòng trường hợp 1 ngày có 2 nửa ca)
      const grouped = new Map();
      for (const row of sundayRows) {
        const key = `${row.employeeId}_${row.date}`;
        const hrs = computeShiftHours(row.startTime, row.endTime);
        const cleanShift = String(row.shiftName || 'Ca Chủ Nhật').replace(/\s*\([^)]*\)\s*/g, '').trim();
        if (!grouped.has(key)) {
          grouped.set(key, {
            employeeId: row.employeeId,
            date: row.date,
            hours: hrs,
            shiftLabels: [cleanShift],
            note: row.note || '',
          });
        } else {
          const cur = grouped.get(key);
          cur.hours = Math.min(12, cur.hours + hrs);
          if (!cur.shiftLabels.includes(cleanShift)) cur.shiftLabels.push(cleanShift);
        }
      }

      // Nếu chỉ định đúng 1 nhân viên & ngày Chủ Nhật mà không còn ca nào -> xóa OT tự động tương ứng
      if (employeeId && dateStr && isSundayDateStr(dateStr) && grouped.size === 0) {
        await pool.query(
          `DELETE FROM don_tang_ca WHERE ma_nhan_vien = ? AND ngay = ? AND ly_do LIKE '[Lịch ca CN]%'`,
          [employeeId, dateStr]
        );
        return;
      }

      const normalizeOtHours = (val) => (Number(val) === 2 ? 2 : 4);
      const parsedCustomHours =
        customOtHours !== null && customOtHours !== undefined && Number(customOtHours) > 0
          ? normalizeOtHours(customOtHours)
          : null;

      for (const item of grouped.values()) {
        const hasNewCustom = parsedCustomHours !== null && employeeId && dateStr;
        const effectiveHours = hasNewCustom ? parsedCustomHours : normalizeOtHours(item.hours);
        const autoReason = `[Lịch ca CN] Phân công tăng ca Chủ Nhật (+${effectiveHours} giờ)${
          item.note ? ' - ' + item.note : ''
        }`;

        const [existingOt] = await pool.query(
          `SELECT ma_don, ly_do, so_gio, trang_thai FROM don_tang_ca WHERE ma_nhan_vien = ? AND ngay = ? ORDER BY ma_don DESC`,
          [item.employeeId, item.date]
        );

        if (existingOt.length === 0) {
          const initReason = hasNewCustom ? `${autoReason} [OT tùy chỉnh]` : autoReason;
          await pool.query(
            `INSERT INTO don_tang_ca (ma_nhan_vien, ngay, so_gio, ly_do, trang_thai)
             VALUES (?, ?, ?, ?, 'da_duyet')`,
            [item.employeeId, item.date, effectiveHours, initReason]
          );
        } else {
          const autoRecord = existingOt.find((r) => String(r.ly_do || '').startsWith('[Lịch ca CN]'));
          if (autoRecord) {
            const oldReason = String(autoRecord.ly_do || '');
            // Giữ nguyên phản hồi đã xác nhận / báo bận của nhân viên, KHÔNG ghi đè mất trạng thái
            const hasConfirmed = oldReason.includes('[NV đã xác nhận]');
            const declineMatch = oldReason.match(/\[NV báo bận:[^\]]*\]/);
            const isCustomHours = hasNewCustom || oldReason.includes('[OT tùy chỉnh]');

            const nextHours = hasNewCustom
              ? parsedCustomHours
              : normalizeOtHours(autoRecord.so_gio || effectiveHours);
            let nextReason = `[Lịch ca CN] Phân công tăng ca Chủ Nhật (+${nextHours} giờ)${
              item.note ? ' - ' + item.note : ''
            }`;
            if (isCustomHours) nextReason += ' [OT tùy chỉnh]';
            if (hasConfirmed) nextReason += ' [NV đã xác nhận]';
            if (declineMatch) nextReason += ` ${declineMatch[0]}`;

            const nextStatus = autoRecord.trang_thai === 'tu_choi' ? 'tu_choi' : 'da_duyet';

            if (
              nextReason !== oldReason ||
              Number(nextHours) !== Number(autoRecord.so_gio) ||
              nextStatus !== autoRecord.trang_thai
            ) {
              await pool.query(
                `UPDATE don_tang_ca SET so_gio = ?, ly_do = ?, trang_thai = ? WHERE ma_don = ?`,
                [nextHours, nextReason, nextStatus, autoRecord.ma_don]
              );
            }
          }
        }
      }
    } catch (err) {
      console.error('[Schedule.syncSundayOvertime] warning:', err.message);
    }
  },

  // Lấy lịch làm việc của một nhân viên cụ thể theo khoảng ngày (kèm trạng thái chấm công & nghỉ phép)
  async findByEmployeeId(employeeId, startDate, endDate) {
    const dateFmt = pool.isPostgres ? "TO_CHAR(l.ngay_lam_viec, 'YYYY-MM-DD')" : "DATE_FORMAT(l.ngay_lam_viec, '%Y-%m-%d')";
    const tStart = pool.isPostgres ? "TO_CHAR(c.gio_bat_dau, 'HH24:MI')" : "TIME_FORMAT(c.gio_bat_dau, '%H:%i')";
    const tEnd = pool.isPostgres ? "TO_CHAR(c.gio_ket_thuc, 'HH24:MI')" : "TIME_FORMAT(c.gio_ket_thuc, '%H:%i')";
    const tIn = pool.isPostgres ? "TO_CHAR(cc.gio_vao, 'HH24:MI:SS')" : "TIME_FORMAT(cc.gio_vao, '%H:%i:%s')";
    const tOut = pool.isPostgres ? "TO_CHAR(cc.gio_ra, 'HH24:MI:SS')" : "TIME_FORMAT(cc.gio_ra, '%H:%i:%s')";
    // [MySQL Workbench gốc]: SUBSTRING_INDEX(GROUP_CONCAT(trang_thai ORDER BY ma_cham_cong DESC), ',', 1)
    const latestStatusExpr = pool.isPostgres
      ? '(ARRAY_AGG(trang_thai ORDER BY ma_cham_cong DESC))[1]'
      : "SUBSTRING_INDEX(GROUP_CONCAT(trang_thai ORDER BY ma_cham_cong DESC), ',', 1)";

    let sql = `
      SELECT l.id, l.ma_nhan_vien AS employeeId, l.ma_ca AS shiftId,
             ${dateFmt} AS date,
             l.ghi_chu AS note, l.trang_thai AS status, l.ngay_tao AS createdAt,
             e.ho_ten AS employeeName, e.ma_so AS employeeCode, e.chuc_vu AS position,
             c.ten_ca AS shiftName, ${tStart} AS startTime,
             ${tEnd} AS endTime,
             d.ten_phong_ban AS department,
             cc.ma_cham_cong AS attendanceId,
             ${tIn} AS checkInTime,
             ${tOut} AS checkOutTime,
             cc.trang_thai AS attendanceStatus,
             dnp.loai_phep AS leaveType
      FROM lich_lam_viec l
      JOIN nhan_vien e ON e.ma_nhan_vien = l.ma_nhan_vien
      JOIN ca_lam_viec c ON c.ma_ca = l.ma_ca
      LEFT JOIN phong_ban d ON d.ma_phong_ban = e.ma_phong_ban
      LEFT JOIN (
        SELECT ma_nhan_vien, ngay,
               MIN(gio_vao) AS gio_vao,
               MAX(gio_ra) AS gio_ra,
               MAX(ma_cham_cong) AS ma_cham_cong,
               ${latestStatusExpr} AS trang_thai
        FROM cham_cong
        GROUP BY ma_nhan_vien, ngay
      ) cc ON cc.ma_nhan_vien = l.ma_nhan_vien AND cc.ngay = l.ngay_lam_viec
      LEFT JOIN (
        SELECT ma_nhan_vien, tu_ngay, den_ngay, loai_phep
        FROM don_nghi_phep
        WHERE trang_thai = 'da_duyet'
        GROUP BY ma_nhan_vien, tu_ngay, den_ngay, loai_phep
      ) dnp ON dnp.ma_nhan_vien = l.ma_nhan_vien
            AND l.ngay_lam_viec BETWEEN dnp.tu_ngay AND dnp.den_ngay
      WHERE l.ma_nhan_vien = ?
    `;
    const params = [employeeId];

    if (startDate && endDate) {
      sql += ' AND l.ngay_lam_viec BETWEEN ? AND ?';
      params.push(startDate, endDate);
    }
    sql += ' ORDER BY l.ngay_lam_viec ASC, c.gio_bat_dau ASC';

    const [rows] = await pool.query(sql, params);
    return rows;
  },

  // Lấy lịch làm việc có bộ lọc (cho Manager / HR / Admin)
  async findAll({ departmentId, startDate, endDate, employeeId }) {
    const dateFmt = pool.isPostgres ? "TO_CHAR(l.ngay_lam_viec, 'YYYY-MM-DD')" : "DATE_FORMAT(l.ngay_lam_viec, '%Y-%m-%d')";
    const tStart = pool.isPostgres ? "TO_CHAR(c.gio_bat_dau, 'HH24:MI')" : "TIME_FORMAT(c.gio_bat_dau, '%H:%i')";
    const tEnd = pool.isPostgres ? "TO_CHAR(c.gio_ket_thuc, 'HH24:MI')" : "TIME_FORMAT(c.gio_ket_thuc, '%H:%i')";
    const tIn = pool.isPostgres ? "TO_CHAR(cc.gio_vao, 'HH24:MI:SS')" : "TIME_FORMAT(cc.gio_vao, '%H:%i:%s')";
    const tOut = pool.isPostgres ? "TO_CHAR(cc.gio_ra, 'HH24:MI:SS')" : "TIME_FORMAT(cc.gio_ra, '%H:%i:%s')";
    const latestStatusExpr = pool.isPostgres
      ? '(ARRAY_AGG(trang_thai ORDER BY ma_cham_cong DESC))[1]'
      : "SUBSTRING_INDEX(GROUP_CONCAT(trang_thai ORDER BY ma_cham_cong DESC), ',', 1)";

    let sql = `
      SELECT l.id, l.ma_nhan_vien AS employeeId, l.ma_ca AS shiftId,
             ${dateFmt} AS date,
             l.ghi_chu AS note, l.trang_thai AS status, l.ngay_tao AS createdAt,
             e.ho_ten AS employeeName, e.ma_so AS employeeCode, e.chuc_vu AS position,
             e.ma_phong_ban AS departmentId,
             c.ten_ca AS shiftName, ${tStart} AS startTime,
             ${tEnd} AS endTime,
             d.ten_phong_ban AS department,
             cc.ma_cham_cong AS attendanceId,
             ${tIn} AS checkInTime,
             ${tOut} AS checkOutTime,
             cc.trang_thai AS attendanceStatus,
             dnp.loai_phep AS leaveType
      FROM lich_lam_viec l
      JOIN nhan_vien e ON e.ma_nhan_vien = l.ma_nhan_vien
      JOIN ca_lam_viec c ON c.ma_ca = l.ma_ca
      LEFT JOIN phong_ban d ON d.ma_phong_ban = e.ma_phong_ban
      LEFT JOIN (
        SELECT ma_nhan_vien, ngay,
               MIN(gio_vao) AS gio_vao,
               MAX(gio_ra) AS gio_ra,
               MAX(ma_cham_cong) AS ma_cham_cong,
               ${latestStatusExpr} AS trang_thai
        FROM cham_cong
        GROUP BY ma_nhan_vien, ngay
      ) cc ON cc.ma_nhan_vien = l.ma_nhan_vien AND cc.ngay = l.ngay_lam_viec
      LEFT JOIN (
        SELECT ma_nhan_vien, tu_ngay, den_ngay, loai_phep
        FROM don_nghi_phep
        WHERE trang_thai = 'da_duyet'
        GROUP BY ma_nhan_vien, tu_ngay, den_ngay, loai_phep
      ) dnp ON dnp.ma_nhan_vien = l.ma_nhan_vien
            AND l.ngay_lam_viec BETWEEN dnp.tu_ngay AND dnp.den_ngay
      WHERE 1=1
    `;
    const params = [];

    if (employeeId) {
      sql += ' AND l.ma_nhan_vien = ?';
      params.push(employeeId);
    }
    if (departmentId) {
      sql += ' AND e.ma_phong_ban = ?';
      params.push(departmentId);
    }
    if (startDate && endDate) {
      sql += ' AND l.ngay_lam_viec BETWEEN ? AND ?';
      params.push(startDate, endDate);
    }
    sql += ' ORDER BY l.ngay_lam_viec ASC, e.ho_ten ASC, c.gio_bat_dau ASC';

    const [rows] = await pool.query(sql, params);
    return rows;
  },

  // Gán ca làm việc cho một ngày (thay thế ca cũ trong ngày đó để tránh trùng nhiều ca chồng chéo)
  async assign({ employeeId, shiftId, date, note, assignedBy, customOtHours = null }) {
    await pool.query('DELETE FROM lich_lam_viec WHERE ma_nhan_vien = ? AND ngay_lam_viec = ?', [employeeId, date]);
    const sql = `
      INSERT INTO lich_lam_viec (ma_nhan_vien, ma_ca, ngay_lam_viec, ghi_chu, nguoi_phan_cong, trang_thai)
      VALUES (?, ?, ?, ?, ?, 'da_phan_cong')
    `;
    const [result] = await pool.query(sql, [employeeId, shiftId, date, note || null, assignedBy || null]);
    if (isSundayDateStr(date)) {
      await this.syncSundayOvertime(employeeId, date, customOtHours);
    }
    return result.insertId || result.affectedRows;
  },

  // Tìm ca mặc định (ưu tiên Ca được chỉ định, tiếp theo là Ca Hành chính)
  async resolveDefaultShift(shiftId = null) {
    if (shiftId) {
      const [rows] = await pool.query(
        'SELECT ma_ca AS id, ten_ca AS name, gio_bat_dau AS startTime, gio_ket_thuc AS endTime FROM ca_lam_viec WHERE ma_ca = ? LIMIT 1',
        [Number(shiftId)]
      );
      if (rows[0]) return rows[0];
    }
    const [hcRows] = await pool.query(
      "SELECT ma_ca AS id, ten_ca AS name, gio_bat_dau AS startTime, gio_ket_thuc AS endTime FROM ca_lam_viec WHERE LOWER(ten_ca) LIKE '%hành chính%' ORDER BY ma_ca ASC LIMIT 1"
    );
    if (hcRows[0]) return hcRows[0];
    const [anyRows] = await pool.query(
      'SELECT ma_ca AS id, ten_ca AS name, gio_bat_dau AS startTime, gio_ket_thuc AS endTime FROM ca_lam_viec ORDER BY ma_ca ASC LIMIT 1'
    );
    return anyRows[0] || null;
  },

  // Tự động phân công ca làm việc (Thứ 2 - Thứ 7) xuyên suốt thời hạn hợp đồng
  async assignForContract({ employeeId, shiftId = null, startDate, endDate = null, contractCode = '', assignedBy = null }) {
    if (!employeeId || !startDate) return { scheduledDays: 0, shift: null, effectiveEndDate: startDate };
    const shift = await this.resolveDefaultShift(shiftId);
    if (!shift) return { scheduledDays: 0, shift: null, effectiveEndDate: startDate };

    const cleanStart = String(startDate).slice(0, 10);
    const [sy, sm, sd] = cleanStart.split('-').map(Number);
    const start = new Date(sy, sm - 1, sd, 12, 0, 0);

    let end;
    if (endDate) {
      const cleanEnd = String(endDate).slice(0, 10);
      const [ey, em, ed] = cleanEnd.split('-').map(Number);
      end = new Date(ey, em - 1, ed, 12, 0, 0);
    } else {
      // Hợp đồng không xác định thời hạn: tự động tạo trước 12 tháng
      end = new Date(start);
      end.setFullYear(end.getFullYear() + 1);
      end.setDate(end.getDate() - 1);
    }

    // Giới hạn tối đa 730 ngày lịch (~2 năm) mỗi lần đồng bộ để tối ưu hiệu năng
    const maxEnd = new Date(start);
    maxEnd.setDate(maxEnd.getDate() + 730);
    if (end > maxEnd) end = maxEnd;
    if (end < start) return { scheduledDays: 0, shift, effectiveEndDate: cleanStart };

    const holidaySet = await getHolidaySet();
    const dates = [];
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      if (d.getDay() === 0) continue; // Nghỉ Chủ Nhật cố định
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      const ds = `${y}-${m}-${day}`;
      if (holidaySet.has(ds)) continue; // Điều 112 BLLĐ 2019: ngày nghỉ Lễ, Tết hưởng nguyên lương
      dates.push(ds);
    }

    if (dates.length === 0) {
      return { scheduledDays: 0, shift, effectiveEndDate: cleanStart };
    }

    const effectiveEndDate = dates[dates.length - 1];
    const notSundayCond = pool.isPostgres
      ? 'EXTRACT(DOW FROM ngay_lam_viec) != 0'
      : 'DAYOFWEEK(ngay_lam_viec) != 1';

    await pool.query(
      `DELETE FROM lich_lam_viec
       WHERE ma_nhan_vien = ?
         AND ngay_lam_viec BETWEEN ? AND ?
         AND ${notSundayCond}`,
      [Number(employeeId), dates[0], effectiveEndDate]
    );

    const note = contractCode
      ? `[Tự động từ HĐ ${contractCode}] Ca cố định theo hợp đồng`
      : '[Tự động từ HĐ] Ca cố định theo hợp đồng';

    let totalInserted = 0;
    const CHUNK_SIZE = 200;
    for (let i = 0; i < dates.length; i += CHUNK_SIZE) {
      const slice = dates.slice(i, i + CHUNK_SIZE);
      const values = slice.map((dt) => [
        Number(employeeId),
        Number(shift.id),
        dt,
        note,
        assignedBy ? Number(assignedBy) : null,
        'da_phan_cong',
      ]);
      const [res] = await pool.query(
        `INSERT INTO lich_lam_viec (ma_nhan_vien, ma_ca, ngay_lam_viec, ghi_chu, nguoi_phan_cong, trang_thai)
         VALUES ?`,
        [values]
      );
      totalInserted += Number(res.affectedRows || values.length);
    }

    return { scheduledDays: totalInserted, shift, effectiveEndDate };
  },

  // Xóa lịch tự động trong tương lai khi hợp đồng bị chấm dứt/thanh lý
  async clearFutureContractSchedules(employeeId, fromDateStr = null) {
    if (!employeeId) return 0;
    const todayExpr = pool.isPostgres ? 'CURRENT_DATE' : 'CURDATE()';
    const sql = fromDateStr
      ? `DELETE FROM lich_lam_viec WHERE ma_nhan_vien = ? AND ngay_lam_viec >= ? AND ghi_chu LIKE '[Tự động từ HĐ%'`
      : `DELETE FROM lich_lam_viec WHERE ma_nhan_vien = ? AND ngay_lam_viec > ${todayExpr} AND ghi_chu LIKE '[Tự động từ HĐ%'`;
    const params = fromDateStr ? [Number(employeeId), fromDateStr] : [Number(employeeId)];
    const [res] = await pool.query(sql, params);
    return Number(res.affectedRows || 0);
  },

  // Phân ca hàng loạt theo khoảng ngày (Thứ 2 - Thứ 7)
  async bulkAssign({ employeeIds, shiftId, startDate, endDate, note, assignedBy }) {
    if (!employeeIds || employeeIds.length === 0) return 0;
    // Dùng giờ trưa (12:00) theo lịch địa phương để hoàn toàn tránh lỗi lệch múi giờ UTC
    const [sy, sm, sd] = startDate.split('-').map(Number);
    const [ey, em, ed] = endDate.split('-').map(Number);
    const start = new Date(sy, sm - 1, sd, 12, 0, 0);
    const end = new Date(ey, em - 1, ed, 12, 0, 0);
    const dates = [];
    const holidaySet = await getHolidaySet();

    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      // Mặc định bỏ qua Chủ Nhật (ngày nghỉ cố định của công ty)
      if (d.getDay() === 0) continue;
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      const ds = `${y}-${m}-${day}`;
      // Bỏ qua ngày nghỉ Lễ, Tết (Điều 112 BLLĐ 2019)
      if (holidaySet.has(ds)) continue;
      dates.push(ds);
    }

    if (dates.length === 0) return 0;

    // Xóa ca cũ trong các ngày T2-T7 được chọn để cập nhật đúng ca mới mà không bị lặp 2 dòng
    await pool.query(
      `DELETE FROM lich_lam_viec WHERE ma_nhan_vien IN (?) AND ngay_lam_viec IN (?)`,
      [employeeIds, dates]
    );

    const values = [];
    for (const empId of employeeIds) {
      for (const dt of dates) {
        values.push([empId, shiftId, dt, note || null, assignedBy || null, 'da_phan_cong']);
      }
    }

    if (values.length === 0) return 0;

    const sql = `
      INSERT INTO lich_lam_viec (ma_nhan_vien, ma_ca, ngay_lam_viec, ghi_chu, nguoi_phan_cong, trang_thai)
      VALUES ?
    `;
    const [res] = await pool.query(sql, [values]);
    return res.affectedRows;
  },

  // Hủy ca làm việc (đồng thời hủy bản ghi Tăng ca CN tự động nếu là ngày Chủ Nhật)
  async deleteById(id) {
    const dateExpr = pool.isPostgres ? "TO_CHAR(ngay_lam_viec, 'YYYY-MM-DD')" : "DATE_FORMAT(ngay_lam_viec, '%Y-%m-%d')";
    const [existing] = await pool.query(
      `SELECT ma_nhan_vien AS employeeId, ${dateExpr} AS date FROM lich_lam_viec WHERE id = ?`,
      [id]
    );
    const [res] = await pool.query('DELETE FROM lich_lam_viec WHERE id = ?', [id]);
    if (existing.length > 0 && isSundayDateStr(existing[0].date)) {
      await this.syncSundayOvertime(existing[0].employeeId, existing[0].date);
    }
    return res.affectedRows;
  },

  async deleteByEmpAndDate(employeeId, date) {
    const [res] = await pool.query('DELETE FROM lich_lam_viec WHERE ma_nhan_vien = ? AND ngay_lam_viec = ?', [employeeId, date]);
    if (isSundayDateStr(date)) {
      await this.syncSundayOvertime(employeeId, date);
    }
    return res.affectedRows;
  },
};

module.exports = Schedule;
