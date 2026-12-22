import axiosClient from '../utils/axiosClient';
import { LeaveRequest } from '../types';

export interface LeaveQuotaSummary {
  year: number;
  baseQuota?: number;
  seniorityBonus?: number;
  proratedMonths?: number;
  annualQuota: number;
  usedAnnualDays: number;
  pendingAnnualDays: number;
  remainingAnnualDays: number;
  usedSpecialPaidDays?: number;
  usedUnpaidDays: number;
  usedSocialInsuranceDays?: number;
  contractCode?: string | null;
  contractType?: string | null;
  hasActiveContract?: boolean;
}

export const getLeaveRequests = async (): Promise<LeaveRequest[]> => {
  const { data } = await axiosClient.get('/leave');
  return data;
};

export const getMyLeaveQuota = async (year?: number): Promise<LeaveQuotaSummary> => {
  const { data } = await axiosClient.get('/leave/quota', { params: year ? { year } : undefined });
  return data;
};

export const createLeaveRequest = async (payload: Partial<LeaveRequest>): Promise<{ id: number }> => {
  const { data } = await axiosClient.post('/leave', payload);
  return data;
};

export const approveLeaveRequest = async (id: string | number): Promise<{ message: string }> => {
  const { data } = await axiosClient.patch(`/leave/${id}/approve`);
  return data;
};

export const rejectLeaveRequest = async (id: string | number, reason?: string): Promise<{ message: string }> => {
  const { data } = await axiosClient.patch(`/leave/${id}/reject`, { reason });
  return data;
};

export const cancelLeaveRequest = async (id: string | number): Promise<{ message: string }> => {
  const { data } = await axiosClient.delete(`/leave/${id}`);
  return data;
};

export const revokeLeaveRequest = async (id: string | number, reason?: string): Promise<{ message: string }> => {
  const { data } = await axiosClient.patch(`/leave/${id}/revoke`, { reason });
  return data;
};
