import axios from 'axios';
import { useAuthStore } from '../store/authStore';

// Hỗ trợ linh hoạt cả 2 dạng VITE_API_URL: có hoặc không có '/api' ở cuối
const rawApiUrl = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');
export const API_BASE_URL = rawApiUrl
  ? rawApiUrl.endsWith('/api')
    ? rawApiUrl
    : `${rawApiUrl}/api`
  : '/api';

export const BACKEND_ORIGIN = rawApiUrl ? rawApiUrl.replace(/\/api$/, '') : '';

// Chuyển đường dẫn tương đối (/uploads/...) sang URL đầy đủ của Backend Railway khi deploy trên Vercel
export function resolveAssetUrl(url?: string | null): string {
  if (!url) return '';
  if (url.startsWith('data:') || url.startsWith('http://') || url.startsWith('https://')) {
    return url;
  }
  if (url.startsWith('/uploads') && BACKEND_ORIGIN) {
    return `${BACKEND_ORIGIN}${url}`;
  }
  return url;
}

const axiosClient = axios.create({
  baseURL: API_BASE_URL,
  headers: { 'Content-Type': 'application/json' },
});

// Gắn token vào mỗi request
axiosClient.interceptors.request.use((config) => {
  const token = useAuthStore.getState().token;
  if (token && config.headers) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Tự động logout khi token hết hạn / không hợp lệ
axiosClient.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response && error.response.status === 401) {
      useAuthStore.getState().logout();
      (window as any).__skipBeforeUnload = true;
      window.location.href = '/login';
    }
    return Promise.reject(error);
  }
);

export default axiosClient;
