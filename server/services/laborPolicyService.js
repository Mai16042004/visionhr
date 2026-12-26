const pool = require('../config/db');

const POLICY_CONFIG_KEY = 'labor_policy_config';

const DEFAULT_PUBLIC_HOLIDAYS = [
  // Năm 2026
  { date: '2026-01-01', name: 'Tết Dương lịch', paid: true },
  { date: '2026-02-16', name: 'Nghỉ Tết Nguyên Đán (29 Tết)', paid: true },
  { date: '2026-02-17', name: 'Mùng 1 Tết Nguyên Đán', paid: true },
  { date: '2026-02-18', name: 'Mùng 2 Tết Nguyên Đán', paid: true },
  { date: '2026-02-19', name: 'Mùng 3 Tết Nguyên Đán', paid: true },
  { date: '2026-02-20', name: 'Mùng 4 Tết Nguyên Đán', paid: true },
  { date: '2026-04-26', name: 'Giỗ Tổ Hùng Vương (10/3 ÂL)', paid: true },
  { date: '2026-04-27', name: 'Nghỉ bù Giỗ Tổ Hùng Vương', paid: true },
  { date: '2026-04-30', name: 'Ngày Giải phóng miền Nam', paid: true },
  { date: '2026-05-01', name: 'Ngày Quốc tế Lao động', paid: true },
  { date: '2026-09-01', name: 'Nghỉ lễ Quốc khánh (liền kề)', paid: true },
  { date: '2026-09-02', name: 'Ngày Quốc khánh nước CHXHCN Việt Nam', paid: true },
  // Năm 2027 (Tết Đinh Mùi: Mùng 1 = 06/02/2027)
  { date: '2027-01-01', name: 'Tết Dương lịch', paid: true },
  { date: '2027-02-04', name: 'Nghỉ Tết Nguyên Đán (28 Tết)', paid: true },
  { date: '2027-02-05', name: 'Nghỉ Tết Nguyên Đán (29 Tết)', paid: true },
  { date: '2027-02-06', name: 'Mùng 1 Tết Nguyên Đán (Đinh Mùi)', paid: true },
  { date: '2027-02-07', name: 'Mùng 2 Tết Nguyên Đán', paid: true },
  { date: '2027-02-08', name: 'Mùng 3 Tết Nguyên Đán', paid: true },
  { date: '2027-02-09', name: 'Nghỉ bù Tết Nguyên Đán', paid: true },
  { date: '2027-02-10', name: 'Nghỉ bù Tết Nguyên Đán', paid: true },
  { date: '2027-04-16', name: 'Giỗ Tổ Hùng Vương (10/3 ÂL)', paid: true },
  { date: '2027-04-30', name: 'Ngày Giải phóng miền Nam', paid: true },
  { date: '2027-05-01', name: 'Ngày Quốc tế Lao động', paid: true },
  { date: '2027-05-03', name: 'Nghỉ bù Ngày Quốc tế Lao động', paid: true },
  { date: '2027-09-02', name: 'Ngày Quốc khánh nước CHXHCN Việt Nam', paid: true },
  { date: '2027-09-03', name: 'Nghỉ lễ Quốc khánh (liền kề)', paid: true },
];

