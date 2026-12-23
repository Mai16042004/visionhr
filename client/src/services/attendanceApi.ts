import axiosClient from '../utils/axiosClient';
import { AttendanceRecord, Shift } from '../types';

export const getShifts = async (): Promise<Shift[]> => {
  const { data } = await axiosClient.get('/shifts');
  return data;
};

export const createShift = async (payload: Partial<Shift>): Promise<Shift> => {
  const { data } = await axiosClient.post('/shifts', payload);
  return data;
};

export const updateShift = async (id: string | number, payload: Partial<Shift>): Promise<Shift> => {
  const { data } = await axiosClient.put(`/shifts/${id}`, payload);
  return data;
};

export const deleteShift = async (id: string | number): Promise<{ message: string }> => {
  const { data } = await axiosClient.delete(`/shifts/${id}`);
  return data;
};

export const KIOSK_STORAGE_KEY = 'visionhr_kiosk_key';

export const getStoredKioskKey = (): string => {
  try {
    return localStorage.getItem(KIOSK_STORAGE_KEY) || '';
  } catch {
    return '';
  }
};

export const setStoredKioskKey = (key: string) => {
  try {
    localStorage.setItem(KIOSK_STORAGE_KEY, key.trim());
  } catch {
    // ignore storage errors
  }
};

export const clearStoredKioskKey = () => {
  try {
    localStorage.removeItem(KIOSK_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
};

export const authorizeKioskDevice = async (): Promise<{ kioskKey: string }> => {
  const { data } = await axiosClient.get('/attendance/kiosk-authorize');
  return data;
};

export const getKioskEmployees = async (overrideKey?: string): Promise<Array<{
  id: number;
  code: string;
  name: string;
  position?: string;
  department?: string;
  hasFace?: boolean;
}>> => {
  const key = (overrideKey ?? getStoredKioskKey()).trim();
  const { data } = await axiosClient.get('/attendance/kiosk-employees', {
    headers: { 'x-kiosk-key': key },
  });
  return data;
};

export const getAttendanceRecords = async (): Promise<AttendanceRecord[]> => {
  const { data } = await axiosClient.get('/attendance');
  return data;
};

export const getAttendanceById = async (id: string | number): Promise<AttendanceRecord> => {
  const { data } = await axiosClient.get(`/attendance/${id}`);
  return data;
};

export const submitAttendanceCorrectionRequest = async (payload: {
  date: string;
  missingType: 'check_in' | 'check_out' | 'both';
  actualCheckIn?: string;
  actualCheckOut?: string;
  reason: string;
}): Promise<{ success: boolean; message: string }> => {
  const { data } = await axiosClient.post('/attendance/correction-request', payload);
  return data;
};

export const checkInWithFace = async (payload: {
  imageBase64: string;
  secondImageBase64?: string;
  actionType?: 'auto' | 'check_in' | 'check_out';
  shiftMode?: 'auto' | 'morning_in' | 'morning_out' | 'afternoon_in' | 'afternoon_out';
  employeeCode?: string;
  employeeId?: number;
}): Promise<any> => {
  const { data } = await axiosClient.post('/attendance/face-checkin', payload, {
    headers: { 'x-kiosk-key': getStoredKioskKey() },
  });
  return data;
};

export const seedDemoData = async (daysBack = 30): Promise<any> => {
  const { data } = await axiosClient.post('/attendance/seed-demo', { daysBack });
  return data;
};

export const createManualAttendance = async (payload: {
  employeeId?: number;
  employeeIds?: number[];
  date: string;
  checkIn?: string;
  checkOut?: string;
  status?: string;
  reason?: string;
}): Promise<any> => {
  const { data } = await axiosClient.post('/attendance/manual', payload);
  return data;
};
