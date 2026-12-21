const pool = require('../config/db');
const { getVNDateStr } = require('../utils/vnTime');

// Bộ đệm RAM ngắn hạn giúp giảm >95% lưu lượng đọc (Network Transfer) từ Neon PostgreSQL
const CACHE_TTL_MS = 30 * 60 * 1000; // 30 phút (tự xóa ngay lập tức khi có thêm/sửa/xóa)
let _allEmployeesCache = null; // { data, expiresAt }
let _registeredFacesCache = null; // { data, expiresAt }
let _avatarMapCache = null; // { data: Map<number, string>, expiresAt }

function invalidateEmployeeCache() {
  _allEmployeesCache = null;
  _registeredFacesCache = null;
  _avatarMapCache = null;
}

function formatEmployeeRow(row, { stripHeavyForList = false } = {}) {
  if (!row) return null;
  let cv = null;
  let parsedFace = null;
  if (row.face_data) {
    try {
      parsedFace = typeof row.face_data === 'string' ? JSON.parse(row.face_data) : row.face_data;
      if (parsedFace && parsedFace.cv) {
        cv = parsedFace.cv;
      }
    } catch {}
  }

  const hasFace = Boolean(parsedFace && parsedFace.image);
  if (stripHeavyForList) {
    // Ở chế độ danh sách: chỉ giữ ảnh đại diện (image), bỏ file CV nặng và vector embedding
    const lightFace = hasFace ? JSON.stringify({ image: parsedFace.image }) : null;
    return {
      ...row,
      face_data: lightFace,
      cv: cv ? { name: cv.name, size: cv.size, updatedAt: cv.updatedAt } : null,
      hasFace,
    };
  }

  return {
    ...row,
    cv,
    hasFace,
  };
}