const DEFAULT_HANDBOOK_SECTIONS = [
  {
    id: 'attendance',
    title: '1. Quy chế Chấm công, Ca làm việc & Làm thêm giờ (OT)',
    badge: 'BLLĐ 2019',
    items: [
      'Khung ca làm việc: Ca Hành chính (08:00 - 17:00, nghỉ trưa 12:00 - 13:00), Ca Sáng (08:00 - 12:00) và Ca Chiều (13:00 - 17:00). Nhân viên làm Ca Hành chính để chế độ Tự động trên Kiosk AI.',
      'Đi muộn / Đúng giờ: Cho phép trễ tối đa 15 phút so với giờ bắt đầu ca mà chưa bị ghi nhận đi muộn.',
      'Ngày công chuẩn: Tính lương trên cơ sở 26 ngày công chuẩn/tháng (Thứ Hai - Thứ Bảy, nghỉ Chủ Nhật). Quét ra muộn khi không có lệnh OT vẫn chốt tính công theo giờ tan ca (17:00).',
      'Quên chấm công / Bù công: Nhân viên gửi yêu cầu giải trình bù công kèm căn cứ xác minh (camera, xác nhận Trưởng phòng) trong vòng 2 ngày làm việc, tối đa 3 lần/tháng.',
      'Làm thêm giờ (OT): Chỉ áp dụng theo khung 2 giờ hoặc 4 giờ (tính theo giờ, không theo ca). Hệ số lương ngày thường x1.5, Chủ Nhật x2.0, ngày Lễ/Tết x3.0; nhân viên có quyền Xác nhận hoặc Báo bận có lý do.',
    ],
  },
  {
    id: 'leave',
    title: '2. Quy chế Nghỉ phép & Nghỉ chế độ',
    badge: 'Điều 112-115',
    items: [
      'Nghỉ phép năm (hưởng 100% lương, trừ phép năm): 12 ngày/năm đối với HĐ chính thức, cộng thêm +1 ngày cho mỗi 5 năm thâm niên; tự động loại trừ Chủ Nhật và ngày Lễ/Tết. Đơn Chờ duyệt chưa bị trừ phép.',
      'Nghỉ việc riêng hưởng lương (Điều 115 BLLĐ 2019): Kết hôn (3 ngày), con kết hôn (1 ngày), tang chế tứ thân phụ mẫu / vợ / chồng / con (3 ngày) — hưởng 100% lương, không trừ phép năm (bắt buộc đính kèm ảnh minh chứng).',
      'Nghỉ không hưởng lương: Không trừ phép năm và không tính lương cho số ngày nghỉ.',
      'Nghỉ Lễ, Tết (Điều 112): Nghỉ hưởng nguyên 100% lương theo lịch Lễ/Tết được cấu hình phía trên.',
      'Quy trình đăng ký & phê duyệt: Báo trước >= 1 ngày (nghỉ 1-2 ngày) hoặc >= 3 ngày (nghỉ >= 3 ngày). Quản lý xét duyệt trước 3-5 ngày và bắt buộc ghi rõ lý do khi Từ chối/Thu hồi. Trường hợp đột xuất quá khứ chỉ HR/Admin tạo đơn hồi tố kèm căn cứ xác minh.',
    ],
  },
  {
    id: 'insurance',
    title: '3. Quy chế BHXH, BHYT, BHTN & Phân biệt Tai nạn lao động',
    badge: 'Luật BHXH 2024',
    items: [
      'Đối tượng áp dụng: Nhân viên có Hợp đồng lao động chính thức. Tổng mức trích đóng NLĐ là 10.5% (8% BHXH + 1.5% BHYT + 1% BHTN).',
      'Điều kiện nghỉ chế độ BHXH: Phải đính kèm ảnh minh chứng hợp lệ (Giấy ra viện / Giấy chứng nhận nghỉ việc hưởng BHXH / Biên bản TNLĐ).',
      'Tai nạn lao động (TNLĐ): Xảy ra tại nơi làm việc trong giờ làm việc, khi đi công tác theo yêu cầu công ty, hoặc trên tuyến đường đi và về hợp lý; suy giảm từ 5% trở lên hưởng trợ cấp TNLĐ từ Quỹ BHXH.',
      'Tai nạn ngoài công việc: BHYT chi trả viện phí theo tuyến; BHXH chi trả theo chế độ Ốm đau nếu có giấy y tế hợp lệ.',
      'Xử lý trên VisionHR: Nghỉ chế độ BHXH không trừ phép năm và không tính trùng lương công ty (Cơ quan BHXH chuyển trực tiếp vào tài khoản cá nhân). Nghỉ không lương / BHXH >= 14 ngày làm việc/tháng được miễn khấu trừ BHXH (8%) & BHTN (1%).',
    ],
  },
  {
    id: 'payroll',
    title: '4. Quy chế Tiền lương, Phụ cấp & Kỳ hạn trả lương',
    badge: 'Payroll',
    items: [
      'Cơ sở tính lương: Tính tự động từ dữ liệu chấm công, đơn nghỉ phép đã duyệt và đơn tăng ca trên cơ sở 26 ngày công chuẩn/tháng.',
      'Lương thử việc: Tối thiểu 85% mức lương chính thức của vị trí đảm nhiệm trong thời gian thử việc.',
      'Phụ cấp & Tăng ca: Phụ cấp chức vụ và tiền làm thêm giờ cộng theo hệ số ngày thường (x1.5), Chủ Nhật (x2.0), Lễ/Tết (x3.0).',
      'Khấu trừ hợp pháp: Chỉ khấu trừ BHXH (8%), BHYT (1.5%), BHTN (1%) trên mức lương đóng bảo hiểm theo quy định.',
      'Kỳ hạn chốt công & trả lương: Cuối tháng tổng hợp công/OT; HR chốt bảng lương và gửi phiếu lương qua Email cá nhân vào ngày 01-05 tháng kế tiếp.',
    ],
  },
  {
    id: 'contract',
    title: '5. Quy chế Hợp đồng lao động, Tiếp nhận & Nghỉ việc',
    badge: 'Onboarding / Offboarding',
    items: [
      'Loại hợp đồng: Hợp đồng thử việc, Hợp đồng xác định thời hạn và Hợp đồng không xác định thời hạn.',
      'Tiếp nhận nhân sự (Onboarding): Tạo hồ sơ -> Ký hợp đồng -> Đăng ký khuôn mặt AI -> Cấp tài khoản & tự động phân ca theo hợp đồng.',
      'Gia hạn hợp đồng: Cảnh báo trước 30 ngày; nhân viên có thể gửi Đề xuất gia hạn, HR lập hợp đồng mới và tự đồng bộ lịch làm việc.',
      'Chấm dứt hợp đồng: Tự động dừng phân ca tương lai, lưu lịch sử công tác và chốt kỳ lương cuối.',
    ],
  },
  {
    id: 'security',
    title: '6. Quy chế Bảo mật tài khoản & Dữ liệu khuôn mặt AI',
    badge: 'An toàn thông tin',
    items: [
      'Bảo mật tài khoản: Mỗi nhân viên chịu trách nhiệm bảo vệ mật khẩu cá nhân; nghiêm cấm chia sẻ tài khoản hoặc chấm công hộ.',
      'Phân quyền dữ liệu (RBAC): Phân quyền chặt chẽ theo 4 vai trò (Admin, HR, Quản lý bộ phận, Nhân viên).',
      'Dữ liệu sinh trắc học khuôn mặt AI: Chỉ phục vụ xác thực chấm công nội bộ, chỉ Admin/HR có quyền cập nhật hoặc xóa khi nhân viên nghỉ việc.',
      'Nhật ký hệ thống (Audit Log): Ghi nhận đầy đủ các thao tác quan trọng phục vụ kiểm tra và đối soát.',
    ],
  },
];

