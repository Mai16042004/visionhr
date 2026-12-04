import axiosClient from '../utils/axiosClient';
import { User } from '../types';

export const login = async ({ email, password }: { email: string; password: string }): Promise<{ user: User; token: string }> => {
  const { data } = await axiosClient.post('/auth/login', { email, password });
  return data;
};

export const getMe = async (): Promise<User> => {
  const { data } = await axiosClient.get('/auth/me');
  return data;
};

export const getAuditLogs = async (): Promise<any[]> => {
  const { data } = await axiosClient.get('/audit-log');
  return data;
};

export const getEmailLogs = async (): Promise<any[]> => {
  const { data } = await axiosClient.get('/audit-log/emails');
  return data;
};

export const changePassword = async (payload: {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<{ message: string }> => {
  const { data } = await axiosClient.post('/auth/change-password', payload);
  return data;
};

export const forgotPassword = async (email: string): Promise<{ message: string; tempPassword?: string }> => {
  const { data } = await axiosClient.post('/auth/forgot-password', { email });
  return data;
};