const Employee = {
  invalidateCache: invalidateEmployeeCache,

  async getAvatarMap() {
    const now = Date.now();
    if (_avatarMapCache && _avatarMapCache.expiresAt > now) {
      return _avatarMapCache.data;
    }
    const list = await this.findAll();
    const map = new Map();
    for (const emp of list) {
      if (emp.face_data) {
        try {
          const parsed = typeof emp.face_data === 'string' ? JSON.parse(emp.face_data) : emp.face_data;
          if (parsed && parsed.image) {
            map.set(Number(emp.id), parsed.image);
          }
        } catch {}
      }
    }
    _avatarMapCache = { data: map, expiresAt: now + CACHE_TTL_MS };
    return map;
  },

  async findAll() {
    const now = Date.now();
    if (_allEmployeesCache && _allEmployeesCache.expiresAt > now) {
      return _allEmployeesCache.data;
    }

    // [MySQL Workbench gốc]: CAST(SUBSTRING(e.ma_so, 3) AS UNSIGNED)
    const orderByCode = pool.isPostgres
      ? "NULLIF(REGEXP_REPLACE(e.ma_so, '[^0-9]', '', 'g'), '')::int ASC NULLS LAST"
      : 'CAST(SUBSTRING(e.ma_so, 3) AS UNSIGNED) ASC';

    const [rows] = await pool.query(
      `SELECT e.ma_nhan_vien AS id, e.ma_so AS code, e.ho_ten AS name, e.email, e.so_dien_thoai AS phone,
              e.ma_phong_ban AS department_id, e.chuc_vu AS position, e.trang_thai AS status,
              e.bang_cap AS education, e.chuyen_nganh AS major, e.ngay_sinh AS dob, e.gioi_tinh AS gender,
              e.so_cccd AS idCard, e.dia_chi AS address, e.ngay_vao_lam AS joinDate,
              (e.du_lieu_khuon_mat IS NOT NULL) AS hasFace,
              e.du_lieu_khuon_mat AS face_data,
              d.ten_phong_ban AS department,
              u.ma_tai_khoan AS accountId, u.email AS accountEmail, u.vai_tro AS accountRole
       FROM nhan_vien e
       LEFT JOIN phong_ban d ON d.ma_phong_ban = e.ma_phong_ban
       LEFT JOIN tai_khoan u ON u.ma_nhan_vien = e.ma_nhan_vien
       ORDER BY ${orderByCode}, e.ma_so ASC, e.ma_nhan_vien ASC`
    );
    const formatted = rows.map((r) => formatEmployeeRow(r, { stripHeavyForList: true }));
    _allEmployeesCache = { data: formatted, expiresAt: now + CACHE_TTL_MS };
    return formatted;
  },

  async findById(id) {
    const [rows] = await pool.query(
      `SELECT e.ma_nhan_vien AS id, e.ma_so AS code, e.ho_ten AS name, e.email, e.so_dien_thoai AS phone,
              e.ma_phong_ban AS department_id, e.chuc_vu AS position, e.trang_thai AS status,
              e.bang_cap AS education, e.chuyen_nganh AS major, e.ngay_sinh AS dob, e.gioi_tinh AS gender,
              e.so_cccd AS idCard, e.dia_chi AS address, e.ngay_vao_lam AS joinDate,
              (e.du_lieu_khuon_mat IS NOT NULL) AS hasFace,
              e.du_lieu_khuon_mat AS face_data, d.ten_phong_ban AS department,
              u.ma_tai_khoan AS accountId, u.email AS accountEmail, u.vai_tro AS accountRole
       FROM nhan_vien e
       LEFT JOIN phong_ban d ON d.ma_phong_ban = e.ma_phong_ban
       LEFT JOIN tai_khoan u ON u.ma_nhan_vien = e.ma_nhan_vien
       WHERE e.ma_nhan_vien = ? LIMIT 1`,
      [id]
    );
    return formatEmployeeRow(rows[0]);
  },

  async findByAccountId(accountId) {
    const [rows] = await pool.query(
      `SELECT e.ma_nhan_vien AS id, e.ma_so AS code, e.ho_ten AS name, e.email, e.so_dien_thoai AS phone,
              e.ma_phong_ban AS department_id, e.chuc_vu AS position, e.trang_thai AS status,
              e.bang_cap AS education, e.chuyen_nganh AS major, e.ngay_sinh AS dob, e.gioi_tinh AS gender,
              e.so_cccd AS idCard, e.dia_chi AS address, e.ngay_vao_lam AS joinDate,
              (e.du_lieu_khuon_mat IS NOT NULL) AS hasFace,
              e.du_lieu_khuon_mat AS face_data,
              d.ten_phong_ban AS department,
              u.ma_tai_khoan AS accountId, u.email AS accountEmail, u.vai_tro AS accountRole
       FROM nhan_vien e
       LEFT JOIN phong_ban d ON d.ma_phong_ban = e.ma_phong_ban
       JOIN tai_khoan u ON u.ma_nhan_vien = e.ma_nhan_vien
       WHERE u.ma_tai_khoan = ? LIMIT 1`,
      [accountId]
    );
    return formatEmployeeRow(rows[0]);
  },

  async findByCode(code, excludeId = null) {
    if (!code) return null;
    let sql = 'SELECT ma_nhan_vien AS id, ma_so AS code, ho_ten AS name FROM nhan_vien WHERE ma_so = ?';
    const params = [code.trim()];
    if (excludeId) {
      sql += ' AND ma_nhan_vien != ?';
      params.push(excludeId);
    }
    sql += ' LIMIT 1';
    const [rows] = await pool.query(sql, params);
    return rows[0];
  },

  async findByEmail(email, excludeId = null) {
    if (!email) return null;
    let sql = 'SELECT ma_nhan_vien AS id, email, ho_ten AS name FROM nhan_vien WHERE LOWER(email) = LOWER(?)';
    const params = [email.trim()];
    if (excludeId) {
      sql += ' AND ma_nhan_vien != ?';
      params.push(excludeId);
    }
    sql += ' LIMIT 1';
    const [rows] = await pool.query(sql, params);
    return rows[0];
  },

  async findByPhone(phone, excludeId = null) {
    if (!phone) return null;
    const clean = String(phone).replace(/\s+/g, '').trim();
    if (!clean) return null;
    let sql = "SELECT ma_nhan_vien AS id, ma_so AS code, ho_ten AS name, so_dien_thoai AS phone FROM nhan_vien WHERE REPLACE(COALESCE(so_dien_thoai, ''), ' ', '') = ?";
    const params = [clean];
    if (excludeId) {
      sql += ' AND ma_nhan_vien != ?';
      params.push(excludeId);
    }
    sql += ' LIMIT 1';
    const [rows] = await pool.query(sql, params);
    return rows[0];
  },

  async findByIdCard(idCard, excludeId = null) {
    if (!idCard) return null;
    const clean = String(idCard).replace(/\s+/g, '').trim();
    if (!clean) return null;
    let sql = "SELECT ma_nhan_vien AS id, ma_so AS code, ho_ten AS name, so_cccd AS idCard FROM nhan_vien WHERE REPLACE(COALESCE(so_cccd, ''), ' ', '') = ?";
    const params = [clean];
    if (excludeId) {
      sql += ' AND ma_nhan_vien != ?';
      params.push(excludeId);
    }
    sql += ' LIMIT 1';
    const [rows] = await pool.query(sql, params);
    return rows[0];
  },

  async findWithRegisteredFace() {
    const now = Date.now();
    if (_registeredFacesCache && _registeredFacesCache.expiresAt > now) {
      return _registeredFacesCache.data;
    }
    const faceCol = pool.isPostgres ? 'e.du_lieu_khuon_mat::text' : 'e.du_lieu_khuon_mat';
    const [rows] = await pool.query(
      `SELECT e.ma_nhan_vien AS id, e.ma_so AS code, e.ho_ten AS name, e.email,
              e.ma_phong_ban AS department_id, e.chuc_vu AS position,
              d.ten_phong_ban AS department, e.du_lieu_khuon_mat AS face_data
       FROM nhan_vien e
       LEFT JOIN phong_ban d ON d.ma_phong_ban = e.ma_phong_ban
       WHERE ${faceCol} IS NOT NULL
         AND (${faceCol} LIKE '%"image"%' OR ${faceCol} LIKE 'data:image%')
         AND e.trang_thai = 'dang_lam_viec'`
    );
    _registeredFacesCache = { data: rows, expiresAt: now + CACHE_TTL_MS };
    return rows;
  },

  async findCandidateByCodeOrId(codeOrId) {
    if (!codeOrId) return null;
    const clean = String(codeOrId).trim();
    const numId = /^\d+$/.test(clean) ? Number(clean) : -1;
    const [rows] = await pool.query(
      `SELECT e.ma_nhan_vien AS id, e.ma_so AS code, e.ho_ten AS name, e.email,
              e.ma_phong_ban AS department_id, e.chuc_vu AS position, e.trang_thai AS status,
              d.ten_phong_ban AS department, e.du_lieu_khuon_mat AS face_data
       FROM nhan_vien e
       LEFT JOIN phong_ban d ON d.ma_phong_ban = e.ma_phong_ban
       WHERE LOWER(e.ma_so) = LOWER(?) OR e.ma_nhan_vien = ?
       LIMIT 1`,
      [clean, numId]
    );
    return rows[0] || null;
  },

  async getNextCode() {
    // [MySQL Workbench gốc]: SELECT MAX(CAST(SUBSTRING(ma_so, 3) AS UNSIGNED)) AS maxNum FROM nhan_vien WHERE ma_so REGEXP '^NV[0-9]+'
    const sql = pool.isPostgres
      ? "SELECT MAX(CAST(SUBSTRING(ma_so FROM 3) AS INTEGER)) AS \"maxNum\" FROM nhan_vien WHERE ma_so ~ '^NV[0-9]+'"
      : "SELECT MAX(CAST(SUBSTRING(ma_so, 3) AS UNSIGNED)) AS maxNum FROM nhan_vien WHERE ma_so REGEXP '^NV[0-9]+'";
    const [rows] = await pool.query(sql);
    const maxNum = rows[0]?.maxNum || 0;
    const nextNum = Number(maxNum) + 1;
    return `NV${String(nextNum).padStart(3, '0')}`;
  },

  async create({ code, name, email, phone, departmentId, position, joinDate, education, major, dob, gender, idCard, address, cv }) {
    let finalCode = (code && code.trim()) || '';
    if (!finalCode || finalCode.toUpperCase() === 'AUTO') {
      finalCode = await this.getNextCode();
    }
    const faceInitial = cv ? JSON.stringify({ cv }) : null;
    const [result] = await pool.query(
      `INSERT INTO nhan_vien
       (ma_so, ho_ten, email, so_dien_thoai, ma_phong_ban, chuc_vu, bang_cap, chuyen_nganh, ngay_sinh, gioi_tinh, so_cccd, dia_chi, trang_thai, ngay_vao_lam, du_lieu_khuon_mat)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'dang_lam_viec', ?, ?)`,
      [
        finalCode,
        name.trim(),
        email.trim().toLowerCase(),
        phone || null,
        departmentId || null,
        position || null,
        education || null,
        major || null,
        dob || null,
        gender || 'nam',
        idCard || null,
        address || null,
        joinDate || getVNDateStr(),
        faceInitial,
      ]
    );
    invalidateEmployeeCache();
    return this.findById(result.insertId);
  },

  async update(id, { code, name, email, phone, departmentId, position, status, joinDate, education, major, dob, gender, idCard, address, cv }) {
    await pool.query(
      `UPDATE nhan_vien
       SET ma_so=?, ho_ten=?, email=?, so_dien_thoai=?, ma_phong_ban=?, chuc_vu=?,
           bang_cap=?, chuyen_nganh=?, ngay_sinh=?, gioi_tinh=?, so_cccd=?, dia_chi=?,
           trang_thai=?, ngay_vao_lam=?
       WHERE ma_nhan_vien=?`,
      [
        code.trim(),
        name.trim(),
        email.trim().toLowerCase(),
        phone || null,
        departmentId || null,
        position || null,
        education || null,
        major || null,
        dob || null,
        gender || 'nam',
        idCard || null,
        address || null,
        status || 'dang_lam_viec',
        joinDate || null,
        id,
      ]
    );

    if (cv !== undefined) {
      const [currRows] = await pool.query('SELECT du_lieu_khuon_mat FROM nhan_vien WHERE ma_nhan_vien = ?', [id]);
      let curr = {};
      if (currRows[0]?.du_lieu_khuon_mat) {
        try {
          curr = typeof currRows[0].du_lieu_khuon_mat === 'string' ? JSON.parse(currRows[0].du_lieu_khuon_mat) : currRows[0].du_lieu_khuon_mat;
        } catch {}
      }
      curr.cv = cv;
      await pool.query('UPDATE nhan_vien SET du_lieu_khuon_mat = ? WHERE ma_nhan_vien = ?', [JSON.stringify(curr), id]);
    }

    invalidateEmployeeCache();
    return this.findById(id);
  },

  async delete(id) {
    await pool.query('DELETE FROM nhan_vien WHERE ma_nhan_vien = ?', [id]);
    invalidateEmployeeCache();
  },

  async saveFaceEmbedding(employeeId, faceData) {
    const [rows] = await pool.query('SELECT du_lieu_khuon_mat FROM nhan_vien WHERE ma_nhan_vien = ? LIMIT 1', [employeeId]);
    let merged = { ...faceData };
    if (!merged.cv && rows[0]?.du_lieu_khuon_mat) {
      try {
        const prev =
          typeof rows[0].du_lieu_khuon_mat === 'string'
            ? JSON.parse(rows[0].du_lieu_khuon_mat)
            : rows[0].du_lieu_khuon_mat;
        if (prev && prev.cv) {
          merged.cv = prev.cv;
        }
      } catch {}
    }
    await pool.query('UPDATE nhan_vien SET du_lieu_khuon_mat = ? WHERE ma_nhan_vien = ?', [
      JSON.stringify(merged),
      employeeId,
    ]);
    invalidateEmployeeCache();
  },

  async deleteFaceEmbedding(employeeId) {
    const [rows] = await pool.query('SELECT du_lieu_khuon_mat FROM nhan_vien WHERE ma_nhan_vien = ? LIMIT 1', [employeeId]);
    let nextVal = null;
    if (rows[0]?.du_lieu_khuon_mat) {
      try {
        const prev =
          typeof rows[0].du_lieu_khuon_mat === 'string'
            ? JSON.parse(rows[0].du_lieu_khuon_mat)
            : rows[0].du_lieu_khuon_mat;
        if (prev && prev.cv) {
          nextVal = JSON.stringify({ cv: prev.cv });
        }
      } catch {}
    }
    await pool.query('UPDATE nhan_vien SET du_lieu_khuon_mat = ? WHERE ma_nhan_vien = ?', [
      nextVal,
      employeeId,
    ]);
    invalidateEmployeeCache();
  },
};

module.exports = Employee;