const DEFAULT_POLICY_CONFIG = {
  // 1. Điều 113 & 114 BLLĐ 2019 — Nghỉ hằng năm & Thâm niên
  annualLeave: {
    normalDays: 12,
    hazardousDays: 14,
    specialHazardousDays: 16,
    seniorityYearsPerExtraDay: 5,
    prorateFirstYear: false,
    probationDefaultDays: 0,
  },
  // 2. Điều 115 BLLĐ 2019 — Nghỉ việc riêng hưởng nguyên lương
  specialPaidLeave: {
    selfMarriageDays: 3,
    childMarriageDays: 1,
    bereavementDays: 3, // Tứ thân phụ mẫu, vợ/chồng, con mất
  },
  // 3. Khoản 5 Điều 33 Luật BHXH 2024 (hiệu lực 01/07/2025) & mức đóng NLĐ
  insurance: {
    bhxhRate: 8.0,
    bhytRate: 1.5,
    bhtnRate: 1.0,
    unpaidThresholdWorkingDays: 14,
    exemptBhytOnUnpaidThreshold: false, // Luật BHXH 2024 miễn BHXH & BHTN; BHYT theo thỏa thuận/quy định riêng
  },
  // 4. Điều 98 BLLĐ 2019 — Hệ số làm thêm giờ
  overtimeRates: {
    weekdayMultiplier: 1.5,
    weekendMultiplier: 2.0,
    holidayMultiplier: 3.0,
  },
  // 5. Quy chế nội bộ doanh nghiệp VisionHR (tách biệt với quy định bắt buộc của Luật)
  internalRules: {
    noticeShortLeaveDays: 1, // Nghỉ 1-2 ngày báo trước >= 1 ngày (nội bộ)
    noticeLongLeaveDays: 3,  // Nghỉ >= 3 ngày báo trước >= 3 ngày (nội bộ)
    blockPastDatesForEmployee: true,
    allowHrRetroactiveLeave: true,
    requireRejectReason: true,
    lateGraceMinutes: 15,
    standardWorkDaysPerMonth: 26,
  },
  // 6. Điều 112 BLLĐ 2019 — Danh sách ngày nghỉ Lễ, Tết hưởng nguyên lương
  holidays: DEFAULT_PUBLIC_HOLIDAYS,
  // 7. Cẩm nang quy chế nội bộ động (Admin/HR có thể thêm, sửa, xóa trên giao diện)
  handbookSections: DEFAULT_HANDBOOK_SECTIONS,
};

