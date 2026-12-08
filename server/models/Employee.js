const pool = require('../config/db');
const { getVNDateStr } = require('../utils/vnTime');

function formatEmployeeRow(row) {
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
  return {
    ...row,
    cv,
    hasFace: Boolean(parsedFace && parsedFace.image),
  };
}

const Employee = {
  async findAll() {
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
    return rows.map(formatEmployeeRow);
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

    return this.findById(id);
  },

  async delete(id) {
    await pool.query('DELETE FROM nhan_vien WHERE ma_nhan_vien = ?', [id]);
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
  },
};

module.exports = Employee;
