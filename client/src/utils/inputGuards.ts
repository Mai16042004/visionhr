import React from 'react';

const ALLOWED_CONTROL_KEYS = new Set([
  'Backspace',
  'Delete',
  'Tab',
  'Escape',
  'Enter',
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
]);

/** Giữ lại duy nhất ký tự số (0-9) và cắt theo độ dài tối đa nếu có */
export function onlyDigits(value: string, maxLen?: number): string {
  const cleaned = value.replace(/\D/g, '');
  return maxLen ? cleaned.slice(0, maxLen) : cleaned;
}

/** Giữ lại chữ số và tối đa 1 dấu chấm thập phân */
export function onlyDecimal(value: string, maxLen?: number): string {
  let cleaned = value.replace(/[^0-9.]/g, '');
  const dotIdx = cleaned.indexOf('.');
  if (dotIdx !== -1) {
    cleaned = cleaned.slice(0, dotIdx + 1) + cleaned.slice(dotIdx + 1).replace(/\./g, '');
  }
  return maxLen ? cleaned.slice(0, maxLen) : cleaned;
}

/**
 * Chặn triệt để phím chữ/ký tự đặc biệt ngay từ onKeyDown (tránh lỗi IME/UniKey
 * lưu ký tự ẩn khiến phải nhấn Backspace nhiều lần) và chặn gõ vượt quá maxLen.
 */
export function blockNonNumericKeys(allowDecimal = false, maxLen?: number) {
  return (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (ALLOWED_CONTROL_KEYS.has(e.key)) return;

    const input = e.currentTarget;
    const hasSelection =
      input.selectionStart !== null &&
      input.selectionEnd !== null &&
      input.selectionStart !== input.selectionEnd;

    if (allowDecimal && e.key === '.') {
      if (input.value.includes('.')) {
        e.preventDefault();
      }
      return;
    }

    if (!/^[0-9]$/.test(e.key)) {
      e.preventDefault();
      return;
    }

    if (maxLen && !hasSelection && input.value.length >= maxLen) {
      e.preventDefault();
    }
  };
}

/** Kiểm tra số điện thoại Việt Nam (nếu có nhập): chỉ chứa 10-11 chữ số */
export function validatePhone(phone?: string): string | null {
  const val = (phone || '').trim();
  if (!val) return null;
  if (!/^\d{10,11}$/.test(val)) {
    return 'Số điện thoại không hợp lệ (chỉ gồm 10 đến 11 chữ số, không chứa chữ cái).';
  }
  return null;
}

/** Kiểm tra số CCCD / CMND (nếu có nhập): chỉ chứa đúng 9 hoặc 12 chữ số */
export function validateIdCard(idCard?: string): string | null {
  const val = (idCard || '').trim();
  if (!val) return null;
  if (!/^(\d{9}|\d{12})$/.test(val)) {
    return 'Số CCCD / CMND không hợp lệ (phải gồm đúng 9 hoặc 12 chữ số, không chứa chữ cái).';
  }
  return null;
}

/** Kiểm tra ngày sinh (nếu có nhập): không được ở tương lai và phải đủ từ 15 tuổi (BLLĐ 2019) */
export function validateDob(dob?: string): string | null {
  const val = (dob || '').trim();
  if (!val) return null;
  const birth = new Date(val.slice(0, 10));
  const today = new Date();
  if (Number.isNaN(birth.getTime()) || birth > today) {
    return 'Ngày sinh không hợp lệ (không được vượt quá ngày hiện tại).';
  }
  let age = today.getFullYear() - birth.getFullYear();
  const m = today.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) {
    age--;
  }
  if (age < 15) {
    return 'Nhân viên phải đủ từ 15 tuổi trở lên theo Bộ luật Lao động 2019.';
  }
  return null;
}
