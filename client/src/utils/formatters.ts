// Các hàm tiện ích định dạng dữ liệu dùng chung cho toàn bộ Frontend VisionHR

/**
 * Định dạng số tiền sang tiền tệ Việt Nam Đồng (VND)
 * Ví dụ: 15000000 -> "15.000.000 đ"
 */
export function formatVND(n?: number | string | null): string {
  if (n === null || n === undefined || n === '') return '0 đ';
  const num = typeof n === 'string' ? Number(n) : n;
  if (isNaN(num)) return '0 đ';
  return num.toLocaleString('vi-VN') + ' đ';
}

/**
 * Chuẩn hóa hiển thị ngày tháng theo định dạng DD/MM/YYYY chuẩn giờ Việt Nam
 * Hỗ trợ cả chuỗi ISO (2026-10-24T00:00:00), YYYY-MM-DD hoặc Date object
 */
export function formatDisplayDate(dateInput?: string | Date | null): string {
  if (!dateInput) return '--';
  if (dateInput instanceof Date) {
    const d = String(dateInput.getDate()).padStart(2, '0');
    const m = String(dateInput.getMonth() + 1).padStart(2, '0');
    const y = dateInput.getFullYear();
    return `${d}/${m}/${y}`;
  }
  const clean = dateInput.includes('T') ? dateInput.split('T')[0] : dateInput;
  const parts = clean.split('-');
  if (parts.length === 3) {
    const [y, m, d] = parts;
    return `${d}/${m}/${y}`;
  }
  return dateInput;
}

/**
 * Lấy tên thứ trong tuần (Thứ Hai, Thứ Ba... Chủ Nhật)
 */
export function getDayOfWeek(dateInput?: string | Date | null): string {
  if (!dateInput) return '';
  let d: Date;
  if (dateInput instanceof Date) {
    d = dateInput;
  } else {
    const clean = dateInput.includes('T') ? dateInput.split('T')[0] : dateInput;
    d = new Date(clean + 'T00:00:00');
  }
  const days = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
  return days[d.getDay()] || '';
}

/**
 * Tính giờ kết thúc tăng ca từ giờ bắt đầu và số giờ OT (2 hoặc 4 giờ)
 */
export function calcOtEndTime(startHHMM: string, hours: number): string {
  const [h, m] = String(startHHMM || '17:00').split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return '19:00';
  const totalMin = (h * 60 + m + Math.round(hours * 60)) % (24 * 60);
  return `${String(Math.floor(totalMin / 60)).padStart(2, '0')}:${String(totalMin % 60).padStart(2, '0')}`;
}

/**
 * Kiểm tra chuỗi ngày YYYY-MM-DD có phải Chủ Nhật không
 */
export function isSundayStr(dateStr?: string | null): boolean {
  const clean = String(dateStr || '').slice(0, 10);
  const [y, m, d] = clean.split('-').map(Number);
  return Boolean(y && m && d && new Date(y, m - 1, d, 12, 0, 0).getDay() === 0);
}

/**
 * Trích xuất số giờ & khung giờ tăng ca Chủ Nhật từ ghi chú lịch làm việc
 */
export function parseSundayOtInfo(note?: string | null): { hours: number; range: string } {
  const raw = String(note || '');
  const hrsMatch = raw.match(/\+(\d+)\s*(?:h|giờ)/i);
  const hours = hrsMatch && Number(hrsMatch[1]) === 2 ? 2 : 4;
  const rangeMatch = raw.match(/(\d{2}:\d{2}\s*-\s*\d{2}:\d{2})/);
  const range = rangeMatch
    ? rangeMatch[1].replace(/\s+/g, ' ')
    : hours === 2
      ? '08:00 - 10:00'
      : '08:00 - 12:00';
  return { hours, range };
}

/**
 * Tính tổng thời lượng làm việc giữa giờ vào và giờ ra (giờ phút).
 * Nếu có lịch OT trong tên ca (VD: Tăng ca CN 08:00 - 12:00 hoặc Ca Hành chính + OT 17:00 - 19:00),
 * giờ tính công sẽ chốt theo giờ kết thúc thực tế của ca/OT đó; nếu không có OT sẽ chốt tối đa theo giờ tan ca phân công (17:00).
 */
export function calculateWorkDuration(
  checkIn?: string | null,
  checkOut?: string | null,
  shiftName?: string | null
): string {
  if (!checkIn || !checkOut) return 'Chưa hoàn tất (chưa có giờ ra)';
  const [inH, inM, inS = 0] = checkIn.split(':').map(Number);
  const [outH, outM, outS = 0] = checkOut.split(':').map(Number);
  const inSeconds = inH * 3600 + inM * 60 + inS;
  const outSeconds = outH * 3600 + outM * 60 + outS;
  if (outSeconds <= inSeconds) return '0 giờ 0 phút';

  const shiftText = String(shiftName || '');
  const shiftLower = shiftText.toLowerCase();
  const isSundayOtOnly = shiftLower.includes('tăng ca cn') || shiftLower.includes('tăng ca theo giờ');
  const isMorningOnly = shiftLower.includes('sáng') && !shiftLower.includes('hành chính');
  const isEvening = shiftLower.includes('tối');

  // Lấy tất cả các khung giờ HH:MM - HH:MM trong shiftName (khung cuối cùng là giờ kết thúc thực tế, kể cả OT)
  const ranges = Array.from(shiftText.matchAll(/(\d{2}):(\d{2})\s*-\s*(\d{2}):(\d{2})/g));
  let capStartSeconds = isEvening ? 18 * 3600 : shiftLower.includes('chiều') && !shiftLower.includes('hành chính') ? 13 * 3600 : 8 * 3600;
  let capEndSeconds = isEvening ? 22 * 3600 : isMorningOnly ? 12 * 3600 : 17 * 3600;

  if (ranges.length > 0) {
    const first = ranges[0];
    const last = ranges[ranges.length - 1];
    capStartSeconds = Number(first[1]) * 3600 + Number(first[2]) * 60;
    capEndSeconds = Number(last[3]) * 3600 + Number(last[4]) * 60;
  }

  const effectiveIn = Math.max(inSeconds, capStartSeconds);
  const effectiveOut = Math.min(outSeconds, capEndSeconds);
  if (effectiveOut <= effectiveIn) return '0 giờ 0 phút';

  let diffSec = effectiveOut - effectiveIn;
  // Trừ 1 tiếng nghỉ trưa (12:00 - 13:00) đối với ca hành chính cả ngày
  if (!isEvening && !isMorningOnly && !isSundayOtOnly && effectiveIn < 12 * 3600 && effectiveOut > 13 * 3600) {
    diffSec = Math.max(0, diffSec - 3600);
  }
  const hours = Math.floor(diffSec / 3600);
  const minutes = Math.floor((diffSec % 3600) / 60);
  return `${hours} giờ ${minutes} phút`;
}
