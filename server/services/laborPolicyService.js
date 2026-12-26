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

  return {
    annualLeave: { ...DEFAULT_POLICY_CONFIG.annualLeave, ...(raw.annualLeave || {}) },
    specialPaidLeave: { ...DEFAULT_POLICY_CONFIG.specialPaidLeave, ...(raw.specialPaidLeave || {}) },
    insurance: { ...DEFAULT_POLICY_CONFIG.insurance, ...(raw.insurance || {}) },
    overtimeRates: { ...DEFAULT_POLICY_CONFIG.overtimeRates, ...(raw.overtimeRates || {}) },
    internalRules: { ...DEFAULT_POLICY_CONFIG.internalRules, ...(raw.internalRules || {}) },
    holidays,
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
