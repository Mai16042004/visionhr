import React from 'react';

/** Giữ lại duy nhất ký tự số (0-9) và cắt theo độ dài tối đa nếu có */
export function onlyDigits(value: string, maxLen?: number): string {
  const cleaned = value.replace(/\D/g, '');
  return maxLen ? cleaned.slice(0, maxLen) : cleaned;
}

/** Chặn gõ ký tự chữ/dấu không hợp lệ (e, E, +, -, và dấu chấm nếu là số nguyên) trong input type="number" */
export function blockNonNumericKeys(allowDecimal = false) {
  return (e: React.KeyboardEvent<HTMLInputElement>) => {
    const blocked = allowDecimal ? ['e', 'E', '+', '-'] : ['e', 'E', '+', '-', '.', ','];
    if (blocked.includes(e.key)) {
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
