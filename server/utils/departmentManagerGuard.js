const pool = require('../config/db');

function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .trim()
    .toLowerCase();
}

function isManagerPosition(position) {
  const norm = normalizeText(position);
  if (!norm) return false;
  return norm.includes('truong phong') || norm.includes('quan ly') || norm.includes('giam doc bo phan');
}

function isManagerRole(role) {
  return String(role || '').trim().toLowerCase() === 'manager';
}

/**
 * Đảm bảo mỗi phòng ban chỉ có tối đa 1 Trưởng phòng / Quản lý (Manager).
 * Ném lỗi status=400 nếu phòng ban đã có người giữ vai trò quản lý khác.
 */
async function assertSingleDepartmentManager({
  departmentId,
  position,
  accountRole,
  excludeEmployeeId = null,
  excludeUserId = null,
}) {
  const deptId = departmentId ? Number(departmentId) : null;
  if (!deptId) return;

  const wantsManager = isManagerPosition(position) || isManagerRole(accountRole);
  if (!wantsManager) return;

  const [deptRows] = await pool.query(
    'SELECT ma_phong_ban, ten_phong_ban, ma_truong_phong FROM phong_ban WHERE ma_phong_ban = ? LIMIT 1',
    [deptId]
  );
  const dept = deptRows[0];
  if (!dept) return;

  const [candidates] = await pool.query(
    `SELECT e.ma_nhan_vien AS empId, e.ma_so AS empCode, e.ho_ten AS empName, e.chuc_vu AS position,
            e.trang_thai AS empStatus,
            u.ma_tai_khoan AS userId, u.email AS userEmail, u.vai_tro AS userRole
     FROM nhan_vien e
     LEFT JOIN tai_khoan u ON u.ma_nhan_vien = e.ma_nhan_vien
     WHERE e.ma_phong_ban = ?`,
    [deptId]
  );

  for (const row of candidates) {
    if (excludeEmployeeId && Number(row.empId) === Number(excludeEmployeeId)) continue;
    if (excludeUserId && row.userId && Number(row.userId) === Number(excludeUserId)) continue;
    if (row.empStatus === 'nghi_viec') continue;

    const isOfficialHead = dept.ma_truong_phong && Number(dept.ma_truong_phong) === Number(row.empId);
    const hasManagerPos = isManagerPosition(row.position);
    const hasManagerAcc = isManagerRole(row.userRole);

    if (isOfficialHead || hasManagerPos || hasManagerAcc) {
      const label = `${row.empName}${row.empCode ? ` (${row.empCode})` : ''}`;
      const err = new Error(
        `Phòng "${dept.ten_phong_ban}" đã có Quản lý / Trưởng phòng là ${label}. Mỗi phòng ban chỉ được phép có 1 Quản lý duy nhất — vui lòng chuyển người hiện tại sang vai trò Nhân viên hoặc gỡ quyền quản lý trước khi bổ nhiệm người mới.`
      );
      err.status = 400;
      throw err;
    }
  }
}

/**
 * Đồng bộ cột phong_ban.ma_truong_phong khi bổ nhiệm hoặc hạ cấp Trưởng phòng / Quản lý.
 */
async function syncDepartmentManager({ departmentId, employeeId, position, accountRole }) {
  const deptId = departmentId ? Number(departmentId) : null;
  const empId = employeeId ? Number(employeeId) : null;
  if (!deptId || !empId) return;

  const isMgr = isManagerPosition(position) || isManagerRole(accountRole);
  if (isMgr) {
    await pool.query('UPDATE phong_ban SET ma_truong_phong = ? WHERE ma_phong_ban = ?', [empId, deptId]);
  } else {
    // Nếu nhân viên này từng là ma_truong_phong của phòng đó nhưng bị hạ xuống Nhân viên -> mở khóa slot trưởng phòng
    await pool.query(
      'UPDATE phong_ban SET ma_truong_phong = NULL WHERE ma_phong_ban = ? AND ma_truong_phong = ?',
      [deptId, empId]
    );
  }
}

module.exports = {
  isManagerPosition,
  isManagerRole,
  assertSingleDepartmentManager,
  syncDepartmentManager,
};