let cachedPolicy = null;
let ensureTablePromise = null;
let tableEnsured = false;

async function ensureConfigTable() {
  if (tableEnsured) return;
  if (ensureTablePromise) return ensureTablePromise;
  ensureTablePromise = (async () => {
    try {
      if (pool.isPostgres) {
        await pool.query(`
          CREATE TABLE IF NOT EXISTS cau_hinh_he_thong (
            config_key VARCHAR(100) PRIMARY KEY,
            config_value TEXT,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
          )
        `);
      } else {
        await pool.query(`
          CREATE TABLE IF NOT EXISTS cau_hinh_he_thong (
            config_key VARCHAR(100) PRIMARY KEY,
            config_value LONGTEXT,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
          )
        `);
      }
      tableEnsured = true;
    } catch (err) {
      console.warn('[LaborPolicy] ensureConfigTable warning:', err.message);
    } finally {
      ensureTablePromise = null;
    }
  })();
  return ensureTablePromise;
}

function mergePolicy(raw = {}) {
  let holidays;
  if (Array.isArray(raw.holidays)) {
    const cleaned = raw.holidays
      .filter((h) => h && /^\d{4}-\d{2}-\d{2}$/.test(String(h.date || '').slice(0, 10)) && h.name)
      .map((h) => ({
        date: String(h.date).slice(0, 10),
        name: String(h.name).trim(),
        paid: h.paid !== false,
      }));
    const existingDates = new Set(cleaned.map((h) => h.date));
    // Tự động bổ sung ngày nghỉ Lễ/Tết mặc định của các năm mới (vd: 2027) nếu cấu hình cũ trong DB chưa có
    const existingYears = new Set(cleaned.map((h) => h.date.slice(0, 4)));
    for (const defH of DEFAULT_PUBLIC_HOLIDAYS) {
      const defYear = defH.date.slice(0, 4);
      if (!existingYears.has(defYear) && !existingDates.has(defH.date)) {
        cleaned.push({ ...defH });
      }
    }
    holidays = cleaned.sort((a, b) => a.date.localeCompare(b.date));
  } else {
    holidays = DEFAULT_PUBLIC_HOLIDAYS;
  }

  let handbookSections;
  if (Array.isArray(raw.handbookSections) && raw.handbookSections.length > 0) {
    handbookSections = raw.handbookSections
      .filter((s) => s && String(s.title || '').trim())
      .map((s, idx) => ({
        id: String(s.id || `sec_${idx + 1}`).trim(),
        title: String(s.title).trim(),
        badge: String(s.badge || 'Quy chế nội bộ').trim(),
        items: Array.isArray(s.items)
          ? s.items.map((x) => String(x || '').trim()).filter(Boolean)
          : [],
      }));
  } else {
    handbookSections = DEFAULT_HANDBOOK_SECTIONS;
  }

  return {
    annualLeave: { ...DEFAULT_POLICY_CONFIG.annualLeave, ...(raw.annualLeave || {}) },
    specialPaidLeave: { ...DEFAULT_POLICY_CONFIG.specialPaidLeave, ...(raw.specialPaidLeave || {}) },
    insurance: { ...DEFAULT_POLICY_CONFIG.insurance, ...(raw.insurance || {}) },
    overtimeRates: { ...DEFAULT_POLICY_CONFIG.overtimeRates, ...(raw.overtimeRates || {}) },
    internalRules: { ...DEFAULT_POLICY_CONFIG.internalRules, ...(raw.internalRules || {}) },
    holidays,
    handbookSections,
  };
}

async function getLaborPolicy({ refresh = false } = {}) {
  if (cachedPolicy && !refresh) return cachedPolicy;
  try {
    await ensureConfigTable();
    const [rows] = await pool.query(
      'SELECT config_value FROM cau_hinh_he_thong WHERE config_key = ? LIMIT 1',
      [POLICY_CONFIG_KEY]
    );
    if (rows[0]?.config_value) {
      cachedPolicy = mergePolicy(JSON.parse(rows[0].config_value));
      return cachedPolicy;
    }
  } catch (err) {
    console.warn('[LaborPolicy] getLaborPolicy warning:', err.message);
  }
  cachedPolicy = mergePolicy(DEFAULT_POLICY_CONFIG);
  return cachedPolicy;
}

