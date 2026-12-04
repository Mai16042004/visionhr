import axiosClient from '../utils/axiosClient';
import { PayrollRecord } from '../types';

export interface PayslipSendResult {
  success: boolean;
  isConfigured: boolean;
  total: number;
  sent: number;
  skipped: number;
  failed: number;
  message: string;
  results: {
    employeeId: number;
    employeeName: string;
    to: string;
    success: boolean;
    skipped: boolean;
    message: string;
    previewUrl?: string | null;
  }[];
}

export const getPayrolls = async (month?: string, departmentId?: number | string): Promise<PayrollRecord[]> => {
  const { data } = await axiosClient.get('/payroll', { params: { month, departmentId } });
  return data;
};

export const calculatePayroll = async (month: string): Promise<{ message: string; data: PayrollRecord[] }> => {
  const { data } = await axiosClient.post('/payroll/calculate', { month });
  return data;
};

// Gửi phiếu lương qua email cá nhân: truyền ids để gửi từng người, hoặc month (+departmentId) để gửi cả kỳ
export const sendPayslips = async (payload: {
  month: string;
  ids?: number[];
  departmentId?: number | string;
}): Promise<PayslipSendResult> => {
  const { data } = await axiosClient.post('/payroll/send-payslips', payload);
  return data;
};
