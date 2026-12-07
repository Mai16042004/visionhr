const fs = require('fs');
const path = require('path');
const pool = require('../config/db');

const dataDir = path.join(__dirname, '../data');
const snapshotsFile = path.join(dataDir, 'attendance_snapshots.json');
const uploadsDir = path.join(__dirname, '../uploads/attendance');

let dirsEnsured = false;
let snapshotsCache = null;
let photoColumnsEnsured = false;

async function ensureAttendancePhotoColumns() {
  if (photoColumnsEnsured) return;
  try {
    if (pool.isPostgres) {
      await pool.query('ALTER TABLE cham_cong ALTER COLUMN anh_vao TYPE TEXT, ALTER COLUMN anh_ra TYPE TEXT');
    } else {
      await pool.query('ALTER TABLE cham_cong MODIFY COLUMN anh_vao LONGTEXT NULL, MODIFY COLUMN anh_ra LONGTEXT NULL');
    }
    photoColumnsEnsured = true;
  } catch (err) {
    console.warn('[SnapshotService] ensureAttendancePhotoColumns:', err.message);
  }
}

function ensureDirs() {
  if (dirsEnsured) return;
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
  if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
  dirsEnsured = true;
}

function loadSnapshots() {
  if (snapshotsCache !== null) return snapshotsCache;
  ensureDirs();
  try {
    if (fs.existsSync(snapshotsFile)) {
      snapshotsCache = JSON.parse(fs.readFileSync(snapshotsFile, 'utf8')) || {};
      return snapshotsCache;
    }
  } catch (err) {
    console.warn('[SnapshotService] Read error:', err.message);
  }
  snapshotsCache = {};
  return snapshotsCache;
}

function saveSnapshots(data) {
  ensureDirs();
  snapshotsCache = data;
  fs.promises
    .writeFile(snapshotsFile, JSON.stringify(data, null, 2), 'utf8')
    .catch((err) => console.error('[SnapshotService] Write error:', err.message));
}

function saveAttendanceSnapshot(attendanceId, { imageBase64, action = 'check_in', shiftName, employeeId, employeeName }) {
  if (!attendanceId || !imageBase64) return null;
  ensureDirs();

  const store = loadSnapshots();
  const key = String(attendanceId);

  // Lưu file ảnh tĩnh vào uploads/attendance (dùng cho Local / kiểm tra trực tiếp)
  let imageUrl = null;
  try {
    const base64Data = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;
    const fileName = `att_${attendanceId}_${action}_${Date.now()}.jpg`;
    const filePath = path.join(uploadsDir, fileName);
    fs.writeFileSync(filePath, Buffer.from(base64Data, 'base64'));
    imageUrl = `/uploads/attendance/${fileName}`;
  } catch (e) {
    console.warn('[SnapshotService] Failed to write image file, using base64:', e.message);
  }

  // Trên môi trường Render Free ổ đĩa bị reset khi restart -> lưu trực tiếp base64 vào DB để ảnh chụp Kiosk thật không bị mất
  const dbStoredValue = process.env.RENDER ? imageBase64 : (imageUrl || imageBase64);

  const existing = store[key] || {};
  if (action === 'check_out') {
    existing.outImage = dbStoredValue;
    existing.outTime = new Date().toISOString();
  } else {
    existing.inImage = dbStoredValue;
    existing.inTime = new Date().toISOString();
  }

  existing.shiftName = shiftName || existing.shiftName;
  existing.employeeId = employeeId || existing.employeeId;
  existing.employeeName = employeeName || existing.employeeName;
  existing.lastUpdated = new Date().toISOString();

  store[key] = existing;
  saveSnapshots(store);

  // Lưu trực tiếp vào bảng cham_cong (cột anh_vao / anh_ra) trong MySQL & Neon
  if (attendanceId && dbStoredValue) {
    const col = action === 'check_out' ? 'anh_ra' : 'anh_vao';
    ensureAttendancePhotoColumns()
      .then(() => pool.query(`UPDATE cham_cong SET ${col} = ? WHERE ma_cham_cong = ?`, [dbStoredValue, attendanceId]))
      .catch((e) => console.warn('[SnapshotService] Failed to update cham_cong photo:', e.message));
  }

  return dbStoredValue;
}

function getAttendanceSnapshot(attendanceId) {
  if (!attendanceId) return null;
  const store = loadSnapshots();
  return store[String(attendanceId)] || null;
}

function decodeBase64ToBuffer(rawImg) {
  if (!rawImg || typeof rawImg !== 'string') return null;
  const clean = rawImg.includes(',') ? rawImg.split(',')[1] : rawImg;
  try {
    return Buffer.from(clean.trim(), 'base64');
  } catch {
    return null;
  }
}

function extractImageFromFaceData(rawFace) {
  if (!rawFace) return null;
  try {
    const parsed = typeof rawFace === 'string' ? JSON.parse(rawFace) : rawFace;
    return parsed?.image || null;
  } catch {
    return typeof rawFace === 'string' && rawFace.startsWith('data:image') ? rawFace : null;
  }
}

// Route fallback phục vụ ảnh /uploads/attendance/profile_<empId>.jpg hoặc att_<id>_...jpg trực tiếp từ DB nếu chưa có file tĩnh trên đĩa
async function serveAttendancePhotoFallback(req, res) {
  try {
    const fileName = String(req.params.fileName || '');
    const profileMatch = fileName.match(/^profile_(\d+)\.jpg$/i);
    let imgStr = null;

    if (profileMatch) {
      const empId = Number(profileMatch[1]);
      const [rows] = await pool.query('SELECT du_lieu_khuon_mat FROM nhan_vien WHERE ma_nhan_vien = ? LIMIT 1', [empId]);
      imgStr = extractImageFromFaceData(rows[0]?.du_lieu_khuon_mat);
    } else {
      const attMatch = fileName.match(/^att_(\d+)_(check_in|check_out)_/i);
      if (attMatch) {
        const attId = Number(attMatch[1]);
        const action = attMatch[2];
        const [rows] = await pool.query(
          `SELECT a.anh_vao, a.anh_ra, e.du_lieu_khuon_mat
           FROM cham_cong a
           JOIN nhan_vien e ON e.ma_nhan_vien = a.ma_nhan_vien
           WHERE a.ma_cham_cong = ? LIMIT 1`,
          [attId]
        );
        if (rows[0]) {
          const colVal = action === 'check_out' ? rows[0].anh_ra : rows[0].anh_vao;
          if (colVal && String(colVal).startsWith('data:image')) {
            imgStr = colVal;
          } else {
            imgStr = extractImageFromFaceData(rows[0].du_lieu_khuon_mat);
          }
        }
      }
    }

    const buf = decodeBase64ToBuffer(imgStr);
    if (!buf) {
      return res.status(404).end();
    }
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.send(buf);
  } catch (err) {
    console.warn('[SnapshotService] Photo fallback error:', err.message);
    return res.status(404).end();
  }
}

module.exports = {
  saveAttendanceSnapshot,
  getAttendanceSnapshot,
  loadSnapshots,
  ensureAttendancePhotoColumns,
  serveAttendancePhotoFallback,
};
