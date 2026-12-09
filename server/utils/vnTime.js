const VN_TIMEZONE = 'Asia/Ho_Chi_Minh';

const vnPartsFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: VN_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
  weekday: 'short',
});

const WEEKDAY_MAP = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

/**
 * Lấy thành phần ngày/giờ hiện tại (hoặc theo refDate) cố định theo múi giờ Việt Nam (UTC+7),
 * tránh sai lệch khi backend deploy trên server UTC (Render/Railway).
 */
function getVNParts(refDate = new Date()) {
  const parts = vnPartsFormatter.formatToParts(refDate instanceof Date ? refDate : new Date(refDate));
  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }

  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  const rawHour = Number(map.hour);
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(map.minute);
  const second = Number(map.second);
  const dayOfWeek = WEEKDAY_MAP[map.weekday] ?? 0;

  const pad2 = (n) => String(n).padStart(2, '0');
  const dateStr = `${year}-${pad2(month)}-${pad2(day)}`;
  const monthStr = `${year}-${pad2(month)}`;
  const timeStr = `${pad2(hour)}:${pad2(minute)}:${pad2(second)}`;

  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    totalMinutes: hour * 60 + minute,
    dayOfWeek,
    dateStr,
    monthStr,
    timeStr,
  };
}

function getVNDateStr(refDate = new Date()) {
  return getVNParts(refDate).dateStr;
}

function getVNMonthStr(refDate = new Date()) {
  return getVNParts(refDate).monthStr;
}

function getVNYear(refDate = new Date()) {
  return getVNParts(refDate).year;
}

function getVNTimeStr(refDate = new Date()) {
  return getVNParts(refDate).timeStr;
}

function formatVNDateDisplay(refDate = new Date()) {
  return (refDate instanceof Date ? refDate : new Date(refDate)).toLocaleDateString('vi-VN', {
    timeZone: VN_TIMEZONE,
  });
}

function formatVNTimeDisplay(refDate = new Date()) {
  return (refDate instanceof Date ? refDate : new Date(refDate)).toLocaleTimeString('vi-VN', {
    timeZone: VN_TIMEZONE,
  });
}

module.exports = {
  VN_TIMEZONE,
  getVNParts,
  getVNDateStr,
  getVNMonthStr,
  getVNYear,
  getVNTimeStr,
  formatVNDateDisplay,
  formatVNTimeDisplay,
};
