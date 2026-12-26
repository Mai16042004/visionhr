import axiosClient from '../utils/axiosClient';
import { OvertimeRequest } from '../types';

export const getOvertimeRequests = async (): Promise<OvertimeRequest[]> => {
  const { data } = await axiosClient.get('/overtime');
  return data;
};

export const createOvertimeRequest = async (
  payload: Partial<OvertimeRequest> & { shiftSlot?: string; otTimeRange?: string }
): Promise<any> => {
  const { data } = await axiosClient.post('/overtime', payload);
  return data;
};

export const respondOvertimeRequest = async (
  id: string | number,
  payload: { action: 'confirm' | 'decline'; reason?: string }
): Promise<{ message: string }> => {
  const { data } = await axiosClient.patch(`/overtime/${id}/respond`, payload);
  return data;
};

export const notifyOvertimeEmail = async (id: string | number, to?: string): Promise<any> => {
  const { data } = await axiosClient.post(`/overtime/${id}/notify`, { to });
  return data;
};

export const deleteOvertimeRequest = async (id: string | number): Promise<{ message: string }> => {
  const { data } = await axiosClient.delete(`/overtime/${id}`);
  return data;
};