async function saveLaborPolicy(nextCfg) {
  const merged = mergePolicy(nextCfg);
  cachedPolicy = merged;
  await ensureConfigTable();
  const serialized = JSON.stringify(merged);
  if (pool.isPostgres) {
    await pool.query(
      `INSERT INTO cau_hinh_he_thong (config_key, config_value, updated_at)
       VALUES (?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT (config_key) DO UPDATE SET config_value = EXCLUDED.config_value, updated_at = CURRENT_TIMESTAMP`,
      [POLICY_CONFIG_KEY, serialized]
    );
  } else {
    await pool.query(
      `INSERT INTO cau_hinh_he_thong (config_key, config_value)
       VALUES (?, ?)
       ON DUPLICATE KEY UPDATE config_value = VALUES(config_value)`,
      [POLICY_CONFIG_KEY, serialized]
    );
  }
  return merged;
}

async function getHolidayMap() {
  const policy = await getLaborPolicy();
  const map = new Map();
  for (const h of policy.holidays || []) {
    map.set(h.date, h);
  }
  return map;
}

async function getHolidaySet() {
  const map = await getHolidayMap();
  return new Set(map.keys());
}

function toDateStrLocal(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function enumerateWorkingDates(fromDateStr, toDateStr, holidaySet = new Set()) {
  const sStr = String(fromDateStr || '').slice(0, 10);
  const eStr = String(toDateStr || '').slice(0, 10);
  if (!sStr || !eStr || eStr < sStr) return [];
  const [sy, sm, sd] = sStr.split('-').map(Number);
  const [ey, em, ed] = eStr.split('-').map(Number);
  const start = new Date(sy, (sm || 1) - 1, sd || 1, 12, 0, 0);
  const end = new Date(ey, (em || 1) - 1, ed || 1, 12, 0, 0);

  const out = [];
  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    if (d.getDay() === 0) continue; // Nghỉ Chủ nhật hằng tuần
    const ds = toDateStrLocal(d);
    if (holidaySet && holidaySet.has(ds)) continue; // Nghỉ Lễ/Tết theo Điều 112 BLLĐ
    out.push(ds);
  }
  return out;
}

function countWorkingDays(fromDateStr, toDateStr, holidaySet = new Set()) {
  return enumerateWorkingDates(fromDateStr, toDateStr, holidaySet).length;
}

function enumerateWorkingDatesInMonth(fromDateStr, toDateStr, monthStr, holidaySet = new Set()) {
  const sStr = String(fromDateStr || '').slice(0, 10);
  const eStr = String(toDateStr || '').slice(0, 10);
  if (!sStr || !eStr || !monthStr) return [];
  const [y, m] = String(monthStr).split('-').map(Number);
  if (!y || !m) return [];
  const lastDay = new Date(y, m, 0).getDate();
  const mStart = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-01`;
  const mEnd = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  const effStart = sStr > mStart ? sStr : mStart;
  const effEnd = eStr < mEnd ? eStr : mEnd;
  return enumerateWorkingDates(effStart, effEnd, holidaySet);
}

/**
 * Phân loại chuẩn 4 nhóm đơn nghỉ phép theo BLLĐ 2019 & Luật BHXH 2024
 */
function classifyLeaveType(rawType) {
  const t = String(rawType || '').toLowerCase();
  if (t.includes('việc riêng') || t.includes('điều 115') || t.includes('cưới') || t.includes('tang')) {
    return 'special_paid';
  }
  if (t.includes('bhxh') || t.includes('ốm') || t.includes('thai sản') || t.includes('chế độ')) {
    return 'social_insurance';
  }
  if (t.includes('không lương') || t.includes('không hưởng lương')) {
    return 'unpaid';
  }
  return 'annual_paid';
}

module.exports = {
  DEFAULT_PUBLIC_HOLIDAYS,
  DEFAULT_POLICY_CONFIG,
  getLaborPolicy,
  saveLaborPolicy,
  getHolidayMap,
  getHolidaySet,
  enumerateWorkingDates,
  countWorkingDays,
  enumerateWorkingDatesInMonth,
  classifyLeaveType,
};
