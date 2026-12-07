const bcrypt = require('bcryptjs');
const pool = require('../config/db');

let isSeeding = false;
let lastSeededSlotKey = null;

function formatLocalDate(d) {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatLocalTime(d) {
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

const SAMPLE_DEPT_TEMPLATES = [
  {
    keywords: ['kỹ thuật', 'cntt', 'it', 'công nghệ', 'phần mềm'],
    defaultName: 'Phòng Kỹ thuật & Công nghệ',
    manager: {
      name: 'Nguyễn Văn An',
      email: 'an.nguyen@visionhr.vn',
      phone: '0901234501',
      position: 'Trưởng phòng',
      major: 'Kỹ thuật Phần mềm',
      address: 'Cầu Giấy, Hà Nội',
      baseSalary: 28000000,
    },
    staff: [
      { name: 'Nguyễn Hoàng Nam', email: 'nam.nh@visionhr.vn', phone: '0912345101', position: 'Nhân viên', major: 'Trí tuệ nhân tạo', gender: 'nam', baseSalary: 22000000 },
      { name: 'Lê Thị Phương Thảo', email: 'thao.ltp@visionhr.vn', phone: '0912345102', position: 'Nhân viên', major: 'Khoa học máy tính', gender: 'nu', baseSalary: 18500000 },
      { name: 'Phạm Quốc Bảo', email: 'bao.pq@visionhr.vn', phone: '0912345103', position: 'Nhân viên', major: 'Mạng máy tính', gender: 'nam', baseSalary: 19000000 },
      { name: 'Đỗ Ngọc Ánh', email: 'anh.dn@visionhr.vn', phone: '0912345104', position: 'Nhân viên', major: 'Hệ thống thông tin', gender: 'nu', baseSalary: 15000000 },
    ],
  },
  {
    keywords: ['kinh doanh', 'sale', 'bán hàng'],
    defaultName: 'Phòng Kinh doanh (Sales)',
    manager: {
      name: 'Lê Văn Cường',
      email: 'cuong.le@visionhr.vn',
      phone: '0901234502',
      position: 'Trưởng phòng',
      major: 'Quản trị Kinh doanh',
      address: 'Đống Đa, Hà Nội',
      baseSalary: 25000000,
    },
    staff: [
      { name: 'Nguyễn Thị Hồng Mai', email: 'nguyenmai2005qb@gmail.com', phone: '0987654321', position: 'Nhân viên', major: 'Kinh doanh quốc tế', gender: 'nu', baseSalary: 16000000 },
      { name: 'Vũ Thị Mai Hương', email: 'huong.vtm@visionhr.vn', phone: '0912345201', position: 'Nhân viên', major: 'Quản trị kinh doanh', gender: 'nu', baseSalary: 15500000 },
      { name: 'Hoàng Gia Huy', email: 'huy.hg@visionhr.vn', phone: '0912345202', position: 'Nhân viên', major: 'Marketing', gender: 'nam', baseSalary: 16000000 },
      { name: 'Ngô Thanh Tùng', email: 'tung.nt@visionhr.vn', phone: '0912345203', position: 'Nhân viên', major: 'Thương mại điện tử', gender: 'nam', baseSalary: 16500000 },
      { name: 'Bùi Khánh Linh', email: 'linh.bk@visionhr.vn', phone: '0912345204', position: 'Nhân viên', major: 'Quan hệ công chúng', gender: 'nu', baseSalary: 13500000 },
    ],
  },
  {
    keywords: ['nhân sự', 'hành chính', 'hr'],
    defaultName: 'Phòng Hành chính - Nhân sự (HR)',
    manager: {
      name: 'Trần Thị Bình',
      email: 'binh.tran@visionhr.vn',
      phone: '0901234503',
      position: 'Trưởng phòng',
      major: 'Quản trị Nhân lực',
      address: 'Thanh Xuân, Hà Nội',
      baseSalary: 23000000,
    },
    staff: [
      { name: 'Đặng Minh Châu', email: 'chau.dm@visionhr.vn', phone: '0912345301', position: 'Nhân viên', major: 'Quản trị nhân lực', gender: 'nu', baseSalary: 14500000 },
      { name: 'Trịnh Quốc Khánh', email: 'khanh.tq@visionhr.vn', phone: '0912345302', position: 'Nhân viên', major: 'Kinh tế lao động', gender: 'nam', baseSalary: 15500000 },
      { name: 'Phan Thanh Trúc', email: 'truc.pt@visionhr.vn', phone: '0912345303', position: 'Nhân viên', major: 'Hành chính học', gender: 'nu', baseSalary: 13000000 },
      { name: 'Hồ Ngọc Bích', email: 'bich.hn@visionhr.vn', phone: '0912345403', position: 'Nhân viên', major: 'Nhân sự', gender: 'nu', baseSalary: 14500000 },
    ],
  },
  {
    keywords: ['marketing', 'truyền thông', 'branding'],
    defaultName: 'Phòng Marketing & Truyền thông',
    manager: {
      name: 'Lê Hoàng Việt',
      email: 'ql.kinhdoanh@visionhr.vn',
      phone: '0901234504',
      position: 'Trưởng phòng',
      major: 'Marketing',
      address: 'Ba Đình, Hà Nội',
      baseSalary: 25000000,
    },
    staff: [
      { name: 'Nguyễn Minh Anh', email: 'anh.nm@visionhr.vn', phone: '0912345401', position: 'Nhân viên', major: 'Truyền thông đa phương tiện', gender: 'nu', baseSalary: 15500000 },
    ],
  },
];

async function getNextEmpCode() {
  // [MySQL Workbench gốc]: SELECT MAX(CAST(SUBSTRING(ma_so, 3) AS UNSIGNED)) AS maxNum FROM nhan_vien WHERE ma_so REGEXP '^NV[0-9]+'
  const sql = pool.isPostgres
    ? "SELECT MAX(CAST(SUBSTRING(ma_so FROM 3) AS INTEGER)) AS \"maxNum\" FROM nhan_vien WHERE ma_so ~ '^NV[0-9]+'"
    : "SELECT MAX(CAST(SUBSTRING(ma_so, 3) AS UNSIGNED)) AS maxNum FROM nhan_vien WHERE ma_so REGEXP '^NV[0-9]+'";
  const [rows] = await pool.query(sql);
  const nextNum = Number(rows[0]?.maxNum || 0) + 1;
  return `NV${String(nextNum).padStart(3, '0')}`;
}

async function seedAndSyncDemoData({ daysBack = 25, force = false } = {}) {
  const nowCheck = new Date();
  const todayStr = formatLocalDate(nowCheck);
  const slotKey = `${todayStr}_${nowCheck.getHours()}_${Math.floor(nowCheck.getMinutes() / 5)}`;
  if (isSeeding) {
    return { status: 'busy', message: 'Đang đồng bộ dữ liệu mẫu...' };
  }
  if (!force && lastSeededSlotKey === slotKey) {
    return { status: 'cached', message: 'Dữ liệu khung giờ hiện tại đã được đồng bộ.' };
  }

  isSeeding = true;
  let addedEmployees = 0;
  let addedManagers = 0;
  let addedAttendances = 0;
  let addedContracts = 0;

  try {
    const defaultPasswordHash = await bcrypt.hash('123456', 10);

    // 1. Đảm bảo có đủ các phòng ban tiêu chuẩn
    let [departments] = await pool.query('SELECT * FROM phong_ban ORDER BY ma_phong_ban ASC');
    if (departments.length < 4) {
      for (const tpl of SAMPLE_DEPT_TEMPLATES) {
        const exists = departments.some((d) =>
          tpl.keywords.some((kw) => d.ten_phong_ban.toLowerCase().includes(kw))
        );
        if (!exists && departments.length < 4) {
          const [res] = await pool.query(
            'INSERT INTO phong_ban (ten_phong_ban) VALUES (?)',
            [tpl.defaultName]
          );
          departments.push({
            ma_phong_ban: res.insertId,
            ten_phong_ban: tpl.defaultName,
            ma_truong_phong: null,
          });
        }
      }
    }

    // 2. Đảm bảo có các ca làm việc tiêu chuẩn
    const [existingShifts] = await pool.query('SELECT * FROM ca_lam_viec');
    if (existingShifts.length === 0) {
      await pool.query(
        `INSERT INTO ca_lam_viec (ten_ca, gio_bat_dau, gio_ket_thuc, ma_phong_ban) VALUES
         ('Ca Hành chính (08:00 - 17:00)', '08:00:00', '17:00:00', NULL),
         ('Ca Sáng (08:00 - 12:00)', '08:00:00', '12:00:00', NULL),
         ('Ca Chiều (13:00 - 17:00)', '13:00:00', '17:00:00', NULL),
         ('Ca Tối / Trực đêm (18:00 - 22:00)', '18:00:00', '22:00:00', NULL)`
      );
    }

    // 3. Với từng phòng ban: Đảm bảo có 1 Tài khoản Quản lý bộ phận (role = 'manager') và tối thiểu 4 nhân viên
    for (let i = 0; i < departments.length; i++) {
      const dept = departments[i];
      const deptId = dept.ma_phong_ban;
      const deptNameLower = (dept.ten_phong_ban || '').toLowerCase();

      // Chọn template phù hợp với tên phòng ban
      const matchedTpl =
        SAMPLE_DEPT_TEMPLATES.find((t) => t.keywords.some((kw) => deptNameLower.includes(kw))) ||
        SAMPLE_DEPT_TEMPLATES[i % SAMPLE_DEPT_TEMPLATES.length];

      // 3a. Kiểm tra xem phòng ban này đã có tài khoản Manager / HR chưa
      const isHrDept = deptNameLower.includes('nhân sự') || deptNameLower.includes('hr');
      const targetMgrRole = isHrDept ? 'hr' : 'manager';

      const [deptManagers] = await pool.query(
        `SELECT u.ma_tai_khoan, u.ma_nhan_vien
         FROM tai_khoan u
         JOIN nhan_vien e ON e.ma_nhan_vien = u.ma_nhan_vien
         WHERE u.vai_tro IN ('manager', 'hr') AND e.ma_phong_ban = ?
         LIMIT 1`,
        [deptId]
      );

      let managerEmpId = dept.ma_truong_phong || (deptManagers[0] && deptManagers[0].ma_nhan_vien) || null;
      if (isHrDept && deptManagers.length > 0) {
        await pool.query("UPDATE tai_khoan SET vai_tro = 'hr' WHERE ma_tai_khoan = ?", [deptManagers[0].ma_tai_khoan]);
      }

      if (deptManagers.length === 0) {
        // Kiểm tra email manager mẫu đã tồn tại chưa
        let mgrEmail = matchedTpl.manager.email;
        const [emailCheck] = await pool.query('SELECT ma_tai_khoan FROM tai_khoan WHERE LOWER(email) = LOWER(?)', [mgrEmail]);
        if (emailCheck.length > 0) {
          mgrEmail = `quanly.pb${deptId}@visionhr.vn`;
        }

        // Nếu chưa có nhân viên làm trưởng phòng thì tạo hồ sơ nhân viên cho Quản lý bộ phận
        if (!managerEmpId) {
          const [empEmailCheck] = await pool.query('SELECT ma_nhan_vien FROM nhan_vien WHERE LOWER(email) = LOWER(?)', [mgrEmail]);
          if (empEmailCheck.length > 0) {
            managerEmpId = empEmailCheck[0].ma_nhan_vien;
            await pool.query('UPDATE nhan_vien SET ma_phong_ban = ?, chuc_vu = ? WHERE ma_nhan_vien = ?', [
              deptId,
              matchedTpl.manager.position,
              managerEmpId,
            ]);
          } else {
            const nextCode = await getNextEmpCode();
            const idCard = `00109001${String(deptId).padStart(2, '0')}00`;
            const [empRes] = await pool.query(
              `INSERT INTO nhan_vien
               (ma_so, ho_ten, email, so_dien_thoai, ma_phong_ban, chuc_vu, bang_cap, chuyen_nganh, ngay_sinh, gioi_tinh, so_cccd, dia_chi, trang_thai, ngay_vao_lam)
               VALUES (?, ?, ?, ?, ?, ?, 'Thạc sĩ', ?, '1990-05-15', 'nam', ?, ?, 'dang_lam_viec', '2023-01-10')`,
              [
                nextCode,
                matchedTpl.manager.name,
                mgrEmail,
                matchedTpl.manager.phone,
                deptId,
                matchedTpl.manager.position,
                matchedTpl.manager.major,
                idCard,
                matchedTpl.manager.address,
              ]
            );
            managerEmpId = empRes.insertId;
            addedEmployees++;
          }
        }

        // Kiểm tra xem nhân viên này đã có tài khoản chưa
        const [accByEmp] = await pool.query('SELECT ma_tai_khoan FROM tai_khoan WHERE ma_nhan_vien = ?', [managerEmpId]);
        if (accByEmp.length > 0) {
          await pool.query("UPDATE tai_khoan SET vai_tro = ? WHERE ma_tai_khoan = ?", [targetMgrRole, accByEmp[0].ma_tai_khoan]);
        } else {
          await pool.query(
            "INSERT INTO tai_khoan (ho_ten, email, mat_khau_hash, vai_tro, ma_nhan_vien) VALUES (?, ?, ?, ?, ?)",
            [matchedTpl.manager.name, mgrEmail, defaultPasswordHash, targetMgrRole, managerEmpId]
          );
          addedManagers++;
        }
      }

      // Cập nhật ma_truong_phong cho phòng ban
      if (managerEmpId) {
        await pool.query('UPDATE phong_ban SET ma_truong_phong = ? WHERE ma_phong_ban = ?', [managerEmpId, deptId]);
      }

      // 3b. Kiểm tra số lượng nhân viên trong phòng ban này, bổ sung nếu ít hơn 4 người
      const [currentEmps] = await pool.query(
        "SELECT ma_nhan_vien FROM nhan_vien WHERE ma_phong_ban = ? AND trang_thai = 'dang_lam_viec'",
        [deptId]
      );

      if (currentEmps.length < 4) {
        for (let sIdx = 0; sIdx < matchedTpl.staff.length; sIdx++) {
          const st = matchedTpl.staff[sIdx];
          let stEmail = st.email;

          const [existEmp] = await pool.query('SELECT ma_nhan_vien FROM nhan_vien WHERE LOWER(email) = LOWER(?)', [stEmail]);
          if (existEmp.length > 0) continue;

          const nextCode = await getNextEmpCode();
          const dobYear = 1995 + ((deptId + sIdx) % 7);
          const dobMonth = String(((sIdx * 3) % 12) + 1).padStart(2, '0');
          const idCard = `0010${dobYear}${String(deptId).padStart(2, '0')}${String(sIdx + 11).padStart(2, '0')}`;

          const [empInsert] = await pool.query(
            `INSERT INTO nhan_vien
             (ma_so, ho_ten, email, so_dien_thoai, ma_phong_ban, chuc_vu, bang_cap, chuyen_nganh, ngay_sinh, gioi_tinh, so_cccd, dia_chi, trang_thai, ngay_vao_lam)
             VALUES (?, ?, ?, ?, ?, ?, 'Đại học', ?, ?, ?, ?, 'Hà Nội', 'dang_lam_viec', '2024-02-01')`,
            [
              nextCode,
              st.name,
              stEmail,
              st.phone,
              deptId,
              st.position,
              st.major,
              `${dobYear}-${dobMonth}-12`,
              st.gender,
              idCard,
            ]
          );
          const newEmpId = empInsert.insertId;
          addedEmployees++;

          // Tạo tài khoản đăng nhập cho nhân viên (mật khẩu 123456)
          const [existAcc] = await pool.query('SELECT ma_tai_khoan FROM tai_khoan WHERE LOWER(email) = LOWER(?)', [stEmail]);
          if (existAcc.length === 0) {
            await pool.query(
              "INSERT INTO tai_khoan (ho_ten, email, mat_khau_hash, vai_tro, ma_nhan_vien) VALUES (?, ?, ?, 'employee', ?)",
              [st.name, stEmail, defaultPasswordHash, newEmpId]
            );
          }
        }
      }
    }

    // 4. Đảm bảo tất cả nhân viên đang làm việc đều có Hợp đồng lao động để tính lương chuẩn
    // Chuẩn hóa quỹ phép năm: hợp đồng cũ có quỹ phép = 0/NULL -> 12 ngày (Điều 113 BLLĐ 2019)
    try {
      await pool.query('UPDATE hop_dong_lao_dong SET so_ngay_phep_nam = 12 WHERE so_ngay_phep_nam IS NULL OR so_ngay_phep_nam <= 0');
    } catch {}
    const faceTextCol = pool.isPostgres ? 'e.du_lieu_khuon_mat::text' : 'e.du_lieu_khuon_mat';
    const [allActiveEmps] = await pool.query(
      `SELECT e.ma_nhan_vien AS id, e.ma_so AS code, e.ho_ten AS name, e.chuc_vu AS position,
              u.vai_tro AS role,
              (${faceTextCol} IS NOT NULL AND (${faceTextCol} LIKE '%"image"%' OR ${faceTextCol} LIKE 'data:image%')) AS has_face
       FROM nhan_vien e
       LEFT JOIN tai_khoan u ON u.ma_nhan_vien = e.ma_nhan_vien
       WHERE e.trang_thai = 'dang_lam_viec'`
    );

    for (const emp of allActiveEmps) {
      const [contracts] = await pool.query(
        'SELECT ma_hop_dong FROM hop_dong_lao_dong WHERE ma_nhan_vien = ? LIMIT 1',
        [emp.id]
      );
      if (contracts.length === 0) {
        const isMgr = emp.role === 'manager' || (emp.position && emp.position.toLowerCase().includes('trưởng'));
        const baseSalary = isMgr ? 25000000 : 14000000 + ((emp.id * 1500000) % 7500000);
        const contractCode = `HDLD-2025-${String(emp.id).padStart(3, '0')}`;
        try {
          await pool.query(
            `INSERT INTO hop_dong_lao_dong
             (so_hop_dong, ma_nhan_vien, loai_hop_dong, ngay_ky, ngay_hieu_luc, ngay_het_han,
              luong_co_ban, luong_dong_bao_hiem, so_cong_chuan, so_ngay_phep_nam, phan_tram_luong,
              chuc_danh, dia_diem_lam_viec, trang_thai)
             VALUES (?, ?, 'xac_dinh_thoi_han', '2025-01-02', '2025-01-02', '2027-01-02',
                     ?, ?, 26, 12, 100, ?, 'Trụ sở chính VisionHR', 'hieu_luc')`,
            [contractCode, emp.id, baseSalary, Math.round(baseSalary * 0.85), emp.position || 'Nhân viên']
          );
          addedContracts++;
        } catch {}
      }
    }

    // 5. ĐỔ DỮ LIỆU CHẤM CÔNG TỰ ĐỘNG CHO TẤT CẢ NHÂN VIÊN ĐẾN THỜI ĐIỂM THỰC TẾ HIỆN TẠI
    const now = new Date();
    const nowTimeStr = formatLocalTime(now);
    const nowTotalMin = now.getHours() * 60 + now.getMinutes();
    const attDateExpr = pool.isPostgres ? "TO_CHAR(ngay, 'YYYY-MM-DD')" : "DATE_FORMAT(ngay, '%Y-%m-%d')";

    // Dọn các bản ghi tự sinh hôm nay bị vượt quá giờ thực tế hoặc sinh trước giờ mở cổng (07:00)
    await pool.query(
      `DELETE FROM cham_cong
       WHERE ${attDateExpr} = ?
         AND phuong_thuc = 'nhan_dien_khuon_mat'
         AND (gio_vao > ? OR gio_vao < '07:00:00')`,
      [todayStr, nowTimeStr]
    );
    if (nowTotalMin < 17 * 60) {
      await pool.query(
        `UPDATE cham_cong SET gio_ra = NULL
         WHERE ${attDateExpr} = ? AND phuong_thuc = 'nhan_dien_khuon_mat' AND gio_ra > ?`,
        [todayStr, nowTimeStr]
      );
    }

    // Lấy tập hợp các bản ghi chấm công đã có để không ghi đè dữ liệu thật
    const [existingAttRows] = await pool.query(
      `SELECT ma_nhan_vien, ${attDateExpr} AS dateStr, gio_ra FROM cham_cong`
    );
    const existingAttMap = new Map(existingAttRows.map((r) => [`${r.ma_nhan_vien}_${r.dateStr}`, r]));

    for (let dOffset = daysBack; dOffset >= 0; dOffset--) {
      const targetDate = new Date(now);
      targetDate.setDate(now.getDate() - dOffset);

      // Bỏ qua Chủ Nhật (0)
      if (targetDate.getDay() === 0) continue;

      const dateStr = formatLocalDate(targetDate);
      const isToday = (dOffset === 0);

      // Trước 07:00 sáng (cổng chưa mở điểm danh): tuyệt đối chưa có ai quét mặt ngày hôm nay
      if (isToday && nowTotalMin < 7 * 60) continue;

      for (const emp of allActiveEmps) {
        // Tuyệt đối không tự tạo chấm công nhận diện khuôn mặt cho nhân viên chưa đăng ký khuôn mặt
        if (!emp.has_face) {
          continue;
        }
        // Hôm nay: Dành riêng cho nhân viên test (NV004 Nguyễn Thị Hồng Mai) tự quét camera trực tiếp
        if (isToday && (emp.code === 'NV004' || emp.id === 4)) {
          continue;
        }

        const key = `${emp.id}_${dateStr}`;
        const hashSeed = (emp.id * 31 + targetDate.getDate() * 17 + (targetDate.getMonth() + 1) * 13) % 100;

        const outMin = 2 + ((emp.id * 5 + targetDate.getDate()) % 38); // 17:02 -> 17:39
        const outSec = String((emp.id * 13) % 60).padStart(2, '0');
        const plannedOutTime = `17:${String(outMin).padStart(2, '0')}:${outSec}`;

        const profilePhotoUrl = `/uploads/attendance/profile_${emp.id}.jpg`;
        if (existingAttMap.has(key)) {
          // Nếu hôm nay đã qua giờ tan ca của nhân viên và bản ghi chưa có giờ ra thì cập nhật giờ ra + ảnh ra
          const ex = existingAttMap.get(key);
          if (isToday && !ex.gio_ra && nowTotalMin >= 17 * 60 && plannedOutTime <= nowTimeStr) {
            await pool.query(
              `UPDATE cham_cong
               SET gio_ra = ?, anh_ra = COALESCE(anh_ra, ?)
               WHERE ma_nhan_vien = ? AND ${attDateExpr} = ? AND gio_ra IS NULL`,
              [plannedOutTime, profilePhotoUrl, emp.id, dateStr]
            );
          }
          continue;
        }

        // 6% nghỉ phép/vắng mặt vào các ngày trước hôm nay
        if (dOffset > 0 && hashSeed < 5) {
          continue;
        }

        let checkInTime = '07:52:00';
        let checkOutTime = null;
        let status = 'dung_gio';

        if (hashSeed >= 82) {
          const lateMin = 16 + (hashSeed % 22); // 08:16 -> 08:37
          const sec = String((emp.id * 7) % 60).padStart(2, '0');
          checkInTime = `08:${String(lateMin).padStart(2, '0')}:${sec}`;
          status = 'di_muon';
        } else {
          const earlyMin = 45 + (hashSeed % 15); // 07:45 -> 07:59
          const sec = String((emp.id * 11) % 60).padStart(2, '0');
          checkInTime = `07:${String(earlyMin).padStart(2, '0')}:${sec}`;
          status = 'dung_gio';
        }

        // Hôm nay: Chỉ ghi nhận những nhân viên có giờ vào <= giờ thực tế hiện tại!
        if (isToday && checkInTime > nowTimeStr) {
          continue;
        }

        if (!isToday || (nowTotalMin >= 17 * 60 && plannedOutTime <= nowTimeStr)) {
          checkOutTime = plannedOutTime;
        }

        await pool.query(
          `INSERT INTO cham_cong (ma_nhan_vien, ngay, gio_vao, gio_ra, trang_thai, phuong_thuc, anh_vao, anh_ra)
           VALUES (?, ?, ?, ?, ?, 'nhan_dien_khuon_mat', ?, ?)`,
          [emp.id, dateStr, checkInTime, checkOutTime, status, profilePhotoUrl, checkOutTime ? profilePhotoUrl : null]
        );
        existingAttMap.set(key, { gio_ra: checkOutTime });
        addedAttendances++;
      }
    }

    // 6. Bổ sung dữ liệu mẫu cho Đơn nghỉ phép & Tăng ca (OT) nếu bảng đang ít dữ liệu
    const [[{ leaveCount }]] = await pool.query('SELECT COUNT(*) AS leaveCount FROM don_nghi_phep');
    if (leaveCount < 5 && allActiveEmps.length >= 4) {
      const sampleLeaves = [
        { empIdx: 0, type: 'Nghỉ phép năm', offsetStart: -5, days: 1, reason: 'Giải quyết công việc gia đình', status: 'da_duyet' },
        { empIdx: 1, type: 'Nghỉ việc riêng', offsetStart: -2, days: 1, reason: 'Khám sức khỏe định kỳ', status: 'da_duyet' },
        { empIdx: 2, type: 'Nghỉ phép năm', offsetStart: 1, days: 2, reason: 'Xin nghỉ phép về quê có việc gia đình', status: 'cho_duyet' },
        { empIdx: 3, type: 'Nghỉ việc riêng', offsetStart: 2, days: 1, reason: 'Làm thủ tục hành chính cá nhân', status: 'cho_duyet' },
      ];
      for (const sl of sampleLeaves) {
        const targetEmp = allActiveEmps[sl.empIdx % allActiveEmps.length];
        const dStart = new Date(now);
        dStart.setDate(now.getDate() + sl.offsetStart);
        const dEnd = new Date(dStart);
        dEnd.setDate(dStart.getDate() + sl.days - 1);
        await pool.query(
          `INSERT INTO don_nghi_phep (ma_nhan_vien, loai_phep, tu_ngay, den_ngay, ly_do, trang_thai)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [targetEmp.id, sl.type, formatLocalDate(dStart), formatLocalDate(dEnd), sl.reason, sl.status]
        );
      }
    }

    const [[{ otCount }]] = await pool.query('SELECT COUNT(*) AS otCount FROM don_tang_ca');
    if (otCount < 5 && allActiveEmps.length >= 4) {
      const sampleOts = [
        { empIdx: 0, offset: -4, hours: 2.5, reason: 'Triển khai nâng cấp module nhận diện khuôn mặt AI', status: 'da_duyet' },
        { empIdx: 1, offset: -3, hours: 2.0, reason: 'Hoàn thiện báo cáo doanh số chiến dịch tháng', status: 'da_duyet' },
        { empIdx: 2, offset: -1, hours: 3.0, reason: 'Kiểm thử hệ thống chấm công Kiosk trước nghiệm thu', status: 'da_duyet' },
        { empIdx: 3, offset: 0, hours: 2.0, reason: 'Tổng hợp đối soát bảng công và hồ sơ nhân sự', status: 'da_duyet' },
      ];
      for (const sot of sampleOts) {
        const targetEmp = allActiveEmps[sot.empIdx % allActiveEmps.length];
        const dOt = new Date(now);
        dOt.setDate(now.getDate() + sot.offset);
        await pool.query(
          `INSERT INTO don_tang_ca (ma_nhan_vien, ngay, so_gio, ly_do, trang_thai)
           VALUES (?, ?, ?, ?, ?)`,
          [targetEmp.id, formatLocalDate(dOt), sot.hours, sot.reason, sot.status]
        );
      }
    }

    // 7. Tự động đồng bộ Phân lịch ca (lich_lam_viec) cho tuần trước, tuần này và tuần tới (Thứ 2 -> Thứ 7)
    try {
      const [allShifts] = await pool.query('SELECT ma_ca, ten_ca FROM ca_lam_viec ORDER BY ma_ca ASC');
      if (allShifts.length > 0 && allActiveEmps.length > 0) {
        const defaultShift =
          allShifts.find((s) => s.ten_ca.toLowerCase().includes('hành chính')) || allShifts[0];
        const schedDateExpr = pool.isPostgres ? "TO_CHAR(ngay_lam_viec, 'YYYY-MM-DD')" : "DATE_FORMAT(ngay_lam_viec, '%Y-%m-%d')";
        const [existingSchedRows] = await pool.query(
          `SELECT ma_nhan_vien, ${schedDateExpr} AS dateStr FROM lich_lam_viec`
        );
        const existingSchedSet = new Set(
          existingSchedRows.map((r) => `${r.ma_nhan_vien}_${r.dateStr}`)
        );
        const schedValues = [];
        for (let offset = -10; offset <= 7; offset++) {
          const dSched = new Date(now);
          dSched.setDate(now.getDate() + offset);
          if (dSched.getDay() === 0) continue; // Bỏ qua Chủ Nhật
          const dStr = formatLocalDate(dSched);
          for (const emp of allActiveEmps) {
            const sKey = `${emp.id}_${dStr}`;
            if (existingSchedSet.has(sKey)) continue;
            schedValues.push([
              emp.id,
              defaultShift.ma_ca,
              dStr,
              'Lịch phân ca tiêu chuẩn theo bộ phận',
              'da_phan_cong',
            ]);
            existingSchedSet.add(sKey);
          }
        }
        if (schedValues.length > 0) {
          // [MySQL Workbench gốc]: INSERT IGNORE INTO lich_lam_viec ...
          const bulkSchedSql = pool.isPostgres
            ? `INSERT INTO lich_lam_viec (ma_nhan_vien, ma_ca, ngay_lam_viec, ghi_chu, trang_thai)
               VALUES ?
               ON CONFLICT (ma_nhan_vien, ngay_lam_viec, ma_ca) DO NOTHING`
            : `INSERT IGNORE INTO lich_lam_viec (ma_nhan_vien, ma_ca, ngay_lam_viec, ghi_chu, trang_thai)
               VALUES ?`;
          await pool.query(bulkSchedSql, [schedValues]);
        }
      }
    } catch (schedErr) {
      console.warn('[DemoDataSeeder] Bỏ qua đồng bộ lich_lam_viec:', schedErr.message);
    }

    lastSeededSlotKey = slotKey;
    return {
      status: 'ok',
      addedEmployees,
      addedManagers,
      addedContracts,
      addedAttendances,
      message: `Đã đồng bộ thành công: +${addedEmployees} nhân sự, +${addedManagers} TK Quản lý bộ phận, +${addedAttendances} bản ghi chấm công đến ngày ${todayStr}!`,
    };
  } catch (err) {
    console.error('[DemoDataSeeder] Error:', err.message);
    return { status: 'error', message: err.message };
  } finally {
    isSeeding = false;
  }
}

module.exports = { seedAndSyncDemoData };

