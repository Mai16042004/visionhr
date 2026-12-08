import api from '../utils/axiosClient';

export interface ServerNotification {
  id: number;
  title: string;
  message: string;
  type: 'face' | 'account' | 'attendance' | 'system' | 'welcome' | 'leave' | 'contract';
  link?: string;
  read: boolean;
  createdAt: string;
}

export async function getServerNotifications(limit = 40): Promise<ServerNotification[]> {
  const { data } = await api.get<ServerNotification[]>('/notifications', {
    params: { limit },
  });
  return Array.isArray(data) ? data : [];
}

export async function markServerNotificationRead(id: number): Promise<void> {
  await api.patch(`/notifications/${id}/read`);
}

export async function markAllServerNotificationsRead(): Promise<void> {
  await api.patch('/notifications/read-all');
}

export async function deleteServerNotification(id: number): Promise<void> {
  await api.delete(`/notifications/${id}`);
}
