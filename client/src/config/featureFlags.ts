import { UserRole } from '../types';

/**
 * CHỈ HIỂN THỊ LỐI TẮT MỞ KIOSK CHẤM CÔNG TRÊN TÀI KHOẢN ADMIN
 *
 * - Trang Kiosk (/attendance/terminal) là trang chấm công độc lập đặt tại cổng công ty.
 * - Các tài khoản HR, Manager, Employee và Trang chủ/Đăng nhập công khai sẽ KHÔNG hiển thị nút mở Kiosk.
 * - Chỉ Admin mới thấy lối tắt kết nối/mở trang Kiosk riêng.
 */
export const SHOW_KIOSK_IN_DASHBOARD = true;

export const KIOSK_ALLOWED_ROLES: UserRole[] = ['admin'];

export function canAccessKiosk(role?: string | null): boolean {
  if (!role) return false;
  return role === 'admin';
}

